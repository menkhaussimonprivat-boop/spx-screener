import { VelaWorkspace } from '@luxalgo/vela/workspace';
import { DataUnavailableError } from '@luxalgo/vela';
import { registerIcon, registerSidePanel, registerWidgetAction } from '@luxalgo/vela/plugin';
import { PineWorkerEngine } from '@luxalgo/vela-pinets';
import { api, ask } from './util.js';
import { createSearch } from './search.js';
import { mountStockPanel } from './stock-panel.js';
import { mountPinePanel } from './pine-panel.js';
import { createScripts, openScripts } from './scripts.js';
import './vwap-tool.js';
import T from './screener/trades.js';
import { refresh as refreshTrades, setupTrades, showTrades, withoutTrades } from './trades.js';
import { setupLists, toYahoo as yahooTicker } from './lists.js';
import { createAccount } from './account-panel.js';
import { createDiary } from './diary-sync.js';
import { takeOver } from './tabs.js';
import { mountHead } from './head.js';
import { mountListBar } from './list-bar.js';
import { brighten, theme } from './theme.js';
import { directory, layoutOf, scriptsOf, watchStorage } from './online.js';

// Eine Adresse für alles: Google lässt die Anmeldung nur von localhost zu, nicht von 127.0.0.1.
if (!ONLINE && location.hostname === '127.0.0.1') {
    location.replace(location.href.replace('127.0.0.1', 'localhost'));
    await new Promise(() => {}); // hier nichts mehr laden
}


const INTRADAY = ONLINE ? [] : ['1', '5', '15', '30', '60', '240']; // online gibt es nur die Tageskerzen des täglichen Laufs
const TIMEFRAMES = [...INTRADAY, 'D', 'W', 'M'];
const FINEST = ONLINE ? '1D' : '1';
const ALIAS = { '1D': 'D', '1W': 'W', '1M': 'M', '1d': 'D', '1w': 'W', '1h': '60', '4h': '240', '1m': '1', '5m': '5', '15m': '15', '30m': '30' };
const TYPE = { EQUITY: 'stock', ETF: 'fund', MUTUALFUND: 'fund', INDEX: 'index', CURRENCY: 'forex', CRYPTOCURRENCY: 'crypto', FUTURE: 'futures' };

export const tickerOf = (symbol) => String(symbol ?? '').replace(/^yahoo:/i, '').toUpperCase();

// Aus dem Screener öffnet sich der Chart oft in einem neuen Tab. Der ältere speichert dann noch und hört auf, sonst überschriebe er das Layout.
let ws;
let lists;
let diary = null;
let away = false;
const writes = new Set(); // laufende Speichervorgänge
const pending = new Map(); // Zeichnungen, die gleich gespeichert werden
await takeOver(async () => { flush(); away = true; await Promise.all([...writes, lists?.stop(), diary?.stop()]); });

// Ein neuer Stand aus dem Konto. Zeichnungen und Skripte gelten sofort, das Layout liest der Chart nur beim Laden.
function onChartData(before, now) {
    if (!ws) return;
    if (freshLogin && (scriptsOf(before) !== scriptsOf(now) || layoutOf(before) !== layoutOf(now))) { restart(); return; }
    if (scriptsOf(before) !== scriptsOf(now)) scripts.replace(now.skripte);
    reloadDrawings();
}
let freshLogin = false;
document.addEventListener('cs:account', () => { if (lists?.session.status().sync === 'ok') freshLogin = false; });
/** Neu laden, ohne dass dieser Tab vorher noch etwas speichert. */
function restart() { away = true; location.reload(); }

lists = await setupLists({ onError: (text) => ws?.toast(text, 'error', 8000), onChartData, onTrades: () => refreshTrades() }).catch((e) => {
    document.body.textContent = `The lists could not be loaded (${e.message}). ${ONLINE ? 'Please reload the page. The browser has to be allowed to store website data.' : 'After an update, close the terminal window and open start.command again.'}`;
    throw e;
});
let [stored, drawingStore, savedScripts] = await Promise.all([api('state'), api('drawings'), api('scripts')]);
const scripts = createScripts({ initial: savedScripts, cell: () => ws.active, cells: () => ws.cells() });
// Der Chart malt seine Schrift selbst und wartet nicht auf nachgeladene, sie muss also vorher da sein.
if (ONLINE) await Promise.race([document.fonts.load('13px "Hanken Grotesk"').catch(() => {}), new Promise((r) => { setTimeout(r, 1500); })]);

// ---------- Datenquelle ----------

const infoCache = new Map();
export const getInfo = (ticker) => {
    if (!infoCache.has(ticker)) {
        const p = api(`info?symbol=${encodeURIComponent(ticker)}`);
        p.catch(() => infoCache.delete(ticker));
        infoCache.set(ticker, p);
    }
    return infoCache.get(ticker);
};

// Fehlen Kurse, bliebe der Chart sonst leer, ohne den Grund zu nennen.
let trouble = '';
function complain(text) {
    if (text === trouble) return;
    trouble = text;
    ws?.toast(text, 'error', 10000);
    setTimeout(() => { trouble = ''; }, 10000);
}

const yahoo = {
    async getBars(ticker, timeframe, range = {}) {
        const tf = ALIAS[timeframe] ?? timeframe;
        if (!TIMEFRAMES.includes(tf)) throw new DataUnavailableError({ reason: 'timeframe', finest: FINEST, default: '1D' });
        const q = new URLSearchParams({ symbol: tickerOf(ticker), tf });
        for (const k of ['from', 'to', 'limit']) if (range[k] != null) q.set(k, range[k]);
        const rows = await api(`bars?${q}`).catch((e) => { complain(e.message); throw e; });
        return rows.map(([time, open, high, low, close, volume]) => ({ time, open, high, low, close, volume }));
    },
    async listSymbols() {
        if (ONLINE) return (await directory()).rows.map(([ticker, description]) => ({ ticker, description, type: 'stock' }));
        const items = new Map(lists.all().flatMap((l) => l.items).map((w) => [w.symbol, w]));
        return [...items.values()].map((w) => ({ ticker: w.symbol, description: w.name, type: TYPE[w.type] ?? 'stock' }));
    },
    async getSymbolInfo(ticker) {
        const i = await getInfo(tickerOf(ticker));
        const facts = {
            // tickerid mit yahoo: davor, damit request.security(syminfo.tickerid, …) wieder hier landet
            ticker: i.symbol, tickerid: `yahoo:${i.symbol}`, main_tickerid: `yahoo:${i.symbol}`, prefix: 'yahoo', root: i.symbol,
            description: i.name, type: TYPE[i.type] ?? 'stock', currency: i.currency ?? '',
            timezone: i.timezone, mintick: 10 ** -i.priceHint, pricescale: 10 ** i.priceHint, minmov: 1,
            timeframes: { finest: FINEST, default: '1D', list: [...INTRADAY, '1D', 'W', '1M'] },
        };
        if (i.session) facts.session = i.session;
        // stehen in Pine als syminfo.shares_outstanding_float / _total bereit
        if (i.float) facts.shares_outstanding_float = i.float;
        if (i.sharesOutstanding) facts.shares_outstanding_total = i.sharesOutstanding;
        return facts;
    },
    async getCalendar(ticker, range) {
        const q = new URLSearchParams({ symbol: tickerOf(ticker), from: range.from, to: range.to });
        return (await api(`calendar?${q}`)) ?? [];
    },
    info: () => ({ name: 'yahoo', displayName: 'Yahoo', supportedTimeframes: [...INTRADAY, '1D', 'W', '1M'] }),
};

// ---------- Eigene Bedienelemente ----------

const svg = (d) => `<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${d}</svg>`;
registerIcon('cs-search', svg('<circle cx="11" cy="11" r="6.5"/><path d="M16 16l4.5 4.5"/>'));
registerIcon('cs-stock', svg('<path d="M4 5h16M4 12h16M4 19h10"/>'));
registerIcon('cs-insights', svg('<path d="M5 20V11M12 20V4M19 20v-6"/>'));
registerIcon('cs-pine', svg('<path d="M8 7l-5 5 5 5M16 7l5 5-5 5"/>'));

// TradingView-Börsenkürzel in Skripten auf Yahoo-Ticker umschreiben ("XETR:SAP" -> "SAP.DE").
// Ohne das bliebe nur "SAP" übrig, und das ist bei Yahoo die US-Notierung in Dollar.
const SUFFIX = {
    XETR: '.DE', FWB: '.F', VIE: '.VI', MIL: '.MI', SIX: '.SW', LSE: '.L', BME: '.MC', OMXSTO: '.ST', OMXCOP: '.CO', OMXHEX: '.HE',
    OSL: '.OL', GPW: '.WA', TSX: '.TO', ASX: '.AX', NSE: '.NS', NASDAQ: '', NYSE: '', AMEX: '', BATS: '',
    EURONEXT: '.EURONEXT', // mehrdeutig (.PA, .AS, .BR, .LS): ergibt bewusst na statt der falschen Aktie
};
const toYahoo = (src) => src.replace(new RegExp(`(["'])(${Object.keys(SUFFIX).join('|')}):([A-Z0-9.]+)\\1`, 'g'), (_, q, ex, t) => q + t + SUFFIX[ex] + q);
class YahooPineEngine extends PineWorkerEngine {
    prepare(source, id) { return super.prepare(toYahoo(source), id); }
}

diary = !ONLINE && lists.session ? createDiary({ session: lists.session, cloud: lists.cloud, applyTrades: lists.applyTrades, changed: () => refreshTrades() }) : null;
setupTrades({ getInfo, tickerOf, changed: () => diary?.sync() });

// Verzeichnis des täglichen Laufs: [Kürzel, Name, ISIN, Tagesveränderung, bei Zweitnotierungen die Hauptbörse]
const listed = ONLINE ? (await directory()).by : new Map();
if (ONLINE) T.addTwins([...listed.values()].filter((r) => r[4]).map((r) => [r[4], r[0]])); // Trades erscheinen auf allen Notierungen
/** Die Seite im Screener gibt es je Aktie nur für die Hauptbörse. HOME gilt, solange das Verzeichnis die Zweitnotierung nicht kennt. */
const HOME = { SAP: 'SAP.DE', NVO: 'NOVO-B.CO', JD: '9618.HK' };
const homeOf = (ticker) => listed.get(ticker)?.[4] ?? HOME[ticker] ?? ticker;
/** Das Kürzel, für das es Kurse gibt: die Notierung selbst, sonst die Hauptbörse. */
const priced = (ticker) => (!ONLINE || listed.has(ticker) ? ticker : HOME[ticker] ?? ticker);
const goTo = (ticker) => ws.active.chart.setMarket({ symbol: `yahoo:${priced(ticker)}` });
const search = createSearch({
    // list: 'owned' oder 'watch' aus „+ Aktie“; ohne Angabe (freie Suche) kommen nur neue Aktien in die Watchlist
    onPick: (hit, list) => {
        goTo(hit.symbol);
        lists.add(hit, list);
    },
});
const account = lists.session ? createAccount(lists.session, diary, { onLogin: () => { freshLogin = true; }, onLogout: () => { try { sessionStorage.removeItem('screener-folge'); } catch { /* gesperrt */ } restart(); } }) : null;

registerWidgetAction({ id: 'cs.search', target: 'topbar', align: 'left', mobile: 'menu', label: 'Search stocks', icon: 'cs-search', run: () => search.open() });
// Sprung zum Screener und zurück. Mit charts= erfährt er vom Programm auf dem Mac und zeigt auf der Aktienseite auch dafür einen Knopf.
const SCREENER = ONLINE ? new URL('../', location.href).href : 'https://menkhaussimonprivat-boop.github.io/spx-screener/';
const PORT = ONLINE ? '' : `&charts=${location.port}`;
/** Auf dem Handy im selben Tab, dort führt die Zurück-Geste wieder hierher. Am PC bleiben Chart und Screener nebeneinander offen. */
const onPhone = () => ONLINE && !!document.querySelector('.vela-workspace[data-layout=mobile]');
const visit = (hash) => {
    const url = `${SCREENER}#${hash}${PORT}`;
    if (onPhone()) location.href = url; else window.open(url, 'aktien-screener')?.focus();
};
/**
 * Kam der Chart auf dem Handy von genau dieser Aktienseite, geht es dorthin zurück, sonst läge sie doppelt im Verlauf.
 * In einem eigenen Tab gibt es kein Zurück: Ist die Seite nach einem Moment noch da, öffnet sie die Aktienseite selbst.
 */
const openInsights = (ticker) => {
    const home = homeOf(ticker);
    const hash = `aktie=${encodeURIComponent(home)}`;
    if (!onPhone() || homeOf(history.state?.aktie) !== home || !document.referrer.startsWith(SCREENER) || history.length < 2) { visit(hash); return; }
    const timer = setTimeout(() => visit(hash), 700);
    addEventListener('pagehide', () => clearTimeout(timer), { once: true });
    history.back();
};
const openTrade = (ticker) => visit(`trade=${encodeURIComponent(ticker)}`);
window.name = ONLINE ? 'charting-online' : 'charting'; // unter diesem Namen findet der Screener diesen Tab wieder
/** Die Aktie aus der Adresse (#aktie=AAPL) oder ''. */
function fromHash() {
    const hit = /^#aktie=([^&]+)/.exec(location.hash);
    if (!hit) return '';
    let ticker = '';
    try { ticker = yahooTicker(decodeURIComponent(hit[1]).toUpperCase()); } catch { /* unlesbare Adresse */ }
    if (!/^[A-Z0-9^][A-Z0-9.\-=^&_]{0,23}$/.test(ticker)) ticker = '';
    else ticker = priced(ticker);
    history.replaceState(ticker ? { aktie: ticker } : null, '', location.pathname); // ohne #aktie, sonst käme die Aktie bei jedem Neuladen zurück
    return ticker;
}
const wanted = fromHash();

const shownTicker = () => tickerOf(ws.active.chart.market.symbol);
registerWidgetAction({ id: 'cs.insights', target: 'topbar', align: 'left', mobile: 'menu', label: 'Insights', icon: 'cs-insights', run: () => openInsights(shownTicker()) });
const overwrite = (n) => ask({ title: `“${n}”?`, text: 'A script with this name already exists.', ok: 'Overwrite' });
registerWidgetAction({ id: 'cs.scripts', target: 'topbar', align: 'left', mobile: 'bar', label: 'My scripts', icon: 'cs-pine', run: (ctx) => openScripts({ scripts, overwrite, edit: () => ctx.togglePanel('cs.pine', true) }) });
const paintHead = mountHead({
    back: () => openInsights(shownTicker()), openSearch: () => search.open(), getInfo,
    async change(ticker) {
        const last = await api(`bars?symbol=${encodeURIComponent(ticker)}&tf=D&limit=2`);
        return last.length > 1 ? last[1][4] / last[0][4] - 1 : null;
    },
});
const listBar = mountListBar({
    all: () => lists.all(), goTo, toChart: (t) => priced(yahooTicker(t)),
    change: ONLINE ? (t) => { const v = listed.get(t)?.[3]; return v == null ? null : v / 100; } : null, // steht online schon im Verzeichnis
});
registerSidePanel({
    id: 'cs.stock', title: 'Watchlist & Float', icon: 'cs-stock', order: 5, width: 300, resizable: true,
    mount: (ctx, body) => mountStockPanel(ctx, body, { getInfo, infoCache, goTo: (t, list) => { if (list) listBar.use(list); goTo(t); }, openSearch: (list) => search.open('', list), openInsights, openTrade, lists, account, tickerOf }),
});
registerSidePanel({
    id: 'cs.pine', title: 'Pine editor', icon: 'cs-pine', order: 6, width: 460, minWidth: 320, maxWidth: 900, resizable: true, maximizable: true,
    mount: (ctx, body) => mountPinePanel(ctx, body, scripts, overwrite),
});

// ---------- Speichern im Projektordner ----------

const put = (path, text) => {
    if (away) return;
    // keepalive lässt das Speichern beim Schließen des Tabs zu Ende laufen (Browser erlauben dafür bis 64 KB)
    const p = api(path, { method: 'PUT', body: text, keepalive: text.length < 60_000 })
        .catch((e) => ws?.toast(`Saving failed: ${e.message}`, 'error', 8000)).finally(() => writes.delete(p));
    writes.add(p);
};
const storage = {
    get: () => (stored ? JSON.stringify(brighten(stored)) : null),
    set: (_key, value) => { put('state', withoutTrades(value)); },
};

ws = new VelaWorkspace('#app', {
    layout: '1',
    symbol: `yahoo:${wanted || 'SAP.DE'}`,
    timeframe: 'D',
    timeframes: TIMEFRAMES,
    bars: 5000, // so viele Balken sehen Pine-Skripte sofort, ältere lädt der Chart beim Zurückscrollen
    providers: { yahoo: () => yahoo },
    engines: { pine: () => new YahooPineEngine() },
    indicators: savedScripts.map((s) => ({ name: s.name, script: s.script, language: 'pine', enabled: false })),
    drawings: { clearOnSymbolChange: true },
    sync: { drawings: true },
    symbolMenuFromKey: false, // die eingebaute Suche kennt auf dem Mac nur die Watchlist, unsere sucht bei Yahoo
    topbar: { left: ['cs.search', 'cs.insights', 'timeframes', 'style', 'layout', 'indicators', 'cs.scripts', 'undo-redo'] },
    timezone: 'exchange',
    theme,
    watermark: false,
    settings: { hidden: ['canvas.theme', 'status-line.logo'] }, // es gibt nur das helle Schema
    locale: 'en',
    messages: { // Texte der Bibliothek ohne Mittelpunkte und Großbuchstaben
        'widget.indicatorPicker.onChart': 'In the chart: {count}', 'chart.marks.cluster': '{label}, {count}', 'widget.watermark.mark': '{symbol}, {timeframe}',
        'drawing.measure.headline': '{move} ({percent}%)', 'drawing.position.header': '{direction, select, long {Long} other {Short}}, risk/reward {ratio}', 'drawing.position.lossSize': 'Loss {loss}, size {size}',
        'drawing.toolbar.section.elliottWaves': 'Elliott', 'drawing.toolbar.section.harmonics': 'Harmonic', // ein Wort, siehe .vela-dtb-flyout in app.css
        'workspace.alerts.drawerTitle': '{source}: {title}', 'workspace.alerts.row': '{source}, {time}: {title}, {message}',
    },
    live: !ONLINE,
    persist: true,
    storage,
    autofocus: true,
});

if (trouble) ws.toast(trouble, 'error', 10000); // schon beim Aufbau gescheitert

// ---------- Zeichnungen je Aktie ----------

function flush() {
    for (const [ticker, timer] of pending) {
        clearTimeout(timer);
        put(`drawings/${encodeURIComponent(ticker)}`, JSON.stringify(drawingStore[fileKey(ticker)]));
    }
    pending.clear();
}
const fileKey = (t) => t.replaceAll('^', '_IDX_').replaceAll('=', '_EQ_').replaceAll('&', '_AND_');
const wired = new WeakSet();

function wire(cell) {
    const chart = cell.chart;
    if (wired.has(chart)) return;
    wired.add(chart);
    showTrades(chart);
    let shown = tickerOf(chart.market.symbol);
    const restore = () => {
        const doc = drawingStore[fileKey(shown)];
        if (doc) chart.drawings.fromJSON(doc);
    };
    const label = async () => { // Name der Aktie für die Zeile oben links im Chart, siehe .vela-sl-meta in app.css
        const ticker = shown;
        const name = (await getInfo(ticker).catch(() => null))?.name ?? '';
        if (ticker === shown) cell.host.style.setProperty('--cs-name', JSON.stringify(name));
    };
    const save = () => {
        // während eines Symbolwechsels ist der Chart leer: dann nichts überschreiben
        if (tickerOf(chart.market.symbol) !== shown) return;
        drawingStore[fileKey(shown)] = chart.drawings.toJSON();
        // Online ist der Speicher sofort beschrieben, damit kein Abgleich mit dem Konto dazwischenkommt.
        if (ONLINE) { put(`drawings/${encodeURIComponent(shown)}`, JSON.stringify(drawingStore[fileKey(shown)])); return; }
        clearTimeout(pending.get(shown));
        const ticker = shown;
        pending.set(ticker, setTimeout(() => {
            pending.delete(ticker);
            put(`drawings/${encodeURIComponent(ticker)}`, JSON.stringify(drawingStore[fileKey(ticker)]));
        }, 400));
    };
    for (const ev of ['drawing:created', 'drawing:edited', 'drawing:removed', 'drawing:history']) chart.on(ev, save);
    chart.on('market:changed', ({ symbol }) => {
        const next = tickerOf(symbol);
        if (chart === ws.active.chart) { paintHead(next); listBar.show(next); }
        if (next === shown) return; // nur die Zeiteinheit hat gewechselt
        shown = next;
        restore();
        label();
    });
    restore();
    label();
}
/** Zeichnungen aus dem Speicher holen, nachdem ein anderes Gerät oder ein anderer Tab sie geändert hat. */
async function reloadDrawings() {
    const next = await api('drawings');
    for (const { chart } of ws.cells()) {
        const key = fileKey(tickerOf(chart.market.symbol));
        if (JSON.stringify(next[key]?.drawings ?? []) !== JSON.stringify(chart.drawings.toJSON().drawings)) chart.drawings.fromJSON(next[key] ?? { version: 1, drawings: [] });
    }
    drawingStore = next;
}
if (ONLINE) watchStorage({ lists: lists.repaint, drawings: reloadDrawings, trades: () => refreshTrades(), owner: restart });

ws.cells().forEach(wire);
ws.on('cell:created', () => ws.cells().forEach(wire));
const showHead = () => { paintHead(shownTicker()); listBar.show(shownTicker()); };
showHead();
ws.on('cell:active', showHead);
addEventListener('pagehide', flush);

if (wanted && wanted !== shownTicker()) goTo(wanted); // ein gespeichertes Layout öffnet erst seine eigene Aktie
addEventListener('hashchange', () => { const ticker = fromHash(); if (ticker) goTo(ticker); });

// Der Chart hat von Anfang an den Tastaturfokus. Der Rahmen dazu erscheint erst, wenn jemand wirklich mit der Tabulatortaste unterwegs ist.
addEventListener('keydown', (e) => { if (e.key === 'Tab') document.body.classList.add('cs-tab'); }, true);
addEventListener('pointerdown', () => document.body.classList.remove('cs-tab'), true);

// Buchstabe tippen öffnet die Suche, wie von TradingView gewohnt
addEventListener('keydown', (e) => {
    if (e.metaKey || e.ctrlKey || e.altKey || e.defaultPrevented || !/^[a-z0]$/i.test(e.key)) return;
    if (e.target.closest?.('input, textarea, select, [contenteditable], dialog, [role=dialog]') || document.querySelector('dialog[open]')) return;
    e.preventDefault();
    search.open(e.key.toUpperCase());
});

window.charting = { ws, lists }; // für die Browser-Konsole
