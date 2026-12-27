/* Spinnennetz-Suche: Rechnen und Zeichnen ohne Browser. Aufruf: node --test tests/net.test.js */
const test = require('node:test');
const assert = require('node:assert/strict');
const L = require('../docs/logic.js');
const N = require('../docs/net.js');

const NET = [75, null, 20, 60, null, 100];
/* Eine Aktie mit diesen Rängen auf den sechs Achsen, in der Reihenfolge von logic.js */
const FIELDS = ['rk_val', 'rk_grf', 'rk_gr', 'rk_roce', 'rk_bal', 'rk_pay'];
const stock = (ticker, ranks, mcap) => FIELDS.reduce((r, k, i) => Object.assign(r, { [k]: ranks[i] }), { ticker, mcap_usd: mcap });

test('jeder Griff zeigt dorthin, wo sein Wert liegt', () => {
  assert.equal(N.N, L.AXES.length);
  for (let i = 0; i < N.N; i++) {
    for (let v = 0; v <= 100; v += N.STEP) {
      const [x, y] = N.point(i, N.radius(v));
      assert.equal(N.axisAt(x, y), i);
      assert.equal(N.valueAt(i, x, y, 'like'), v, `Achse ${i}, Rang ${v}`);
      assert.equal(N.valueAt(i, x, y, 'min'), v === 0 ? null : v, `Achse ${i}, mindestens ${v}`);
    }
    const [cx, cy] = N.point(i, 0), [fx, fy] = N.point(i, 400);
    assert.equal(N.valueAt(i, cx, cy, 'like'), null);                          // ganz innen: egal
    assert.equal(N.valueAt(i, fx, fy, 'min'), 100);                            // weit draußen: höchster Rang
  }
});

test('Werte rasten in Fünferschritten ein, Unsinn wird zu „any“', () => {
  assert.deepEqual([72, 73, 101, 0, -5, NaN, null, undefined, '50'].map((v) => N.clean(v, 'like')), [70, 75, 100, 0, null, null, null, null, null]);
  assert.equal(N.clean(0, 'min'), null);                                       // mindestens 0 ist keine Bedingung
  assert.equal(N.clean(2, 'min'), null);
  assert.deepEqual(N.norm(null, 'min'), N.blank());
  assert.deepEqual(N.norm([51, 200], 'min'), [50, 100, null, null, null, null]);
});

test('Wörter an den Achsen', () => {
  assert.deepEqual([N.word(null, 'min'), N.word(60, 'min'), N.word(60, 'like'), N.word(0, 'like')], ['any', 'from 60', '60', '0']);
});

test('die Vorlagen passen auf die Achsen und sind echte Bedingungen', () => {
  assert.ok(N.PRESETS.length >= 3);
  N.PRESETS.forEach((p) => {
    assert.ok(p.name && L.netSet(p.net), p.name);
    assert.deepEqual(N.norm(p.net, 'min'), p.net, p.name);
  });
});

test('Zeichnung: ein Griff je Achse, mit Namen und Wert für Vorleseprogramme', () => {
  const svg = N.svg(N.norm(NET, 'min'), 'min');
  assert.equal(svg.match(/role="slider"/g).length, N.N);
  L.AXES.forEach((a) => assert.ok(svg.includes(`aria-label="${a.name}"`), a.name));
  assert.equal(svg.match(/aria-valuetext="any"/g).length, 2);
  assert.ok(svg.includes('aria-valuenow="75" aria-valuetext="from 75"'));
  assert.equal(svg.match(/class="knob off"/g).length, 2);
  assert.ok(!/NaN|undefined/.test(svg));
  assert.ok(N.svg(N.blank(), 'like').includes('<path class="area" d=""/>'));   // ohne Vorgabe keine Fläche
});

test('Regler: im Ähnlich-Modus liegt „any“ links von 0', () => {
  const like = N.rowsHtml(N.norm([0], 'like'), 'like'), min = N.rowsHtml(N.norm(NET, 'min'), 'min');
  assert.equal(like.match(/type="range"/g).length, N.N);
  assert.ok(like.includes('min="-5" max="100" step="5" value="0" aria-valuetext="0"') && like.includes('value="-5" aria-valuetext="any"'));
  assert.ok(min.includes('min="0" max="100" step="5" value="75" aria-valuetext="from 75"'));
});

test('Reihenfolge der Treffer: „Mindestens“ nach dem mittleren Rang der gefragten Achsen, „Ähnlich“ nach der Nähe', () => {
  const rows = [stock('A', [90, 10, 10, 10, 10, 10], 1), stock('B', [60, 95, 95, 95, 95, 95], 1), stock('C', [60, 50, 50, 50, 50, 50], 9), stock('D', [null, 99, 99, 99, 99, 99], 1)];
  const names = (net, mode) => N.rank(rows, net, mode).map((x) => x.row.ticker).join('');
  assert.equal(names([50, null, null, null, null, null], 'min'), 'ACB');       // gleich gut: das größere Unternehmen zuerst, ohne Wert gar nicht
  assert.equal(names([60, 50, 50, 50, 50, 50], 'like'), 'CAB');
  assert.equal(N.rank(rows, [60, 50, 50, 50, 50, 50], 'like')[0].score, 100);
  assert.equal(names(null, 'min'), 'DBCA');                                    // ohne Vorgabe zählen alle Achsen mit Wert
  assert.equal(N.strength(stock('E', [50, 50, 50, null, null, null], 1), null), null);   // drei Werte sind zu wenig für ein Urteil
});

test('das kleine Netz: Umriss immer, Fläche nur mit Werten, Wunschprofil gestrichelt', () => {
  assert.equal(N.finger([null, null, null, null, null, null], 34).match(/<path/g).length, 1);
  const full = N.finger([50, 60, 70, 80, 90, 100], 34), wish = N.finger([50, 60, 70, 80, 90, 100], 34, [50, 50, 50, null, null, null]);
  assert.equal(full.match(/<path/g).length, 2);
  assert.ok(!full.includes('class="w"') && wish.includes('class="w"'));
  assert.ok(!/NaN/.test(full + wish));
});
