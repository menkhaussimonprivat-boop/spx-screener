# S&P-500-Screener

Rechnet jeden Börsentag nach US-Schluss alle Aktien des S&P 500 durch und zeigt das Ergebnis als
filterbares Dashboard im Browser:

- **Technische Signale**: Volatility-Hole-System (wie im TradingView-Indikator), RSI-Divergenz,
  überverkaufter Wochen-RSI, Kurs weit unter den Durchschnitten, Kapitulations-Volumen
- **Fundamentaldaten**: Qualitätsscore (0 bis 10), erwartetes KGV für Jahr +1 bis +5,
  Fair Value nach fünf Methoden
- **Filter und Sortierung** nach Signalen, Unterbewertung, Qualität, KGV, RSI, Abstand zu den Durchschnitten
  und Sektor, dazu CSV-Export
- **Aktienseite** je Titel mit Kurschart, Bewertung im Zeitverlauf, Wachstum, Rentabilität, Bilanz,
  Ausschüttung und Kurszielen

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
6. **Ersten Lauf starten**: Reiter *Actions* → links *Screener* → *Run workflow* → *Run workflow*.
   Der erste Lauf holt alle Bilanzen und Schätzungen und dauert geschätzt 30 bis 40 Minuten.
   Spätere Läufe sind kürzer, meist 5 bis 15 Minuten.
7. **Dashboard öffnen**: `https://DEIN-BENUTZERNAME.github.io/spx-screener/` (am Ende steht der Name
   deines Repositorys). Die Adresse steht auch in der Zusammenfassung des Laufs und unter *Settings* → *Pages*.

Ab dann läuft alles von selbst: Montag bis Freitag um 22:37 UTC (23:37 Uhr Winterzeit, 00:37 Uhr
Sommerzeit in Wien). GitHub startet geplante Läufe manchmal etwas später. Scheitert ein Lauf, schickt
GitHub dir eine E-Mail.

## Benutzen

- **Ansichten** (Reiter oben): Signale, Bewertung, Qualität, VH-System, Technik. Jede Ansicht hat eigene
  Spalten und eine eigene Sortierung. Ein Klick auf eine Spaltenüberschrift sortiert um.
- **Signal-Streifen**: ein Feld je Signal. Hohe Felder stehen für Wochensignale, niedrige für Tagessignale.
  Violett: VH-System. Türkis: RSI. Bernstein: Durchschnitte. Rot: Volumen.
- **Filter** (links, am Handy über den Knopf *Filter*): Signale ankreuzen (eines davon oder alle),
  nur neue Signale, Mindestabstand zum Fair Value, höchstes erwartetes KGV für ein Jahr deiner Wahl,
  Mindest-Qualität, Wochen-RSI, Abstand zu den Durchschnitten, Sektor.
- **Aktienseite**: Klick auf eine Zeile öffnet die Seite zur Aktie. Was dort steht, beschreibt der
  Abschnitt „Die Aktienseite“.
- **Teilen und merken**: Die Filter stehen in der Adresse. Ein Lesezeichen merkt sich also eine Auswahl.
- **CSV**: *Auswahl als CSV speichern* exportiert die gefilterte Liste. Alle Daten liegen zusätzlich als
  `docs/data/latest.csv` im Repository.
- **Neu**: Signale, die beim vorigen Lauf noch nicht aktiv waren. Sie werden außerdem fortlaufend in
  `docs/data/signals_history.csv` protokolliert.

## Die Aktienseite

Oben eine Leiste mit Sprungmarken, darunter die Abschnitte. Über jedem Diagramm fährt ein Fadenkreuz mit
(Maus oder Finger) und zeigt die Werte. Unter jedem Diagramm klappt „Werte als Tabelle“ dieselben Zahlen auf.

| Abschnitt | Inhalt |
|---|---|
| Kurs | 10 Jahre Wochenschluss mit den Durchschnitten über 50 und 200 Wochen, Fair Value als gestrichelte Linie, aktuelle Hole-Zone, Signal-Marken am unteren Rand und Bandfarbe als Streifen. Darunter Wochen-RSI und Wochenvolumen (Kapitulation rot). Daneben 12 Monate Tagesschluss mit dem 100-Tage-Durchschnitt. |
| Vergleich | Sieben Balken: Rang der Aktie unter allen Aktien des Laufs, je Kennzahl von 0 bis 100. 100 ist der beste Wert, 50 der mittlere. Kennzahlen: Abstand zum Fair Value, Qualitätsscore, Umsatzwachstum über 10 Jahre, erwartetes Gewinnwachstum, ROCE (ohne ROCE: Eigenkapitalrendite), Nettoschulden/EBIT (wenig ist gut), Kurs über 1 Jahr. |
| Bewertung | Kurs gegen die Fair-Value-Methoden. „Kurs und Gewinn-Fair-Value“: Gewinn je Aktie jedes Geschäftsjahres mal mittleres KGV, gepunktet mit den geschätzten Gewinnen fortgeführt. Vier kleine Diagramme mit KGV, EV/EBIT, Kurs/operativer Cashflow und Kurs/Free Cashflow je Geschäftsjahr, heute und (beim KGV) für Jahr +1 bis +5. |
| Wachstum | Umsatz, EBIT, Gewinn, Free Cashflow und Gewinn je Aktie je Geschäftsjahr. Blassere Balken sind Schätzungen. |
| Rentabilität | Margen (EBIT, Gewinn, Free Cashflow) und Kapitalrenditen (Eigenkapitalrendite, ROCE) im Zeitverlauf. |
| Bilanz | Eigenkapital, Finanzschulden und liquide Mittel sowie Nettoschulden im Verhältnis zum EBIT. |
| Ausschüttung | Dividende je Aktie, Dividenden und Aktienrückkäufe im Vergleich zum Free Cashflow, Zahl der Aktien. |
| Analysten | Spanne der Kursziele mit Mittelwert, Empfehlung, Schätzungen für Umsatz und Gewinn je Aktie. |
| Qualität, VH-System | die zehn Kriterien mit ihren Werten, der Stand des VH-Systems auf Wochen- und Tagesbasis. |

Dividenden je Aktie und Kursziele kommen von Yahoo Finance, Dividendensumme und Rückkäufe aus den
SEC-Meldungen. Gewinn je Aktie und Aktienzahl stehen auf heutiger Aktienbasis, frühere Splits sind eingerechnet.
In den Bewertungs-Diagrammen sind einzelne sehr hohe Balken gekappt und mit einer Kerbe markiert, damit ein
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

**Quellen**: Jahresabschlüsse aus den Pflichtmeldungen bei der US-Börsenaufsicht (SEC EDGAR), bis zu elf
Geschäftsjahre. Kurse, Börsenwert und Analystenschätzungen von Yahoo Finance. Bilanzen und Schätzungen
werden etwa alle acht bis zehn Tage aufgefrischt, Kurse täglich.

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

### Erwartetes KGV, Jahr +1 bis +5

Kurs geteilt durch den erwarteten Gewinn je Aktie.

- **Jahr +1 und +2**: Durchschnitt der Analystenschätzungen für das laufende und das nächste Geschäftsjahr.
- **Jahr +3 bis +5**: hochgerechnet. Grundlage ist die langfristige Wachstumsschätzung der Analysten,
  ersatzweise das Wachstum von Jahr +1 auf +2, begrenzt auf −10 % bis +30 % pro Jahr.
  Im Dashboard stehen diese Werte blasser als die echten Schätzungen.

### Fair Value

Fünf Methoden, der Gesamtwert ist ihr Median. Im Filter kannst du auch eine einzelne Methode wählen.

| Methode | Rechnung |
|---|---|
| Gewinn | Mittleres KGV der letzten bis zu 10 Geschäftsjahre × Gewinn je Aktie der letzten zwölf Monate |
| EBIT | Mittleres EV/EBIT × EBIT des letzten Geschäftsjahres, abzüglich Nettoschulden, je Aktie |
| Operativer Cashflow | Mittleres Kurs-Cashflow-Verhältnis × operativer Cashflow des letzten Geschäftsjahres |
| Free Cashflow | Mittleres Verhältnis von Kurs zu Free Cashflow × Free Cashflow des letzten Geschäftsjahres |
| DCF | Free Cashflow (Schnitt aus 3 Jahren), 5 Jahre Wachstum mit dem erwarteten Gewinnwachstum (begrenzt auf 0 bis 15 %), 5 Jahre Abschmelzen auf 2,5 %, danach ewige Rente; Abzinsung 9 % |

„Mittleres“ heißt Median der Jahreswerte, jeweils zum Kurs am Ende des Geschäftsjahres. Es braucht
mindestens drei Jahre mit positivem Wert. Extreme Multiplikatoren werden begrenzt (KGV zum Beispiel auf 5 bis 40).
Bei Finanzwerten zählt nur die Gewinn-Methode, bei Immobilienwerten nur der operative Cashflow.

*Zum Fair Value* im Dashboard: +30 % heißt, der Fair Value liegt 30 % über dem Kurs.

## Einstellungen ändern

Alle Schwellen stehen in `config.yaml` (direkt auf GitHub bearbeitbar: Datei öffnen → Stift-Symbol).
Die Änderung wirkt beim nächsten Lauf. Beispiele: RSI-Schwelle, die 50 % bei den Durchschnitten,
die Volumen-Faktoren, die Hole-Erkennung (`time`, `climax`, `squeeze`), Abzinsung und Wachstumsgrenzen im DCF.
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
node --test tests/logic.test.js
node --test tests/charts.test.js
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
  Aktien mit weniger als 120 Handelstagen fehlen.
- **Die Indexliste** stammt aus einem frei gepflegten Datensatz und kann nach Indexänderungen ein paar Tage nachhinken.
- **Öffentlich.** Repository und Dashboard sind für jeden sichtbar, der die Adresse kennt. Suchmaschinen werden
  gebeten, die Seite nicht aufzunehmen.
- **Das Repository wächst** mit jedem Lauf um die neuen Daten. Über Jahre gerechnet kann ein Neuanfang mit
  einem frischen Repository sinnvoll werden. Die Zeitreihen der Aktienseiten (`docs/data/detail`) sind davon
  ausgenommen: Sie entstehen bei jedem Lauf neu und werden nur veröffentlicht, nicht gespeichert.
- **Dividenden** sind die von Yahoo gemeldeten Zahlungen je Geschäftsjahr. Sonderdividenden stecken darin und
  können Wachstum und Serie der Erhöhungen verzerren. Die Dividendenhistorie reicht so weit wie die Kurshistorie.
- **Ränge im Vergleich** beziehen sich nur auf die Aktien des jeweiligen Laufs, also auf den S&P 500.
  Ein hoher Rang heißt „besser als die meisten im Index“, nicht „gut“.

## Wenn etwas nicht läuft

| Anzeichen | Ursache und Abhilfe |
|---|---|
| Der Teil *Dashboard veröffentlichen* scheitert | GitHub Pages steht nicht auf *GitHub Actions* (Schritt 5). Einstellen und den Lauf wiederholen. |
| „Zu wenige Kursdaten“ im Protokoll, Lauf rot | Yahoo hat die Abrufe gebremst. Das alte Ergebnis bleibt stehen. Später über *Run workflow* neu starten. |
| Banner „Bilanzdaten liegen erst für … vor“ | Der erste Lauf wurde gebremst. Die fehlenden Aktien folgen mit den nächsten Läufen von selbst. |
| Viele Aktien ohne Qualitätsscore, SEC-Fehler im Protokoll | Secret `SEC_USER_AGENT` prüfen (Schritt 4). |
| Banner „Die Kurse sind … Tage alt“ | Der geplante Lauf ist ausgefallen. Unter *Actions* nachsehen. Dort lässt sich ein deaktivierter Workflow wieder einschalten. GitHub schaltet Zeitpläne in öffentlichen Repositories nach 60 Tagen ohne Aktivität ab. |
| Lauf scheitert bei *Pakete installieren* oder mit einer Fehlermeldung aus `yfinance` | Meist eine Änderung bei Yahoo. Oft hilft ein neuer Lauf einige Tage später, weil dann eine neue Version von `yfinance` installiert wird. |

## Dateien

| Pfad | Inhalt |
|---|---|
| `.github/workflows/screener.yml` | Zeitplan und Ablauf auf GitHub |
| `config.yaml` | deine Einstellungen |
| `screener/run.py` | Hauptlauf: Daten holen, rechnen, Ergebnis schreiben |
| `screener/signals.py`, `indicators.py`, `vh.py` | technische Signale und VH-System |
| `screener/fundamentals.py`, `sec.py`, `estimates.py` | Qualitätsscore, KGV, Fair Value und ihre Datenquellen |
| `screener/prices.py`, `universe.py` | Kurse und Indexliste |
| `docs/index.html`, `docs/logic.js` | das Dashboard |
| `docs/stock.js`, `docs/charts.js` | die Aktienseite und ihre Diagramme (eigener Code, keine Fremdbibliothek) |
| `docs/data/` | Ergebnis des letzten Laufs (JSON und CSV) und Signal-Protokoll |
| `docs/data/detail/` | Zeitreihen je Aktie für die Aktienseite, bei jedem Lauf neu erzeugt |
| `data/cache/` | zwischengespeicherte Bilanzen und Schätzungen |
| `tests/` | automatische Tests |
