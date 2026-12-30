# Aktien-Screener

Rechnet jeden Börsentag nach US-Schluss rund 7.500 Aktien durch und zeigt das Ergebnis als filterbares Dashboard
im Browser: alle Aktien des S&P 500 und alle Titel, die der Vanguard FTSE All-World UCITS ETF oder der Vanguard
FTSE Global All Cap Index Fund hält.

- **Technische Signale**: Volatility-Hole-System (wie im TradingView-Indikator), RSI-Divergenz,
  überverkaufter Wochen-RSI, Kurs weit unter den Durchschnitten, Kapitulations-Volumen
- **Fundamentaldaten**: Qualitätsscore (0 bis 10), erwartetes KGV für Jahr +1 bis +5,
  Fair Value nach fünf Methoden
- **Filter und Sortierung** nach Signalen und 46 Kennzahlen von der Unterbewertung bis zum RSI, dazu Sektor, Region
  und Land der Börse und CSV-Export
- **Eigene Kandidaten-Suchen**: jeder Nutzer legt fest, wonach täglich gesucht wird, mit Vorlagen zum Anpassen,
  die sich auch als Datei weitergeben und laden lassen
- **Portfolio und Wertentwicklung** aus den eigenen Trades: Aufteilung, Streuung und der Vergleich der Einzelaktien mit
  MSCI World, S&P 500, Nasdaq 100 und weiteren Indizes, dazu rund 450 ETFs mit Kursen
- **Suche über das Spinnennetz**: das gewünschte Profil aufziehen, passende Aktien erscheinen sofort
- **Aktienseite** je Titel mit Kurschart, Bewertung im Zeitverlauf, Wachstum, Rentabilität, Bilanz,
  Ausschüttung und Kurszielen
- **Kandidaten per E-Mail**: jeden Abend die Aktien, die eine im Backtest geprüfte Regel erfüllen
- **Für Handy und Rechner**: helle, englische Oberfläche, am Handy mit Leiste unten, am Rechner mit Seitenleiste
- **Backtest**: 31 Regeln aus diesen Signalen und aus Elliott-Wellen und Fibonacci, geprüft an 20 Jahren
  Kursdaten des S&P 500, mit Urteil je Regel

Das Skript läuft kostenlos auf GitHub (GitHub Actions), das Dashboard liegt auf GitHub Pages.
Dein Computer muss dafür nicht eingeschaltet sein.

> Keine Anlageberatung. Alle Werte sind Rechenergebnisse aus frei verfügbaren Daten und können Fehler
> enthalten. Prüfe eine Aktie selbst, bevor du handelst.

## Einrichten

Einmalig, etwa 15 Minuten, am besten am Computer.

1. **GitHub-Konto** anlegen oder anmelden: <https://github.com>
2. **Neues Repository** anlegen (oben rechts **+** → *New repository*).
   Name zum Beispiel `spx-screener`, Sichtbarkeit **Public**, sonst nichts ankreuzen.
   Public ist nötig, weil GitHub Pages und unbegrenzte Actions-Laufzeit im Gratis-Tarif nur für
   öffentliche Repositories gelten.
3. **Dateien hochladen**: Zip entpacken, im leeren Repository auf *uploading an existing file* klicken und
   den **Inhalt** des entpackten Ordners ins Browserfenster ziehen. Unten auf *Commit changes*.
   Wichtig ist der Ordner `.github`. Am Mac ist er im Finder ausgeblendet: mit `Cmd` + `Shift` + `.`
   einblenden und mit hochladen.
   Kontrolle: Im Repository muss die Datei `.github/workflows/screener.yml` zu sehen sein.
4. **Kontaktangabe für die SEC** hinterlegen: *Settings* → *Secrets and variables* → *Actions* →
   *New repository secret*. Name `SEC_USER_AGENT`, Wert dein Name und deine E-Mail-Adresse, zum Beispiel
   `Max Muster max@example.com`. Die US-Börsenaufsicht verlangt diese Angabe bei automatischen Abrufen.
   Als Secret bleibt sie unsichtbar und steht in keinem Protokoll.
5. **GitHub Pages einschalten**: *Settings* → *Pages* → unter *Build and deployment* bei *Source*
   **GitHub Actions** wählen. Kein Vorlagen-Workflow nötig.
6. **Aktienliste holen**: Reiter *Actions* → links *Aktienliste* → *Run workflow*. Der Lauf lädt die Bestände beider
   Fonds und ordnet jedem Titel sein Kürzel bei Yahoo zu. Die Suche endet nach 75 Minuten; beim ersten Mal braucht es
   deshalb ein bis zwei Läufe, bis alle rund 7.500 Titel zugeordnet sind. Ohne diesen Schritt rechnet der Screener
   nur den S&P 500.
7. **Ersten Lauf starten**: links *Screener* → *Run workflow* → *Run workflow*. Ein Lauf dauert 30 bis 70 Minuten.
   Kurse und Signale sind sofort für alle Aktien da. Kennzahlen und Bilanzen von Yahoo kommen in Raten von bis zu
   1.000 Aktien je Lauf, höchstens 40 Minuten lang (Yahoo bremst bei mehr), die größten Firmen zuerst. Nach etwa
   zwei Wochen ist alles gefüllt.
8. **Dashboard öffnen**: `https://DEIN-BENUTZERNAME.github.io/spx-screener/` (am Ende steht der Name
   deines Repositorys). Die Adresse steht auch in der Zusammenfassung des Laufs und unter *Settings* → *Pages*.

Ab dann läuft alles von selbst: Montag bis Freitag um 22:37 UTC (23:37 Uhr Winterzeit, 00:37 Uhr
Sommerzeit in Wien). GitHub startet geplante Läufe manchmal etwas später. Scheitert ein Lauf, schickt
GitHub dir eine E-Mail.

### Anmeldung mit Google einrichten

Freiwillig, etwa 15 Minuten. Ohne diesen Schritt gibt es keinen Knopf *Sign in*, alles andere geht trotzdem.
Die Daten der Nutzer liegen bei Firebase, einem Dienst von Google. Der Gratis-Tarif (*Spark*) genügt.

1. Auf <https://console.firebase.google.com> ein **Projekt anlegen**. Google Analytics wird nicht gebraucht.
2. ***Authentication*** öffnen → *Sign-in method* → **Google** einschalten.
3. *Authentication* → *Settings* → *Authorized domains* → `DEIN-BENUTZERNAME.github.io` hinzufügen (ohne `https://`
   und ohne `/spx-screener`).
4. ***Firestore Database*** anlegen: Produktionsmodus, Standort in Europa (z. B. `europe-west3`, Frankfurt). Der
   Standort lässt sich später nicht ändern.
5. Im Reiter ***Regeln*** (*Rules*) den vorhandenen Text durch den Inhalt von `firestore.rules` ersetzen und
   veröffentlichen. Die Regeln sorgen dafür, dass jeder nur seine eigenen Daten lesen und ändern kann.
6. *Projekteinstellungen* → *Meine Apps* → **Web-App** (`</>`) hinzufügen, ohne Hosting. Die angezeigten Werte
   `apiKey`, `authDomain`, `projectId` und `appId` in `docs/firebase-config.js` eintragen. Sie sind kein Geheimnis.
7. Nach dem nächsten Lauf führt der runde Knopf oben rechts (am Rechner *Sign in* unten in der Seitenleiste) zur Anmeldung.

Anmelden kann sich jeder mit einem Google-Konto. Damit verarbeitest du personenbezogene Daten anderer (Name,
E-Mail-Adresse, Suchen, Listen, Trades, Zeichnungen) und brauchst dafür in der Regel eine Datenschutzerklärung. Ein Entwurf
liegt in `docs/datenschutz.html`, die markierten Stellen musst du selbst ausfüllen. Die Adresse der fertigen Seite kommt in
`docs/firebase-config.js` unter `datenschutz`; dann steht der Link im Anmeldefenster.

### Claude verbinden

Freiwillig, setzt die Anmeldung mit Google voraus. Der *Connector* (Ordner `connector/`) ist ein eigener kleiner Server, den Claude
als Werkzeug benutzt (MCP). Jeder Nutzer verbindet sein eigenes Konto. Danach kann Claude

- Aktien suchen, auswerten, vergleichen und nach beliebigen Bedingungen filtern, dazu die Marktlage nennen,
- Portfolio, Trades und Performance lesen und prüfen, ob eine Aktie das Portfolio streut oder ballt,
- eigene Suchen speichern, Watchlists anlegen und ändern, Trades eintragen und berichtigen.

Listen, Suchen und Trades löschen kann Claude nicht, und Orders gibt der Connector keine auf. Wer nur lesen lassen will, schaltet beim
Verbinden *Allow changes* aus. Die Zahlen sind die des letzten Laufs, keine Echtzeitkurse.

**Bereitstellen (einmal, durch den Eigentümer des Firebase-Projekts):**

1. In der [Firebase-Konsole](https://console.firebase.google.com) unten links vom Tarif *Spark* auf ***Blaze*** wechseln und ein Budget mit
   Warnung setzen, z. B. 5 €. Blaze rechnet nach Verbrauch ab und hat Freikontingente, die für wenige Nutzer normalerweise reichen. Das
   Budget warnt nur, es schaltet nichts ab. Höchstens drei Kopien des Servers laufen gleichzeitig, das begrenzt die Kosten.
2. Die [Google Cloud Shell](https://shell.cloud.google.com) mit demselben Google-Konto öffnen und ausführen:

   ```bash
   git clone --depth 1 https://github.com/menkhaussimonprivat-boop/spx-screener && bash spx-screener/connector/deploy.sh
   ```

   Das Skript schaltet die nötigen Dienste ein, legt den geheimen Schlüssel an, stellt alles bereit und prüft es. Am Ende nennt es die Adresse.
3. In `docs/konto.js` die Adresse bei `CLAUDE` eintragen, dann steht *Connect Claude* im Kontobogen des Dashboards.

Nach einer Änderung in `connector/` oder an den Modulen aus `docs/`, die er benutzt (Liste in `connector/shared.js`), das Skript noch einmal
ausführen. Ein Lauf des Dashboards aktualisiert nur die Daten, nicht den Connector.

**Verbinden (jeder Nutzer für sich):** in Claude unter [*Connectors*](https://claude.ai/customize/connectors) einen eigenen Connector mit
`https://stock-screener-7373e.firebaseapp.com/mcp` hinzufügen, *Connect* wählen und sich mit dem Google-Konto des Screeners anmelden. In
Claude Code: `claude mcp add --transport http screener https://stock-screener-7373e.firebaseapp.com/mcp`. Trennen lässt sich eine
Verbindung in Claude oder auf <https://stock-screener-7373e.firebaseapp.com>.

Was Claude liest, geht an Anthropic. Das gehört in die Datenschutzerklärung; im Entwurf steht ein Abschnitt dazu.

## Benutzen

Alles im Dashboard, im Chart und in der E-Mail ist englisch, auch Zahlen (`1,234.56`) und Daten (`27 Dec 2026`). Die Namen der
Knöpfe stehen hier deshalb so, wie sie auf der Seite heißen. Eingeben lassen sich Zahlen weiterhin auch mit Komma.

Das Dashboard hat fünf Bereiche. Am Handy wechselst du unten in der Leiste, am Rechner links in der Seitenleiste. Auf dem
iPhone legt *Teilen* → *Zum Home-Bildschirm* den Screener wie eine App ab, auf Android *Zum Startbildschirm hinzufügen*.

- **Candidates**: was heute neu ist, deine eigenen Suchen und Vorlagen dafür. Siehe den Abschnitt
  „Kandidaten und tägliche E-Mail“.
- **Stocks**: alle Aktien oder eine deiner Listen in vier Ansichten (*Signals*, *Valuation*, *Quality*, *Technicals*).
  Jede Ansicht hat eigene Werte und eine eigene Sortierung.
- **Spider chart**: Aktien nach ihrem Profil finden, siehe unten.
- **Trading Journal**: Käufe und Verkäufe mit Hypothese, Invalidation und weiteren Gründen. Der Bereich zeigt offene Positionen
  mit aktuellem Kurs, Ergebnisse je Währung (Durchschnittskosten, ohne Steuern und Dividenden) und alle Trades. Eintragen
  geht dort oder mit *Trade* auf der Aktienseite, wo die eigenen Käufe (B) und Verkäufe (S) auch im Kursdiagramm stehen.
  Die Währung ist eine Auswahlliste, vorbelegt mit der Währung der Aktie. Bei *Sell* steht statt des Kürzels eine Auswahl aller
  Titel, die du laut Journal besitzt, und auch die Stückzahl kommt aus einer Liste: alles, jede ganze Zahl bis zum Bestand (über
  100 Stück in Schritten) oder *Other number* für Bruchstücke wie 2,5. Mehr als vorhanden lässt sich nicht verkaufen, und der
  Verkauf steht in der Währung des Kaufs. Beim Kauf genügt statt der Stückzahl auch ein Betrag (*Total amount*, ohne Gebühr), die
  Anteile rechnet das Formular aus. Als Kurs steht der letzte Schlusskurs aus dem täglichen Lauf da, umgerechnet in die gewählte
  Währung und jederzeit überschreibbar. Für einen früheren Handelstag bleibt das Feld leer.
  Ein Kauf setzt die Aktie auf „Owned“, ein vollständiger Verkauf nimmt sie herunter. Jeder Nutzer sieht nur seine Trades.
  Vorhandene Trades lassen sich aus einer Datei laden: aus einer Sicherung des Journals oder aus `daten/trades.json` des
  Charting-Tools. Was schon da ist, wird dabei nicht doppelt angelegt.
  Der Umschalter oben führt zum *Portfolio* (was du besitzt) und zur *Performance* (deine Einzelaktien gegen Indizes), siehe
  „Das Portfolio“ und „Performance gegen Indizes“.
  Wer nicht angemeldet ist und noch keine Trades hat, sieht in Journal, Portfolio und Performance ein ausgedachtes, deutlich
  gekennzeichnetes Beispielportfolio. Es wird nur angezeigt und verschwindet mit dem ersten eigenen Trade.
- **Macro**: die Marktlage in 14 Kennzahlen (Abschnitt „Die Marktlage“).

Zurzeit ausgeblendet, aber nicht gelöscht, sind die Seiten *Backtest* und *Kombinationen* und die Aktien-Ansicht
*VH-System*. Code, Daten und Tests sind noch da, der Workflow *Backtest* rechnet weiter. Zurückholen: in `docs/app.js` den
Eintrag in `HIDDEN` streichen. Alte Links führen so lange zu *Macro* und *Signals*.

### Suchen, filtern, merken

- **Aktie suchen**: das Feld über der Liste, am Rechner oben links (Taste `/`). Name oder Kürzel genügt.
- **Kürzel**: US-Aktien stehen unter ihrem Börsenkürzel (`AAPL`), alle anderen unter dem Kürzel von Yahoo mit
  Börsen-Endung (`7203.T` Tokio, `SAP.DE` Xetra, `0700.HK` Hongkong). Daneben steht das Land der Börse.
- **Filter**: Der Knopf *Filter* öffnet eine Übersicht mit Auslösern (Regeln aus dem Backtest, technische Signale),
  Kennzahlen, Spinnennetz, Prognose, Liste, Region, Land und Sektor. Jede der 46 Kennzahlen lässt sich nach unten und
  oben begrenzen. Ein kleines Diagramm zeigt dabei, wie sich alle Aktien verteilen und welche übrig bleiben. Was gerade
  gilt, steht als Marke über der Liste: Antippen ändert die Bedingung, das Kreuz entfernt sie.
- **Suche über das Spinnennetz**: Zieh die sechs Griffe (Bewertung, erwartetes und bisheriges Wachstum, Rentabilität,
  Bilanz, Ausschüttung) auf das gesuchte Profil, die Treffer ändern sich mit jeder Bewegung. *At least* findet Aktien, die
  auf jeder gesetzten Achse wenigstens diesen Rang haben. *Similar* findet Aktien mit derselben Form und nennt die
  Übereinstimmung in Prozent. Ein Griff ganz innen heißt: Die Achse ist egal. *Like a stock* übernimmt das Profil einer
  Aktie als Vorgabe; dasselbe macht *Stocks with a similar profile* auf der Aktienseite. *Save as search* legt das Profil
  bei den Kandidaten ab.
- **Listen**: beliebig viele benannte Watchlists, dazu „Owned“ für Aktien im Besitz. Am Handy steht über den
  Aktien eine Reihe mit allen Listen: antippen oder seitlich wischen wechselt die Liste. Am Rechner stehen sie in der
  Seitenleiste. Auf der Aktienseite legt *Save* die Aktie in beliebig viele Listen. Ein Kürzel, das in den Daten gerade
  fehlt, bleibt in der Liste.
- **Tickerlisten einlesen**: *Import tickers* steht bei *New list*, im Listenmenü und unter *Edit list*. Kürzel lassen sich
  einfügen oder als Text- oder CSV-Datei laden, auch als Export aus TradingView (`XETR:SAP`), Yahoo Finance oder Google Finance.
  Vor dem Speichern steht da, welche Aktien erkannt wurden und welche Einträge fehlen; sie landen in einer neuen oder einer
  vorhandenen Liste. ISIN, WKN und Excel-Arbeitsmappen werden nicht gelesen. Mehrere Dateien auf einmal nimmt *Load lists* im Konto.
- **Durch eine Liste blättern**: Wer eine Aktie aus einer Liste, einer Suche oder den Kandidaten öffnet, geht mit den beiden
  Knöpfen am unteren Rand (am Rechner oben) oder mit den Pfeiltasten zur vorigen und nächsten Aktie. In der Mitte stehen Name
  und Position, dort springt man auch direkt zu einer Aktie oder in eine andere Liste. Im Chart macht das die Leiste über
  den Kerzen, eine andere Liste beginnt dort mit ihrer ersten Aktie; am Rechner blättert die Leertaste weiter, mit Umschalt zurück.
- **Konto** (nur wenn [eingerichtet](#anmeldung-mit-google-einrichten)): Mit einem Google-Konto sind Suchen, Listen, Trades und
  die zuletzt benutzten Filter auf jedem Gerät da. Beim ersten Anmelden kommt mit, was schon im Browser liegt. Ohne
  Verbindung arbeitet die Seite weiter und gleicht später ab. Beim Abmelden verschwinden die Daten aus dem Browser und
  bleiben im Konto. *Delete account* entfernt sie auch dort.
- **Ohne Konto** liegen Suchen, Listen und Trades nur in diesem Browser, nicht im Repository und nicht auf einem Server. Wer
  den Browserspeicher löscht, verliert sie. Hinter dem runden Knopf oben rechts (am Rechner unten in der Seitenleiste) lassen
  sich die Listen als Datei sichern und auf einem anderen Gerät laden; gleichnamige Listen werden zusammengeführt.
- **Teilen und merken**: Filter, Spinnennetz und Ansicht stehen in der Adresse. Ein Lesezeichen merkt sich also eine Auswahl.
- **CSV**: Das Menü *More* (drei Punkte) im Bereich *Stocks* sichert die gefilterte Auswahl oder alle Daten
  (`data/latest.csv` neben dem Dashboard).

### Farben und Zeichen

- **Sechseck neben dem Kürzel**: das Spinnennetz der Aktie im Kleinen. Je größer und gleichmäßiger die Fläche, desto besser
  steht sie auf allen Achsen da.
- **Farben der Signale**: Violett steht für das VH-System, Türkis für den RSI, Bernstein für die Durchschnitte, Rot für das
  Volumen. In der Tabelle am Rechner hat der Signal-Streifen ein Feld je Signal. Beim Darüberfahren steht der Name da, ein
  Punkt über dem Feld heißt neu. Dieselben Farben stehen im Filter.
- **Grün und Rot** heißen besser und schlechter. Auf der Aktienseite ist Blau die Aktie selbst, Magenta die Branche
  (ersatzweise der Sektor) und Grau alle Aktien.
- **Neu**: Signale, die beim vorigen Lauf noch nicht aktiv waren. Sie werden außerdem fortlaufend in
  `docs/data/signals_history.csv` protokolliert.

### Der Chart

- **Chart:** Der Knopf *Chart* auf der Aktienseite öffnet den Kerzenchart (`chart/`), auf jedem Gerät. Er zeigt Tages-,
  Wochen- und Monatskerzen der letzten zehn Jahre für alle Aktien des Screeners, Stand des täglichen Laufs. Dazu gehören
  Zeichenwerkzeuge, Watchlists und die eigenen Käufe und Verkäufe, außerdem die ETFs und Zweitnotierungen des Screeners. Die
  Leiste über den Kerzen zeigt die gewählte Liste, ein Antippen wechselt die Aktie. Angemeldet sind Zeichnungen, Skripte und
  Layout auf jedem Gerät da. *Insights* führt zur Aktienseite der gezeigten Aktie; bei einer Zweitnotierung zur Hauptnotierung.
- **Eigene Pine-Skripte als Indikatoren:** *My scripts* in der Leiste des Charts (am Handy das Zeichen in der Leiste unten) zeigt alle eigenen
  Skripte mit einem Schalter. Was eingeschaltet ist, bleibt im Chart: bei jeder Aktie und nach dem Neuladen, mehrere zugleich.
  *Load files* nimmt eine oder mehrere `.pine`-Dateien an, neue schreibt man im Pine-Editor.
- **Charting-Tool auf dem Mac:** Dieselbe Oberfläche mit Minutenkerzen und allen Werten von Yahoo. Mit demselben
  Google-Konto sind Watchlists, „Owned“ und Trades gleich; Zeichnungen und Skripte bleiben dort auf dem Rechner. Wer von
  dort über *Insights* kommt, findet auf der Aktienseite im Menü *More* zusätzlich *Chart on the Mac*.

## Die Aktienliste

Der Screener rechnet drei Listen zusammen: den **S&P 500**, alle Titel des **Vanguard FTSE All-World UCITS ETF**
(große und mittelgroße Firmen aus Industrie- und Schwellenländern) und alle Titel des **Vanguard FTSE Global All Cap
Index Fund** (derselbe Index samt Nebenwerten). Aktien, die in mehreren stehen, erscheinen einmal. Der All-Cap-Fonds
bildet seinen Index mit einer Auswahl nach und hält rund 200 Titel des All-World nicht (vor allem chinesische
A-Aktien); deshalb zählen beide Fonds. Im Dashboard wählt *List* im Filter eine der drei Listen. Die Spalte
`idx` der Ergebnisdatei nennt alle Listen einer Aktie, ein Buchstabe je Liste: `S` S&P 500, `W` All-World,
`A` Global All Cap (`SWA` steht in allen dreien).

Die Bestände holt der Workflow **Aktienliste** von den öffentlichen Fondsseiten von Vanguard, jeden Samstag oder
von Hand über *Run workflow*. Vanguard nennt je Titel die ISIN, das Land der Börse und das Gewicht im Fonds. Daraus
wird das Kürzel bei Yahoo bestimmt:

1. Suche bei Yahoo nach der ISIN, daraus die Notierung an der Heimatbörse (bei Indien die NSE vor der BSE).
2. Sonst das Börsenkürzel nach festen Regeln umschreiben (`700` in Hongkong wird `0700.HK`) und nur übernehmen, wenn
   Yahoo unter diesem Kürzel eine Firma mit passendem Namen führt.
3. Sonst die Suche nach dem Firmennamen, nur an der Heimatbörse und nur bei klar passendem Namen.
4. Zum Schluss prüft der Lauf, ob Yahoo für jedes Kürzel Kurse liefert. Kürzel ohne Kurse fliegen raus.

Das Ergebnis steht in `data/universe/`: `ftse_all_world.csv` (die Liste beider Fonds mit Kürzel, Land, Sektor,
Gewicht, dem Weg der Zuordnung und in `funds` den Fonds, die den Titel halten; der Dateiname stammt aus der Zeit mit
nur einem Fonds), `unmapped.csv` (was offen blieb, mit Grund) und `report.json` (Übersicht je Land und je Fonds).
Das Gewicht ist das im All-World-ETF; nur Titel, die allein der All-Cap-Fonds hält, tragen dessen Gewicht. Bereits
zugeordnete Titel werden nicht neu gesucht; ein Samstagslauf fragt nur neue Titel nach und dauert wenige Minuten.
Sind auf einmal sehr viele Titel neu, endet die Suche nach 75 Minuten, und der nächste Lauf macht weiter.

Weniger Listen rechnen: in `config.yaml` unter `universe.sources` die übrigen streichen. `sp500` ist der S&P 500,
`etf` der All-World-ETF, `allcap` der All-Cap-Fonds, `extra` die Aktien der Ergänzung.

### ETFs, Zweitnotierungen und weitere Aktien

`data/universe/extra.csv` ergänzt die Listen von Hand, eine Zeile je Kürzel. Die Spalte `kind` sagt, was es ist:

- `etf`: rund 450 beliebte ETFs und ETCs, vom MSCI World bis zu Gold. Für sie gibt es Kurse, Kursverlauf und Veränderungen, aber
  weder KGV noch Qualitätsscore; in der Aktienliste, im Spinnennetz und bei den Kandidaten kommen sie deshalb nicht vor. Die
  Suche, eigene Listen, Trading Journal, Portfolio und Chart kennen sie.
- `line`: eine zweite Notierung einer Aktie, die schon in der Liste steht (`BRYN.DE` für `BRK-B`). `main` nennt deren Kürzel. In
  den Listen steht sie mit eigenem Kurs und den Kennzahlen der Hauptnotierung.
- `stock`: eine Aktie außerhalb der drei Listen. Sie wird gerechnet wie jede andere und trägt in `idx` den Buchstaben `X`.

Fehlt etwas, genügt eine neue Zeile mit dem Kürzel von Yahoo; beim nächsten Lauf ist es da. Bei ETFs beschreiben `sector`
und `region`, worin sie anlegen (`Broad market` und `World` für den Weltmarkt). Krypto ist nicht dabei. Die Datei ist
öffentlich und eine allgemeine Auswahl, sie sagt nichts darüber, wer was besitzt.

## Die Marktlage

Zu finden im Bereich *Macro*. Oben eine Übersicht aller Kennzahlen mit Wert, Stand, Perzentil und Einordnung,
darunter je Kennzahl der Verlauf.
Das Perzentil vergleicht nur mit der eigenen Geschichte (Anteil der früheren Werte, die höchstens so hoch waren);
unter fünf Jahren Historie gibt es keines. Wie jede Zahl gerechnet ist, wie man sie liest und wo ihre Grenzen
liegen, steht hinter dem **i**. Keine Kennzahl sagt Zeitpunkt oder Richtung der nächsten Bewegung voraus.

| Kennzahl | Quelle (alle ohne Schlüssel) | Historie ab |
|---|---|---|
| Buffett-Indikator (Börsenwert zu BIP) | FRED `NCBEILQ027S`, `GDP`; seit dem letzten Quartal mit `^W5000` (Yahoo) geschätzt | 1947 |
| Shiller-KGV (CAPE) und Aktien-Risikoprämie (Excess CAPE Yield) | Robert Shiller, als CSV von `github.com/datasets/s-and-p-500` | 1881 |
| Gleich- zu Börsenwert-gewichtet (RSP / SPY) | Yahoo | 2003 |
| Aktien über dem 200-Tage-Schnitt | eigene Kursdaten, heutige Mitglieder | rund 9 Jahre |
| Gewicht der 10 größten Firmen | eigene ETF-Bestände | wächst mit jedem Monatsstand |
| Sektoren (zyklisch gegen defensiv, Tech gegen Gesundheit, jeder gegen den S&P 500) | SPDR-Sektor-ETFs, Yahoo | 1998 |
| Margin Debt zum Börsenwert | FINRA Margin Statistics | 1997 |
| Geldmenge M2 | FRED `M2SL` | 1959 |
| Zinskurve 10 J − 3 M und 10 J − 2 J | FRED `T10Y3M`, `T10Y2Y` | 1982 / 1976 |
| Realzins 10 Jahre | FRED `DFII10` | 2003 |
| Kreditaufschlag Baa (dazu Hochzinsanleihen, nur letzte Jahre) | FRED `BAA10Y`, `BAMLH0A0HYM2` | 1986 |
| VIX | FRED `VIXCLS` | 1990 |
| Sahm-Regel | FRED `SAHMREALTIME` | 1959 |

Die Werte entstehen bei jedem vollen Lauf (`screener/macro.py`) und landen in `docs/data/macro.json`. Diese Datei wird
wie `latest.json` veröffentlicht, aber nicht gespeichert. Gespeichert wird je Quelle der letzte Rohstand in
`data/state/macro/`: Fällt eine Quelle aus, rechnet der Lauf damit weiter und kennzeichnet die Kennzahl als
„outdated“; dasselbe gilt, wenn ein Wert ungewöhnlich alt ist. Einzeln rechnen, ohne den großen Lauf:

```bash
python -m screener.macro --out /tmp/makro
```

## Das Portfolio

Im *Trading Journal* führt der Umschalter oben zum *Portfolio*. Es entsteht allein aus deinen Trades, einzutragen gibt es nichts extra.

- **With ETFs / Stocks only**: Der Umschalter bestimmt, ob ETFs mitzählen. Er gilt für die ganze Seite und bleibt gemerkt.
- **Allocation**: Ringdiagramm nach Positionen, Sektoren oder Ländern, daneben Anteil und Wert. Das Land ist der Sitz des
  Unternehmens, bei ETFs die Region und der Sektor, in die sie anlegen (*World*, *Broad market*).
  Die sieben größten Teile haben eigene Farben, der Rest steht aufklappbar unter „Other“. Dieselbe Aktie in mehreren Währungen und
  Zweitnotierungen (SAP und SAP.DE) zählen zusammen. Gezeigt wird in der Währung, in der du am meisten gekauft hast.
- **Diversification**: ein Wert von 0 bis 100. Er vergleicht, wie stark das Portfolio schwankt, mit der Schwankung, die es hätte,
  wenn sich alle Aktien im Gleichschritt bewegten: 100 × (1 − Varianz des Portfolios ÷ (Summe aus Gewicht × Einzelschwankung)²).
  Ein ETF streut schon in sich. Als seine Einzelschwankung zählt deshalb, wie stark die Aktien aus seiner Region und seinem
  Sektor üblicherweise schwanken (nach Börsenwert gewichtet, gerechnet mit den Aktien des Screeners, nicht mit den Beständen).
  Unter 40 heißt er „Concentrated“, ab 40 „Moderately“, ab 60 „Well“ und ab 75 „Broadly diversified“. Zur Einordnung, gerechnet
  mit gleich großen Positionen und den Daten vom Dezember 2026: fünf US-Banken 16, vier Halbleiterwerte 39, die sieben großen
  US-Technologiewerte 52, zehn zufällige große Aktien aus aller Welt meist 71 bis 80. „Behaves like“ sagt dasselbe als Zahl
  voneinander unabhängiger Aktien. Eine Warnung erscheint ab 25 % in einer Aktie, 40 % in einem Sektor oder 75 % in einem Land,
  denn das sieht der Wert nicht, wenn die Kurse bisher auseinanderliefen. Breit anlegende ETFs lösen keine Warnung aus.
- **Check a stock**: Aktie oder ETF nennen, Größe des Kaufs wählen, und die Seite sagt, ob er das Portfolio streut (*Diversifies*), ballt
  (*Concentrates*) oder kaum ändert (*Hardly changes*), mit Begründung und den Werten vorher und nachher. *Diversifies* braucht einen
  Anstieg von mindestens 0,35 × Kaufanteil × Abstand zu 100 (bei 10 % Kauf und Wert 40 also 2,1 Punkte), *Concentrates* einen
  Rückgang von mindestens 0,4 Punkten je 10 % Kauf. Wächst durch den Kauf eine Aktie auf 25 % oder mehr oder ein Sektor auf 40 %
  oder mehr, heißt es nie *Diversifies*: Steigt der Wert trotzdem deutlich, lautet das Urteil *Mixed effect*, sonst *Concentrates*.
- **Correlation**: Matrix der Korrelationen, höchstens die 25 größten Positionen, ähnliche nebeneinander.

Korrelationen und Schwankungen kommen aus den Wochenrenditen der letzten zwei Jahre, jeweils in der Währung der Aktie, ohne
Wechselkurse. Aktien mit weniger als 40 gemeinsamen Wochen bleiben beim Wert außen vor und werden genannt, ebenso Positionen ohne
Kurs im Screener (Krypto, Zertifikate): Sie fehlen dann in der ganzen Auswertung. Korrelationen beschreiben die Vergangenheit, in einem
Crash fallen die meisten Aktien gemeinsam. Gerechnet wird im Browser, die Trades verlassen dafür das Gerät nicht.

## Performance gegen Indizes

Der dritte Umschalter im *Trading Journal* prüft die eigene Aktienauswahl. Er zählt alle Einzelaktien, die je eingetragen wurden,
auch die verkauften. ETFs, Krypto, Zertifikate und Optionsscheine bleiben draußen und werden unter der Auswertung gezählt.

- **Diagramm**: die eigene Linie über den gewählten Indizes. Zur Wahl stehen MSCI World, S&P 500, Nasdaq 100, FTSE All-World,
  STOXX Europe 600, DAX und Emerging Markets, dazu der Zeitraum (seit Jahresbeginn, 1, 3, 5 Jahre, alles).
- **Percent** ist die zeitgewichtete Rendite: Tag für Tag (Bestand am Abend + Verkäufe + Dividenden) ÷ (Bestand am Vorabend +
  Käufe) − 1, aneinandergehängt. Wann wie viel Geld floss, spielt keine Rolle. So rechnen auch Fonds und Indizes, deshalb
  beantwortet dieser Wert die Frage, ob die Auswahl besser war als der Index.
- **EUR** (die Währung, in der du am meisten gekauft hast) ist der Gewinn in Geld. Zum Vergleich gehen dieselben Beträge an
  denselben Tagen in den Index, und bei jedem Verkauf geht derselbe Anteil wieder heraus. Beide Sichten können sich
  widersprechen, etwa wenn die guten Jahre in die Zeit mit wenig Einsatz fielen. Dann steht das im Urteil.
- **Tabelle**: Rendite, Rendite pro Jahr, größter Rückgang und Gewinn je Zeile, darunter die einzelnen Kalenderjahre.

Jeden Index vertritt ein ETF in Euro, den man kaufen kann, samt Dividenden. Auch bei den eigenen Aktien zählen Dividenden mit und
Ordergebühren gehen ab; Steuern bleiben außen vor, auch Quellensteuern. Aktiensplits gleicht die Rechnung aus. Hat eine Aktie
keinen Kursverlauf (von der Börse genommen, nur mit ISIN eingetragen), steht sie bis zum Verkauf zum letzten eigenen Preis da und
wird genannt. Die Kurse reichen zehn Jahre zurück. Gerechnet wird im Browser, die Trades verlassen dafür das Gerät nicht.

## Die Aktienseite

Oben Kurs, *Chart*, *Trade* und *Save*, darunter eine Leiste mit Sprungmarken und die Abschnitte.
Über jedem Diagramm fährt ein Fadenkreuz mit
(Maus oder Finger) und zeigt die Werte. Unter jedem Diagramm klappt „Values as a table“ dieselben Zahlen auf.
Neben jeder Kennzahl steht ein kleines **i**: Antippen zeigt in zwei, drei Sätzen, wie der Wert gerechnet ist.
Dasselbe gilt für die Spalten der Tabelle, die Kennzahlen im Filter, die Kandidaten und den Backtest. Die Texte stehen
in `docs/info.js`.

| Abschnitt | Inhalt |
|---|---|
| Überblick | Sechs Kacheln (Börsenwert, KGV, erwartetes KGV, Fair Value, Qualität, Dividende), das Profil als Spinnennetz mit dem Median der Vergleichsgruppe als zweiter Fläche, daneben dieselben Ränge als Liste. Darunter Stärken und Risiken nach festen Schwellen und die aktiven Signale. |
| Kurs | 10 Jahre Wochenschluss mit den Durchschnitten über 50 und 200 Wochen, Fair Value als gestrichelte Linie, aktuelle Hole-Zone, Signal-Marken am unteren Rand und Bandfarbe als Streifen. Darunter Wochen-RSI und Wochenvolumen (Kapitulation rot). Daneben 12 Monate Tagesschluss mit dem 100-Tage-Durchschnitt. „Kursentwicklung im Vergleich“: Veränderung über einen Monat und ein Jahr sowie der Abstand zum 52-Wochen-Hoch gegen den Median der Branche und aller Aktien. |
| Bewertung | Kurs gegen die Fair-Value-Methoden, jede mit ihrem Abstand zum Kurs. „Kurs und Gewinn-Fair-Value“: Gewinn je Aktie jedes Geschäftsjahres mal mittleres KGV, gepunktet mit den geschätzten Gewinnen fortgeführt. „Bewertung im Vergleich“: KGV, erwartetes KGV, EV/EBIT und Kurs/Free Cashflow gegen den eigenen Median der letzten Jahre, die Branche und alle Aktien, dazu die PEG (mit erwartetem und aktuellem KGV) gegen Branche und alle Aktien. Erwartetes KGV der größten Aktien der Branche als Balken, daneben die Verteilung des erwarteten KGV in der ganzen Branche (zehn gleich breite Klassen bis zum Zweieinhalbfachen des Medians, darüber eine offene Klasse; die Klasse der Aktie ist hervorgehoben). Vier kleine Diagramme mit KGV, EV/EBIT, Kurs/operativer Cashflow und Kurs/Free Cashflow je Geschäftsjahr, heute und für Jahr +1 bis +5. Kursziele der Analysten mit dem Weg vom heutigen Kurs dorthin. |
| Wachstum | Wachstum bisher und erwartet gegen Branche und alle Aktien. Umsatz, EBIT, Gewinn, Free Cashflow und Gewinn je Aktie je Geschäftsjahr, jeweils mit fünf Jahren nach vorn (siehe unten). |
| Rentabilität | Eigenkapitalrendite, ROCE, ROIC, Gesamtkapitalrendite und die Margen: heute, vor drei Jahren, Median der Branche, Median aller Aktien. Dazu jede Rendite je Geschäftsjahr als Balken mit dem Median der Branche als Linie und fünf Jahren nach vorn. |
| Bilanz | Nettoschulden, Verschuldungsgrad und Eigenkapitalquote im selben Vergleich, Eigenkapital, Finanzschulden und liquide Mittel im Zeitverlauf, Nettoschulden im Verhältnis zum EBIT je Geschäftsjahr und nach vorn. |
| Ausschüttung | Dividende je Aktie mit Hochrechnung, Dividenden und Aktienrückkäufe im Vergleich zum Free Cashflow (alle drei mit fünf Jahren nach vorn), Zahl der Aktien. |
| Vergleich | Die größten Aktien der Vergleichsgruppe als Karten mit kleinem Spinnennetz und sechs Kennzahlen. Antippen öffnet die Aktie. |
| Qualität | die zehn Kriterien mit ihren Werten, darunter die Faustregeln Rule of 40 und Magic Number 12 mit ihren Bestandteilen. |

**Vergleichsgruppe**: alle Aktien der Liste aus derselben Branche, weltweit. Die Einteilung folgt dem Schema des ETF
(ICB, gut 40 Branchen). Aktien, die nur im S&P 500 stehen, bekommen die Branche ihrer Nachbarn. Hat eine Branche
weniger als acht Aktien mit Bilanzdaten, gilt der Sektor. Verglichen wird mit dem Median, die Aktie selbst zählt nicht mit.

**Spinnennetz**: sechs Achsen, jede ein Prozentrang unter allen Aktien des Laufs (100 außen ist der beste Wert):
Bewertung (Abstand zum Fair Value), erwartetes Wachstum (Gewinn je Aktie), bisheriges Wachstum (Umsatz),
Rentabilität (ROCE, ohne ROCE die Eigenkapitalrendite), Bilanz (Nettoschulden/EBIT, wenig ist gut) und Ausschüttung
(Dividende plus Rückkäufe). Achsen ohne Wert fehlen im Netz.

**Balken nach vorn**: Kräftige Balken sind gemeldete Jahreswerte. Von Analysten gibt es nur Umsatz und Gewinn je
Aktie für zwei Jahre (blass). Alles Weitere ist eine Hochrechnung des Screeners (noch blasser):

| Reihe | Rechenweise |
|---|---|
| Umsatz, Gewinn je Aktie, Jahr +3 bis +5 | Fortschreibung mit dem Wachstum der Analysten, begrenzt auf −10 bis +30 % pro Jahr |
| Gewinn, EBIT, Dividende je Aktie | letzter Jahreswert mal dem Wachstum, das die Analysten beim Gewinn je Aktie erwarten |
| Operativer und Free Cashflow | Umsatzschätzung mal durchschnittliche Marge der letzten drei Jahre |
| EV/EBIT, Kurs/Cashflow nach vorn | heutiger Börsenwert (plus Nettoschulden) geteilt durch die hochgerechneten Werte |
| Dividendensumme | letzte gezahlte Summe mal dem erwarteten Wachstum des Gewinns je Aktie, wie die Dividende je Aktie |
| Aktienrückkäufe | hochgerechneter Gewinn mal dem Anteil, den Rückkäufe in den letzten drei Jahren am Gewinn hatten. Dividenden und Rückkäufe zusammen höchstens der ganze Gewinn, gekürzt werden zuerst die Rückkäufe |
| Eigenkapitalrendite, ROCE, ROIC, Gesamtkapitalrendite | hochgerechneter Gewinn (oder EBIT) geteilt durch das fortgeschriebene Kapital: Eigenkapital und Bilanzsumme wachsen um den Gewinn, der nach Dividenden und Rückkäufen im Unternehmen bleibt. Schulden, kurzfristige Verbindlichkeiten und Firmenwert bleiben wie in der letzten Bilanz |
| Nettoschulden / EBIT | Nettoschulden der letzten Bilanz geteilt durch das hochgerechnete EBIT |

Die Hochrechnungen unterstellen gleichbleibende Margen, Aktienzahl und Ausschüttungspolitik. Sie zeigen, was die
Schätzungen der Analysten rechnerisch bedeuten würden, und sind keine eigene Prognose. Für Bilanzposten gibt es
keine Schätzungen von Analysten: Die Renditen nach vorn hängen deshalb an der Annahme, dass das Unternehmen
ausschüttet wie in den letzten drei Jahren. Ist das Eigenkapital in der letzten Bilanz negativ, entfällt die
Eigenkapitalrendite auch nach vorn. Für Banken und Versicherer gibt es nach vorn nur Eigenkapital- und
Gesamtkapitalrendite, weil das EBIT dort nichts aussagt.

**ROIC**: EBIT nach pauschal 25 % Steuern, geteilt durch Eigenkapital plus Finanzschulden (Mittel aus Jahresende und
Vorjahr). Der Steuersatz steht in `config.yaml` unter `fundamentals.tax_rate`. Für Banken und Versicherer wird kein
ROIC berechnet.

Dividenden je Aktie und Kursziele kommen von Yahoo Finance, Dividendensumme und Rückkäufe aus den
SEC-Meldungen. Gewinn je Aktie und Aktienzahl stehen auf heutiger Aktienbasis, frühere Splits sind eingerechnet.
In den Balkendiagrammen sind einzelne sehr hohe Balken gekappt und mit einer Kerbe markiert, damit ein
Ausreißerjahr die übrigen nicht plattdrückt. Die Tabelle darunter nennt den echten Wert.

Design und Aufbau sind eigenständig. Die Seite zeigt die Art von Kennzahlen, die man von Eulerpool oder
Simply Wall St kennt, übernimmt aber weder deren Darstellungen noch deren Bewertungsmodelle.

## Die Signale

Ereignis-Signale bleiben 5 Handelstage (Tag) bzw. 2 Wochenkerzen (Woche) aktiv. Zustands-Signale gelten,
solange die Bedingung erfüllt ist.

| Signal | Bedingung |
|---|---|
| Hole im fallenden blauen Band (S1) | Ein neues Volatility Hole entsteht, während das Band blau ist und fällt. Erste Stufe der Kauf-Leiter (30 %). |
| Leiter-Stufe S2–S4 | Nach S1: erste rote Kerze (S2, 25 %), Schluss über dem schwersten Chip-Berg oberhalb (S3, 25 %), Band dreht auf rot (S4, 20 %). |
| Schluss über Hole | Erster Schlusskurs über der Oberkante der Hole-Zone. |
| Sweep unter Tief | Die Kerze unterschreitet ein noch unberührtes Swing-Tief und schließt wieder darüber. |
| RSI-Divergenz | Zwei aufeinanderfolgende Swing-Tiefs, höchstens 60 Tage bzw. 40 Wochen auseinander: das zweite liegt im Kurs tiefer, im RSI(14) höher. Der RSI am ersten Tief muss unter 40 liegen. Das Signal erscheint, sobald das zweite Tief bestätigt ist (Tag: 5 Kerzen später, Woche: 3). |
| Wochen-RSI unter 30 | RSI(14) auf Wochenbasis unter 30. |
| 50 % unter SMA 200 Wochen / 50 Wochen / 100 Tage | Der Schlusskurs liegt mindestens 50 % unter dem jeweiligen einfachen Durchschnitt. |
| Kapitulations-Volumen | Neues Tief (Tag: 252 Handelstage, Woche: 52 Wochen) bei Volumen von mindestens dem 2,5-Fachen des 50-Tage-Schnitts bzw. dem Doppelten des 20-Wochen-Schnitts. |

Das VH-System ist derselbe Nachbau wie im TradingView-Indikator `VH-System-Meridian`: Kerzenfarben aus dem
KDJ, Band aus zwei geglätteten Durchschnitten, Hole-Erkennung über Zeitfenster (Standard) und die
Chip-Verteilung aus dem Volumen. Die Formel des Originals ist nicht veröffentlicht. Die Hole-Erkennung ist
deshalb eine Annäherung. Stop der Leiter ist ein Schluss unter der Unterkante des Holes.

## Die Fundamentaldaten

**Quellen**: Für Firmen, die bei der US-Börsenaufsicht melden: Jahresabschlüsse aus den Pflichtmeldungen
(SEC EDGAR), bis zu elf Geschäftsjahre. Für alle anderen: Jahresabschlüsse von Yahoo Finance, höchstens vier
Geschäftsjahre. Firmen mit mehreren Aktienklassen (Visa) melden der SEC die Aktienzahl nur je Klasse, und die
Schnittstelle der SEC lässt diese Werte weg. Nennen die SEC-Daten in keinem Jahr eine Aktienzahl, kommt sie aus
Yahoos Abschlüssen, die übrigen Zahlen bleiben von der SEC. Kurse, Börsenwert und Analystenschätzungen kommen für alle von Yahoo Finance. Kurse werden täglich
geholt, SEC-Daten etwa wöchentlich, Yahoo-Kennzahlen wöchentlich bei Aktien mit aktivem Signal und sonst alle drei
Wochen, Yahoo-Abschlüsse alle sechs Wochen.

**Außerhalb der USA** gilt deshalb: Mit vier Jahren Historie bleiben vier der zehn Qualitätskriterien leer
(Wachstum über zehn Jahre und die Stabilität des EBIT), der Score reicht dort höchstens bis 6, und der Fair Value
stützt sich auf vier statt zehn Jahre. Steht der Abschluss in einer anderen Währung als der Kurs (Shell meldet in
Dollar und notiert in Pence), rechnet der Screener zum Wechselkurs um: Erträge zum Jahresdurchschnitt, Bilanzposten
zum Stichtag. Kurse in Pence, Cent oder Agorot bleiben, wie die Börse sie nennt; Beträge stehen in der Währung.
Die Schätzungen der Analysten stehen je nach Aktie in der Währung des Abschlusses oder in der des Kurses (bei AIA in
US-Dollar, der Kurs in Hongkong-Dollar; bei AngloGold in Rand wie der Kurs). Yahoo nennt die Währung dazu, der
Screener rechnet danach um. Lässt sich etwas nicht sicher umrechnen, bleibt das Feld leer.

### Qualitätsscore (0 bis 10)

Zehn Kriterien, je ein Punkt. Nicht berechenbare Kriterien zählen als nicht erfüllt. Das Dashboard zeigt,
wie viele Kriterien berechenbar waren.

| Nr. | Kriterium | Schwelle |
|---|---|---|
| 1 | Umsatzwachstum pro Jahr über bis zu 10 Jahre | über 5 % |
| 2 | Erwartetes Umsatzwachstum pro Jahr (Analysten, 2 Jahre) | über 5 % |
| 3 | EBIT-Wachstum pro Jahr über bis zu 10 Jahre | über 5 % |
| 4 | Erwartetes Gewinnwachstum pro Jahr (Analysten, 2 Jahre) | über 5 % |
| 5 | Nettoschulden im Verhältnis zum EBIT | unter 4 |
| 6 | Kein Jahr mit operativem Verlust | alle Jahre positiv |
| 7 | Größter EBIT-Rückgang vom Höchststand | unter 50 % |
| 8 | Eigenkapitalrendite | über 15 % |
| 9 | Rendite auf das eingesetzte Kapital (ROCE) | über 15 % |
| 10 | Renditeerwartung: Cashflow-Rendite plus erwartetes Wachstum | über 10 % |

Der Score ist an die zehn öffentlich beschriebenen Kriterien des AlleAktien-Qualitätsscores angelehnt, aber
selbst aus Rohdaten nachgerechnet. Er ist nicht der offizielle Wert und kann davon abweichen, vor allem bei
den Kriterien 2, 4 und 10: Gratis-Daten enthalten nur Schätzungen für zwei Jahre, und Kriterium 4 nutzt das
erwartete Gewinnwachstum je Aktie statt einer EBIT-Prognose.

### Rule of 40 und Magic Number 12

Zwei Faustregeln neben dem Score. Sie zählen nicht zu den zehn Punkten. Beide stehen in der Ansicht *Quality*
(grün, sobald erfüllt), im Filter und auf der Aktienseite unter „Quality“.

- **Rule of 40**: Umsatzwachstum des letzten Geschäftsjahres plus Free-Cashflow-Marge desselben Jahres, erfüllt ab 40.
  Kein Wert bei Banken, Versicherern und Vermögensverwaltern (Finanzwerte ohne ausgewiesene kurzfristige
  Verbindlichkeiten; Visa oder Mastercard haben einen), ohne Angabe zu den Investitionen und wenn das Vorjahr fehlt.
- **Magic Number 12** (Chowder-Regel): Dividendenrendite plus Dividendenwachstum pro Jahr über fünf Jahre, erfüllt ab 12.
  Kein Wert, wenn die Aktie heute oder vor fünf Jahren keine Dividende zahlte. Reichen die Abschlüsse keine fünf Jahre
  zurück (meist außerhalb der USA), kommt das Wachstum aus den Dividenden der Kursdaten: die letzten zwölf Monate gegen
  die zwölf Monate vor fünf Jahren. Die ursprüngliche Regel verlangt bei einer Rendite unter 3 % eine Summe von 15.
  Sonderdividenden und eine winzige Dividende vor fünf Jahren treiben den Wert künstlich nach oben (Cigna: 175).

### Erwartetes KGV, Jahr +1 bis +5

Kurs geteilt durch den erwarteten Gewinn je Aktie.

- **Jahr +1 und +2**: Durchschnitt der Analystenschätzungen für das laufende und das nächste Geschäftsjahr.
- **Jahr +3 bis +5**: hochgerechnet. Grundlage ist die langfristige Wachstumsschätzung der Analysten,
  ersatzweise das Wachstum von Jahr +1 auf +2, begrenzt auf −10 % bis +30 % pro Jahr.
  Im Dashboard stehen diese Werte blasser als die echten Schätzungen.

### PEG

KGV geteilt durch das jährliche Gewinnwachstum in Prozent. Unter 1 gilt als günstig, über 2 als teuer.

- **Forward-PEG** (Hauptwert in Tabelle, Filter und Aktienseite): erwartetes KGV für Jahr +1.
  **Trailing-PEG** (Aktienseite und CSV): KGV der letzten zwölf Monate.
- **Wachstum**: dieselbe Quelle wie bei der Hochrechnung (langfristige Analystenschätzung, ersatzweise Jahr +1 auf +2),
  aber ohne die Begrenzung auf −10 % bis +30 %. Mit gekapptem Wachstum sähen schnell wachsende Aktien zu teuer aus.
- **Kein Wert**, wenn das Wachstum null oder negativ ist oder das KGV fehlt. Der Grund steht in den Hinweisen zur Aktie.
- **Grenzen**: Meist zählt nur das Wachstum eines Jahres. Erholt sich ein Gewinn von einem Tief, wirkt die Aktie
  künstlich günstig; über 100 % Wachstum steht deshalb ein Hinweis dabei.

### Fair Value

Fünf Methoden, der Gesamtwert ist ihr Median. Im Filter kannst du auch eine einzelne Methode wählen.

| Methode | Rechnung |
|---|---|
| Gewinn | Mittleres KGV der letzten bis zu 10 Geschäftsjahre × Gewinn je Aktie der letzten zwölf Monate |
| EBIT | Mittleres EV/EBIT × EBIT des letzten Geschäftsjahres, abzüglich Nettoschulden, je Aktie |
| Operativer Cashflow | Mittleres Kurs-Cashflow-Verhältnis × operativer Cashflow des letzten Geschäftsjahres |
| Free Cashflow | Mittleres Verhältnis von Kurs zu Free Cashflow × Free Cashflow des letzten Geschäftsjahres |
| DCF | Free Cashflow (Marge aus 3 Jahren auf den jüngsten Umsatz), 2 Jahre Wachstum nach der Umsatzschätzung der Analysten, danach höchstens 15 % und bis zum zehnten Jahr auf 2,5 % fallend, dann ewige Rente; Abzinsung je Firma mit 8 bis 14 % (siehe unten) |

„Mittleres“ heißt Median der Jahreswerte, jeweils zum Kurs am Ende des Geschäftsjahres. Es braucht
mindestens drei Jahre mit positivem Wert. Extreme Multiplikatoren werden begrenzt (KGV zum Beispiel auf 5 bis 40).
Bei Finanzwerten zählt nur die Gewinn-Methode, bei Immobilienwerten nur der operative Cashflow.

Den Gewinn je Aktie der letzten zwölf Monate nennt Yahoo, bei einzelnen Aktien aber grob falsch. Liegt er mehr als
das Fünffache neben dem Nettogewinn je Aktie und neben dem letzten Abschluss, rechnet der Screener mit dem
Nettogewinn der letzten zwölf Monate je Aktie und vermerkt das bei der Aktie. Das gilt auch für das aktuelle KGV.

Je Aktie zählt die Aktienzahl von Yahoo zum Kurs desselben Abrufs. Yahoos Börsenwert ist bis zu drei Wochen alt; geteilt durch
den heutigen Kurs liefe der Fair Value sonst dem Kurs hinterher.

**Startwert und Wachstum im DCF.** Beides ist am Rückblick geprüft: Was hätte die Rechnung für die folgenden fünf Jahre
vorausgesagt, und was kam wirklich (4.238 Fälle, 924 US-Firmen)?

- **Startwert**: Free-Cashflow-Marge der letzten drei Geschäftsjahre zusammen, angewendet auf den jüngsten Umsatz. Der frühere
  Schnitt der Beträge hinkte jeder wachsenden Firma hinterher. Ist eine Firma gerade aus den roten Zahlen gewachsen (Umsatz
  über 10 % pro Jahr, wie Reddit), zählt nur das jüngste Jahr.
- **Wachstum**: Jahr 1 und 2 folgen der Umsatzschätzung der Analysten (begrenzt auf −20 bis +60 %). Ab Jahr 3 sind es höchstens
  15 % (`growth_cap`), und die Rate fällt gleichmäßig auf 2,5 % im zehnten Jahr. Ohne Umsatzschätzung zählt das erwartete
  Gewinnwachstum, begrenzt auf 0 bis 15 %. Vom ersten Jahr zählt nur der Teil, der seit dem Abschluss noch nicht vergangen ist.
- **Bremse**: Startet das dritte Jahr mit vollen 15 %, zählt höchstens das Doppelte des Nettogewinns als Cashflow. Was darüber
  liegt, sind bei schnell wachsenden Firmen meist Kundengelder (MercadoLibre) oder Gehälter in eigenen Aktien.
- **Ergebnis**: Bei Firmen mit 20 bis 35 % Umsatzwachstum sagte die frühere Rechnung im Mittel 75 % des späteren Cashflows voraus,
  bei noch schnelleren 55 %; bei gerade erst profitablen Wachstumsfirmen 22 %. Jetzt sind es über alle Firmen über 20 %
  Wachstum rund 91 %. Der Rückblick schönt das Bild: Er kennt nur Firmen, die es heute noch gibt, und setzt statt der
  damaligen Schätzungen ein, was in den ersten zwei Jahren wirklich kam.

**Zinssatz und Schulden im DCF.** Das DCF bewertet das Geld, das nach Zinsen für die Aktionäre bleibt.

- **Zinssatz** = 4 % risikoloser Zins + Beta × 5 % Risikoprämie. Bei Beta 1 sind das 9 %. Die 4 % sind der
  Fünfjahresschnitt zehnjähriger US-Staatsanleihen (Stand Dezember 2026), die 5 % eine Annahme. Beides steht in
  `config.yaml`; von selbst passt sich der Zins nicht an.
- **Beta** kommt aus der Branche und den Schulden der Firma (`screener/beta.py`). Der Lauf misst jede Aktie über fünf Jahre
  Wochenkurse gegen alle Aktien derselben Währung (gewichtet nach Börsenwert, jede mit höchstens 10 %), rechnet die
  Schulden heraus und nimmt den Median der Branche. Er wird zu einem Drittel an 1 angenähert, dann kommen die
  Nettoschulden der Firma wieder hinein. Das Ergebnis ist auf 0,8 bis 2 begrenzt. Ohne Branchenwert gilt 1.
- **Warum nicht das eigene Beta der Aktie?** Darin sind Schulden nicht zu sehen: Innerhalb einer Branche hing es im
  Dezember 2026 nicht von der Verschuldung ab. Yahoos Beta misst zudem offenbar gegen den US-Markt und liegt außerhalb
  der USA meist weit unter 1.
- **Schulden** wirken über den höheren Zinssatz und über die gezahlten Zinsen (weniger Cashflow). Die Nettoschulden
  gehen nicht zusätzlich ab, sonst zählten sie doppelt. Viele Firmen außerhalb der USA buchen ihre Zinsen unter
  Finanzierung; dort zieht der Lauf sie vom Free Cashflow ab.
- **Grenzen**: Hohe Tilgungen, Leasingraten nach IFRS, ein großes Barvermögen und Gehälter in eigenen Aktien zeigen sich im Wert
  nicht. In Ländern
  mit hoher Inflation (Türkei, Brasilien) sind 4 % risikoloser Zins zu wenig, der DCF-Wert ist dort eher zu hoch.

**Kein Fair Value bei einem KGV unter 1.** Dann übersteigt der Gewinn eines Jahres den ganzen Börsenwert, meist nach
einem Kurssturz oder durch einen Sondergewinn. Gewinne und Multiplikatoren aus der Zeit davor ergäben ein Vielfaches
des Kurses, deshalb bleiben alle fünf Methoden leer.

*Distance to fair value* im Dashboard: +30 % heißt, der Fair Value liegt 30 % über dem Kurs.

## Kandidaten und tägliche E-Mail

Der Bereich **Candidates** sammelt *New today* (alles, was am letzten Handelstag in einer deiner Suchen dazukam), die eigenen
Suchen und die Vorlagen. Wer ihn zum ersten Mal öffnet, sieht nur Vorlagen, keine fertige Suche.

### Eigene Suchen

Jeder Nutzer legt selbst fest, wonach gesucht wird. *New search* öffnet dieselbe Übersicht wie der Filter der Aktienliste;
unten steht mit jeder Änderung, wie viele Aktien heute passen. Einsetzen lässt sich alles in beliebiger Mischung:

- **Regeln aus dem Backtest**, jede mit ihrem Urteil, dazu der Zeitraum (letzter Handelstag bis letzte 30 Handelstage) und ob
  eine Regel genügt oder alle zugleich ausgelöst haben müssen
- **technische Signale**, auf Wunsch nur neue
- **46 Kennzahlen** von bis, vom Qualitätsscore bis zum Börsenwert
- ein **Profil im Spinnennetz**, als Mindestrang je Achse oder als Ähnlichkeit
- **Wachstum laut Prognose**, Liste, Region, Land und Sektor

Fünf **Vorlagen** (*Undervalued quality*, *Solid dividend*, *Growth at a fair price*, *Sold off*, *Strong all round*) sind mit
einem Tippen übernommen und danach frei änderbar. Hat eine Suche Regeln, stehen Aktien mit einem Auslöser vom letzten
Handelstag unter *New*, die übrigen unter *Still active*.

**Vorlagen als Datei**: *Save as template file* im Menü einer Suche (drei Punkte) legt sie als kleine JSON-Datei ab, *Load
template file* unter den Suchen lädt eine oder mehrere solche Dateien. Aus jeder Vorlage wird eine eigene Suche. Gibt es eine mit
denselben Bedingungen schon, kommt sie nicht doppelt. So lässt sich eine Suche weitergeben, ohne dass sie bei allen erscheint.

Eigene Suchen sieht nur, wer sie angelegt hat; angemeldet sind sie auf jedem Gerät da. Höchstens 50 lassen sich speichern.
Gerechnet wird im Browser, aus den Ergebnissen des täglichen Laufs. Die Auslöser der Regeln für alle Aktien stehen dafür in
`docs/data/hits.json`, auch für Aktien, die an der Qualitätsschwelle der geprüften Regeln scheitern. Die E-Mail enthält nur
die geprüften Regeln, nicht die eigenen Suchen.

### Geprüfte Regeln

Nach jedem vollen Lauf prüft der Screener, welche Aktien eine Regel erfüllen, die im Backtest standgehalten hat.
Das Ergebnis geht auf Wunsch per E-Mail raus. Auf der Seite steht es nur bei Nutzern, die diese Regeln als Vorlagendatei geladen
haben. Solange ihre Suche genau den Bedingungen in `config.yaml` entspricht, zeigt sie die ausführliche Seite mit den Ergebnissen
des Backtests und den Aktien kurz vor dem Auslöser; geändert ist sie eine Suche wie jede andere. Wer in `config.yaml` die Regeln
oder Grenzen ändert, braucht deshalb auch eine neue Vorlage.

Verborgen ist das nur in der Oberfläche: Das Repository und `docs/data/candidates.json` sind öffentlich.

- **New**: Der Auslöser ist seit dem letzten Lauf dazugekommen.
- **Still active**: Der Auslöser liegt höchstens 10 Handelstage zurück. Im Backtest hat ein um 5 oder 10 Tage
  späterer Kauf das Ergebnis nicht verschlechtert. Du musst also nicht am selben Abend handeln.
- **Close to triggering**: Der Aktie fehlen höchstens 5 Prozentpunkte bis zur Schwelle.
- **Market**: wie weit die Durchschnittsaktie im S&P 500 unter ihrem 1-Jahres-Hoch steht. Ab 20 % gilt das als
  Panik. Gemessen wird am S&P 500, weil die Schwelle aus dem Backtest dort stammt; über die weltweite Liste läge der
  Wert dauerhaft tiefer.
- Bei jedem Kandidaten steht, wie lange die Regel im Test gehalten hat und wie belastbar der Beleg ist.
- **Qualitätsschwelle**: Gelistet werden nur Aktien mit mindestens 6 Punkten im Qualitätsscore
  (`candidates.min_quality` in `config.yaml`, 0 schaltet sie ab). Wie viele Aktien eine Regel erfüllen und an der
  Schwelle scheitern, steht dabei. Außerhalb der USA liegen nur vier Jahre Bilanzdaten vor, dort sind höchstens
  6 Punkte erreichbar: Eine Aktie von dort braucht also alle sechs. Der Backtest hat die Regeln ohne die Schwelle
  geprüft.
- **Mindest-Börsenwert**: Gelistet werden nur Aktien ab 500 Mio. US-Dollar Börsenwert (`candidates.min_mcap_musd` in
  `config.yaml`, in Millionen, 0 schaltet die Grenze ab). Andere Währungen rechnet der Lauf zum aktuellen Wechselkurs um.
  Ein unbekannter Börsenwert gilt als zu klein. Die Grenze gilt auch für „Close to triggering“ und die E-Mail.
- **Prognose, jedes Jahr ein Plus**: Umsatz und Gewinn je Aktie müssen beide in jedem der nächsten drei Geschäftsjahre über dem
  Jahr davor liegen, beginnend mit dem laufenden (`candidates.forecast_growth` in `config.yaml`, `false` schaltet die
  Bedingung ab). Yahoo liefert Analystenschätzungen nur für zwei Jahre. Das dritte schreibt der Screener mit dem Wachstum
  vom ersten auf das zweite fort (beim Gewinn mit der langfristigen Analystenschätzung, falls Yahoo eine nennt, was kaum
  noch vorkommt). Es bestätigt also meist nur die ersten beiden. Fehlt ein Wert, bleibt die Aktie draußen. Das trifft auch
  Firmen, die im laufenden oder nächsten Jahr Verlust erwarten, weil sich daraus kein drittes Jahr fortschreiben lässt.
  Die Bedingung gilt auch für „Close to triggering“ und die E-Mail. Der Backtest hat die Regeln ohne sie geprüft.
- **Prognose, mindestens 10 % pro Jahr**: Der erwartete Umsatz und der erwartete Gewinn je Aktie müssen in jedem der nächsten
  beiden Geschäftsjahre um mindestens 10 % wachsen (`candidates.min_growth` in `config.yaml`, 0 schaltet die Bedingung ab).
  Gezählt wird das schwächste der vier Wachstumsjahre, nicht der Durchschnitt: 25 % und danach 4 % genügen nicht. Fehlt
  eine Schätzung oder war der Gewinn im Ausgangsjahr null oder negativ, bleibt die Aktie draußen. Für eigene Suchen steht derselbe
  Wert als Kennzahl *Expected growth, weakest year* bereit. Frühere Schätzungen gibt es nicht kostenlos, deshalb ist auch
  diese Bedingung nicht im Backtest geprüft.
- **Mehrfach-Treffer**: Treffen mehrere Gründe zugleich zu, stehen sie alle bei der Aktie. Gezählt wird
  jede Regel, die im Fenster ausgelöst hat; bei der Regel über mehrere Durchschnitte jeder Durchschnitt, unter dessen
  Schwelle der Kurs heute liegt. Dazu kommt jede weitere Regel, deren Bedingung heute erfüllt ist, obwohl ihr Auslöser
  länger zurückliegt (in der E-Mail „Also still met“): etwa eine neue RSI-Divergenz bei einer Aktie, die seit Wochen 30 % unter
  ihrem 200-Wochen-Schnitt steht. Mehrfach-Treffer stehen in ihrer Gruppe oben.

Welche Regeln Kandidaten liefern, entscheidet der Backtest-Bericht (`docs/data/backtest.json`): alle mit dem Urteil
„Supported“ oder „Indication“, deren Vorteil auch nach Abzug des Marktrisikos mindestens 2 Prozentpunkte je Kauf beträgt.
Wochen-Regeln lösen am letzten Handelstag einer Woche aus, weil sie mit Wochenschlusskursen rechnen. Eine Woche gilt
ab dem Lauf am Freitagabend als abgeschlossen, auch für Börsen, die freitags nicht handeln.
Gesucht wird in allen Aktien der Liste. Geprüft wurden die Regeln nur am S&P 500 (siehe Grenzen).

**Zusätzlich aufgenommene Regeln**: In `config.yaml` unter `candidates.extra` stehen Regeln, die für alle Nutzer zusätzlich
Kandidaten liefern, unabhängig vom Urteil des Backtests. Eingestellt ist `lt_div_w`, die bullische RSI-Divergenz auf Wochenbasis:
Der Kurs fällt auf ein tieferes Tief als beim vorigen Tief, der Wochen-RSI bleibt darüber. Das Signal steht drei
Wochen nach dem zweiten Tief fest, weil ein Tief erst dann als Tief gilt. Das Dashboard kennzeichnet solche Regeln als
„Added in addition“, die Mail als „Your own rule“; beide nennen das Urteil des Backtests dazu. Jede Regel aus dem Bericht lässt sich so
dazunehmen, die Kürzel stehen in `screener/strategies.py`. Eine leere Liste (`extra: []`) schaltet das ab.

Zwei weitere dieser Regeln gehören zum 200-Wochen-Schnitt. „Nahe“ heißt: Der Kurs liegt höchstens 5 % darüber, darunter
beliebig weit (`signals.near_sma_pct` in `config.yaml`). Der Abstand zum Wochen-Schnitt ändert sich nur zum Wochenschluss.
- `lt_200w_value`: nahe am oder unter dem 200-Wochen-Schnitt **und** mindestens 30 % unter dem Fair Value (der Kurs liegt
  höchstens bei 70 % davon, mindestens zwei Methoden). Gehalten bis zum Fair Value, spätestens 24 Monate.
- `lt_200w_sweep`: nahe am oder unter dem 200-Wochen-Schnitt **und** ein Liquidity Sweep nach unten, der höchstens 5
  Handelstage (Wochenkerze: 2 Wochen) zurückliegt, wie bei den Signalen im Screener: Der Kurs sticht unter ein früheres
  Swing-Tief und schließt wieder darüber. Gehalten 12 Monate.

Beide liefern erst Kandidaten, wenn der Workflow *Backtest* sie gerechnet hat: Der Bericht enthält Urteil und Zahlen, die
Mail und Dashboard zeigen. Bis dahin steht im Log des Laufs eine Warnung.

### E-Mail einrichten (Gmail)

1. Im Google-Konto die **Bestätigung in zwei Schritten** einschalten (Sicherheit → So melden Sie sich bei Google an).
   Ohne sie gibt es keine App-Passwörter.
2. Unter <https://myaccount.google.com/apppasswords> ein **App-Passwort** anlegen, Name zum Beispiel „Screener“.
   Google zeigt 16 Zeichen, nur dieses eine Mal. Kopieren.
3. Im Repository: *Settings* → *Secrets and variables* → *Actions* → *New repository secret*. Zwei Secrets anlegen:
   - `SMTP_USER`: deine Gmail-Adresse
   - `SMTP_PASSWORD`: das App-Passwort (mit oder ohne Leerzeichen)
4. Testen: *Actions* → *Screener* → *Run workflow* ohne Eingaben. Nach wenigen Minuten kommt die Mail.
   In der Zusammenfassung des Laufs steht unter „Candidates“, ob sie gesendet wurde.

Das App-Passwort gilt nur für den Mailversand und lässt sich auf derselben Google-Seite jederzeit löschen.
Es steht als Secret in keinem Protokoll. Ändert sich dein Google-Passwort, widerruft Google alle App-Passwörter:
dann ein neues anlegen und das Secret ersetzen.

Weitere Secrets, alle freiwillig:

| Secret | Zweck | Standard |
|---|---|---|
| `MAIL_TO` | Empfänger, mehrere durch Komma getrennt | die Adresse aus `SMTP_USER` |
| `SMTP_HOST` | Mailserver eines anderen Anbieters | `smtp.gmail.com` |
| `SMTP_PORT` | 465 (verschlüsselt) oder 587 (STARTTLS) | 465 |

In `config.yaml` unter `notify` steht, wann eine Mail kommt: `send: always` (nach jedem vollen Lauf, Standard),
`new` (nur bei neuen Kandidaten) oder `never`. Testläufe mit einzelnen Aktien lösen nie eine Mail aus.

## Backtest

Der Backtest zeigt, was die Regeln in der Vergangenheit gebracht hätten: 31 Regeln aus den Signalen
dieses Screeners und aus dem Elliott- und Fibonacci-Teil des TradingView-Indikators, gerechnet auf den Aktien des
heutigen S&P 500 mit Kursen seit 2005 und Bilanzen seit 2013. Seine Seite im Dashboard ist zurzeit ausgeblendet (siehe oben),
der Bericht steht in `docs/data/backtest.json`.

So wird gerechnet:

- Ein Signal gilt zum Schlusskurs seines Tages, gekauft wird zur Eröffnung des nächsten Handelstags.
- Bilanzdaten zählen erst ab dem Tag nach ihrer ersten Meldung bei der SEC, in der damals gemeldeten Fassung.
- Renditen enthalten Dividenden. Je Kauf und Verkauf fallen 0,15 % Kosten an.
- Eine Aktie zählt erst ab dem Tag ihrer Aufnahme in den Index.
- Depot mit höchstens 20 gleich großen Positionen.
- Maßstab ist die **Durchschnittsaktie**: der Durchschnitt aller damaligen Indexmitglieder über dieselben Tage.
  „Punkte je Kauf“ ist die Rendite eines Kaufs minus die Rendite der Durchschnittsaktie.
- **Nach Abzug des Marktrisikos**: Tief gefallene Aktien schwingen stärker als der Markt. Steigt der Markt nach dem
  Kauf, liegen sie schon deshalb vorn. Diese Zahl zeigt, was übrig bleibt, wenn man das herausrechnet.
- Der t-Wert misst den Abstand vom Zufall. Käufe aus demselben Zeitraum zählen dabei als eine Erfahrung.
- Eine Kontrolle mit Zufallskäufen läuft mit. Sie muss beim Durchschnitt landen, sonst rechnet der Test falsch.

Die Urteile:

| Urteil | Bedingung |
|---|---|
| Gestützt (*Supported*) | Vorteil je Kauf positiv, t-Wert ab 2, in jedem Zeitabschnitt positiv, und nach Abzug des Marktrisikos weiter auffällig |
| Hinweis (*Indication*) | Vorteil positiv, t-Wert ab 1,5, in jedem Zeitabschnitt positiv; nach Abzug des Marktrisikos positiv, aber nicht gesichert |
| Nur Marktrisiko (*Market risk only*) | Vorteil vorhanden, verschwindet aber nach Abzug des Marktrisikos |
| Kein Vorteil (*No edge*) | vom Durchschnitt nicht zu unterscheiden |
| Schlechter (*Worse*) | messbar schlechter als die Durchschnittsaktie |

### Elliott-Wellen und Fibonacci

Der Indikator zeichnet auf dem Wochenchart zwei Zählungen (groß: Wendepunkte mit 13 Wochen Abstand, klein: 5 Wochen)
und die Fibonacci-Level des letzten großen Schenkels. `screener/elliott.py` rechnet dasselbe nach und spielt es Woche
für Woche durch: Jeder Stand nutzt nur die Kurse bis zu seinem Wochenschluss, also bestätigte Wendepunkte plus das
vorläufige Ende, so wie es der Indikator an dem Tag gezeigt hätte. Daraus entstehen zwölf Regeln:

| Kürzel | Kauf, sobald … | Verkauf |
|---|---|---|
| `ew_w3` | die Zählung eine Welle 3 im Aufwärtsimpuls zeigt (Kurs über dem Hoch von Welle 1) | nach 6 Monaten |
| `ew_w4` | Welle 4 mindestens 38,2 % von Welle 3 zurückgegeben hat und über dem Hoch von Welle 1 bleibt | nach 6 Monaten |
| `ew_w4_sys` | wie `ew_w4` | am Hoch von Welle 3 (Ziel) oder unter dem Hoch von Welle 1 (Stopp) |
| `ew_abc` | nach einem Aufwärtsimpuls die Welle C so lang ist wie Welle A | nach 6 Monaten |
| `ew_dn5` | im Abwärtsimpuls die Welle 5 so lang ist wie Welle 1 | nach 6 Monaten |
| `fib_50`, `fib_618` | der letzte große Aufwärtsschenkel zu 50 % bzw. 61,8 % zurückgelaufen ist | nach 6 Monaten |

Die fünf `ew_`-Regeln gibt es zusätzlich mit der kleinen Zählung (Endung `_s`, etwa `ew_w4_s`) und halber Haltedauer.
Das Urteil steht auf der Seite *Backtest* und in `docs/data/backtest.json`. Eine Regel, die durchfällt, liefert keine Kandidaten. Wer sie trotzdem sehen
will, trägt ihr Kürzel in `config.yaml` unter `candidates.extra` ein. Die Zählung ist mechanisch und folgt den
Standardwerten des Indikators (`elliott` in `screener/config.py`); eine Zählung von Hand kann anders ausfallen.

**Neu rechnen**: *Actions* → *Backtest* → *Run workflow*. Der Lauf lädt die Kurshistorie neu, rechnet alle Regeln und
speichert den Bericht. Er dauert 20 bis 30 Minuten. Sinnvoll etwa einmal im Jahr oder nach Änderungen an den Signalen
in `config.yaml`. Der tägliche Lauf übernimmt danach die Regeln mit bestandenem Urteil von selbst.
Die Regeln selbst stehen in `screener/strategies.py`.

**Kombinationsstudie** (`screener/combos.py`, Seite *Kombinationen*, zurzeit ausgeblendet): Der Backtest prüft feste Regeln. Die Studie prüft zusätzlich
jedes Signal einzeln, jedes Paar und jeden Dreier aus 24 Bausteinen: RSI-Divergenz, Abstand zu SMA 50, 100 und 200 (Tag und Woche),
Volume Hole, Fair Value, Qualitätsscore, Liquidity Sweep (auch im Auf- oder Abwärtstrend und im blauen oder roten Band) und die roten
Balken unter der Hälfte. Zu jeder Zeile steht der Vorsprung zur Durchschnittsaktie nach 1 Woche bis 24 Monaten. Drei Schutzmaßnahmen
gegen Zufallstreffer bei rund 1.300 Zeilen: die Verschiebeprobe (dieselben Auslöser mit Renditen von einem anderen Zeitpunkt), die Trennung
in eine frühe und eine späte Hälfte und der Mehrwert je Baustein (mit ihm besser als ohne ihn).

Der Workflow *Backtest* rechnet die Studie nach dem Backtest mit denselben Reihen (eine Minute mehr) und speichert die Kurzfassung
`docs/data/combos.json` (rund 140 KB: alle Einzelsignale, je Haltedauer die besten Kombinationen und jede mit Mehrwert). Der volle Bericht mit allen
Zeilen ist mehrere Megabyte groß und bleibt im Lauf: Die Zusammenfassung des Laufs nennt die besten Zeilen, alle gibt der lokale Befehl unten aus. Scheitert die Studie, wird der Backtest trotzdem gespeichert. Die Seite
stellt Sechs- und Zwölfmonats-Haltedauer voran, kurze Zeiträume stehen als Zusatz. Seine Aussagen zählt er aus der Datei, er behauptet nichts Festes.

## Einstellungen ändern

Alle Schwellen stehen in `config.yaml` (direkt auf GitHub bearbeitbar: Datei öffnen → Stift-Symbol).
Die Änderung wirkt beim nächsten Lauf. Beispiele: RSI-Schwelle, die 50 % bei den Durchschnitten,
die Volumen-Faktoren, die Hole-Erkennung (`time`, `climax`, `squeeze`), Zins, Risikoprämie und Wachstumsgrenzen im DCF,
die Regeln für die Kandidaten und der Zeitpunkt der E-Mail.
Die vollständige Liste mit Standardwerten steht in `screener/config.py`.

## Testlauf

Unter *Actions* → *Screener* → *Run workflow* kannst du einzelne Aktien (`AAPL,MSFT`) oder eine Anzahl angeben.
Ein solcher Testlauf ändert das Dashboard nicht. Er zeigt in der Zusammenfassung des Laufs eine Tabelle mit
Kurs, Signalen, Qualität, Fair Value und KGV je Aktie. Gut, um Werte gegenzuprüfen.

## Lokal ausführen

```bash
pip install -r requirements.txt
python -m screener.run --demo            # erfundene Beispieldaten, ohne Internet (erzeugt auch die Aktienseiten)
python -m screener.run --tickers AAPL,MSFT --out /tmp/test
python -m screener.run                   # alle Aktien, schreibt nach docs/data
python -m http.server --directory docs   # Dashboard unter http://localhost:8000
```

Tests:

```bash
pip install -r requirements-dev.txt
python -m pytest tests -q
node --test tests/*.test.js
```

Backtest lokal (braucht die exportierte Kurshistorie, etwa 40 MB):

```bash
python -m screener.export_prices --out export --start 2005-01-01 --sec-years 20
python -m screener.backtest --data export --features export/features.npz --cross-check
python -m screener.combos --data export --features export/features.npz --out /tmp/combos.json     # Kombinationsstudie, etwa eine Minute; mit --web die Kurzfassung für das Dashboard
```

Entwickelt und getestet mit Python 3.13, pandas 3.0, numpy 2.5 und yfinance 1.8.

## Grenzen

- **Schätzungen nur für zwei Jahre.** Kostenlose Quellen liefern keine Analystenschätzungen für Jahr +3 bis +5.
  Diese Werte sind Hochrechnungen und entsprechend unsicher.
- **Yahoo Finance ist eine inoffizielle Quelle.** Die Abrufe laufen über die Bibliothek `yfinance`. Yahoo kann
  sie bremsen, sperren oder das Format ändern. Dann fehlen Schätzungen oder ein Lauf scheitert.
  Yahoo sieht seine Daten für die persönliche Nutzung vor.
- **Bilanzdaten sind maschinell ausgelesen.** Unternehmen melden unter verschiedenen Bezeichnungen. Einzelne
  Posten können fehlen oder falsch zugeordnet sein. Das Detail zeigt, welche Kriterien und Methoden berechenbar waren.
  Banken, Versicherer und Immobilienwerte passen schlecht in EBIT- und Cashflow-Kennzahlen.
- **Fair Value ist eine Rechengröße.** Die Multiplikator-Methoden nehmen an, dass die Aktie zu ihrer eigenen
  durchschnittlichen Bewertung zurückkehrt. Bei schrumpfenden oder zyklischen Firmen führt das in die Irre.
- **Wochensignale sind bis Freitag vorläufig.** Unter der Woche rechnet der Screener mit der laufenden Wochenkerze.
  Ein Wochensignal kann bis zum Wochenschluss wieder verschwinden.
- **Kurse** sind um Splits bereinigt, nicht um Dividenden. Die Kurshistorie reicht 10 Jahre zurück.
  Aktien mit weniger als 120 Handelstagen fehlen, ebenso Aktien ohne Kurs in den letzten zehn Tagen.
- **Die Aktienliste** besteht aus zwei Quellen. Die S&P-500-Liste stammt aus einem frei gepflegten Datensatz und kann
  nach Indexänderungen ein paar Tage nachhinken. Die ETF-Bestände veröffentlicht Vanguard monatlich mit einigen Wochen
  Verzug. Rund 99,8 % des Fondsgewichts lassen sich einem Yahoo-Kürzel zuordnen. Es fehlen vor allem die Börsen in
  Manila und Abu Dhabi, für die Yahoo keine Kurse liefert, und eingestellte Titel. Was fehlt, steht in
  `data/universe/unmapped.csv`.
- **Der Backtest gilt für den S&P 500.** Die Kandidaten werden in allen Aktien gesucht, geprüft wurden die Regeln
  aber nur an US-Aktien. Ob sie an anderen Börsen genauso wirken, ist nicht untersucht. Regeln mit
  Qualitätskriterien greifen nur bei Firmen mit zehn Jahren Bilanzhistorie, also bei Firmen mit SEC-Meldungen.
- **Handelskalender.** Börsen haben verschiedene Feiertage, im Nahen Osten läuft die Handelswoche von Sonntag bis
  Donnerstag. Jede Aktie wird auf ihren eigenen Handelstagen gerechnet. Der Lauf nach US-Schluss sieht für Asien
  und Europa den Schlusskurs desselben Kalendertags. Es zählen nur abgeschlossene Handelstage: Läuft der Handel an
  einer Börse noch (Asien bis 11:30 UTC, Europa bis 17:15 UTC, Amerika bis 21:30 UTC), endet die Rechnung für ihre
  Aktien am Vortag. Ein von Hand gestarteter Lauf am Vormittag zeigt deshalb für Europa und Amerika den Stand von
  gestern.
- **Öffentlich.** Repository und Dashboard sind für jeden sichtbar, der die Adresse kennt. Suchmaschinen werden
  gebeten, die Seite nicht aufzunehmen.
- **Das Repository wächst** mit jedem Lauf um die geänderten Daten. Damit das bei tausenden Aktien klein bleibt,
  liegt der Zwischenspeicher als eine Datei je Aktie vor (sie ändert sich nur, wenn sich ihr Inhalt ändert), und die
  große Ergebnisdatei (`latest.json`, `latest.csv`) sowie die Zeitreihen der Aktienseiten (`docs/data/detail`)
  und die Auslöser der Regeln (`hits.json`) werden nur veröffentlicht, nicht gespeichert. Im Repository steht der Stand des letzten Laufs in Kurzform:
  `docs/data/status.json`.
- **Dividenden** sind die von Yahoo gemeldeten Zahlungen je Geschäftsjahr. Sonderdividenden stecken darin und
  können Wachstum und Serie der Erhöhungen verzerren. Die Dividendenhistorie reicht so weit wie die Kurshistorie.
- **Ränge im Vergleich** beziehen sich auf alle Aktien des jeweiligen Laufs.
  Ein hoher Rang heißt „besser als die meisten in der Liste“, nicht „gut“.
- **Der Backtest kennt nur heutige Indexmitglieder.** Firmen, die ausgeschieden oder untergegangen sind, fehlen.
  Das schönt vor allem Regeln, die abgestürzte Aktien kaufen. Der Bericht nennt je Regel, wie viele unsichtbare
  Totalverluste den Vorteil aufbrauchen würden.
- **Der Backtest hat viele Varianten gesehen**, rund 150, die Kombinationsstudie weitere über tausend. Einzelne gute Ergebnisse entstehen dann auch durch Zufall.
  Kein Ergebnis dort ist ein Beweis, und keines sagt, was künftig geschieht.
- **Kandidaten sind keine Empfehlungen.** Die Regeln kaufen Aktien, die tief gefallen sind und stärker schwanken
  als der Markt. Im Test endete etwa jeder vierte bis dritte Kauf im Minus.

## Wenn etwas nicht läuft

| Anzeichen | Ursache und Abhilfe |
|---|---|
| Der Teil *Dashboard veröffentlichen* scheitert | GitHub Pages steht nicht auf *GitHub Actions* (Schritt 5). Einstellen und den Lauf wiederholen. |
| „Zu wenige Kursdaten“ im Protokoll, Lauf rot | Yahoo hat die Abrufe gebremst. Das alte Ergebnis bleibt stehen. Später über *Run workflow* neu starten. |
| Banner „Fundamentals are available for … stocks so far“ | Normal in den ersten zwei Wochen: Yahoo-Daten kommen in Raten von bis zu 1.000 Aktien je Lauf. Die fehlenden Aktien folgen von selbst. Schneller geht es mit einem Lauf über `.github/screener.request` und den Zeilen `refresh_max=4000` und `refresh_minutes=180`: Er hebt beide Grenzen für diesen einen Lauf. |
| Zusammenfassung nennt bei Yahoo „wiederholt“ oder viele Fehler | Yahoo hat zeitweise nicht geantwortet, meist direkt nach dem Laden der Kurse. Der Lauf wartet dann und versucht die betroffenen Aktien am Ende noch einmal. Was offen bleibt, ist beim nächsten Lauf zuerst dran. `docs/data/status.json` nennt unter `refresh.yahoo.gründe`, woran es lag. |
| Lauf rot beim Schritt *Ergebnis im Repository speichern* | Bis zum 02.12.2026 kollidierten zwei Läufe, die kurz hintereinander angefordert wurden: Beide änderten dieselben Datendateien. Seither rechnet ein wartender Lauf auf dem Stand des Laufs davor, und ändert sich der Zweig während eines Laufs, legt der Lauf seine Daten über den neuen Stand. Tritt es dennoch auf: den Lauf über *Run workflow* wiederholen. |
| Nur rund 500 Aktien im Dashboard | Die ETF-Aktienliste fehlt. Den Workflow *Aktienliste* einmal laufen lassen, danach den Screener. |
| Eine Aktie des ETF fehlt | Sie steht in `data/universe/unmapped.csv` mit dem Grund: kein Kürzel bei Yahoo gefunden oder keine Kurse. |
| Viele Aktien ohne Qualitätsscore, SEC-Fehler im Protokoll | Secret `SEC_USER_AGENT` prüfen (Schritt 4). |
| Banner „Prices are … days old“ | Der geplante Lauf ist ausgefallen. Unter *Actions* nachsehen. Dort lässt sich ein deaktivierter Workflow wieder einschalten. GitHub schaltet Zeitpläne in öffentlichen Repositories nach 60 Tagen ohne Aktivität ab. |
| Zusammenfassung meldet „Email: not set up“ | Die Secrets `SMTP_USER` und `SMTP_PASSWORD` fehlen (Abschnitt „E-Mail einrichten“). |
| „Email: the mail server rejected the sign-in“ | App-Passwort falsch oder widerrufen, oder die Bestätigung in zwei Schritten ist aus. Neues App-Passwort anlegen und das Secret ersetzen. |
| Die Suche mit den geprüften Regeln ist leer oder meldet einen fehlenden Bericht | `docs/data/backtest.json` fehlt. Den Workflow *Backtest* einmal laufen lassen. |
| Eine eigene Suche meldet „The rule triggers arrive with the next daily run“ | `docs/data/hits.json` ist noch nicht veröffentlicht. Nach dem nächsten vollen Lauf ist sie da. |
| Nach einer Änderung an der Oberfläche sieht die Seite aus wie vorher | Der tägliche Lauf veröffentlicht sie mit. Er hängt an jede Datei ein Kennzeichen (`?v=…`), damit der Browser die neue lädt. Bleibt sie alt, die Seite einmal neu laden. |
| Lauf scheitert bei *Pakete installieren* oder mit einer Fehlermeldung aus `yfinance` | Meist eine Änderung bei Yahoo. Oft hilft ein neuer Lauf einige Tage später, weil dann eine neue Version von `yfinance` installiert wird. |

## Dateien

| Pfad | Inhalt |
|---|---|
| `.github/workflows/screener.yml` | Zeitplan und Ablauf auf GitHub |
| `.github/workflows/backtest.yml` | Backtest neu rechnen (von Hand zu starten) |
| `.github/workflows/universe.yml` | Aktienliste aus den ETF-Beständen holen (samstags und von Hand) |
| `.github/screener.request`, `backtest.request`, `universe.request` | eine Änderung an der Datei startet den jeweiligen Lauf außer der Reihe |
| `config.yaml` | deine Einstellungen |
| `screener/run.py` | Hauptlauf: Daten holen, rechnen, Ergebnis schreiben |
| `screener/signals.py`, `indicators.py`, `vh.py` | technische Signale und VH-System |
| `screener/fundamentals.py`, `sec.py`, `estimates.py` | Qualitätsscore, KGV, Fair Value und ihre Datenquellen |
| `screener/yfund.py` | Jahresabschlüsse von Yahoo für Firmen ohne SEC-Meldungen, Währungen und Kurs-Einheiten |
| `screener/prices.py`, `universe.py` | Kurse und die Aktienliste (S&P 500 plus ETF-Bestände) |
| `screener/holdings.py`, `symbols.py` | ETF-Bestände von Vanguard laden und den Yahoo-Kürzeln zuordnen |
| `screener/store.py` | Zwischenspeicher mit einer Datei je Aktie |
| `screener/strategies.py`, `backtest.py`, `pit.py` | die geprüften Regeln, der Rechenkern des Backtests, Bilanzdaten zum damaligen Wissensstand |
| `screener/elliott.py` | Elliott-Wellen und Fibonacci-Level wie im TradingView-Indikator, Woche für Woche nachgespielt |
| `screener/export_prices.py` | Kurshistorie für den Backtest laden |
| `screener/candidates.py`, `notify.py` | Kandidaten des Tages und die E-Mail |
| `docs/index.html`, `docs/app.css` | das Gerüst des Dashboards und seine Gestaltung |
| `docs/app.js`, `docs/ui.js` | Bereiche, Adresse und gemeinsame Zeilen; Bausteine der Oberfläche (Bögen, Menüs, Meldungen, Symbole, Zurück-Geste) |
| `docs/logic.js` | Kennzahlen, Filter und Sortierung (ohne DOM, getestet) |
| `docs/stocks.js`, `docs/filterform.js`, `docs/lists.js` | Bereich Aktien, der Filter-Editor, Watchlists in der Oberfläche |
| `docs/finder.js`, `docs/searches.js` | Bereich Kandidaten; Vorlagen und Auswertung der eigenen Suchen (ohne DOM, getestet) |
| `docs/netpage.js`, `docs/net.js` | Bereich Spinnennetz; das Netz zum Ziehen und die Reihenfolge der Treffer |
| `docs/detail.js`, `docs/pages.js`, `docs/konto.js` | Fenster der Aktienseite, Trading Journal und Makro, Konto |
| `docs/icons/`, `docs/manifest.webmanifest` | App-Symbol und Angaben für den Home-Bildschirm |
| `docs/datenschutz.html` | Entwurf der Datenschutzerklärung, noch nicht verlinkt |
| `chart/`, `docs/chart/` | Online-Chart: Quellen (AGPL-3.0, siehe `chart/LICENSE`; Farben in `chart/theme.js`) und die daraus gebaute Seite |
| `docs/chartdata.js` | Zeichnungen, Pine-Skripte und Layout des Charts: Prüfen und Abgleichen (ohne DOM, getestet) |
| `chart/scripts.js` | eigene Pine-Skripte als feste Indikatoren (*My scripts*) |
| `screener/bars.py` | Tageskerzen, Dividenden und Splits je Aktie für den Online-Chart und die Performance (`docs/data/bars`, nur veröffentlicht) |
| `screener/funds.py` | ETFs, Zweitnotierungen und Wechselkurse (`docs/data/funds.json` und `fx/`, nur veröffentlicht) |
| `docs/account.js`, `docs/cloud.js` | Konto: Abgleich zwischen Browser und Konto (ohne DOM, getestet), Verbindung zu Firebase |
| `docs/firebase-config.js`, `firestore.rules` | Zugang zum Firebase-Projekt (leer = keine Anmeldung) und die Zugriffsregeln der Datenbank |
| `connector/`, `firebase.json` | Connector für Claude: Server (MCP) mit Anmeldung, Werkzeugen und eigener Seite, läuft bei Firebase; `connector/deploy.sh` stellt ihn bereit |
| `docs/savedfilters.js` | gespeicherte Suchen (ohne DOM, getestet) |
| `docs/portfolio.js`, `docs/portfoliopage.js` | Portfolio: Aufteilung, Korrelation, Streuungswert und Prüfung einer Aktie (ohne DOM, getestet), Anzeige und Bedienung |
| `docs/performance.js`, `docs/performancepage.js` | Performance: Rendite der Einzelaktien gegen Indizes (ohne DOM, getestet), Anzeige und Bedienung |
| `docs/example.js` | Beispielportfolio für Besucher ohne Anmeldung und ohne eigene Trades: ausgedachte Trades, nur zur Anzeige |
| `docs/trades.js`, `docs/diary.js` | Trading Journal: Prüfen, Auswerten und Abgleichen (ohne DOM, getestet), Anzeige und Formular |
| `docs/tickerlist.js` | Tickerlisten aus Text und CSV lesen und den Kürzeln des Screeners zuordnen (ohne DOM, getestet) |
| `docs/watchlists.js` | Watchlists: Listen, Speicher im Browser, Sichern und Laden (ohne DOM, getestet) |
| `docs/fonts/` | die Schrift Hanken Grotesk (SIL Open Font License, siehe `OFL.txt`). Sie liegt hier, damit die Seite nichts bei fremden Servern nachlädt (einzige Ausnahme ist Firebase bei der Anmeldung) |
| `docs/stock.js`, `docs/charts.js` | die Aktienseite und ihre Diagramme (eigener Code, keine Fremdbibliothek) |
| `screener/macro.py`, `docs/macro.js` | Marktlage: Quellen und Rechnung, Darstellung |
| `docs/info.js` | die Erklärungen hinter den Info-Symbolen: je Kennzahl die Rechenweise |
| `docs/strategies.js` | die Seiten „Geprüfte Regeln“ und „Backtest“ |
| `screener/combos.py`, `docs/combos.js` | Kombinationsstudie: Rechnung und Kurzfassung, Darstellung |
| `docs/data/backtest.json`, `combos.json`, `candidates.json` | Backtest-Bericht, Kurzfassung der Kombinationsstudie und Kandidaten des letzten Laufs |
| `docs/data/status.json`, `signals_history.csv` | Kurzfassung des letzten Laufs (Abdeckung je Land, Abrufe, Hinweise) und Signal-Protokoll |
| `data/state/macro/` | letzter Rohstand je Makro-Quelle |
| `docs/data/latest.json`, `latest.csv`, `detail/`, `macro.json`, `hits.json` | Ergebnis des letzten Laufs, Zeitreihen je Aktie, Makro-Kennzahlen und die Auslöser aller Regeln für die eigenen Suchen: bei jedem Lauf neu erzeugt und veröffentlicht, nicht im Repository |
| `data/universe/` | ETF-Bestände, die daraus gebaute Aktienliste und der Bericht zur Zuordnung; `extra.csv` ist die von Hand gepflegte Ergänzung (ETFs, Zweitnotierungen, weitere Aktien) |
| `data/cache/sec/`, `yahoo/`, `abschluss/` | zwischengespeicherte SEC-Bilanzen, Yahoo-Kennzahlen und Yahoo-Abschlüsse, eine Datei je Aktie |
| `data/state/signals.json` | aktive Signale je Aktie beim letzten Lauf (Vergleichsbasis für „neu“) |
| `tests/` | automatische Tests |
