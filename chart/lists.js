// Watchlists und Owned-Liste, gemeinsam mit dem Aktien-Screener. Beide benutzen dieselbe Logik (web-src/screener/) und
// dasselbe Google-Konto. Ohne Anmeldung liegen die Listen nur in daten/konto.json auf diesem Rechner,
// online im Speicher des Browsers, den sich Chart und Screener dort teilen.
import W from './screener/watchlists.js';
import F from './screener/savedfilters.js';
import A from './screener/account.js';
import T from './screener/trades.js';
import './screener/cloud.js';
import './screener/firebase-config.js';
import { api } from './util.js';
import { chartData, directory, onTouch, store, tradeStore } from './online.js';

const { ScreenerCloud: C, SCREENER_FIREBASE: config } = window; // diese beiden Dateien melden sich nur als globale Namen an
export const OWNED = W.OWNED;
const DEFAULT = 'Watchlist'; // hier landen neu gesuchte Aktien
const NAMES = 'charting-namen';
const STATE = 'screener-state'; // zuletzt benutzte Filter des Screeners: hier nur durchgereicht

/** Der Screener schreibt Aktienklassen mit Punkt (BRK.B), Yahoo mit Strich. Andere Endungen sind Börsen (.F, .L, .T). */
export const toYahoo = (ticker) => ticker.replace(/^([A-Z]{1,5})\.([A-E])$/, '$1-$2');

export async function setupLists({ onError, onChartData, onTrades }) {
    const [file, old] = ONLINE ? [] : await Promise.all([api('konto'), api('watchlist')]);
    let stopped = false;
    let dirty = false;
    let saving = null;

    // ---------- Speicher: verhält sich wie localStorage, liegt aber in daten/konto.json ----------
    async function save() {
        while (dirty) {
            dirty = false;
            try { await api('konto', { method: 'PUT', body: JSON.stringify(file) }); } catch (e) { onError(`Listen nicht gespeichert: ${e.message}`); }
        }
        saving = null;
    }
    const changedFile = () => { if (stopped) return; dirty = true; saving ??= save(); };
    const storage = ONLINE ? localStorage : {
        getItem: (k) => file[k] ?? null,
        setItem: (k, v) => { if (file[k] !== v) { file[k] = String(v); changedFile(); } },
        removeItem: (k) => { delete file[k]; changedFile(); },
    };

    // Erster Start mit dieser Fassung: Listen aus daten/watchlist.json übernehmen. Die Datei bleibt als Sicherung liegen und wird nicht mehr geändert.
    if (!ONLINE && file[W.KEY] === undefined) {
        const of = (owned) => old.filter((w) => (w.list === 'owned') === owned).map((w) => w.symbol);
        storage.setItem(W.KEY, JSON.stringify(W.sanitize({ lists: [{ id: OWNED, tickers: of(true) }, { name: DEFAULT, tickers: of(false) }] })));
        storage.setItem(NAMES, JSON.stringify(Object.fromEntries(old.map((w) => [w.symbol, { name: w.name, exchange: w.exchange, type: w.type }]))));
    }
    const names = ONLINE ? new Map((await directory()).rows.map(([symbol, name]) => [symbol, { name }])) : new Map(Object.entries(JSON.parse(file[NAMES] ?? '{}')));
    const lists = W.createStore(storage);
    const filters = F.createStore(storage);

    const repaint = () => document.dispatchEvent(new CustomEvent('cs:watchlist'));
    const read = () => W.withOwned(lists.get());
    const defaultOf = (d) => { const own = d.lists.filter((l) => l.id !== OWNED); return own.find((l) => l.name === DEFAULT) ?? own[0]; };
    function change(fn) {
        if (stopped) return; // auch nicht mehr ins Konto
        const res = lists.update((d) => fn(W.withOwned(d)));
        if (res.error) { onError(res.error); return; }
        session?.touch();
        repaint();
    }
    function remember(item) {
        if (ONLINE) return; // die Namen stehen im Verzeichnis
        const next = { name: item.name ?? '', exchange: item.exchange ?? '', type: item.type ?? '' };
        if (JSON.stringify(names.get(item.symbol)) === JSON.stringify(next)) return;
        names.set(item.symbol, next);
        storage.setItem(NAMES, JSON.stringify(Object.fromEntries(names)));
    }
    /** Hinzufügen, ohne eine schon vorhandene andere Schreibweise zu verdoppeln. */
    const plus = (d, id, symbol) => (W.find(d, id).tickers.some((t) => toYahoo(t) === symbol) ? { data: d } : W.addTickers(d, id, [symbol]));
    const minus = (d, id, symbol) => W.find(d, id).tickers.filter((t) => toYahoo(t) === symbol).reduce((r, t) => W.removeTicker(r.data, id, t), { data: d });
    const withDefault = (d) => (defaultOf(d) ? d : W.createList(d, DEFAULT).data);

    // ---------- Konto ----------
    const cloud = config && C.create(config);
    const session = config && A.createSession({
        cloud, storage, changed: () => document.dispatchEvent(new CustomEvent('cs:account')),
        read: () => ({ lists: lists.get().lists, filters: filters.get().filters, state: storage.getItem(STATE) }),
        write(d) {
            lists.update(() => ({ data: { v: 1, lists: d.lists } }));
            filters.update(() => ({ data: { v: 1, filters: d.filters } }));
            if (d.state === null) storage.removeItem(STATE); else storage.setItem(STATE, d.state);
            repaint();
        },
        parts: ONLINE ? [{
            key: 'screener-konto-trades', doc: 'trades', label: 'Trading Journal', tooBig: 'konto/trades-zu-gross', sanitize: T.sanitize, merge: T.merge, empty: T.empty,
            read: tradeStore.get, write(d) { tradeStore.update(() => ({ data: d })); onTrades(); },
        }, chartData.part(store, (d) => { const before = store.get(); store.update(() => ({ data: d })); onChartData(before, d); })] : undefined,
    });
    if (session) {
        const quiet = () => { /* offline: weiter mit dem Stand auf diesem Rechner */ };
        // Online liegt auch das Layout im Konto. Der Chart wartet kurz darauf, damit er gleich mit dem neuesten Stand aufgeht.
        if (session.remembered()) await Promise.race([session.load().then(ONLINE ? session.sync : null).catch(quiet), new Promise((r) => { setTimeout(r, ONLINE ? 3000 : 0); })]);
        onTouch(session.touch);
        document.addEventListener('visibilitychange', () => { if (!stopped) session.sync(); });
        addEventListener('online', () => { if (!stopped && session.remembered()) session.load().then(session.sync, quiet); });
    }

    return {
        session, cloud, repaint,
        /** Neue Käufe kommen nach Owned, vollständig Verkauftes geht heraus. */
        applyTrades: (before, after) => change((d) => T.applyOwned(d, before, after)),
        /** Alle Listen mit Yahoo-Tickern, Owned zuerst, danach die Liste für neue Aktien. */
        all() {
            const d = read();
            const first = defaultOf(d);
            const sorted = [d.lists.find((l) => l.id === OWNED), first, ...d.lists.filter((l) => l.id !== OWNED && l !== first)].filter(Boolean);
            return sorted.map((l) => ({
                id: l.id, title: l.name, main: l.id === OWNED || l === first,
                items: [...new Set(l.tickers.map(toYahoo))].map((symbol) => ({ symbol, name: '', exchange: '', type: '', ...names.get(symbol) })),
            }));
        },
        remember,
        known: (symbol) => Boolean(names.get(symbol)?.name),
        /** Ohne Liste (freie Suche) kommen nur Aktien dazu, die noch in keiner stehen. */
        add(item, id) {
            remember(item);
            change((d) => {
                if (id) return W.find(d, id) ? plus(d, id, item.symbol) : { data: d, error: 'Diese Liste gibt es nicht mehr.' };
                if (d.lists.some((l) => l.tickers.some((t) => toYahoo(t) === item.symbol))) return { data: d };
                const c = withDefault(d);
                return plus(c, defaultOf(c).id, item.symbol);
            });
        },
        remove: (symbol, id) => change((d) => (W.find(d, id) ? minus(d, id, symbol) : { data: d })),
        /** Zwischen Owned und den Watchlists: aus Owned in die Liste für neue Aktien, aus jeder anderen nach Owned. */
        swap: (symbol, id) => change((d) => {
            if (!W.find(d, id)) return { data: d };
            const c = id === OWNED ? withDefault(d) : d;
            const added = plus(c, id === OWNED ? defaultOf(c).id : OWNED, symbol);
            return added.error || added.full?.length ? { data: d, error: added.error ?? 'Die Liste ist voll.' } : minus(added.data, id, symbol);
        }),
        /** Ein neuer Tab übernimmt: offene Änderungen noch schreiben, danach nichts mehr. */
        async stop() { await saving; stopped = true; },
    };
}
