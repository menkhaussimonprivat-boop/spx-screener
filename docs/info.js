/* Erklärungen zu den Kennzahlen: Jede sagt in zwei, drei Sätzen, wie der Wert gerechnet ist.
   TEXT ist das Glossar (in tests/info.test.js auf Vollständigkeit geprüft), btn() liefert den Info-Knopf,
   init() zeigt die Erklärung beim Antippen. */
(function (root, factory) {
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.ScreenerInfo = api;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var FPE = 'Kurs geteilt durch den erwarteten Gewinn je Aktie. Jahr +1 ist das laufende Geschäftsjahr, +2 das folgende: beides Konsens der Analysten laut Yahoo. ' +
    'Jahr +3 bis +5 sind hochgerechnet: mit der langfristigen Wachstumsschätzung der Analysten, ersatzweise mit dem Wachstum von +1 auf +2, begrenzt auf −10 bis +30 % pro Jahr.';

  /* Schlüssel → [Überschrift, Erklärung] */
  var TEXT = {
    /* Kurs und Technik */
    price: ['Kurs', 'Schlusskurs des letzten abgeschlossenen Handelstags an der Heimatbörse, in der Währung dieser Börse. Um Aktiensplits bereinigt, nicht um Dividenden.'],
    chg_1d: ['Veränderung zum Vortag', 'Schlusskurs im Verhältnis zum Schlusskurs des Handelstags davor.'],
    chg_1m: ['Veränderung in einem Monat', 'Schlusskurs im Verhältnis zum Schlusskurs vor 21 Handelstagen.'],
    chg_1y: ['Veränderung in einem Jahr', 'Schlusskurs im Verhältnis zum Schlusskurs vor 252 Handelstagen, ohne Dividenden.'],
    strip: ['Signal-Leiste', 'Ein Feld je Signal, in der Reihenfolge der Filterliste. Leuchtende Felder sind aktiv, ein Strich darüber heißt: neu seit dem letzten Lauf. Hohe Felder rechnen mit Wochenkerzen, niedrige mit Tageskerzen.'],
    n_sig: ['Aktive Signale', 'Zahl der Signale, die gerade aktiv sind. Ereignisse wie eine RSI-Divergenz gelten 5 Handelstage oder 2 Wochenkerzen lang, Zustände wie „Wochen-RSI unter 30“ so lange, wie sie zutreffen.'],
    new_n: ['Neue Signale', 'Signale, die beim letzten Lauf noch nicht aktiv waren.'],
    rsi_d: ['RSI auf Tagesbasis', 'Relative-Stärke-Index über 14 Tageskerzen nach Wilder: das Verhältnis der geglätteten Kursgewinne zu den Kursverlusten, auf 0 bis 100 gebracht. Unter 30 gilt als überverkauft.'],
    rsi_w: ['RSI auf Wochenbasis', 'Relative-Stärke-Index über 14 Wochenkerzen nach Wilder. Die laufende Woche zählt mit ihrem bisherigen Stand. Unter 30 gilt als überverkauft.'],
    sma100d_dist: ['Abstand zum 100-Tage-Schnitt', 'Schlusskurs im Verhältnis zum Durchschnitt der letzten 100 Tagesschlusskurse, minus 1.'],
    sma50w_dist: ['Abstand zum 50-Wochen-Schnitt', 'Kurs im Verhältnis zum Durchschnitt der letzten 50 Wochenschlusskurse, minus 1.'],
    sma200w_dist: ['Abstand zum 200-Wochen-Schnitt', 'Kurs im Verhältnis zum Durchschnitt der letzten 200 Wochenschlusskurse (knapp vier Jahre), minus 1.'],
    hi52_dist: ['Abstand zum 52-Wochen-Hoch', 'Schlusskurs im Verhältnis zum höchsten Tageshoch der letzten 252 Handelstage, minus 1.'],
    lo52_dist: ['Abstand zum 52-Wochen-Tief', 'Schlusskurs im Verhältnis zum niedrigsten Tagestief der letzten 252 Handelstage, minus 1.'],
    spark: ['Kursverlauf', 'Schlusskurse der letzten 252 Handelstage, verkleinert auf 30 Punkte. Unten liegt der tiefste, oben der höchste davon. Die Höhe lässt sich deshalb nicht zwischen zwei Aktien vergleichen.'],
    candle: ['Kerzenfarbe im VH-System', 'Stand der J-Linie des KDJ-Indikators (9, 3, 3): rot, wenn sie 50 gerade nach oben kreuzt, gelb beim Kreuzen nach unten, dunkelblau über 50, hellblau darunter. W, T und M stehen für Woche, Tag und Monat.'],
    band: ['Band im VH-System', 'Zwei geglättete Durchschnitte von (Schluss + Tief) / 2. Rot, wenn die schnelle Linie über der langsamen liegt, sonst blau.'],
    hole: ['Volatility Hole', 'Eine Zone ungewöhnlich enger Kursspanne, begrenzt durch Hoch und Tief der Kerzen, die sie auslösen. „Offen“ heißt: Der Kurs hat die Zone noch nicht verlassen. Dahinter stehen ihre Unter- und Obergrenze.'],
    ladder: ['Kauf-Leiter', 'Anteil der geplanten Position, der nach den Stufen des VH-Systems aufgebaut wäre: S1 30 %, S2 25 %, S3 25 %, S4 20 %. „Gestoppt“ heißt: Schluss unter der Untergrenze des Holes.'],
    whales: ['Whales und Retail', 'Das gehandelte Volumen wird nach Preis verteilt, ältere Umsätze verblassen. Whales: Anteil, der mehr als 10 % unter dem heutigen Kurs liegt, also klar im Gewinn, geglättet über fünf Kerzen. Retail: Anteil, der mehr als 10 % über dem Kurs liegt.'],
    poc: ['Point of Control', 'Der Preis, bei dem in der gealterten Volumenverteilung am meisten gehandelt wurde. Daneben der Abstand des Kurses dazu.'],
    signals: ['Aktive Signale', 'Alle Signale, die gerade aktiv sind, mit ihrem Alter. Ereignisse gelten 5 Handelstage oder 2 Wochenkerzen lang, Zustände so lange, wie sie zutreffen.'],

    /* Qualität */
    quality: ['Qualitätsscore', 'Zehn Ja/Nein-Kriterien zu Wachstum, Stabilität, Rentabilität und Bewertung, je ein Punkt. Was sich mangels Daten nicht berechnen lässt, zählt als nicht erfüllt. Außerhalb der USA liegen nur vier Jahre Bilanzdaten vor, dort sind höchstens 6 Punkte erreichbar.'],
    qbar: ['Kriterien 1 bis 10', 'Die zehn Kriterien des Qualitätsscores einzeln: dunkel erfüllt, hell nicht erfüllt, gestrichelt nicht berechenbar. Die Reihenfolge entspricht der Liste auf der Aktienseite.'],
    rev_cagr: ['Umsatzwachstum bisher', 'Durchschnittliches Wachstum pro Jahr zwischen dem ersten und dem letzten verfügbaren Geschäftsjahr: bis zu zehn Jahre, mindestens viereinhalb.'],
    rev_fc: ['Umsatzwachstum erwartet', 'Wachstum pro Jahr vom Umsatz des letzten Geschäftsjahres bis zur Schätzung der Analysten für Jahr +2, ersatzweise für Jahr +1.'],
    ebit_cagr: ['EBIT-Wachstum bisher', 'Durchschnittliches Wachstum des Betriebsgewinns (EBIT) pro Jahr über bis zu zehn Jahre. Nur berechenbar, wenn Anfangs- und Endwert positiv sind. Stand am Anfang ein Verlust und am Ende ein Gewinn, gilt das Kriterium im Qualitätsscore als erfüllt („aus Verlust“); steht am Ende ein Verlust, gilt es als verfehlt.'],
    eps_fc: ['Gewinnwachstum erwartet', 'Wachstum pro Jahr vom Gewinn je Aktie des letzten Geschäftsjahres, wie ihn die Analysten führen, bis zur Schätzung für Jahr +2. Ersatzweise das Wachstum von +1 auf +2 oder die langfristige Schätzung.'],
    nd_ebit: ['Nettoschulden zu EBIT', 'Finanzschulden minus liquide Mittel, geteilt durch das EBIT des letzten Geschäftsjahres. Unter 0 heißt: mehr Liquidität als Schulden. Die Kennzahl rechnet mit den Schulden von heute laut Yahoo (dort zählen Leasingverbindlichkeiten mit), das Diagramm mit den Jahresbilanzen: Beide können deshalb abweichen. Die blassen Balken teilen die Nettoschulden der letzten Bilanz durch das hochgerechnete EBIT, als blieben die Schulden, wie sie sind.'],
    ebit_pos: ['Jahre mit Betriebsgewinn', 'Zahl der Geschäftsjahre mit positivem EBIT, von allen verfügbaren. Das Kriterium braucht mindestens fünf Jahre.'],
    ebit_maxdd: ['Größter EBIT-Rückgang', 'Der größte Rückgang des EBIT von einem früheren Höchstwert, über alle verfügbaren Jahre.'],
    exp_ret: ['Renditeerwartung', 'Cashflow-Rendite plus erwartetes Gewinnwachstum pro Jahr, das Wachstum begrenzt auf −10 bis +20 %. Eine Faustformel, keine Prognose.'],
    rule40: ['Rule of 40', 'Umsatzwachstum des letzten Geschäftsjahres plus Free-Cashflow-Marge desselben Jahres, beides in Prozent. Erfüllt ab 40. Die Regel stammt von Softwarefirmen: Wer wenig verdient, soll schnell wachsen, und umgekehrt. Grenzen: Zukäufe zählen als Wachstum. Banken und Versicherer haben keinen Wert.'],
    magic12: ['Magic Number 12', 'Dividendenrendite plus Dividendenwachstum pro Jahr über fünf Jahre (Chowder-Regel). Erfüllt ab 12. Ohne Dividende oder ohne Dividende vor fünf Jahren gibt es keinen Wert. Grenzen: Sonderdividenden und eine winzige Dividende vor fünf Jahren verzerren das Wachstum. Die ursprüngliche Regel verlangt unter 3 % Rendite 15 statt 12.'],

    /* Bewertung */
    fv: ['Fair Value', 'Median der verfügbaren Methoden: Gewinn, EBIT, operativer Cashflow, Free Cashflow und DCF. Bei Banken und Versicherern zählt nur die Gewinn-Methode, bei Immobilienwerten nur der operative Cashflow. Liegt das KGV aktuell unter 1, gibt es keinen Fair Value.'],
    upside: ['Abstand zum Fair Value', 'Fair Value geteilt durch Kurs, minus 1. Positiv heißt: Der Kurs liegt unter dem errechneten Wert. In der Tabelle gilt die links gewählte Methode.'],
    fv_pe: ['Fair Value nach Gewinn', 'Median des Kurs-Gewinn-Verhältnisses am Ende der letzten bis zu zehn Geschäftsjahre (begrenzt auf 5 bis 40), mal Gewinn je Aktie der letzten zwölf Monate.'],
    fv_ebit: ['Fair Value nach EBIT', 'Median von Unternehmenswert zu EBIT der letzten Geschäftsjahre (begrenzt auf 4 bis 35), mal aktuelles EBIT, minus Nettoschulden, geteilt durch die Aktienzahl.'],
    fv_ocf: ['Fair Value nach operativem Cashflow', 'Median von Börsenwert zu operativem Cashflow der letzten Geschäftsjahre (begrenzt auf 4 bis 40), mal aktueller operativer Cashflow je Aktie.'],
    fv_fcf: ['Fair Value nach Free Cashflow', 'Median von Börsenwert zu Free Cashflow der letzten Geschäftsjahre (begrenzt auf 5 bis 50), mal aktueller Free Cashflow je Aktie. Free Cashflow ist der operative Cashflow minus Investitionen.'],
    fv_dcf: ['Fair Value nach DCF', 'Abgezinste künftige Free Cashflows. Ausgangswert ist der Durchschnitt der letzten drei Jahre. Fünf Jahre Wachstum wie erwartet (begrenzt auf 0 bis 15 %), fünf Jahre Abschmelzen auf 2,5 %, danach ewige Rente. Abzinsung mit 9 %, minus Nettoschulden, je Aktie.'],
    fv_line: ['Kurs und Gewinn-Fair-Value', 'Gewinn je Aktie jedes Geschäftsjahres mal mittleres KGV der letzten Jahre. Der gepunktete Teil rechnet mit den geschätzten Gewinnen.'],
    pe_ttm: ['KGV aktuell', 'Kurs geteilt durch den Gewinn je Aktie der letzten zwölf Monate laut Yahoo. Passt Yahoos Angabe weder zum Nettogewinn noch zum letzten Abschluss (mehr als das Fünffache daneben), zählt der Nettogewinn der letzten zwölf Monate je Aktie. Fehlt der Wert, zählt der Gewinn des letzten Geschäftsjahres.'],
    fpe: ['Erwartetes KGV', FPE],
    peg: ['PEG-Verhältnis', 'KGV geteilt durch das jährliche Gewinnwachstum in Prozent. Unter 1 gilt als günstig, über 2 als teuer. Tabelle und Filter nehmen das erwartete KGV (Jahr +1). Wachstum: langfristige Analystenschätzung, sonst Jahr +1 auf +2, ohne die Grenzen der Hochrechnung. Grenzen: Ein einzelnes Jahr schwankt stark, eine Erholung vom Tief oder Wachstum nahe null verzerrt den Wert, Dividenden und Risiko fehlen. Ohne positives Wachstum oder KGV bleibt das Feld leer.'],
    ev_ebit: ['EV/EBIT', 'Unternehmenswert (Börsenwert plus Nettoschulden) geteilt durch das EBIT des letzten Geschäftsjahres. Die blassen Balken rechnen mit dem hochgerechneten EBIT der nächsten Jahre.'],
    p_ocf: ['Kurs zu operativem Cashflow', 'Börsenwert geteilt durch den operativen Cashflow des letzten Geschäftsjahres. Die blassen Balken rechnen mit dem hochgerechneten Cashflow.'],
    p_fcf: ['Kurs zu Free Cashflow', 'Börsenwert geteilt durch den Free Cashflow (operativer Cashflow minus Investitionen) des letzten Geschäftsjahres. Die blassen Balken rechnen mit dem hochgerechneten Cashflow.'],
    pe_hist: ['KGV im Zeitverlauf', 'Grau: Schlusskurs am Bilanzstichtag geteilt durch den Gewinn je Aktie des Geschäftsjahres. Kräftig: heute. Blass: mit geschätzten Gewinnen. Die gestrichelte Linie ist der Wert, mit dem der Fair Value rechnet.'],
    pe_dist: ['Verteilung des erwarteten KGV', 'Die Aktien der Vergleichsgruppe, nach ihrem erwarteten KGV für Jahr +1 in gleich breite Klassen sortiert: „12–18“ heißt von 12 bis unter 18. Die Obergrenze liegt beim Zweieinhalbfachen des Medians, alles darüber steht in der letzten Klasse. Der kräftige Balken ist die Klasse, in der diese Aktie liegt; sie ist dort mitgezählt. Aktien ohne Gewinnschätzung oder mit erwartetem Verlust fehlen.'],
    mcap: ['Börsenwert', 'Kurs mal Zahl der Aktien laut Yahoo, in der Währung der Börse.'],
    tgt: ['Kursziele', 'Kursziele der Analysten für die nächsten zwölf Monate laut Yahoo: Mittelwert, tiefstes und höchstes Ziel, dazu die Zahl der Analysten.'],
    rec: ['Empfehlung', 'Mittel der Analystenempfehlungen laut Yahoo auf der Skala 1 (kaufen) bis 5 (verkaufen).'],

    /* Wachstum und Hochrechnungen */
    est: ['Schätzungen', 'Konsens der Analysten laut Yahoo für das laufende Geschäftsjahr (+1) und das folgende (+2). Yahoo nennt die Währung dazu, bei Bedarf wird zum aktuellen Wechselkurs umgerechnet.'],
    g_rev: ['Umsatz', 'Jahreswerte aus den Abschlüssen. Blass: Jahr +1 und +2 nach dem Konsens der Analysten. Noch blasser: +3 bis +5, mit dem Wachstum von +1 auf +2 fortgeschrieben, begrenzt auf −10 bis +30 % pro Jahr.'],
    g_ebit: ['EBIT', 'Betriebsgewinn je Geschäftsjahr. Die blassen Balken sind eine Hochrechnung: das letzte EBIT, fortgeschrieben mit dem Wachstum, das die Analysten beim Gewinn je Aktie erwarten.'],
    g_ni: ['Gewinn', 'Gewinn nach Steuern je Geschäftsjahr. Die blassen Balken sind eine Hochrechnung: der letzte Gewinn, fortgeschrieben mit dem erwarteten Wachstum des Gewinns je Aktie. Das unterstellt eine gleichbleibende Aktienzahl.'],
    g_fcf: ['Free Cashflow', 'Operativer Cashflow minus Investitionen je Geschäftsjahr. Die blassen Balken sind eine Hochrechnung: Umsatzschätzung mal durchschnittliche Free-Cashflow-Marge der letzten drei Jahre.'],
    g_eps: ['Gewinn je Aktie', 'Gewinn geteilt durch die Aktienzahl, um spätere Splits bereinigt. Blass: Konsens der Analysten für +1 und +2, oft ohne Sondereffekte gerechnet und deshalb nicht immer mit den Jahren davor vergleichbar. Noch blasser: +3 bis +5 hochgerechnet.'],
    growth: ['Wachstum pro Jahr', 'Endwert geteilt durch Anfangswert, hoch 1 durch die Zahl der Jahre, minus 1. Nur berechenbar, wenn beide Werte positiv sind.'],

    /* Rentabilität */
    roe: ['Eigenkapitalrendite', 'Gewinn des letzten Geschäftsjahres geteilt durch das Eigenkapital (Mittel aus Jahresende und Vorjahr).'],
    roce: ['ROCE', 'Return on Capital Employed: EBIT geteilt durch das eingesetzte Kapital, also Bilanzsumme minus kurzfristige Verbindlichkeiten minus Firmenwert.'],
    roic: ['ROIC', 'Return on Invested Capital: EBIT nach pauschal 25 % Steuern, geteilt durch das investierte Kapital, also Eigenkapital plus Finanzschulden (Mittel aus Jahresende und Vorjahr). Für Banken und Versicherer nicht berechnet.'],
    ret_fc: ['Kapitalrenditen im Zeitverlauf', 'Jede Rendite je Geschäftsjahr, nach der Formel der Kennzahl oben. Die blassen Balken sind eine Hochrechnung des Screeners, keine Schätzung von Analysten: Gewinn und EBIT wie in den Grafiken unter Wachstum. Eigenkapital und Bilanzsumme wachsen um den Gewinn, der im Unternehmen bleibt. Abgezogen werden Dividenden (sie wachsen wie der erwartete Gewinn je Aktie) und Rückkäufe (Anteil am Gewinn der letzten drei Jahre), zusammen höchstens der ganze Gewinn. Schulden bleiben wie in der letzten Bilanz.'],
    roa: ['Gesamtkapitalrendite', 'Gewinn des letzten Geschäftsjahres geteilt durch die Bilanzsumme (Mittel aus Jahresende und Vorjahr).'],
    m_ebit: ['EBIT-Marge', 'EBIT geteilt durch Umsatz im letzten Geschäftsjahr.'],
    m_ni: ['Nettomarge', 'Gewinn nach Steuern geteilt durch Umsatz im letzten Geschäftsjahr.'],
    m_fcf: ['Free-Cashflow-Marge', 'Free Cashflow (operativer Cashflow minus Investitionen) geteilt durch Umsatz im letzten Geschäftsjahr.'],
    fcf_yield: ['Cashflow-Rendite', 'Free Cashflow des letzten Geschäftsjahres geteilt durch den Börsenwert. Bei Banken und Versicherern zählt der Gewinn statt des Cashflows.'],
    past3: ['Vor drei Jahren', 'Der Wert desselben Unternehmens drei Geschäftsjahre vor dem letzten Abschluss.'],

    /* Bilanz */
    net_debt: ['Nettoschulden', 'Finanzschulden minus liquide Mittel laut Yahoo, ersatzweise aus der letzten Bilanz.'],
    eq_ratio: ['Eigenkapitalquote', 'Eigenkapital geteilt durch die Bilanzsumme am Ende des letzten Geschäftsjahres.'],
    debt_eq: ['Verschuldungsgrad', 'Finanzschulden geteilt durch das Eigenkapital am Ende des letzten Geschäftsjahres.'],
    balance: ['Eigenkapital, Schulden, Liquidität', 'Eigenkapital, Finanzschulden und liquide Mittel aus den Jahresabschlüssen, jeweils zum Ende des Geschäftsjahres.'],

    /* Ausschüttung */
    div_yield: ['Dividendenrendite', 'Dividenden der letzten zwölf Monate geteilt durch den Kurs.'],
    payout: ['Ausschüttungsquote', 'Dividende der letzten zwölf Monate geteilt durch den Gewinn je Aktie derselben Zeit.'],
    div_cagr5: ['Dividendenwachstum', 'Durchschnittliches Wachstum der Dividende je Aktie pro Jahr über die letzten fünf Geschäftsjahre. Reichen die Abschlüsse nicht so weit zurück (meist außerhalb der USA), zählen die Dividenden der letzten zwölf Monate gegen die zwölf Monate vor fünf Jahren.'],
    div_streak: ['Erhöhungen in Folge', 'Zahl der Geschäftsjahre in Folge, in denen die Dividende je Aktie höher war als im Jahr davor.'],
    bb_yield: ['Rückkaufrendite', 'Aktienrückkäufe des letzten Geschäftsjahres geteilt durch den Börsenwert.'],
    pay_yield: ['Ausschüttungsrendite', 'Dividendenrendite plus Rückkaufrendite: was in einem Jahr an die Aktionäre geflossen ist, bezogen auf den Börsenwert.'],
    dps: ['Dividende je Aktie', 'Summe der Dividenden, die im Geschäftsjahr gezahlt wurden, aus den Kursdaten von Yahoo und um Splits bereinigt. Die blassen Balken sind eine Hochrechnung bei gleicher Ausschüttungsquote: Die Dividende wächst wie der geschätzte Gewinn je Aktie.'],
    payout_fcf: ['Ausschüttungen und Free Cashflow', 'Gezahlte Dividenden und Aktienrückkäufe laut Kapitalflussrechnung. Die Linie ist der Free Cashflow, aus dem sie bezahlt werden. Blass und gepunktet: Hochrechnung. Die Dividendensumme wächst wie die Dividende je Aktie, Rückkäufe behalten ihren Anteil am Gewinn aus den letzten drei Jahren (beides zusammen höchstens der ganze Gewinn), der Free Cashflow folgt der Grafik unter Wachstum. Angekündigt hat das Unternehmen diese Beträge nicht.'],
    shares: ['Aktien im Umlauf', 'Aktienzahl laut Jahresabschluss (verwässert, im Jahresmittel), um spätere Splits bereinigt. Steigt sie, verteilt sich der Gewinn auf mehr Aktien.'],

    /* Vergleich */
    rank: ['Rang', 'Prozentrang unter allen Aktien dieses Laufs: 100 ist der beste Wert, 50 der mittlere. Gleiche Werte teilen sich den Rang.'],
    radar: ['Spinnennetz', 'Jede Achse ist ein Prozentrang unter allen Aktien dieses Laufs: außen der beste Wert (100), in der Mitte der schlechteste, der kräftigere Ring ist der mittlere Wert (50). Die zweite Fläche zeigt den Median der Vergleichsgruppe.'],
    ax_val: ['Bewertung', 'Rang nach dem Abstand zum Fair Value: Je weiter der Kurs unter dem errechneten Wert liegt, desto höher.'],
    ax_grf: ['Wachstum erwartet', 'Rang nach dem erwarteten Wachstum des Gewinns je Aktie pro Jahr.'],
    ax_gr: ['Wachstum bisher', 'Rang nach dem Umsatzwachstum pro Jahr über bis zu zehn Jahre.'],
    ax_prof: ['Rentabilität', 'Rang nach der Kapitalrendite ROCE. Fehlt sie, etwa bei Banken, zählt die Eigenkapitalrendite.'],
    ax_bal: ['Bilanz', 'Rang nach Nettoschulden im Verhältnis zum EBIT: je weniger Schulden, desto höher.'],
    ax_pay: ['Ausschüttung', 'Rang nach der Ausschüttungsrendite: Dividende plus Aktienrückkäufe, bezogen auf den Börsenwert.'],
    ax_q: ['Qualität', 'Rang nach den Punkten im Qualitätsscore.'],
    ax_mom: ['Kursverlauf', 'Rang nach der Kursveränderung über ein Jahr.'],
    peer: ['Vergleichsgruppe', 'Alle Aktien der Liste aus derselben Branche, weltweit. Die Einteilung folgt dem Branchenschema des ETF (ICB). Hat die Branche weniger als acht Aktien mit Daten, gilt der Sektor. Verglichen wird mit dem Median der Gruppe, die Aktie selbst zählt nicht mit.'],
    all: ['Alle Aktien', 'Median über alle Aktien dieses Laufs.'],
    takeaways: ['Stärken und Risiken', 'Feste Schwellen, keine Wertung. Stärke: Kurs 20 % unter dem Fair Value, Gewinnwachstum ab 10 % erwartet, Kapitalrendite ab 15 %, Nettoschulden höchstens das Einfache des EBIT, Qualitätsscore ab 7, Dividende fünf Jahre in Folge erhöht, KGV ein Fünftel unter der Branche. Risiko: das jeweilige Gegenstück, dazu Verwässerung und eine Dividende über dem Gewinn.'],
    sh_chg5: ['Veränderung der Aktienzahl', 'Aktienzahl des letzten Geschäftsjahres im Verhältnis zu der fünf Jahre davor, um Splits bereinigt.'],

    /* Kandidaten */
    cand_new: ['Neu', 'Aktien, deren Auslöser seit dem letzten Lauf dazugekommen ist.'],
    cand_active: ['Weiter dabei', 'Aktien, die schon beim letzten Lauf auf der Liste standen und deren Auslöser höchstens 10 Handelstage zurückliegt.'],
    cand_near: ['Nah am Auslöser', 'Aktien, denen höchstens 5 Prozentpunkte bis zur Schwelle einer Regel fehlen.'],
    cand_quality: ['Qualitätsschwelle', 'Gelistet werden nur Aktien mit mindestens so vielen Punkten im Qualitätsscore. Aktien ohne Score fallen heraus. Die Schwelle steht in config.yaml unter candidates.min_quality. Der Backtest hat die Regeln ohne sie geprüft.'],
    cand_mcap: ['Mindest-Börsenwert', 'Gelistet werden nur Aktien ab diesem Börsenwert, zum aktuellen Wechselkurs in US-Dollar umgerechnet. Ein unbekannter Börsenwert gilt als zu klein. Die Grenze steht in config.yaml unter candidates.min_mcap_musd. Der Backtest hat die Regeln ohne sie geprüft.'],
    cand_growth: ['Wachstum laut Prognose', 'Umsatz und Gewinn je Aktie müssen beide in jedem der nächsten drei Geschäftsjahre über dem Jahr davor liegen, beginnend mit dem laufenden. Analysten schätzen bei Yahoo nur zwei Jahre. Das dritte schreibt der Screener mit dem Wachstum vom ersten auf das zweite fort, es ist also keine eigene Schätzung. Fehlt ein Wert, bleibt die Aktie draußen. Abschalten lässt sich die Bedingung in config.yaml unter candidates.forecast_growth. Der Backtest hat die Regeln ohne sie geprüft.'],
    cand_dist: ['Abstand zum Durchschnitt', 'Kurs im Verhältnis zu dem Durchschnitt, auf den sich die Regel bezieht, minus 1. Bei mehreren Durchschnitten der tiefste Wert.'],
    since: ['Seither', 'Kursveränderung seit dem Schlusskurs am Tag des Auslösers.'],

    /* Makro */
    mk_pctl: ['Perzentil und Median', 'Perzentil: Anteil der früheren Werte, die höchstens so hoch waren wie der heutige. 90 heißt: In 90 % der Zeit war der Wert niedriger oder gleich. Median: der mittlere Wert der Historie. Lesart: Verglichen wird nur mit der eigenen Geschichte, deren Länge je Kennzahl verschieden ist. Grenzen: Reihen mit langem Trend stehen oft am Rand, hoch heißt nicht, dass der Wert bald fällt. Unter fünf Jahren Historie gibt es kein Perzentil.'],
    mk_buffett: ['Buffett-Indikator', 'Börsenwert der US-Aktien (Notenbank Z.1, ohne Finanzfirmen) geteilt durch das BIP eines Jahres. Seit dem letzten Quartal mit dem Wilshire 5000 fortgeschrieben, also geschätzt. Lesart: Je höher, desto teurer ist der Markt gegenüber der Wirtschaftsleistung. Grenzen: Der Wert steigt seit Jahrzehnten, US-Firmen verdienen viel im Ausland, nicht börsennotierte Firmen zählen mit, Zinsen fehlen. Quelle: FRED (NCBEILQ027S, GDP), Yahoo.'],
    mk_cape: ['Shiller-KGV (CAPE)', 'Kurs des S&P 500 geteilt durch den Schnitt der inflationsbereinigten Gewinne der letzten zehn Jahre. Lesart: Hohe Werte gingen früher oft mit schwächeren Renditen über die folgenden zehn Jahre einher. Grenzen: Für kurze Zeiträume ohne Aussage. Bilanzregeln und Branchenmix haben sich seit 1881 geändert. Die jüngsten Monate rechnen mit geschätzten Gewinnen und Preisen. Quelle: Robert Shiller, als CSV vom GitHub-Projekt datasets/s-and-p-500.'],
    mk_ecy: ['Aktien-Risikoprämie (ECY)', 'Excess CAPE Yield: Gewinnrendite (1 geteilt durch das Shiller-KGV) minus Realzins, also 10-Jahres-Zins minus Inflation pro Jahr über die letzten zehn Jahre. Lesart: Mehrertrag, den Aktien gegenüber Staatsanleihen versprechen. Je niedriger, desto weniger Puffer. Grenzen: Eine Bewertungsgröße, keine sichere Prämie. Die zurückliegende Inflation steht für die erwartete. Quelle: Daten von Robert Shiller wie beim Shiller-KGV.'],
    mk_rsp: ['Gleich- zu Börsenwert-gewichtet', 'Kurs des gleichgewichteten S&P-500-ETF RSP geteilt durch den des nach Börsenwert gewichteten SPY, beide mit Dividenden, Start 2003 = 100. Lesart: Fällt die Linie, tragen wenige große Aktien den Markt. Steigt sie, läuft die Breite mit. Grenzen: Der Wert mischt Konzentration mit Branchen- und Größeneffekten, die Kosten der ETFs gehen ein, die Historie beginnt 2003. Quelle: Yahoo Finance.'],
    mk_breadth: ['Aktien über dem 200-Tage-Schnitt', 'Anteil der Aktien, deren Schlusskurs über dem Durchschnitt ihrer letzten 200 Handelstage liegt, für den S&P 500 und alle Aktien des Screeners, die Nebenwerte des All-Cap-Fonds eingeschlossen. Lesart: Weit über der Hälfte heißt breiter Aufwärtstrend, wenig heißt, viele Aktien fallen. Grenzen: Gerechnet mit den heutigen Mitgliedern. Ausgeschiedene Firmen fehlen und schönen die Vergangenheit. Die Historie reicht nur rund neun Jahre zurück. Quelle: Kurse von Yahoo Finance.'],
    mk_top10: ['Gewicht der 10 größten Firmen', 'Gewicht der zehn größten Firmen im S&P 500 und im FTSE All-World nach den Beständen des Vanguard-ETF, mehrere Aktiengattungen zusammengezählt. Lesart: Je höher, desto stärker hängt der Index an wenigen Firmen. Grenzen: Bestände erscheinen monatlich mit Verzug. Der Anteil im S&P 500 ist aus Fondsgewichten abgeleitet; die kleinsten Mitglieder fehlen dem Fonds, der Wert ist daher leicht zu hoch. Eine Historie entsteht erst von nun an. Quelle: Vanguard.'],
    mk_sectors: ['Zyklische gegen defensive Sektoren', 'Veränderung über ein Jahr: gleichgewichteter Korb zyklischer Sektoren (Zykl. Konsum, Industrie, Finanzen, Grundstoffe) gegen defensive (Basiskonsum, Gesundheit, Versorger). Die Tabelle zeigt jeden Sektor gegen den S&P 500. Lesart: Plus heißt, Anleger bevorzugen konjunkturabhängige Firmen. Grenzen: Sektoren wurden 2016 und 2018 neu abgegrenzt, relative Stärke sagt nichts über die Richtung des Markts. Quelle: SPDR-Sektor-ETFs, Yahoo.'],
    mk_margin: ['Margin Debt zum Börsenwert', 'Margin Debt (Kredite von Anlegern gegen ihr Wertpapierdepot) geteilt durch den Börsenwert der US-Aktien wie beim Buffett-Indikator. Lesart: Ein hoher oder rasch steigender Wert zeigt viel Hebel, der Rückgänge verstärken kann. Grenzen: Nur Depotkredite, kein Hebel über Optionen, Futures oder gehebelte ETFs. Seit 2010 anders erhoben, Reihe ab 1997, rund ein Monat Verzug. Quelle: FINRA, FRED, Yahoo.'],
    mk_m2: ['Geldmenge M2', 'Geldmenge M2 (Bargeld, Sichteinlagen, Sparguthaben, kleine Termingelder und Geldmarktfonds von Privaten), Veränderung zum selben Monat des Vorjahres. Lesart: Hohes Wachstum heißt viel neues Geld, ein Schrumpfen ist selten. Grenzen: Der Zusammenhang mit Inflation und Aktienkursen ist locker und schwankt, die Werte werden nachträglich korrigiert und erscheinen mit rund einem Monat Verzug. Quelle: US-Notenbank über FRED (M2SL).'],
    mk_curve: ['Zinskurve', 'Rendite 10-jähriger US-Staatsanleihen minus Rendite 3-monatiger, in Prozentpunkten, dazu 10 minus 2 Jahre. Lesart: Unter null (invertiert) erwartet der Markt sinkende Zinsen, das ging den meisten US-Rezessionen voraus. Grenzen: Der Vorlauf reicht von Monaten bis zu Jahren, Fehlalarme kommen vor, und Anleihekäufe der Notenbank verzerren den langen Zins. Quelle: FRED (T10Y3M, T10Y2Y).'],
    mk_real: ['Realzins 10 Jahre', 'Rendite 10-jähriger inflationsgeschützter US-Staatsanleihen (TIPS), also der Zins nach Abzug der erwarteten Inflation. Lesart: Hohe Realzinsen verteuern Kredite und machen Anleihen gegenüber Aktien attraktiver. Grenzen: Enthält Prämien für Laufzeit und Handelbarkeit. Die Reihe beginnt erst 2003, das Perzentil sagt deshalb wenig über lange Zeiträume. Quelle: FRED (DFII10).'],
    mk_credit: ['Kreditaufschlag', 'Rendite von Unternehmensanleihen mit Rating Baa (Moody’s) minus Rendite 10-jähriger Staatsanleihen, in Prozentpunkten. Lesart: Steigt der Aufschlag, verlangen Geldgeber mehr für das Ausfallrisiko, niedrige Werte zeigen Sorglosigkeit. Grenzen: Baa zählt noch zur guten Bonität und reagiert gedämpfter als Hochzinsanleihen, deren lange Reihe nicht mehr frei ist. Quelle: FRED (BAA10Y, BAMLH0A0HYM2).'],
    mk_vix: ['VIX', 'Schwankung des S&P 500 in den nächsten 30 Tagen, wie sie der Optionsmarkt einpreist, als Jahreswert in Prozent. Lesart: Unter etwa 15 gilt als ruhig, über 30 als große Unruhe. Grenzen: Misst die erwartete Stärke der Ausschläge, nicht ihre Richtung. Er reagiert eher gleichzeitig als vorauseilend und kann sich in wenigen Tagen verdoppeln. Quelle: Cboe über FRED (VIXCLS).'],
    mk_sahm: ['Sahm-Regel', 'Drei-Monats-Schnitt der US-Arbeitslosenquote minus seinen niedrigsten Wert der zwölf Monate davor, mit dem damals bekannten Datenstand. Lesart: Ab 0,5 Prozentpunkten lief bisher meist schon eine Rezession. Grenzen: Eine Faustregel, die den Beginn eines Abschwungs erkennt statt ihn vorherzusagen. 2024 sprang sie an, ohne dass eine Rezession folgte. Quelle: FRED (SAHMREALTIME).'],

    /* Backtest */
    bt_excess: ['Vorteil je Kauf', 'Rendite eines Kaufs minus die Rendite der Durchschnittsaktie über dieselben Tage, gemittelt über alle Käufe, in Prozentpunkten. Der t-Wert misst den Abstand vom Zufall: Käufe aus derselben Phase gelten als voneinander abhängig, ab etwa 2 ist ein Ergebnis auffällig.'],
    bt_alpha: ['Nach Abzug des Marktrisikos', 'Der Vorteil je Kauf, nachdem herausgerechnet ist, wie stark diese Aktien mit dem Markt schwingen (Beta). Bleibt hier nichts übrig, war der Vorteil nur höheres Risiko.'],
    bt_trades: ['Käufe', 'Zahl der Käufe im Depot-Test. Ein Signal gilt zum Schlusskurs, gekauft wird zur Eröffnung des nächsten Handelstags.'],
    bt_avg: ['Rendite je Kauf', 'Durchschnittliche Rendite je Kauf, mit Dividenden und nach 0,15 % Kosten je Kauf und Verkauf.'],
    bt_cagr: ['Depot pro Jahr', 'Rendite pro Jahr eines Depots mit höchstens 20 gleich großen Positionen, das nur nach dieser Regel kauft. Geld, das nicht investiert ist, bleibt unverzinst.'],
    bt_maxdd: ['Größter Rückgang', 'Der größte Rückgang des Depotwerts von einem früheren Höchststand.'],
    cb_cases: ['Fälle', 'Zahl der Auslöser. Je Aktie zählt ein Signal höchstens alle drei Monate einmal, damit eine Phase mit Dauerfeuer nicht hundertfach in die Rechnung geht.'],
    cb_points: ['Punkte', 'Rendite eines Kaufs minus die Rendite der Durchschnittsaktie über dieselben Tage, in Prozentpunkten, gemittelt über alle Auslöser, vor Handelskosten. Weil über tausend Zeilen verglichen werden, gilt ein Feld erst ab einem t-Wert von 3 als auffällig.'],
    cb_timing: ['Zeitpunkt', 'Punkte des Signals minus die Punkte, die dieselben Aktien an Zufallstagen brachten (Renditen gemeinsam zeitlich verschoben). Zeigt, ob das Signal einen besseren Zeitpunkt trifft als der Zufall. Um null heißt: Der Vorsprung kam von den Aktien selbst oder vom Markt, nicht vom Signal.'],
    cb_null: ['Zufallsprobe', 'Dieselben Auslöser, aber mit zeitlich verschobenen Renditen, 40 Mal. So viele Zeilen mit einem z-Wert ab 3 liefert der Zufall allein. Liegen die echten Treffer nicht klar darüber, ist nichts gezeigt.'],
    cb_verdict: ['Urteil der Kombination', 'Mehrwert: Jeder Baustein bringt mit den anderen mehr als ohne sie, auch gegen die übrigen Tage derselben Absturzphase gemessen. Abstand trägt: Der Vorsprung kommt vom Abstand zum Durchschnitt. Nicht gesichert: Mindestens eine Prüfung (t-Wert, Zufallsprobe, Marktrisiko, jeder Zeitabschnitt, Zeit nach 2016 oder 2020) fällt durch.'],
    verdict: ['Urteil', 'Feste Schwellen. Gestützt: Vorteil in jedem Zeitabschnitt, t-Wert ab 2, auch nach Abzug des Marktrisikos. Hinweis: Vorteil in jedem Abschnitt, aber statistisch nicht gesichert. Nur Marktrisiko: Der Vorteil verschwindet nach Abzug des Marktrisikos. Schlechter: t-Wert unter −2.']
  };

  /* Mehrere Felder teilen sich eine Erklärung. */
  var ALIAS = {
    fpe1: 'fpe', fpe2: 'fpe', fpe3: 'fpe', fpe4: 'fpe', fpe5: 'fpe', fv_sel: 'fv', candle_w: 'candle', candle_d: 'candle', candle_m: 'candle',
    band_w: 'band', band_d: 'band', hole_w: 'hole', hole_d: 'hole', ladder_w: 'ladder', ladder_d: 'ladder', whales_w: 'whales', whales_d: 'whales',
    poc_dist_w: 'poc', poc_w: 'poc', poc_d: 'poc', tgt_mean: 'tgt', tgt_upside: 'tgt', rec_mean: 'rec', mcap_usd: 'mcap', fpe_sel: 'fpe',
    rk_val: 'ax_val', rk_grf: 'ax_grf', rk_gr: 'ax_gr', rk_roce: 'ax_prof', rk_roe: 'ax_prof', rk_bal: 'ax_bal', rk_pay: 'ax_pay', rk_q: 'ax_q', rk_mom: 'ax_mom',
    m_pe: 'pe_hist', m_ev_ebit: 'ev_ebit', m_p_ocf: 'p_ocf', m_p_fcf: 'p_fcf', peg_ttm: 'peg'
  };

  function key(k) { return TEXT[k] ? k : (ALIAS[k] && TEXT[ALIAS[k]] ? ALIAS[k] : null); }
  function has(k) { return key(k) !== null; }
  function title(k) { var x = key(k); return x ? TEXT[x][0] : ''; }
  function text(k) { var x = key(k); return x ? TEXT[x][1] : ''; }
  function attr(s) { return String(s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }

  /* Der Knopf neben einer Kennzahl. Ohne Erklärung gibt es keinen Knopf. */
  function btn(k) {
    var x = key(k);
    return x ? '<button type="button" class="info" data-info="' + attr(x) + '" aria-label="Erklärung: ' + attr(TEXT[x][0]) + '" aria-expanded="false">i</button>' : '';
  }

  /* Bezeichnung mit Info-Knopf. Das letzte Wort und der Knopf bleiben beim Umbruch zusammen, damit der Knopf nie
     allein in der nächsten Zeile steht. Ein weiches Trennzeichen zählt wie ein Leerzeichen, „15 %“ wird nie getrennt.
     `html` ist fertiges HTML ohne Tags hinter dem letzten Leerzeichen. */
  function label(html, k) {
    html = html.replace(/(\d) %/g, '$1\u00A0%');
    var b = btn(k), soft = html.lastIndexOf('&shy;'), i = Math.max(html.lastIndexOf(' '), soft < 0 ? -1 : soft + 4);
    if (!b) return html;
    if (html.indexOf('<', i < 0 ? 0 : i) >= 0 || html.indexOf('>', i < 0 ? 0 : i) >= 0) return html + b;
    return html.slice(0, i + 1) + '<nw-x>' + html.slice(i + 1) + b + '</nw-x>';       /* eigenes Element: Regeln für span greifen hier nicht */
  }

  /* Im Browser: Erklärung beim Antippen zeigen. Ein Fenster für die ganze Seite, es hängt sich in den offenen Dialog. */
  function init(doc, win) {
    var pop = null, cur = null, at = 0;
    function close() {
      if (pop && pop.parentNode) pop.parentNode.removeChild(pop);
      if (cur) { cur.setAttribute('aria-expanded', 'false'); cur.removeAttribute('aria-describedby'); }
      pop = null; cur = null;
    }
    function open(b) {
      var k = key(b.getAttribute('data-info'));
      if (!k) return;
      pop = doc.createElement('div');
      pop.className = 'infopop';
      pop.id = 'infopop';
      pop.setAttribute('role', 'tooltip');
      var h = doc.createElement('b'), p = doc.createElement('span');
      h.textContent = TEXT[k][0];
      p.textContent = TEXT[k][1];
      pop.appendChild(h); pop.appendChild(p);
      (b.closest('dialog[open]') || doc.body).appendChild(pop);
      var r = b.getBoundingClientRect(), vw = doc.documentElement.clientWidth, vh = win.innerHeight;
      var w = Math.min(320, vw - 16), left = Math.max(8, Math.min(vw - w - 8, r.left + r.width / 2 - w / 2));
      pop.style.width = w + 'px';
      pop.style.left = left + 'px';
      var ph = pop.offsetHeight, below = r.bottom + 8;
      pop.style.top = (below + ph > vh - 8 && r.top - 8 - ph > 8 ? r.top - 8 - ph : below) + 'px';
      b.setAttribute('aria-expanded', 'true');
      b.setAttribute('aria-describedby', 'infopop');
      cur = b;
      at = r.top;
    }
    /* Einfangen statt Aufsteigen: Der Knopf sitzt oft in einer anklickbaren Zeile oder Kopfzelle, deren Klick nicht mit auslösen soll. */
    doc.addEventListener('click', function (ev) {
      var b = ev.target.closest ? ev.target.closest('[data-info]') : null;
      if (!b) { if (pop && !(ev.target.closest && ev.target.closest('.infopop'))) close(); return; }
      ev.preventDefault();
      ev.stopPropagation();
      var same = cur === b;
      close();
      if (!same) open(b);
    }, true);
    doc.addEventListener('keydown', function (ev) {
      if (ev.key === 'Escape' && pop) { ev.preventDefault(); ev.stopPropagation(); var b = cur; close(); if (b && b.focus) b.focus(); }
    }, true);
    doc.addEventListener('cancel', function (ev) { if (pop) { ev.preventDefault(); close(); } }, true);    /* Escape im Dialog schließt erst die Erklärung */
    /* Nur wenn sich der Knopf dabei bewegt: Scrollt etwas anderes, etwa die Abschnittsleiste, bleibt die Erklärung stehen. */
    doc.addEventListener('scroll', function () { if (pop && Math.abs(cur.getBoundingClientRect().top - at) > 6) close(); }, true);
    win.addEventListener('resize', function () { if (pop) close(); });
    return { close: close };
  }

  return { TEXT: TEXT, ALIAS: ALIAS, key: key, has: has, title: title, text: text, btn: btn, label: label, init: init };
});
