/* Eigene Pine-Skripte als feste Indikatoren (chart/scripts.js). Aufruf: node --test tests/scripts.test.js */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

/* util.js gibt es erst im gebauten Chart vollständig, hier genügt eine Attrappe für das Speichern. */
const source = fs.readFileSync(path.join(__dirname, '../chart/scripts.js'), 'utf8').replace(/^import .*util\.js';$/m, 'const api = async (...a) => { globalThis.SAVED.push(a); };');
const load = () => { globalThis.SAVED = []; return import('data:text/javascript;charset=utf-8,' + encodeURIComponent(source)); };
/* Ein Chartfeld von Vela mit einem eingebauten Indikator. manifest teilen sich alle Felder. */
function cell(manifest) {
  const c = { manifest, instances: [], onChartRows: () => ['Volume', ...c.instances],
    addManifestInstance: (entry, o = {}) => c.instances.push({ entry: { ...entry }, values: o.presetDefault ? {} : o }),
    removeFromChart: (i) => c.instances.splice(i - 1, 1) };
  return c;
}
async function world() {
  const m = await load(), manifest = [{ name: 'A', script: 'a1', enabled: false }], cells = [cell(manifest), cell(manifest)];
  return { m, manifest, cells, s: m.createScripts({ initial: [{ name: 'A', script: 'a1' }], cell: () => cells[0], cells: () => cells }) };
}
const file = (name, text) => ({ name, text: async () => text });
const on = (c) => c.instances.map((i) => i.entry.name + ':' + i.entry.script);

test('der Name kommt aus dem Dateinamen, auch bei der zweiten Fassung vom Handy', async () => {
  const { nameOf } = await load();
  assert.deepEqual(['My Script.pine', 'My Script (1).pine', 'My Script(2).txt', 'Mu\u0308ll.PINE', 'v1.2 (beta).pine'].map(nameOf), ['My Script', 'My Script', 'My Script', 'M\u00fcll', 'v1.2 (beta)']);
});

test('beide Skripte lassen sich einschalten und einzeln wieder ausschalten', async () => {
  const { s, cells, manifest } = await world();
  await s.save('B', 'b1');
  assert.deepEqual(manifest.map((x) => x.name), ['A', 'B']);                        // steht damit auch im Fenster „Indicators“
  s.set('A', true); s.set('B', true); s.set('B', true);
  assert.deepEqual([on(cells[0]), on(cells[1])], [['A:a1', 'B:b1'], []]);
  s.set('A', false);
  assert.deepEqual([on(cells[0]), s.isOn('A'), s.isOn('B')], [['B:b1'], false, true]);
});

test('eine neue Fassung läuft sofort mit den eigenen Einstellungen weiter, Gelöschtes verschwindet überall', async () => {
  const { s, cells } = await world();
  s.set('A', true); cells[1].addManifestInstance({ name: 'A', script: 'a1' }); cells[0].instances[0].values = { len: 9 };
  s.replace({ A: 'a2', C: 'c1' });
  assert.deepEqual([on(cells[0]), on(cells[1]), cells[0].instances[0].values], [['A:a2'], ['A:a2'], { len: 9 }]);
  await s.remove('A');
  assert.deepEqual([s.names(), cells[0].instances.length + cells[1].instances.length], [['C'], 0]);
});

test('Dateien laden: Ein anderes Skript desselben Namens wird nur nach Rückfrage ersetzt', async () => {
  const { m, s } = await world(), asked = [], ask = (answer) => async (name) => { asked.push(name); return answer; };
  assert.deepEqual(await m.loadFiles([file('A.pine', 'a1'), file('B.pine', 'b1')], s, ask(false)), { names: ['A', 'B'], error: '' });
  assert.deepEqual(asked, []);                                                      // unverändert: nichts zu fragen
  assert.deepEqual((await m.loadFiles([file('A (1).pine', 'a2')], s, ask(false))).names, []);
  assert.equal(s.text('A'), 'a1');
  await m.loadFiles([file('A (1).pine', 'a2')], s, ask(true));
  assert.deepEqual([s.text('A'), asked, globalThis.SAVED.at(-1)[0]], ['a2', ['A', 'A'], 'scripts/A']);
});
