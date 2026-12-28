/* Aufbau der Seite: Skripte, Knöpfe, Zeichen und alte Adressen passen zusammen. Aufruf: node --test tests/page.test.js */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const DOCS = path.join(__dirname, '..', 'docs');
const read = (f) => fs.readFileSync(path.join(DOCS, f), 'utf8');
const html = read('index.html');
const scripts = [...html.matchAll(/<script src="([^"]+)"><\/script>/g)].map((m) => m[1]);
const src = scripts.map(read).join('\n');

test('jedes Skript in docs/ ist eingebunden, und jedes eingebundene gibt es', () => {
  assert.deepEqual([...scripts].sort(), fs.readdirSync(DOCS).filter((f) => f.endsWith('.js')).sort());
});

test('ein Skript steht hinter denen, die es beim Laden braucht', () => {
  const name = Object.fromEntries(scripts.flatMap((f) => [...read(f).matchAll(/root\.(Screener[A-Za-z]+) = /g)].map((m) => [m[1], f])));
  scripts.forEach((f) => {
    /* Kopf der Datei: Dort holen sich die Module, was sie brauchen. Was erst in einer Funktion steht, darf später kommen. */
    const head = read(f).split('\n').filter((l) => /^ {2}(var |\}\)|A\.)|factory\(/.test(l)).join('\n');
    for (const m of head.matchAll(/root\.(Screener[A-Za-z]+)(?! =)/g)) {
      if (!name[m[1]] || name[m[1]] === f) continue;
      assert.ok(scripts.indexOf(name[m[1]]) < scripts.indexOf(f), `${f} braucht ${name[m[1]]}`);
    }
  });
});

test('jeder Knopf hat eine Aktion', () => {
  const used = new Set([...src.matchAll(/data-act="([A-Za-z]+)"/g)].map((m) => m[1]));
  for (const m of read('konto.js').matchAll(/\brow\('([A-Za-z]+)'/g)) used.add(m[1]);
  const have = new Set([...src.matchAll(/\bacts\.([A-Za-z]+) = /g)].map((m) => m[1]));
  /\[((?:'tr[A-Za-z]+',? ?)+)\]\.forEach/.exec(read('pages.js'))[1].match(/tr[A-Za-z]+/g).forEach((a) => have.add(a));
  assert.ok(used.size >= 40, `nur ${used.size} Knöpfe gefunden`);
  assert.deepEqual([...used].filter((a) => !have.has(a)), []);
});

test('jedes Zeichen, das die Seite nennt, ist gezeichnet', () => {
  const block = read('ui.js').slice(read('ui.js').indexOf('var ICONS = {'));
  const have = new Set([...block.slice(0, block.indexOf('\n  };')).matchAll(/(?:^|[\s{,])'?([a-z0-9-]+)'?: '/g)].map((m) => m[1]));
  const used = new Set([...src.matchAll(/\bicon\('([a-z0-9-]+)'/g), ...src.matchAll(/\bicon: '([a-z0-9-]+)'/g)].map((m) => m[1]));
  assert.ok(used.size >= 20);
  assert.deepEqual([...used].filter((k) => !have.has(k)), []);
});

test('alte Lesezeichen führen weiter in einen Bereich', () => {
  const areas = /var AREAS = \[([\s\S]*?)\n {2}\];/.exec(read('app.js'))[1];
  ['kandidaten', 'signale', 'bewertung', 'qualitaet', 'vh', 'technik', 'tagebuch', 'portfolio', 'performance', 'makro', 'backtest', 'kombinationen', 'netz'].forEach((v) => assert.ok(areas.includes(`'${v}'`), v));
});

test('ausgeblendete Ansichten: Code bleibt, alte Links führen zu einer sichtbaren', () => {
  const app = read('app.js'), hidden = Object.fromEntries([.../var HIDDEN = \{([^}]*)\}/.exec(app)[1].matchAll(/(\w+): '(\w+)'/g)].map((m) => [m[1], m[2]]));
  const areas = [.../var AREAS = \[([\s\S]*?)\n {2}\];/.exec(app)[1].matchAll(/views: \[([^\]]*)\]/g)].map((m) => m[1].match(/\w+/g));
  for (const [from, to] of Object.entries(hidden)) assert.ok(!hidden[to] && areas.some((v) => v.includes(from) && v.includes(to)), `${from} → ${to}`);
  assert.deepEqual(Object.keys(hidden), ['vh', 'backtest', 'kombinationen']);
  for (const f of ['combos.js', 'strategies.js']) assert.ok(scripts.includes(f), f);
});

test('die geprüften Regeln stehen nur da, wo jemand sie als Vorlage geladen hat', () => {
  scripts.forEach((f) => assert.doesNotMatch(read(f), /'Tested rules/, f));               // kein fester Eintrag, der Name kommt aus der Vorlagendatei
  assert.match(read('finder.js'), /if \(id === NEW\) newPage\(el\); else if \(s && tested\(s\)\) testedPage\(el\)/);
});

/* Gerade so viel Browser, wie der Verlauf in ui.js braucht: Einträge mit Stand und Adresse */
function browser() {
  const on = {}, entries = [{ state: null, href: 'https://x/#a' }], win = { location: { href: 'https://x/#a' } };
  let at = 0;
  const go = (n) => { at += n; win.location.href = entries[at].href; on.popstate({ state: entries[at].state }); };
  const set = (state, hash) => ({ state: JSON.parse(JSON.stringify(state)), href: new URL(hash, win.location.href).href });
  Object.assign(win, { window: win, matchMedia: () => ({ matches: false, addEventListener() {} }), addEventListener: (k, fn) => { on[k] = fn; }, setTimeout, clearTimeout,
    document: { documentElement: { classList: { toggle() {} } }, querySelector: () => null, querySelectorAll: () => [], addEventListener() {} },
    history: { get state() { return entries[at].state; }, go, pushState: (s, _, h) => { entries.splice(++at, 9, set(s, h)); win.location.href = entries[at].href; },
      replaceState: (s, _, h) => { entries[at] = set(s, h); win.location.href = entries[at].href; } } });
  require('node:vm').runInNewContext(read('ui.js'), win);
  /* Link von außen: neue Adresse = neuer Eintrag ohne Stand, dieselbe Adresse = derselbe Eintrag ohne Stand */
  win.link = (href) => { if (href === win.location.href) entries[at] = { state: null, href }; else entries.splice(++at, 9, { state: null, href }); win.location.href = href; on.popstate({ state: null }); };
  return win;
}

test('ein Link auf die Adresse, die schon dasteht, lässt die Aktienseite offen („Insights“ im Chart)', () => {
  const w = browser(), closed = [], layer = (id) => ({ k: 'aktie', id, close: () => closed.push(id) });
  w.ScreenerUI.push(layer('AAA'), '#aktie=AAA');
  w.link('https://x/#aktie=AAA');
  assert.deepEqual([w.ScreenerUI.depth(), closed], [1, []]);
  assert.deepEqual(w.history.state.stack.map((l) => l.id), ['AAA']);                        // der Eintrag hat seinen Stand zurück
  w.link('https://x/#aktie=BBB');                                                         // andere Aktie: die alte geht zu, app.js öffnet die neue
  assert.deepEqual([w.ScreenerUI.depth(), closed], [0, ['AAA']]);
  w.ScreenerUI.push(layer('CCC'), '#aktie=CCC');
  w.ScreenerUI.pop();
  assert.deepEqual([w.ScreenerUI.depth(), closed], [0, ['AAA', 'CCC']]);
});

test('Listen durchblättern: jede Aktienliste nennt ihre Reihe, der Chart liest dieselbe, das Abmelden räumt sie weg', () => {
  const key = /var SEQ = '([^']+)'/.exec(read('detail.js'))[1], chart = (f) => fs.readFileSync(path.join(DOCS, '..', 'chart', f), 'utf8');
  assert.ok(chart('list-bar.js').includes(`'${key}'`));
  assert.ok(chart('app.js').includes(`sessionStorage.removeItem('${key}')`));
  assert.ok((read('konto.js').match(/A\.forgetSeq\(\)/g) || []).length >= 1);
  assert.ok(read('app.js').includes('A.seqOf(b)') && read('stocks.js').includes('A.wlStrip('));
  ['dPrev', 'dNext', 'dSeq'].forEach((a) => assert.ok(read('detail.js').includes(`data-act="${a}"`), a));
});

test('die Oberfläche ist englisch: keine Umlaute und deutschen Anführungszeichen in den Texten', () => {
  const chart = path.join(DOCS, '..', 'chart'), KNOWN = /'läuft'|'Übrige'/g;               // Schlüssel, die in alten Links und Zuständen stehen
  const files = scripts.map((f) => path.join(DOCS, f)).concat(fs.readdirSync(chart).filter((f) => f.endsWith('.js')).map((f) => path.join(chart, f)));
  const text = (f) => fs.readFileSync(f, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[\s;,{(])\/\/.*$/gm, '$1').replace(KNOWN, '');
  files.forEach((f) => assert.equal((/.{0,40}[äöüßÄÖÜ„].{0,20}/.exec(text(f)) || [''])[0], '', path.basename(f)));
  assert.match(html, /<html lang="en"/);
  assert.ok(!/[äöüßÄÖÜ„]/.test(html.replace(/<!--[\s\S]*?-->/g, '')));
});

test('nur helle Farben, nichts von fremden Servern', () => {
  const css = read('app.css'), all = css + html + read('datenschutz.html') + read('chart/index.html') + read('chart/app.css');
  assert.ok(!/prefers-color-scheme|color-scheme:\s*(dark|light dark)/.test(all));
  assert.ok(!/url\((?!['"]?(fonts\/|data:|\.\.\/fonts\/))/.test(css));
  assert.ok(!/<(script|link)[^>]+(src|href)="https?:/.test(html + read('chart/index.html')));
  for (const m of css.matchAll(/url\(['"]?(fonts\/[^'")]+)/g)) assert.ok(fs.existsSync(path.join(DOCS, m[1])), m[1]);
});

test('das Web-App-Manifest nennt vorhandene Zeichen', () => {
  const m = JSON.parse(read('manifest.webmanifest'));
  assert.ok(m.name && m.start_url && m.icons.length);
  m.icons.forEach((i) => assert.ok(fs.existsSync(path.join(DOCS, i.src)), i.src));
  for (const x of html.matchAll(/href="(icons\/[^"]+)"/g)) assert.ok(fs.existsSync(path.join(DOCS, x[1])), x[1]);
});
