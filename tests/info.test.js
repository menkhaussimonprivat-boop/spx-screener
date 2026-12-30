/* Erklärungen zu den Kennzahlen: Vollständigkeit des Glossars und der Info-Knopf. Aufruf: node --test tests/info.test.js */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const I = require('../docs/info.js');
const L = require('../docs/logic.js');

const read = (f) => fs.readFileSync(path.join(__dirname, '..', 'docs', f), 'utf8');

test('jede Erklärung hat eine Überschrift und sagt in wenigen Sätzen, wie gerechnet wird', () => {
  const keys = Object.keys(I.TEXT);
  assert.ok(keys.length >= 90);
  keys.forEach((k) => {
    const [title, text] = I.TEXT[k];
    assert.ok(title && title.length <= 40, `${k}: Überschrift fehlt oder ist zu lang`);
    assert.ok(text.length >= 30 && text.length <= 520, `${k}: ${text.length} Zeichen`);
    assert.ok(/[.“]$/.test(text), `${k}: endet nicht mit einem Punkt`);
    assert.ok(!/[<>]/.test(title + text), `${k}: enthält HTML`);
  });
  Object.keys(I.ALIAS).forEach((k) => assert.ok(I.TEXT[I.ALIAS[k]], `Verweis ${k} zeigt ins Leere`));
});

test('jede Spalte der Tabelle hat eine Erklärung', () => {
  const src = read('stocks.js');
  const block = src.slice(src.indexOf('var COL = {'), src.indexOf('var VIEWS = {'));
  const cols = [...block.matchAll(/^\s{4}([a-z_0-9]+): \{ label:/gm)].map((m) => m[1]);
  assert.ok(cols.length >= 35);
  cols.forEach((k) => assert.ok(I.has(k), `Spalte ${k} ohne Erklärung`));
});

test('jede Kennzahl, nach der sich filtern lässt, hat eine Erklärung', () => {
  const missing = L.METRICS.map((m) => m.key).filter((k) => !I.has(k));
  assert.deepStrictEqual(missing, []);
});

test('jeder Schlüssel, den Aktienseite, Kandidaten und Backtest nennen, ist im Glossar', () => {
  const used = new Set();
  ['stock.js', 'strategies.js', 'macro.js', 'combos.js', 'detail.js', 'stocks.js', 'finder.js', 'netpage.js', 'portfolio.js', 'portfoliopage.js'].forEach((f) => {
    const src = read(f);
    for (const m of src.matchAll(/\blab\((?:[^()]|\([^()]*\))*?, '([a-z_0-9]+)'\)/g)) used.add(m[1]);
    for (const m of src.matchAll(/\binfo\('([a-z_0-9]+)'\)/g)) used.add(m[1]);
    for (const m of src.matchAll(/\], '([a-z_0-9]+)'\]/g)) used.add(m[1]);                 // Kacheln: [Bezeichnung, Wert, Zusatz, Schlüssel]
    for (const m of src.matchAll(/\[\['[^']+', '([a-z_0-9]+)'\]/g)) used.add(m[1]);         // Tabellenzeilen: [[Bezeichnung, Schlüssel], …]
    for (const m of src.matchAll(/\btrow\('[^']+', '([a-z_0-9]+)'/g)) used.add(m[1]);
    for (const m of src.matchAll(/\bfig\('([a-z_0-9]+)', '[^']*', '[^']*'\)/g)) used.add(m[1]); // Grafik ohne eigenen Schlüssel: ihr Name zählt
  });
  assert.ok(used.size >= 60, `nur ${used.size} Schlüssel gefunden`);
  const missing = [...used].filter((k) => !I.has(k));
  assert.deepStrictEqual(missing, []);
});

test('der Knopf: nur mit Erklärung, mit Namen für Vorleseprogramme', () => {
  const b = I.btn('roic');
  assert.ok(b.startsWith('<button type="button" class="info" data-info="roic"') && b.includes('aria-label="Explanation: ROIC"') && b.includes('aria-expanded="false"'));
  assert.ok(I.btn('fpe3').includes('data-info="fpe"'));                        // mehrere Felder teilen sich eine Erklärung
  assert.strictEqual(I.btn('gibt_es_nicht'), '');
  assert.strictEqual(I.title('rk_roe'), 'Profitability');
  assert.ok(I.text('fv_dcf').includes('9% at a beta of 1') && I.text('fv_dcf').includes('Net debt is not subtracted'));
});

test('Bezeichnung mit Knopf: letztes Wort und Knopf brechen nicht auseinander', () => {
  const one = I.label('Revenue', 'g_rev'), two = I.label('Abstand zum SMA 200 Wochen', 'sma200w_dist');
  assert.ok(one.startsWith('<nw-x>Revenue<button') && one.endsWith('</button></nw-x>'));
  assert.ok(two.startsWith('Abstand zum SMA 200 <nw-x>Wochen<button') && two.endsWith('</nw-x>'));
  assert.strictEqual(I.label('Ohne Erklärung', 'gibt_es_nicht'), 'Ohne Erklärung');
  const html = I.label('Kurs <b>heute</b>', 'price');                          // Tags am Ende: Knopf wird nur angehängt
  assert.ok(html.startsWith('Kurs <b>heute</b><button') && !html.includes('nw-x'));
});

test('Erklärung öffnet beim Antippen, schließt bei Escape und beim zweiten Antippen', () => {
  const listeners = {};
  const made = [];
  const el = (tag) => ({ tag, children: [], style: {}, attrs: {}, className: '', appendChild(c) { this.children.push(c); c.parentNode = this; return c; },
    removeChild(c) { this.children = this.children.filter((x) => x !== c); c.parentNode = null; }, setAttribute(k, v) { this.attrs[k] = v; }, removeAttribute(k) { delete this.attrs[k]; },
    getAttribute(k) { return this.attrs[k]; }, offsetHeight: 80 });
  const body = el('body');
  const doc = { body, documentElement: { clientWidth: 390 }, createElement: (t) => { const e = el(t); made.push(e); return e; },
    addEventListener: (type, fn) => { (listeners[type] = listeners[type] || []).push(fn); } };
  const win = { innerHeight: 800, addEventListener() {} };
  const api = I.init(doc, win);
  const button = Object.assign(el('button'), { attrs: { 'data-info': 'roic' }, getBoundingClientRect: () => ({ left: 370, right: 387, top: 100, bottom: 117, width: 17 }), focus() { this.focused = true; } });
  button.closest = (sel) => (sel === '[data-info]' ? button : null);
  let stopped = 0;
  const click = (target) => listeners.click.forEach((fn) => fn({ target, preventDefault() {}, stopPropagation() { stopped += 1; } }));
  click(button);
  const pop = body.children[0];
  assert.ok(pop && pop.className === 'infopop' && pop.children[0].textContent === 'ROIC' && /invested capital/.test(pop.children[1].textContent));
  assert.strictEqual(button.attrs['aria-expanded'], 'true');
  assert.strictEqual(stopped, 1);                                              // der Klick öffnet nicht nebenbei die Zeile oder sortiert die Spalte
  assert.ok(parseFloat(pop.style.left) + parseFloat(pop.style.width) <= 390 - 8);   // bleibt im Bild, auch am rechten Rand
  click(button);                                                               // zweites Antippen schließt
  assert.strictEqual(body.children.length, 0);
  assert.strictEqual(button.attrs['aria-expanded'], 'false');
  click(button);
  listeners.keydown.forEach((fn) => fn({ key: 'Escape', preventDefault() {}, stopPropagation() {} }));
  assert.strictEqual(body.children.length, 0);
  assert.ok(button.focused);
  click(button);
  click({ closest: () => null });                                              // Antippen daneben schließt
  assert.strictEqual(body.children.length, 0);
  api.close();
});

test('PEG: der Eintrag nennt Rechnung, Wachstum und Grenzen, beide Werte teilen ihn sich', () => {
  const text = I.TEXT.peg[1];
  assert.ok(/P\/E divided by/.test(text) && /long-term analyst estimate/.test(text) && /year \+1 to \+2/.test(text) && /Limits:/.test(text));
  assert.ok(I.btn('peg_ttm').includes('data-info="peg"'));
});


test('jeder Makro-Indikator hat einen Eintrag mit Lesart, Grenzen und Quelle', () => {
  const py = fs.readFileSync(path.join(__dirname, '..', 'screener', 'macro.py'), 'utf8');
  const block = py.slice(py.indexOf('INDICATORS: list'), py.indexOf('def compute('));
  const keys = [...block.matchAll(/^\s{4}\("([a-z0-9_]+)", "[a-z]+", /gm)].map((m) => m[1]);
  assert.ok(keys.length >= 14, `nur ${keys.length} Indikatoren gefunden`);
  keys.forEach((k) => {
    assert.ok(I.has('mk_' + k), `Indikator ${k} ohne Erklärung`);
    const text = I.text('mk_' + k);
    assert.ok(/How to read it: /.test(text) && /Limits: /.test(text) && /Source: /.test(text), `${k}: Lesart, Grenzen oder Quelle fehlt`);
  });
});
