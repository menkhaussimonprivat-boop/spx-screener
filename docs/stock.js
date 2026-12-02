/* Aktienseite: Abschnitte und Diagramme zu einer einzelnen Aktie.
   page() liefert das Gerüst, mount() zeichnet die Diagramme, sobald die Zeitreihen geladen sind. */
(function (root) {
  'use strict';
  var C = root.ScreenerCharts;
  var S1 = 'var(--s1)', S2 = 'var(--s2)', S3 = 'var(--s3)', CTX = 'var(--ctx)', CTX2 = 'var(--ctx2)', NEG = 'var(--neg)';
  /* Signal-Marken im Kursdiagramm: Schlüssel, Name, Farbe, Zeile über der Grundlinie */
  var EVENTS = [
    ['s1', 'Hole im fallenden blauen Band (S1)', S1, 0], ['step', 'Leiter-Stufe S2–S4', S1, 0], ['up', 'Schluss über dem Hole', S1, 0],
    ['sweep', 'Sweep unter Tief', S1, 0], ['stop', 'Stop: Schluss unter dem Hole', CTX, 0],
    ['div', 'RSI-Divergenz', S2, 1], ['capit', 'Kapitulations-Volumen', NEG, 2]
  ];
  var SECTIONS = [['s-kurs', 'Kurs'], ['s-profil', 'Vergleich'], ['s-bew', 'Bewertung'], ['s-wachstum', 'Wachstum'], ['s-rent', 'Rentabilität'],
    ['s-bilanz', 'Bilanz'], ['s-aus', 'Ausschüttung'], ['s-analysten', 'Analysten'], ['s-qual', 'Qualität'], ['s-vh', 'VH-System']];
  var REC = { strong_buy: 'klar kaufen', buy: 'kaufen', hold: 'halten', underperform: 'untergewichten', sell: 'verkaufen', strong_sell: 'klar verkaufen' };

  function isNum(v) { return C.isNum(v); }
  function year(iso) { return String(iso || '').slice(0, 4); }
  function days(iso) { return Math.round(Date.parse(iso + 'T00:00:00Z') / 864e5); }

  function fig(id, title, sub, after) {
    return '<figure class="fig" data-fig="' + id + '"><figcaption><b>' + title + '</b><span data-sub="' + id + '">' + (sub || '') + '</span></figcaption><div data-chart="' + id + '"></div>' + (after || '') + '</figure>';
  }
  function kpis(items) {
    var h = '<dl class="kpis">';
    items.forEach(function (it) { if (it) h += '<div><dt>' + it[0] + '</dt><dd class="num">' + it[1] + '</dd>' + (it[2] ? '<small>' + it[2] + '</small>' : '') + '</div>'; });
    return h + '</dl>';
  }

  /* ── Gerüst ── */
  function nav() {
    var h = '<nav class="snav" aria-label="Abschnitte der Aktienseite">';
    SECTIONS.forEach(function (s) { h += '<button type="button" data-go="' + s[0] + '">' + s[1] + '</button>'; });
    return h + '</nav>';
  }

  function page(r, f, ctx) {
    ctx.PS = ctx.L.curOf(r); ctx.BG = ctx.L.curOf(r, true); ctx.PW = ctx.L.curWord(r);   /* Währung je Aktie (Kurs-Einheit) und für Beträge */
    var L = ctx.L, esc = ctx.esc, n = ctx.META.n_rows || 0, h = '';
    function pct(v, d, signed) { return L.fmtPct(v, d, signed); }

    h += '<section id="s-sig"><h3>Aktive Signale</h3>' + f.signals + '</section>';

    h += '<section id="s-kurs"><h3>Kurs</h3><p class="note" data-nodata hidden>Die Zeitreihen zu dieser Aktie liegen noch nicht vor. Sie entstehen mit dem nächsten Lauf. Alle Kennzahlen weiter unten sind davon unabhängig.</p><div class="cgrid wide">';
    h += fig('pxw', '10 Jahre, Wochenschluss', '', '<div data-chart="rsiw"></div><div data-chart="volw"></div>' +
      '<p class="note">Marken am unteren Rand: violett VH-System, grau Stop, türkis RSI-Divergenz, rot Kapitulations-Volumen. Der Streifen darunter zeigt die Farbe des Bands. Die Fläche rechts ist die aktuelle Hole-Zone.</p>');
    h += fig('pxd', '12 Monate, Tagesschluss', '');
    h += '</div></section>';

    h += '<section id="s-profil"><h3>Im Vergleich zu den anderen Aktien</h3>' + profile(r, ctx) +
      '<p class="note">Rang unter den ' + n + ' Aktien dieses Laufs. 100 ist der beste Wert, 50 der mittlere. Bei der Bilanz zählen wenig Schulden als gut, bei der Bewertung ein Kurs weit unter dem Fair Value.</p></section>';

    h += '<section id="s-bew"><h3>Bewertung</h3>';
    if (r.fv_n) {
      var marks = [];
      L.FV_METHODS.slice(1).forEach(function (m) { if (isNum(r[m[0]])) marks.push({ v: r[m[0]], label: m[1] + ': ' + L.fmtPrice(r[m[0]]), small: 1 }); });
      var fvs = marks.map(function (m) { return m.v; });
      marks.push({ v: r.fv, label: 'Fair Value ' + L.fmtPrice(r.fv), cls: 'fv' });
      marks.push({ v: r.price, label: 'Kurs ' + L.fmtPrice(r.price), cls: 'price', up: 1 });
      h += C.range({ title: 'Kurs im Vergleich zu den Fair-Value-Methoden', marks: marks, span: [Math.min.apply(null, fvs), Math.max.apply(null, fvs)] });
    }
    h += f.fv;
    h += '<div class="figwide">' + fig('fvline', 'Kurs und Gewinn-Fair-Value', '') + '</div>';
    h += '<h4>Bewertung im Zeitverlauf</h4><div class="cgrid four">' + fig('m_pe', 'KGV', '') + fig('m_ev_ebit', 'EV/EBIT', '') + fig('m_p_ocf', 'Kurs / operativer Cashflow', '') + fig('m_p_fcf', 'Kurs / Free Cashflow', '') + '</div>';
    h += '<p class="note" data-needs>Grau: Stand am Ende jedes Geschäftsjahres. Violett: heute. Blasser: mit geschätzten Gewinnen. Gestrichelt: der Wert, mit dem der Fair Value rechnet. Das ist der Median, bei Ausreißern begrenzt („angesetzt“). Balken mit Kerbe sind höher als das Bild.</p>';
    h += '<h4>Erwartetes KGV</h4>' + f.fpe + '</section>';

    h += '<section id="s-wachstum"><h3>Wachstum</h3><div class="cgrid">' + fig('g_rev', 'Umsatz', '') + fig('g_ebit', 'EBIT', '') + fig('g_ni', 'Gewinn', '') +
      fig('g_fcf', 'Free Cashflow', '') + fig('g_eps', 'Gewinn je Aktie', '') + '</div><p class="note" data-needs>Blassere Balken sind Schätzungen: +1 und +2 von Analysten, +3 bis +5 hochgerechnet.</p></section>';

    h += '<section id="s-rent"><h3>Rentabilität</h3>' + kpis([
      ['Eigenkapitalrendite', pct(r.roe, 0)], ['ROCE', pct(r.roce, 0)], ['Cashflow-Rendite', pct(r.fcf_yield)], ['Renditeerwartung', pct(r.exp_ret), 'Cashflow-Rendite plus Wachstum']
    ]) + '<div class="cgrid two">' + fig('margins', 'Margen', 'in Prozent vom Umsatz') + fig('returns', 'Kapitalrenditen', 'in Prozent') + '</div></section>';

    h += '<section id="s-bilanz"><h3>Bilanz</h3>' + kpis([
      ['Nettoschulden', L.fmtBig(r.net_debt) + ' ' + L.curOf(r, true)], ['Nettoschulden / EBIT', isNum(r.nd_ebit) ? (r.nd_ebit <= 0 ? 'keine' : L.fmt(r.nd_ebit) + '-fach') : '–', isNum(r.nd_ebit) && r.nd_ebit <= 0 ? 'mehr Liquidität als Schulden' : ''], ['Eigenkapitalquote', pct(r.eq_ratio, 0)], ['Börsenwert', L.fmtBig(r.mcap) + ' ' + L.curOf(r, true)]
    ]) + '<div class="cgrid two">' + fig('balance', 'Eigenkapital, Schulden, liquide Mittel', '') + fig('ndebit', 'Nettoschulden im Verhältnis zum EBIT', 'Vielfaches des Jahres-EBIT') + '</div></section>';

    h += '<section id="s-aus"><h3>Ausschüttung</h3>' + kpis([
      ['Dividendenrendite', pct(r.div_yield, 1)], ['Ausschüttungsquote', pct(r.payout, 0), 'Dividende vom Gewinn'],
      ['Dividendenwachstum', pct(r.div_cagr5, 1, true), 'pro Jahr über 5 Jahre'],
      ['Erhöhungen in Folge', isNum(r.div_streak) ? r.div_streak + (r.div_streak === 1 ? ' Jahr' : ' Jahre') : '–'],
      ['Rückkaufrendite', pct(r.bb_yield, 1), 'Rückkäufe vom Börsenwert']
    ]) + '<div class="cgrid">' + fig('dps', 'Dividende je Aktie', 'in ' + L.curWord(r) + ' je Geschäftsjahr') + fig('payout', 'Ausschüttungen und Free Cashflow', '') + fig('shares', 'Aktien im Umlauf', '') + '</div></section>';

    h += '<section id="s-analysten"><h3>Analysten</h3>';
    if (isNum(r.tgt_mean)) {
      h += C.range({ title: 'Kursziele der Analysten im Vergleich zum Kurs', span: [r.tgt_low, r.tgt_high], marks: [
        { v: r.tgt_low, label: 'tiefstes Ziel ' + L.fmtPrice(r.tgt_low), small: 1 }, { v: r.tgt_high, label: 'höchstes Ziel ' + L.fmtPrice(r.tgt_high), small: 1 },
        { v: r.tgt_mean, label: 'Kursziel im Mittel ' + L.fmtPrice(r.tgt_mean), cls: 'fv' }, { v: r.price, label: 'Kurs ' + L.fmtPrice(r.price), cls: 'price', up: 1 }] });
      h += kpis([
        ['Kursziel im Mittel', L.fmtPrice(r.tgt_mean), pct(r.tgt_upside, 0, true) + ' zum Kurs'],
        ['Spanne', L.fmtPrice(r.tgt_low) + ' bis ' + L.fmtPrice(r.tgt_high)],
        ['Analysten', isNum(r.tgt_n) ? String(r.tgt_n) : '–'],
        ['Empfehlung', esc(REC[r.rec_key] || r.rec_key || '–'), isNum(r.rec_mean) ? 'Mittel ' + L.fmt(r.rec_mean) + ' auf der Skala 1 (kaufen) bis 5 (verkaufen)' : '']
      ]);
    } else h += '<p class="note">Für diese Aktie liegen keine Kursziele vor.</p>';
    h += '<div data-est></div></section>';

    h += '<section id="s-qual"><h3>' + f.qualityTitle + '</h3>' + f.quality + '</section>';
    h += '<section id="s-vh"><h3>VH-System</h3>' + f.vh + '<h4>Technik</h4>' + f.technik + '</section>';
    h += '<section id="s-daten"><h3>Unternehmen und Daten</h3>' + kpis([
      ['Sektor', esc(r.sector || '–')], r.industry ? ['Branche', esc(r.industry)] : null, isNum(r.employees) ? ['Beschäftigte', L.fmt(r.employees, 0)] : null, r.country ? ['Land', esc(r.country)] : null
    ]) + f.notes + '</section>';
    return h;
  }

  function profile(r, ctx) {
    var L = ctx.L, p = function (v, d) { return L.fmtPct(v, d, true); };
    var prof = isNum(r.roce) ? ['ROCE ' + L.fmtPct(r.roce, 0), r.rk_roce] : ['Eigenkapitalrendite ' + L.fmtPct(r.roe, 0), r.rk_roe];
    return C.meters([
      { name: 'Bewertung', detail: isNum(r.upside) ? 'Fair Value ' + p(r.upside, 0) + ' zum Kurs' : '', rank: r.rk_val },
      { name: 'Qualität', detail: isNum(r.quality) ? r.quality + ' von 10 Punkten' : '', rank: r.rk_q },
      { name: 'Wachstum bisher', detail: isNum(r.rev_cagr) ? 'Umsatz ' + p(r.rev_cagr, 1) + ' pro Jahr' : '', rank: r.rk_gr },
      { name: 'Wachstum erwartet', detail: isNum(r.eps_fc) ? 'Gewinn je Aktie ' + p(r.eps_fc, 1) + ' pro Jahr' : '', rank: r.rk_grf },
      { name: 'Rentabilität', detail: isNum(prof[1]) ? prof[0] : '', rank: prof[1] },
      { name: 'Bilanz', detail: isNum(r.nd_ebit) ? (r.nd_ebit <= 0 ? 'mehr Liquidität als Schulden' : 'Nettoschulden ' + L.fmt(r.nd_ebit) + '-fach EBIT') : '', rank: r.rk_bal },
      { name: 'Kursverlauf', detail: isNum(r.chg_1y) ? '1 Jahr ' + p(r.chg_1y, 0) : '', rank: r.rk_mom }
    ]);
  }

  /* ── Diagramme ── */
  function setSub(rootEl, id, text) { var e = rootEl.querySelector('[data-sub="' + id + '"]'); if (e) e.textContent = text; }
  function slot(rootEl, id) { return rootEl.querySelector('[data-chart="' + id + '"]'); }

  function priceCharts(rootEl, s, r, ctx, id, weekly) {
    var L = ctx.L, n = s.t.length, from = weekly ? 0 : Math.max(0, n - 262);
    var smaA = C.sma(s.c, weekly ? 50 : 100), smaB = weekly ? C.sma(s.c, 200) : null;
    function cut(a) { return a.slice(from); }
    var t = cut(s.t), c = cut(s.c), lo = Math.min.apply(null, c), hi = Math.max.apply(null, c);
    var marks = [], byBar = {};
    EVENTS.forEach(function (e) {
      (s.ev[e[0]] || []).forEach(function (i) {
        if (i < from) return;
        marks.push({ i: i - from, color: e[2], row: e[3] });
        (byBar[i - from] = byBar[i - from] || []).push(e[1]);
      });
    });
    var series = [{ name: 'Kurs', type: 'area', y: c, color: S1, end: true }];
    if (weekly) {
      series.push({ name: 'Durchschnitt 50 Wochen', type: 'line', y: cut(smaA), color: CTX2, ctx: 2 });
      series.push({ name: 'Durchschnitt 200 Wochen', type: 'line', y: cut(smaB), color: CTX, ctx: 1 });
    } else series.push({ name: 'Durchschnitt 100 Tage', type: 'line', y: cut(smaA), color: CTX, ctx: 1 });
    var refs = [], sub = 'in ' + L.curWord(r);
    if (isNum(r.fv)) {
      if (r.fv >= lo * 0.65 && r.fv <= hi * 1.35) refs.push({ y: r.fv, label: 'Fair Value ' + L.fmtPrice(r.fv) });
      else sub += ', Fair Value ' + L.fmtPrice(r.fv) + ' liegt außerhalb des Bildes';
    }
    setSub(rootEl, id, sub);
    var zone = s.zone && s.zone.i0 < n ? { x0: s.t[Math.max(from, s.zone.i0)], y0: s.zone.bot, y1: s.zone.top } : null;
    var rsiW = weekly ? C.rsi(s.c, 14) : null, volW = weekly ? s.v.map(function (v) { return isNum(v) ? v * 1000 : null; }) : null;
    var u = weekly ? C.unit(C.maxAbs([volW])) : null, ML = 42, MR = 64;
    C.xy(slot(rootEl, id), {
      title: 'Kurs, ' + (weekly ? '10 Jahre' : '12 Monate'), h: weekly ? 250 : 230, x: t, series: series, refs: refs, zone: zone, marks: marks, group: id, ml: ML, mr: MR,
      tableExtra: weekly ? [{ name: 'RSI 14', y: rsiW, fmt: function (v) { return L.fmt(v, 0); } }, { name: 'Volumen', y: volW, fmt: function (v) { return C.de(v / u.div, 1) + ' ' + u.name; } }] : null,
      strip: { values: s.rib.slice(from), colors: { '0': 'var(--band-blue)', '1': 'var(--c-red)' } },
      vfmt: function (v) { return L.fmtPrice(v); }, minPoints: 2,
      tipExtra: function (i) { return byBar[i] || []; }
    });
    if (!weekly) return;
    var capit = {};
    (s.ev.capit || []).forEach(function (i) { capit[i] = 1; });
    C.xy(slot(rootEl, 'rsiw'), {
      title: 'RSI auf Wochenbasis', caption: 'RSI 14 auf Wochenbasis', h: 104, x: t, group: id, ymin: 0, ymax: 100, yticks: [0, 30, 70, 100], ml: ML, mr: MR, table: false,
      series: [{ name: 'RSI 14, Woche', type: 'line', y: rsiW, color: S2, end: true }],
      refs: [{ y: 30, label: 'überverkauft unter 30', below: 1 }], vfmt: function (v) { return L.fmt(v, 0); }
    });
    var vol = volW;
    C.xy(slot(rootEl, 'volw'), {
      title: 'Volumen je Woche', caption: 'Volumen je Woche in ' + u.name + ' Stück', h: 92, x: t, group: id, div: u.div, ml: ML, mr: MR, table: false,
      series: [{ name: 'Volumen', type: 'bar', y: vol, color: CTX2, colors: vol.map(function (_, i) { return capit[i] ? NEG : null; }) }],
      vfmt: function (v) { return C.de(v / u.div, 1) + ' ' + u.name; },
      tipExtra: function (i) { return capit[i] ? ['Kapitulations-Volumen'] : []; }
    });
  }

  function fairValueLine(rootEl, det, r, ctx) {
    var L = ctx.L, fy = det.fy, med = fy.med && fy.med.pe, el = slot(rootEl, 'fvline');
    if (!isNum(med)) { el.innerHTML = '<p class="note">Kein mittleres KGV berechenbar: zu wenige Jahre mit Gewinn.</p>'; return; }
    var w = det.w, t = w.t.slice(), price = w.c.slice(), fx = [], fyv = [], lastEnd = null;
    fy.end.forEach(function (e, i) { if (isNum(fy.eps[i]) && fy.eps[i] > 0 && days(e) >= w.t[0] - 370) { fx.push(days(e)); fyv.push(fy.eps[i] * med); } lastEnd = e; });
    var hist = fx.length;
    (fy.est.eps || []).forEach(function (e, k) {
      if (!isNum(e) || e <= 0 || !lastEnd) return;
      var tx = days(lastEnd) + Math.round(365.25 * (k + 1));
      fx.push(tx); fyv.push(e * med);
      if (tx > t[t.length - 1]) { t.push(tx); price.push(null); }
    });
    setSub(rootEl, 'fvline', 'Gewinn je Aktie mal mittleres KGV der letzten Jahre (' + L.fmt(med) + '). Gepunktet: mit geschätzten Gewinnen.');
    C.xy(el, {
      title: 'Kurs und Fair Value nach Gewinn', h: 250, x: t, minPoints: 2,
      series: [
        { name: 'Kurs', type: 'line', y: price, color: S1, end: true },
        { name: 'Gewinn-Fair-Value', type: 'line', x: fx, y: fyv, color: S3, estFrom: hist, end: true }
      ],
      vfmt: function (v) { return L.fmtPrice(v); }
    });
  }

  function yearsAxis(fy, extra) { return fy.end.map(year).concat(extra || []); }

  function multiple(rootEl, det, r, ctx, key, now, fwd) {
    var L = ctx.L, fy = det.fy, hist = fy[key], med = fy.med && fy.med[key];
    var x = yearsAxis(fy, ['heute'].concat(fwd ? ['+1', '+2', '+3', '+4', '+5'] : []));
    var y = hist.concat([isNum(now) && now > 0 ? now : null]).concat(fwd || []);
    var n0 = hist.length;
    var sorted = hist.filter(function (v) { return isNum(v) && v > 0; }).sort(function (a, b) { return a - b; }), m = sorted.length;
    var rawMed = m ? (m % 2 ? sorted[(m - 1) / 2] : (sorted[m / 2 - 1] + sorted[m / 2]) / 2) : null;
    var limited = isNum(med) && isNum(rawMed) && Math.abs(rawMed - med) > 0.011 * med;      /* Median wurde für den Fair Value begrenzt */
    var cap = Math.max(isNum(med) ? med : 0, isNum(rawMed) ? rawMed : 0, isNum(now) ? now : 0) * 2.6 || Infinity;
    var clip = y.map(function (v) { return isNum(v) && v > cap; }), any = clip.some(Boolean);
    var parts = [];
    if (isNum(now) && now > 0) parts.push('heute ' + L.fmt(now));
    if (isNum(rawMed)) parts.push('Median ' + L.fmt(rawMed));
    setSub(rootEl, 'm_' + key, parts.join(', '));
    C.xy(slot(rootEl, 'm_' + key), {
      title: 'Bewertungskennzahl im Zeitverlauf', h: 170, band: true, x: x, minPoints: 2, xanchor: n0,
      series: [{ name: 'Wert', type: 'bar', y: y.map(function (v, i) { return clip[i] ? cap : v; }), clip: clip, color: S1,
        colors: y.map(function (_, i) { return i < n0 ? CTX2 : null; }), est: y.map(function (_, i) { return i > n0; }) }],
      refs: isNum(med) ? [{ y: med, label: (limited ? 'angesetzt ' : 'Median ') + L.fmt(med), right: 1 }] : [],
      vfmt: function (v, s, i) { return L.fmt(isNum(i) ? y[i] : v); }
    });
  }

  function money(rootEl, id, fy, key, est, perShare, ctx) {
    var L = ctx.L, hist = fy[key], y = hist.concat(est || []), n0 = hist.length;
    var x = yearsAxis(fy, (est || []).map(function (_, k) { return '+' + (k + 1); }));
    var u = perShare ? { div: 1, name: '' } : C.unit(C.maxAbs([y]));
    var g10 = C.growth(hist, Math.min(10, C.lastIndex(hist))), g3 = C.growth(hist, 3), parts = [perShare ? 'in ' + ctx.PW : 'in ' + u.name + ' ' + ctx.BG];
    if (isNum(g10)) parts.push(L.fmtPct(g10, 1, true) + ' pro Jahr über ' + Math.min(10, C.lastIndex(hist)) + ' Jahre');
    if (isNum(g3)) parts.push(L.fmtPct(g3, 1, true) + ' über 3 Jahre');
    setSub(rootEl, id, parts.join(', '));
    C.xy(slot(rootEl, id), {
      title: 'Jahreswerte', h: 190, band: true, x: x, div: u.div, minPoints: 2, xanchor: n0 - 1,
      series: [{ name: perShare ? 'je Aktie' : 'Jahreswert', type: 'bar', y: y, color: S1, est: y.map(function (_, i) { return i >= n0; }) }],
      vfmt: function (v) { return perShare ? L.fmt(v, 2) + ' ' + ctx.PS : C.de(v / u.div, 1) + ' ' + u.name + ' ' + ctx.BG; }
    });
  }

  function mount(rootEl, r, det, ctx) {
    ctx.PS = ctx.L.curOf(r); ctx.BG = ctx.L.curOf(r, true); ctx.PW = ctx.L.curWord(r);
    var L = ctx.L, nodata = rootEl.querySelector('[data-nodata]');
    if (!rootEl.__nav) {
      rootEl.__nav = true;
      rootEl.addEventListener('click', function (ev) {
        var b = ev.target.closest ? ev.target.closest('[data-go]') : null, target = b && rootEl.querySelector('#' + b.dataset.go);
        if (target) target.scrollIntoView({ block: 'start', behavior: root.matchMedia && root.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
      });
    }
    rootEl.classList.toggle('nodata', !det);
    if (nodata) nodata.hidden = !!det;
    if (!det) return;
    var fy = det.fy || {}, has = fy.end && fy.end.length >= 2;
    rootEl.classList.toggle('nofy', !has);

    if (det.w && det.w.t.length > 2) priceCharts(rootEl, det.w, r, ctx, 'pxw', true);
    if (det.d && det.d.t.length > 2) priceCharts(rootEl, det.d, r, ctx, 'pxd', false);
    if (!has) return;

    fairValueLine(rootEl, det, r, ctx);
    multiple(rootEl, det, r, ctx, 'pe', r.pe_ttm, [r.fpe1, r.fpe2, r.fpe3, r.fpe4, r.fpe5].map(function (v) { return isNum(v) ? v : null; }));
    multiple(rootEl, det, r, ctx, 'ev_ebit', r.ev_ebit);
    multiple(rootEl, det, r, ctx, 'p_ocf', r.p_ocf);
    multiple(rootEl, det, r, ctx, 'p_fcf', r.p_fcf);

    money(rootEl, 'g_rev', fy, 'rev', (fy.est.rev || []).filter(isNum), false, ctx);
    money(rootEl, 'g_ebit', fy, 'ebit', null, false, ctx);
    money(rootEl, 'g_ni', fy, 'ni', null, false, ctx);
    money(rootEl, 'g_fcf', fy, 'fcf', null, false, ctx);
    money(rootEl, 'g_eps', fy, 'eps', (fy.est.eps || []).filter(isNum), true, ctx);

    var yrs = yearsAxis(fy), pctFmt = function (v) { return L.fmtPct(v, 1); };
    C.xy(slot(rootEl, 'margins'), { title: 'Margen', h: 220, band: true, x: yrs, minPoints: 2, vfmt: pctFmt, zero: true, series: [
      { name: 'EBIT-Marge', type: 'line', y: fy.m_ebit, color: S1, end: true }, { name: 'Nettomarge', type: 'line', y: fy.m_ni, color: S2, end: true },
      { name: 'Free-Cashflow-Marge', type: 'line', y: fy.m_fcf, color: S3, end: true }] });
    C.xy(slot(rootEl, 'returns'), { title: 'Kapitalrenditen', h: 220, band: true, x: yrs, minPoints: 2, vfmt: pctFmt, zero: true,
      refs: [{ y: 15, label: 'Schwelle im Qualitätsscore: 15 %' }], series: [
        { name: 'Eigenkapitalrendite', type: 'line', y: fy.roe, color: S1, end: true }, { name: 'ROCE', type: 'line', y: fy.roce, color: S2, end: true }] });

    var ub = C.unit(C.maxAbs([fy.eq, fy.debt, fy.cash])), bfmt = function (v) { return C.de(v / ub.div, 1) + ' ' + ub.name + ' ' + ctx.BG; };
    setSub(rootEl, 'balance', 'in ' + ub.name + ' ' + ctx.BG + ', jeweils zum Ende des Geschäftsjahres');
    C.xy(slot(rootEl, 'balance'), { title: 'Bilanz', h: 220, band: true, x: yrs, div: ub.div, minPoints: 2, vfmt: bfmt, zero: true, series: [
      { name: 'Eigenkapital', type: 'line', y: fy.eq, color: S1, end: true }, { name: 'Finanzschulden', type: 'line', y: fy.debt, color: S2, end: true },
      { name: 'Liquide Mittel', type: 'line', y: fy.cash, color: S3, end: true }] });
    C.xy(slot(rootEl, 'ndebit'), { title: 'Nettoschulden im Verhältnis zum EBIT', h: 220, band: true, x: yrs, minPoints: 2, vfmt: function (v) { return L.fmt(v) + '-fach'; },
      refs: [{ y: 4, label: 'Grenze im Qualitätsscore: 4', right: 1 }], series: [{ name: 'Nettoschulden / EBIT', type: 'bar', y: fy.nd_ebit, color: S1 }],
      empty: 'Nicht berechenbar: kein positives EBIT oder keine Angaben zu Schulden.' });

    var paid = C.countValid(fy.dps.filter(function (v) { return v > 0; }));
    if (paid) C.xy(slot(rootEl, 'dps'), { title: 'Dividende je Aktie', h: 190, band: true, x: yrs, minPoints: 1, vfmt: function (v) { return L.fmt(v, 2) + ' ' + ctx.PS; },
      series: [{ name: 'Dividende je Aktie', type: 'bar', y: fy.dps, color: S1 }] });
    else slot(rootEl, 'dps').innerHTML = '<p class="note">Keine Dividende in den letzten Jahren.</p>';
    var up = C.unit(C.maxAbs([fy.div, fy.bb, fy.fcf]));
    setSub(rootEl, 'payout', 'in ' + up.name + ' ' + ctx.BG + '. Liegt die Linie über den Balken, ist die Ausschüttung aus dem Cashflow gedeckt.');
    C.xy(slot(rootEl, 'payout'), { title: 'Ausschüttungen und Free Cashflow', h: 210, band: true, x: yrs, div: up.div, minPoints: 2,
      vfmt: function (v) { return C.de(v / up.div, 1) + ' ' + up.name + ' ' + ctx.BG; }, series: [
        { name: 'Dividenden', type: 'bar', stack: 'a', y: fy.div, color: S1 }, { name: 'Aktienrückkäufe', type: 'bar', stack: 'a', y: fy.bb, color: S2 },
        { name: 'Free Cashflow', type: 'line', y: fy.fcf, color: S3 }] });
    var us = C.unit(C.maxAbs([fy.sh])), sh0 = fy.sh[fy.sh.length - 6], sh1 = fy.sh[fy.sh.length - 1];
    setSub(rootEl, 'shares', 'in ' + us.name + ' Stück' + (isNum(sh0) && isNum(sh1) && sh0 > 0 ? ', ' + L.fmtPct((sh1 / sh0 - 1) * 100, 1, true) + ' in 5 Jahren' : ''));
    C.xy(slot(rootEl, 'shares'), { title: 'Aktien im Umlauf', h: 190, band: true, x: yrs, div: us.div, minPoints: 2, zero: true,
      vfmt: function (v) { return C.de(v / us.div, 2) + ' ' + us.name; }, series: [{ name: 'Aktien im Umlauf', type: 'line', y: fy.sh, color: S1, end: true }] });

    /* Schätzungen als Tabelle: die Zahlen hinter den blassen Balken */
    var est = rootEl.querySelector('[data-est]'), e = fy.est || {}, lastRev = fy.rev[C.lastIndex(fy.rev)], lastEps = fy.eps[C.lastIndex(fy.eps)];
    if (est && (isNum(e.eps && e.eps[0]) || isNum(e.rev && e.rev[0]))) {
      var uu = C.unit(C.maxAbs([e.rev, [lastRev]])), rows = '', prevR = lastRev, prevE = lastEps;
      for (var k = 0; k < 2; k++) {
        var ev = e.eps[k], rv = e.rev[k];
        rows += '<div class="k">Jahr +' + (k + 1) + '</div><div class="num">' + (isNum(rv) ? C.de(rv / uu.div, 1) + ' ' + uu.name + ' ' + ctx.BG + (isNum(prevR) && prevR > 0 ? ' <span class="dim">(' + L.fmtPct((rv / prevR - 1) * 100, 1, true) + ')</span>' : '') : '–') +
          '</div><div class="num">' + (isNum(ev) ? L.fmt(ev, 2) + ' ' + ctx.PS + (isNum(prevE) && prevE > 0 ? ' <span class="dim">(' + L.fmtPct((ev / prevE - 1) * 100, 1, true) + ')</span>' : '') : '–') + '</div>';
        prevR = rv; prevE = ev;
      }
      est.innerHTML = '<h4>Schätzungen</h4><div class="kv"><div class="h"></div><div class="h">Umsatz</div><div class="h">Gewinn je Aktie</div>' + rows + '</div><p class="note">In Klammern: Veränderung zum Vorjahr. Jahr +1 ist das laufende Geschäftsjahr.</p>';
    }
  }

  root.ScreenerStock = { page: page, mount: mount, nav: nav, SECTIONS: SECTIONS };
})(typeof self !== 'undefined' ? self : this);
