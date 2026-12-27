/* Helles Farbschema des Online-Charts: Umstellung gespeicherter Layouts. Aufruf: node --test tests/charttheme.test.js */
const test = require('node:test');
const assert = require('node:assert/strict');

/* Ein Layout, wie es die dunkle Fassung gespeichert hat, auf das Nötige gekürzt */
const dark = () => ({
  v: 1, layout: '2v', charts: [{
    symbol: 'SAP.DE', timeframe: 'D', drawings: [{ id: 'd1' }], natives: ['volume'], watermark: true,
    rendererConfig: {
      layout: { background: '#0B0E14', textColor: '#8A93A6', fontFamily: 'Sofia Sans', fontSize: 12 },
      grid: { vertLines: { color: '#151A23', visible: false }, horzLines: { color: '#151A23', visible: true } },
      crosshair: { color: '#5D6678' }, panes: { separatorColor: '#1E2430' }, priceScale: { borderColor: '#1E2430', mode: 'log' },
      candles: { upColor: '#089981', downColor: '#FFAA00', borderUpColor: 'rgba(8, 153, 129, 1)', wickDownColor: '#f23645', drawWick: true }
    }
  }]
});

test('ein dunkles Layout wird hell: Farben der Fläche fallen weg, alles andere bleibt', async () => {
  const { brighten } = await import('../chart/theme.js');
  const old = dark(), out = brighten(old), c = out.charts[0], r = c.rendererConfig;
  assert.deepEqual([c.symbol, c.timeframe, c.drawings, c.natives, out.layout, c.watermark], ['SAP.DE', 'D', [{ id: 'd1' }], ['volume'], '2v', false]);
  assert.deepEqual(r.layout, { fontSize: 12 });
  assert.deepEqual(r.grid, { vertLines: { visible: false }, horzLines: { visible: true } });
  assert.deepEqual(r.priceScale, { mode: 'log' });
  assert.ok(!('crosshair' in r) && !('panes' in r));
  assert.deepEqual(r.candles, { downColor: '#FFAA00', drawWick: true });        // selbst gewählte Kerzenfarben bleiben
  assert.deepEqual(old, dark());                                               // die Eingabe bleibt unberührt
});

test('helle Layouts und Unbekanntes gehen unverändert durch', async () => {
  const { brighten } = await import('../chart/theme.js');
  const light = dark();
  light.charts[0].rendererConfig.layout.background = 'rgb(255, 255, 255)';
  assert.deepEqual(brighten(light), light);
  assert.deepEqual(brighten(brighten(dark())), brighten(dark()));               // ein zweites Mal ändert nichts mehr
  [null, undefined, {}, { charts: 'x' }].forEach((x) => assert.equal(brighten(x), x));
  const bare = { charts: [null, {}, { rendererConfig: {} }, { rendererConfig: { layout: { background: 'transparent' } } }] };
  assert.deepEqual(brighten(bare), bare);
});

test('Vorgaben des vorigen hellen Schemas weichen den heutigen, Selbstgewähltes bleibt', async () => {
  const { brighten } = await import('../chart/theme.js');
  const config = { layout: { background: '#FFFFFF', textColor: '#66666B', fontFamily: '-apple-system, BlinkMacSystemFont, Inter, sans-serif', fontSize: 12 },
    grid: { vertLines: { color: '#F0F0F3', visible: true } }, candles: { upColor: '#1C8238', downColor: '#FFAA00', wickUpColor: 'rgba(28, 130, 56, .5)' } };
  const out = brighten({ charts: [{ symbol: 'KO', rendererConfig: config }] }).charts[0];
  assert.deepEqual(out, { symbol: 'KO', rendererConfig: { layout: { background: '#FFFFFF', fontSize: 12 }, grid: { vertLines: { visible: true } }, candles: { downColor: '#FFAA00' } } });
});

test('das Schema ist hell und nutzt die Farben des Dashboards', async () => {
  const { theme } = await import('../chart/theme.js');
  const css = require('node:fs').readFileSync(require('node:path').join(__dirname, '../docs/app.css'), 'utf8');
  const token = (name) => new RegExp(`--${name}:\\s*(#[0-9A-Fa-f]{6})`).exec(css)[1].toUpperCase();
  assert.equal(theme.background, '#FFFFFF');
  assert.deepEqual([theme.upColor, theme.downColor, theme.ui.accent], [token('up'), token('down'), token('brand')]);
  assert.deepEqual([theme.ui.tokens.up, theme.ui.tokens.down], [token('pos'), token('neg')]);
});
