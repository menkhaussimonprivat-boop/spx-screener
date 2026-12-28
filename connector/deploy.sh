#!/usr/bin/env bash
# Stellt den Connector für Claude bereit. Gedacht für die Google Cloud Shell (shell.cloud.google.com): Dort ist der Eigentümer des
# Firebase-Projekts schon angemeldet, und kein Schlüssel muss in dieses öffentliche Repository.
#   bash connector/deploy.sh
# Beliebig oft ausführbar. Den Schlüssel CONNECTOR_KEY legt es nur beim ersten Mal an: Ein neuer würde alle Verbindungen trennen.
set -euo pipefail
cd "$(dirname "$0")/.."

PROJECT=$(node -p "JSON.parse(require('fs').readFileSync('.firebaserc','utf8')).projects.default")
BASE="https://$PROJECT.firebaseapp.com"
FIREBASE=(npx --yes firebase-tools@16.0.1 --project "$PROJECT")
step() { printf '\n\033[1m%s\033[0m\n' "$1"; }
stop() { printf '\n\033[31m%s\033[0m\n' "$1" >&2; exit 1; }

command -v gcloud >/dev/null || stop 'Hier fehlt gcloud. Bitte in der Google Cloud Shell ausführen: https://shell.cloud.google.com'

step "1/6 Zugriff auf das Projekt $PROJECT prüfen"
gcloud projects describe "$PROJECT" --format='value(projectId)' >/dev/null 2>&1 || stop "Kein Zugriff auf $PROJECT. Bitte die Cloud Shell mit dem Google-Konto öffnen, dem das Firebase-Projekt gehört, und bei der Rückfrage auf „Autorisieren“ tippen."
gcloud services enable cloudbilling.googleapis.com --project "$PROJECT" --quiet
[ "$(gcloud billing projects describe "$PROJECT" --format='value(billingEnabled)' 2>/dev/null)" = True ] || stop "Für $PROJECT ist noch kein Blaze-Tarif aktiv. Umstellen: https://console.firebase.google.com/project/$PROJECT/usage/details"
# Liegt auf der Adresse schon eine andere Seite, wird sie nicht überschrieben.
PAGE=$(curl -sL --max-time 20 "$BASE/" || true)
if [ "${1:-}" != --replace ] && ! grep -q 'Connect Claude' <<<"$PAGE" && ! grep -qi 'site not found' <<<"$PAGE" && [ -n "$PAGE" ]; then
  stop "Unter $BASE liegt schon eine andere Seite. Soll der Connector sie ersetzen, starte das Skript noch einmal mit: bash connector/deploy.sh --replace"
fi

step '2/6 Dienste einschalten'
gcloud services enable cloudfunctions.googleapis.com run.googleapis.com cloudbuild.googleapis.com artifactregistry.googleapis.com \
  secretmanager.googleapis.com firestore.googleapis.com firebasehosting.googleapis.com identitytoolkit.googleapis.com securetoken.googleapis.com --project "$PROJECT" --quiet

step '3/6 Schlüssel des Connectors'
if gcloud secrets versions describe latest --secret CONNECTOR_KEY --project "$PROJECT" >/dev/null 2>&1; then
  echo 'Schon vorhanden, bleibt unverändert.'
else
  gcloud secrets describe CONNECTOR_KEY --project "$PROJECT" >/dev/null 2>&1 || gcloud secrets create CONNECTOR_KEY --replication-policy=automatic --project "$PROJECT" --quiet
  openssl rand -hex 32 | tr -d '\n' | gcloud secrets versions add CONNECTOR_KEY --data-file=- --project "$PROJECT" --quiet
fi

step '4/6 Bibliotheken laden'
npm ci --prefix connector --no-audit --no-fund --loglevel=error
"${FIREBASE[@]}" projects:list --json >/dev/null 2>&1 || "${FIREBASE[@]}" login --no-localhost
"${FIREBASE[@]}" hosting:sites:get "$PROJECT" >/dev/null 2>&1 || "${FIREBASE[@]}" hosting:sites:create "$PROJECT" || true

step '5/6 Bereitstellen (dauert ein paar Minuten)'
# --force richtet nur das Aufräumen alter Fassungen ein, die sonst Speicher kosten. Andere Funktionen des Projekts bleiben unberührt (eigene codebase).
deploy() { "${FIREBASE[@]}" deploy --only "$1" --force; }
# Beim allerersten Mal braucht Google nach dem Einschalten der Dienste oft noch eine Minute.
deploy functions:connector || { echo 'Zweiter Versuch in 90 Sekunden …'; sleep 90; deploy functions:connector; }
deploy hosting
# Verbindungen, die ein halbes Jahr niemand benutzt hat, löscht Firestore selbst.
gcloud firestore fields ttls update ttl --collection-group=verbindungen --enable-ttl --async --project "$PROJECT" --quiet >/dev/null || echo 'Hinweis: Das automatische Aufräumen alter Verbindungen ließ sich nicht einschalten. Der Connector geht trotzdem.'

step '6/6 Prüfen'
check() {   # check <Adresse> <erwarteter Status> <Text in der Antwort>
  local out; for _ in 1 2 3 4 5 6; do
    out=$(curl -s --max-time 30 -w '\n%{http_code}' "$BASE$1" || true)
    if [ "${out##*$'\n'}" = "$2" ] && grep -q "$3" <<<"$out"; then echo "ok  $1"; return; fi; sleep 10
  done
  stop "$BASE$1 antwortet nicht wie erwartet (Status ${out##*$'\n'}). Protokoll: https://console.firebase.google.com/project/$PROJECT/functions/logs"
}
check / 200 'Connect Claude'
check /.well-known/oauth-protected-resource/mcp 200 "$BASE/mcp"
check /.well-known/oauth-authorization-server 200 "$BASE/token"
check /mcp 401 unauthorized
printf '\n\033[1mFertig. Adresse für Claude:\033[0m\n%s/mcp\n' "$BASE"
