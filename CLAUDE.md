# CLAUDE.md

Aktien-Screener: rechnet jeden Börsentag rund 7.500 Aktien (S&P 500 und die Bestände des Vanguard FTSE All-World
UCITS ETF und des Vanguard FTSE Global All Cap Index Fund) auf GitHub Actions durch und veröffentlicht das Ergebnis als Dashboard auf GitHub Pages.
Ausführliche Beschreibung für Nutzer: `README.md`. Einstellungen: `config.yaml`, Standardwerte in `screener/config.py`.

## Module

**`screener/`** – Python-Paket, Einstieg `python -m screener.<modul>`
- `run.py`: Hauptlauf (Daten holen, rechnen, Ergebnis nach `docs/data` schreiben); `--demo`, `--tickers`, `--limit`, `--out`
- `signals.py`, `indicators.py`, `vh.py`, `elliott.py`: technische Signale, VH-System und Elliott/Fibonacci wie in den TradingView-Indikatoren
- `fundamentals.py`, `sec.py`, `yfund.py`, `estimates.py`: Qualitätsscore, KGV, Fair Value und ihre Quellen (SEC, Yahoo)
- `beta.py`: Beta je Branche ohne Schulden, gemessen gegen den Heimatmarkt (alle Aktien derselben Währung), für den Zinssatz im DCF
- `prices.py`, `universe.py`, `holdings.py`, `symbols.py`: Kurse, Aktienliste, Bestände beider Vanguard-Fonds und Zuordnung zu Yahoo-Kürzeln
- `funds.py`: ETFs, Zweitnotierungen und Wechselkurse (`docs/data/funds.json`, `docs/data/fx/`). Welche, steht von Hand gepflegt in `data/universe/extra.csv` (`kind` = etf, line, stock). Die Datei ist öffentlich: immer eine allgemeine Auswahl, nie ein Hinweis, wer was besitzt
- `strategies.py`, `backtest.py`, `pit.py`, `export_prices.py`: geprüfte Regeln, Backtest, Bilanzdaten zum damaligen Wissensstand
- `combos.py`: Kombinationsstudie (Einzelsignale, Paare, Dreier, Haltehorizonte 1 Woche bis 24 Monate); `python -m screener.combos --data … --out … [--web docs/data/combos.json]`; `--web` schreibt die gekürzte Fassung für das Dashboard
- `candidates.py`, `notify.py`: Kandidaten des Tages und die E-Mail; dazu `docs/data/hits.json`, die Auslöser aller Regeln für alle Aktien, aus denen das Dashboard die eigenen Suchen der Nutzer rechnet
- `macro.py`: Makro-Indikatoren (`docs/data/macro.json`), letzter Rohstand je Quelle in `data/state/macro/`
- `bars.py`: Tageskerzen, Dividenden und Splits je Aktie für den Online-Chart und die Performance (`docs/data/bars/*.bin`, gepacktes JSON; gelesen in `chart/bars.js`)
- `store.py`: Zwischenspeicher mit einer Datei je Aktie; `demo.py`: erfundene Beispieldaten (DEMO01 …)

**`docs/`** – das Dashboard, statisches HTML/JS ohne Build-Schritt und ohne Fremdbibliothek (Ausnahmen: Firebase, erst bei der Anmeldung geladen, und `docs/chart/`)
- `index.html` ist nur das Gerüst mit den Skripten in fester Reihenfolge, die Gestaltung steht in `app.css` (nur hell, Farben als Variablen in `:root`, Schrift Hanken Grotesk, kleine Radien und Rahmen statt Schatten; bewusst weder iOS noch Material nachgebaut; Umbruch Handy/Rechner bei 900 px)
- **Alles Sichtbare ist englisch**: Texte, Zahlen (`1,234.56`), Daten (`27 Dec 2026`), auch in der E-Mail, im Chart und in allem, was der Lauf in die JSON-Dateien schreibt. Deutsch bleiben Kommentare, Protokolle und interne Schlüssel (`#ansicht=tagebuch`, `signale`, `gestuetzt`, `kauf`, Speichernamen im Browser), damit alte Links und Daten weiter gelten
- `app.js` (`ScreenerApp`: Bereiche, Adresse, gemeinsame Zeilen; die Bereiche melden sich in `pages` und `acts` an, Knöpfe tragen `data-act`), `ui.js` (Bögen, Menüs, Rückfragen, Meldungen, Symbole; jede offene Ebene ist ein Eintrag im Verlauf)
- Bereiche: `stocks.js` (Aktien), `finder.js` (Kandidaten), `netpage.js` (Spinnennetz), `pages.js` (Trading Journal und Makro), `portfoliopage.js` und `performancepage.js` (Ansichten *Portfolio* und *Performance* im Trading Journal), `detail.js` (Fenster der Aktienseite, Blättern durch die Liste, aus der sie geöffnet wurde), `lists.js` (Watchlists), `konto.js` (Konto), `filterform.js` (Filter-Editor für alle drei Stellen)
- Die geprüften Regeln sieht nur, wer sie als Vorlagendatei geladen hat (`tested` in `finder.js`: Die Suche gleicht `searches.standardFilter`). Nie wieder als festen Eintrag für alle zeigen; `tests/page.test.js` prüft das
- Ausgeblendet, aber nicht gelöscht: Backtest, Kombinationen und die Aktien-Ansicht VH-System. Der Schalter dafür ist `HIDDEN` in `app.js`; Code, Daten und Tests bleiben, neue Knöpfe dorthin nur mit `A.shown(…)`
- ohne DOM: `logic.js` (Kennzahlen `METRICS`, Filter, Sortierung, Kurzschrift der Adresse), `searches.js` (Vorlagen, Vorlagendateien und Auswertung der eigenen Suchen), `net.js` (Spinnennetz: Werte und Reihenfolge, dazu die Zeichnung), `trades.js` (Trading Journal: Regeln und Auswertung), `portfolio.js` (Aufteilung, Korrelation, Streuungswert, Prüfung einer Aktie; rechnet mit den Wochenreihen aus `docs/data/detail/`), `performance.js` (Rendite der Einzelaktien gegen Indizes; rechnet mit `docs/data/bars/` und `fx/`), `watchlists.js` (Watchlists im Browser, `localStorage`), `tickerlist.js` (Tickerlisten aus Text und CSV lesen; Unbekanntes nennen, nie raten), `savedfilters.js` (gespeicherte Suchen)
- Inhalte: `stock.js` und `charts.js` (Aktienseite), `info.js` (Erklärtexte), `strategies.js` (geprüfte Regeln, Backtest), `combos.js` (Kombinationen, Textbausteine aus `docs/data/combos.json`), `macro.js` (Marktlage), `diary.js` (Trading Journal, Formular), `example.js` (ausgedachtes Beispielportfolio, solange jemand nicht angemeldet ist und keine Trades hat; nie echte Bestände eintragen, Seiten lesen Trades deshalb über `A.DIARY.data()`)
- `account.js` (Abgleich mit dem Konto, ohne DOM und Firebase), `cloud.js` (Firebase: Google-Anmeldung, Firestore), `firebase-config.js` (`null` = keine Anmeldung); Zugriffsregeln in `firestore.rules`, müssen in der Firebase-Konsole eingefügt werden
- `chartdata.js`: Zeichnungen, Pine-Skripte und Layout des Online-Charts (Regeln und Abgleich, ohne DOM)
- `logic.js`, `watchlists.js`, `savedfilters.js`, `trades.js`, `chartdata.js`, `account.js`, `cloud.js` und `firebase-config.js` liegen als Kopie auch im Repository `charting` (`web-src/screener/`); nach Änderungen dort nachziehen, beide Programme teilen sich ein Konto
- `docs/data/`: Ergebnisse der Läufe, vom Bot geschrieben (`latest.*`, `macro.json`, `hits.json`, `funds.json`, `detail/`, `bars/` und `fx/` sind in `.gitignore`)

**`chart/`** – Quellen des Online-Charts (Vela, PineTS; AGPL-3.0), gebaut nach `docs/chart/`. Dieselben Dateien liegen in `charting` unter
`web-src/` (dort gegen `server/server.py`, `ONLINE` = false); Änderungen immer in beiden Repositorys nachziehen. `online.js` ersetzt online den Server.
`theme.js` (Farben und Maße für Vela) und `app.css` folgen den Farben in `docs/app.css`, `tests/charttheme.test.js` prüft das. `head.js` ist die Kopfzeile am Handy, `list-bar.js` die Leiste zum Blättern durch eine Liste, `scripts.js` das Fenster *My scripts* (Pine-Skripte als feste Indikatoren).
- Nach jeder Änderung in `chart/` oder an einer der gemeinsamen `docs/*.js` neu bauen, sonst schlägt `tests/chartbuild.test.js` fehl:
  `npm ci --prefix chart --ignore-scripts && cp chart/app.css docs/chart/ && node chart/build.mjs chart chart docs/chart/app.js docs`
- Die Pine-Skripte des Nutzers gehören nie in dieses öffentliche Repository.

**`connector/`** – Connector für Claude (MCP-Server), läuft als Firebase Function `connector` hinter Firebase Hosting, nicht auf GitHub Pages. Rechnet mit den
Modulen aus `docs/` (`shared.js`, beim Bereitstellen kopiert `prepare.mjs` sie nach `connector/shared/`) und den veröffentlichten Daten
- `tools.js` (Werkzeuge, englische Texte), `filters.js` (lesbare Filter), `market.js` (Daten des letzten Laufs), `konto.js` (Firestore, immer mit der
  Anmeldung des Nutzers, damit `firestore.rules` gilt), `oauth.js` (Verbindungen in der Sammlung `verbindungen`, für Browser gesperrt), `mcp.js`,
  `server.js` (alle Adressen, ohne Firebase testbar), `index.js` (Einstieg in der Cloud), `public/` (Seiten zum Zustimmen und Trennen)
- Löschen gibt es bewusst nicht. Eingaben und Ergebnisse nie protokollieren. Schlüssel liegen nur im Secret Manager (`CONNECTOR_KEY`)
- Bereitgestellt wird nur von Hand durch den Eigentümer: `connector/deploy.sh` in der Google Cloud Shell. Ein Push oder Lauf ändert den Connector nicht
- Der Eintrag *Connect Claude* im Kontobogen erscheint erst, wenn `CLAUDE` in `docs/konto.js` gesetzt ist

**`tests/`** – pytest für `screener/` (`test_*.py`, Fixtures in `tests/fixtures/`), `node:test` für `docs/` und `connector/` (`*.test.js`).
`conftest.py` entfernt die SMTP-Variablen, damit kein Test eine echte Mail schickt, und sperrt die Makro-Abrufe.

**Workflows** (`.github/workflows/`), jeweils auch über *Run workflow* und über eine Änderung an der passenden `.github/*.request` startbar:
- `screener.yml` – täglicher Lauf Mo–Fr 22:37 UTC, committet „Daten vom …“ auf `main` und veröffentlicht das Dashboard; hängt dabei an alle Skripte und Stile ein Kennzeichen (`?v=…`), damit Browser nach einer Änderung nichts Altes mischen
- `backtest.yml` – rechnet den Backtest neu und committet `docs/data/backtest.json`; danach die Kombinationsstudie (darf scheitern) und `docs/data/combos.json`
- `universe.yml` – holt samstags die Bestände beider Fonds, ordnet neue Titel zu (höchstens 75 Minuten Suche, der Rest im nächsten Lauf) und committet `data/universe/`

## Testen

```bash
.venv/bin/python -m pytest tests -q
node --test tests/*.test.js
```

Python immer über `.venv/bin/python` aufrufen, nie über `python`, `python3` oder ein globales `pip`.

## Regeln

- **`data/cache/` ist generiert und wird nie gelesen oder durchsucht.** Der Ordner ist zwar im Repository, enthält aber
  Tausende Dateien (eine je Aktie und Quelle). Suchen immer ohne ihn, z. B. `git grep … -- ':!data/cache'` oder `grep -r --exclude-dir=cache`.
- **Vor jeder Arbeit `git pull --rebase`.** Der Bot committet jeden Abend Daten auf `main`.
- **Vor jedem Commit beide Testläufe ausführen** (siehe oben).
- **Nach lokalen Läufen `git restore docs/data`.** Demo- oder Testdaten niemals committen. Ein echter Lauf ohne
  `--out` ändert auch `data/` (Zwischenspeicher, Signalstand); dann `git restore data docs/data`. Besser gleich mit
  `--out` in einen Ordner außerhalb des Repositorys schreiben.
- **Ein Push startet den Dashboard-Lauf nicht.** Dafür `.github/screener.request` ändern (neue Zeile
  „Anforderung vom JJJJ-MM-TT: Grund“), aber nur, wenn ich das ausdrücklich will. Dasselbe gilt für
  `backtest.request` und `universe.request`.
- Antworten auf Deutsch. Neue Texte auf der Seite, im Chart und in der E-Mail dagegen auf Englisch.
- Code-Kommentare wie im bestehenden Code: Deutsch, ganze Sätze, sie erklären das Warum. Modul-Docstring bzw.
  Kopfkommentar je Datei beschreibt kurz, was sie tut.
- Commit-Nachrichten auf Deutsch im Stil der bisherigen: „Bereich: was sich ändert“, z. B. „Aktienseite: …“, „Lauf: …“.
