// Ersetzt in der Online-Fassung das Programm auf dem Mac (server/server.py): dieselben Abfragen, beantwortet im Browser.
// Kurse kommen aus den Dateien des täglichen Laufs, alles Eigene liegt im Speicher des Browsers und, wenn angemeldet, im Konto.
import C from './screener/chartdata.js';
import T from './screener/trades.js';
import W from './screener/watchlists.js';
import { exchangeOf, find, group, unpack, windows } from './bars.js';

const DATA = '../data/bars/';
export const store = C.createStore(localStorage);
const trades = T.createStore(localStorage);
const layoutKey = () => (Math.min(innerWidth, innerHeight) < 640 ? 'schmal' : 'breit');
const key = layoutKey(); // bleibt für diesen Besuch gleich, auch wenn jemand das Gerät dreht

let touch = () => {};
/** Wird nach jeder Änderung gerufen, die ins Konto soll. */
export const onTouch = (fn) => { touch = fn; };

// ---------- Kurse ----------

let index = null;
function loadIndex() {
    index ??= fetch(`${DATA}index.json`, { cache: 'no-cache' }).then((r) => {
        if (!r.ok) throw new Error('Die Kursdaten für den Online-Chart liegen noch nicht vor. Sie entstehen mit dem nächsten täglichen Lauf.');
        return r.json();
    }).then((d) => ({ ...d, by: new Map(d.rows.map((r) => [r[0], r])) }));
    index.catch(() => { index = null; });
    return index;
}
/** Verzeichnis als Map, leer solange es nicht geladen werden konnte. */
export const directory = () => loadIndex().then((d) => d, () => ({ date: null, rows: [], by: new Map() }));

const files = new Map();
async function load(symbol) {
    const { by, date } = await loadIndex();
    if (!by.has(symbol)) throw new Error(`${symbol} gibt es online nicht. Verfügbar sind die Aktien des Screeners.`);
    if (!files.has(symbol)) {
        const p = fetch(`${DATA}${symbol.replace(/[^A-Za-z0-9.\-]/g, '_').slice(0, 24)}.bin?v=${date}`).then(async (r) => {
            if (!r.ok) throw new Error(`Keine Kurse zu ${symbol}`);
            const file = await new Response(r.body.pipeThrough(new DecompressionStream('gzip'))).json();
            return { file, series: unpack(file, symbol) };
        });
        p.catch(() => files.delete(symbol));
        files.set(symbol, p);
    }
    return files.get(symbol);
}

async function bars(q) {
    const tf = q.get('tf') ?? 'D';
    let out = group((await load(q.get('symbol'))).series, tf);
    if (q.has('from')) out = out.filter((b) => b[0] >= Number(q.get('from')));
    if (q.has('to')) out = out.filter((b) => b[0] <= Number(q.get('to')));
    if (q.has('limit')) out = out.slice(-Math.max(1, Number(q.get('limit'))));
    return out;
}

async function info(symbol) {
    const { file, series } = await load(symbol);
    const { timezone, session, name: exchange } = exchangeOf(symbol);
    const last = series.bars.slice(-63);
    const averageVolume = Math.round(last.reduce((sum, b) => sum + b[5], 0) / last.length) || null;
    const own = store.get().float[symbol];
    const float = own ?? file.f ?? file.s;
    const floatSource = own ? 'manuell' : file.f ? 'yahoo' : file.s ? 'aktienanzahl' : null;
    return {
        symbol, name: file.n, currency: file.cur, exchange, timezone, session, priceHint: last.at(-1)[4] < 1 ? 4 : 2, type: 'EQUITY',
        float, floatSource, sharesOutstanding: file.s, averageVolume,
        // Yahoo verwechselt bei mehreren Aktiengattungen gelegentlich die Stückzahlen (wie implausible in server.py)
        floatWarning: floatSource === 'yahoo' && Boolean((file.s && (float > file.s * 1.001 || float < file.s * 0.01)) || averageVolume > float),
    };
}

const toHit = ([symbol, name]) => ({ symbol, name, exchange: exchangeOf(symbol).name, type: 'EQUITY' });

// ---------- Eigenes: Zeichnungen, Skripte, Float, Layout ----------

const fileKey = (t) => t.replaceAll('^', '_IDX_').replaceAll('=', '_EQ_').replaceAll('&', '_AND_'); // wie in app.js
function save(change, quiet) {
    const res = store.update((d) => { change(d); return { data: C.sanitize(d) }; });
    if (!res.saved) throw new Error('Der Speicher dieses Browsers ist voll oder gesperrt.');
    if (!quiet) touch();
    return { ok: true };
}

const ROUTES = {
    'GET bars': (_, q) => bars(q),
    'GET info': (_, q) => info(q.get('symbol')),
    'GET calendar': async (_, q) => windows((await load(q.get('symbol'))).series, q.get('symbol'), Number(q.get('from')), Number(q.get('to'))),
    'GET search': async (_, q) => find((await loadIndex()).rows, q.get('q') ?? '').map(toHit),
    'GET trades': () => ({ trades: T.evaluate(trades.get().trades).trades }),
    'GET drawings': () => store.get().zeichnungen,
    'PUT drawings': (symbol, _, text) => save((d) => { d.zeichnungen[fileKey(symbol)] = JSON.parse(text); }),
    'GET scripts': () => Object.entries(store.get().skripte).map(([name, script]) => ({ name, script })),
    'PUT scripts': (name, _, text) => {
        if (!C.validScript(name)) throw new Error('Ungültiger Skriptname (Buchstaben, Ziffern, Leerzeichen, Klammern und - + _ . , & %)');
        return save((d) => { d.skripte[name] = text; });
    },
    'DELETE scripts': (name) => save((d) => { delete d.skripte[name]; }),
    'PUT float': (symbol, _, text) => { save((d) => { d.float[symbol] = JSON.parse(text).float; }); return info(symbol); },
    'GET state': () => JSON.parse(store.get().layout[key] ?? 'null'),
    // Das Layout ändert sich bei jedem Verschieben. Es wandert erst mit dem nächsten Abgleich ins Konto, nicht einzeln.
    'PUT state': (_, __, text) => save((d) => { d.layout[key] = text; }, true),
};

export async function api(path, { method = 'GET', body } = {}) {
    const url = new URL(path, 'https://x/');
    const [name, ...rest] = url.pathname.slice(1).split('/');
    const route = ROUTES[`${method} ${name}`];
    if (!route) throw new Error(`Unbekannte Abfrage: ${name}`);
    return route(decodeURIComponent(rest.join('/')), url.searchParams, body);
}

/** Änderungen aus einem anderen Tab, meist dem Screener. owner: Dort hat sich jemand abgemeldet oder ein anderes Konto angemeldet. */
export function watchStorage({ lists, drawings, trades: onTrades, owner }) {
    const uid = (text) => { try { return JSON.parse(text)?.uid ?? ''; } catch { return ''; } };
    addEventListener('storage', (e) => {
        if (e.key === null || (e.key === C.OWN && uid(e.oldValue) && uid(e.oldValue) !== uid(e.newValue))) { owner(); return; }
        if (e.key === null || e.key === W.KEY) lists();
        if (e.key === null || e.key === T.KEY) onTrades();
        if (e.key === null || e.key === C.KEY) drawings();
    });
}
export const scriptsOf = (d) => JSON.stringify(d.skripte);
export const layoutOf = (d) => d.layout[key];
export { C as chartData, trades as tradeStore };
