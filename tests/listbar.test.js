/* Leiste zum Durchblättern der Listen im Chart (chart/list-bar.js): welche Liste gezeigt wird. */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const list = (id, ...symbols) => ({ id, title: id, items: symbols.map((symbol) => ({ symbol })) });
const LISTS = [list('owned'), list('value', 'ADBE', 'SNDK'), list('long'), list('short', 'TSLA', 'SNDK')];
/* util.js gibt es erst im gebauten Chart vollständig. Die Auswahl der Liste braucht davon nichts, deshalb ohne diese Zeile laden. */
const source = fs.readFileSync(path.join(__dirname, '../chart/list-bar.js'), 'utf8').replace(/^import .*util\.js';$/m, '');
const load = () => import('data:text/javascript;charset=utf-8,' + encodeURIComponent(source));

test('eine gewählte Liste bleibt, auch wenn die gezeigte Aktie nicht darin steht oder die Liste leer ist', async () => {
  const { listFor } = await load();
  assert.equal(listFor(LISTS, 'short', 'ADBE', false).id, 'short');
  assert.equal(listFor(LISTS, 'long', 'ADBE', false).id, 'long');
});

test('eine neue Aktie lässt die Liste stehen, wenn sie darin steht, sonst gilt die erste mit ihr', async () => {
  const { listFor } = await load();
  assert.equal(listFor(LISTS, 'short', 'SNDK', true).id, 'short');
  assert.equal(listFor(LISTS, 'short', 'ADBE', true).id, 'value');
  assert.equal(listFor(LISTS, 'short', 'KO', true).id, 'short');
});

test('ohne gültige Wahl gilt die Liste mit der Aktie, sonst die erste mit Inhalt', async () => {
  const { listFor } = await load();
  assert.equal(listFor(LISTS, 'weg', 'TSLA', true).id, 'short');
  assert.equal(listFor(LISTS, '', 'KO', false).id, 'value');
  assert.equal(listFor([list('owned')], '', 'KO', true), null);
});

test('der Wechsel in eine Liste ohne die gezeigte Aktie springt zu ihrer ersten', async () => {
  const { firstOf } = await load();
  assert.equal(firstOf(LISTS[3], 'ADBE'), 'TSLA');
  assert.equal(firstOf(LISTS[3], 'SNDK'), null);
  assert.equal(firstOf(LISTS[2], 'ADBE'), null);
  assert.equal(firstOf(null, 'ADBE'), null);
});
