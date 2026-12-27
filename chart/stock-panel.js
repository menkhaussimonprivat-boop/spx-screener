import { api, el, fmtBig, fmtChange, fmtInt, fmtPct, icon, menu } from './util.js';
import { OWNED } from './lists.js';
import { directory } from './online.js';

const SOURCE = {
    yahoo: 'von Yahoo',
    aktienanzahl: 'Ersatz: alle Aktien, Yahoo hat keinen Float',
    manuell: 'von dir eingetragen',
};

const percent = (v) => (v == null ? null : v / 100);
const REFRESH = 60_000; // mindestens; je Aktie 5 Sekunden, bei 60 Aktien also alle 5 Minuten

/** Die Lizenz von PineTS (AGPL) verlangt, dass jeder Nutzer den Quellcode findet. */
function sourceNote() {
    const link = (href, text) => el('a', { href, target: '_blank', rel: 'noopener' }, text);
    const day = el('span', {});
    directory().then(({ date }) => { if (date) day.textContent = `Kurse vom ${date.split('-').reverse().join('.')}, einmal je Börsentag. `; });
    return el('p', { className: 'cs-note' }, day, 'Keine Anlageberatung. ', link('https://github.com/menkhaussimonprivat-boop/spx-screener/tree/main/chart', 'Quellcode'), ' (AGPL-3.0), ', link('lizenzen.txt', 'Lizenzen'));
}

export function mountStockPanel(ctx, body, { getInfo, infoCache, goTo, openSearch, openInsights, openTrade, lists, account, tickerOf }) {
    const box = el('section', { className: 'cs-box' });
    const listBox = el('div', {});
    const root = el('div', { className: 'cs-panel' }, listBox, box, account, ONLINE ? sourceNote() : null);
    body.append(root);

    let ticker = '';
    let run = 0;
    let off = [];
    const row = (k, v, hint) => el('div', { className: 'cs-row' }, el('span', {}, k, hint ? el('small', {}, hint) : null), el('b', {}, v));

    async function paintInfo() {
        const mine = ++run;
        const t = ticker;
        try {
            const [i, bars] = await Promise.all([getInfo(t), api(`bars?symbol=${encodeURIComponent(t)}&tf=D&limit=2`)]);
            if (mine !== run) return;
            const vol = bars.at(-1)?.[5];
            const change = bars.length > 1 ? bars.at(-1)[4] / bars.at(-2)[4] - 1 : null;
            const day = bars.length ? new Date(bars.at(-1)[0]).toLocaleDateString('de-DE', { timeZone: 'UTC' }) : '';
            const field = el('input', { type: 'text', inputMode: 'numeric', placeholder: 'z. B. 4.500.000', 'aria-label': 'Float selbst eintragen' });
            const save = async (value) => {
                try {
                    infoCache.set(t, Promise.resolve(await api(`float/${encodeURIComponent(t)}`, { method: 'PUT', body: JSON.stringify({ float: value }) })));
                    ctx.toast('Float gespeichert. Pine-Skripte rechnen nach dem Neuladen der Seite damit.');
                    if (ticker === t) paintInfo();
                } catch (e) { ctx.toast(`Nicht gespeichert: ${e.message}`, 'error'); }
            };
            const form = el('form', { className: 'cs-form', onsubmit: (e) => {
                e.preventDefault();
                const value = Number(field.value.replace(/[^\d]/g, ''));
                if (value > 0) save(value); else ctx.toast('Bitte eine ganze Zahl eintragen.', 'error');
            } }, field, el('button', { type: 'submit' }, 'Speichern'));
            box.replaceChildren(...[
                el('div', { className: 'cs-name' }, el('h2', {}, i.name), el('p', { className: 'cs-sub' }, [i.symbol, i.exchange, i.currency ? `in ${i.currency}` : ''].filter(Boolean).join(', '))),
                el('div', { className: 'cs-acts' },
                    el('button', { type: 'button', title: 'Öffnet die Aktienseite im Screener: Qualität, Fair Value, Kennzahlen', onclick: () => openInsights(t) }, 'Insights'),
                    el('button', { type: 'button', title: 'Öffnet das Trading-Tagebuch im Screener mit dieser Aktie', onclick: () => openTrade(t) }, 'Trade eintragen')),
                row('Kurs zum Vortag', fmtChange(change)),
                row('Float', fmtInt(i.float), i.float ? SOURCE[i.floatSource] : null),
                i.floatWarning ? el('p', { className: 'cs-warn' }, 'Dieser Wert von Yahoo wirkt unplausibel. Prüfe ihn und trage den Float unten selbst ein.') : null,
                row('Aktien gesamt', fmtInt(i.sharesOutstanding)),
                row('Float-Anteil', fmtPct(i.float / i.sharesOutstanding)),
                row('Volumen', fmtInt(vol), day ? `am ${day}, nur diese Börse` : null),
                row('Umschlag des Floats', fmtPct(vol / i.float), 'Volumen geteilt durch Float'),
                row('Volumen im Schnitt', fmtBig(i.averageVolume), 'letzte 3 Monate'),
                i.delay ? row('Kursverzögerung', `${i.delay} Min.`) : null,
                el('p', { className: 'cs-label' }, 'Float selbst eintragen'),
                form,
                i.floatSource === 'manuell' ? el('button', { type: 'button', className: 'cs-link', onclick: () => save(null) }, 'Eigenen Wert löschen') : null,
            ].filter(Boolean));
        } catch (e) {
            if (mine === run) box.replaceChildren(el('p', { className: 'cs-note' }, `Keine Daten zu ${t}: ${e.message}`));
        }
    }

    const changes = new Map(); // Ticker -> Tagesveränderung, null = keine Daten
    let shown = []; // Listen wie zuletzt gezeichnet
    const open = new Map(); // Kennung -> auf- oder zugeklappt, falls der Nutzer es geändert hat
    const isOpen = (l) => open.get(l.id) ?? l.main;
    /** Nur aufgeklappte Listen laden Kurse: Im Screener dürfen Listen sehr lang sein. */
    const visible = () => [...new Map(shown.filter(isOpen).flatMap((l) => l.items).map((w) => [w.symbol, w])).values()];

    const showChange = (node, value) => {
        node.textContent = value === undefined ? '…' : fmtChange(value);
        node.className = `cs-chg${value > 0 ? ' up' : value < 0 ? ' down' : ''}`;
    };
    const item = (w, l) => {
        const chg = el('span', { title: 'Letzter Kurs gegenüber dem Schlusskurs des Handelstags davor' });
        chg.dataset.symbol = w.symbol;
        showChange(chg, changes.get(w.symbol));
        const to = l.id === OWNED ? shown.find((x) => x.main && x.id !== OWNED)?.title ?? 'Watchlist' : 'Owned';
        const more = el('button', { type: 'button', className: 'cs-more', 'aria-label': `Mehr zu ${w.symbol}`, 'aria-haspopup': 'menu', 'aria-expanded': 'false', onclick: () => menu(more, [
            { label: `Nach „${to}“ verschieben`, icon: 'tausch', run: () => lists.swap(w.symbol, l.id) },
            { label: `Aus „${l.title}“ entfernen`, icon: 'weg', danger: true, run: () => lists.remove(w.symbol, l.id) },
        ]) }, icon('mehr'));
        return el('div', { className: `cs-item${w.symbol === ticker ? ' on' : ''}` },
            el('button', { type: 'button', className: 'cs-go', title: w.name, onclick: () => goTo(w.symbol) }, el('b', {}, w.symbol), el('span', {}, w.name)), chg, more);
    };
    function paintItems() {
        const scroll = new Map([...listBox.querySelectorAll('.cs-list')].map((n) => [n.dataset.id, n.querySelector('.cs-watch').scrollTop]));
        shown = lists.all();
        listBox.replaceChildren(...shown.map((l) => {
            const node = el('details', { className: 'cs-list', open: isOpen(l) },
                el('summary', { className: 'cs-head' }, icon('auf'), el('h3', {}, l.title), el('small', {}, String(l.items.length)),
                    el('button', { type: 'button', className: 'cs-round', title: 'Aktie hinzufügen', 'aria-label': `Aktie zu ${l.title} hinzufügen`, onclick: (e) => { e.preventDefault(); openSearch(l.id); } }, icon('plus'))),
                el('div', { className: 'cs-watch' }, ...(l.items.length ? l.items.map((w) => item(w, l))
                    : [el('p', { className: 'cs-note' }, l.id === OWNED || !l.main ? 'Noch leer. Füge mit dem Plus eine Aktie hinzu.' : 'Noch leer. Aktien, die du neu suchst, kommen von selbst hierher.')])));
            node.dataset.id = l.id;
            node.addEventListener('toggle', () => { if (isOpen(l) === node.open) return; open.set(l.id, node.open); if (node.open) loadChanges(); });
            return node;
        }));
        for (const n of listBox.querySelectorAll('.cs-list')) n.querySelector('.cs-watch').scrollTop = scroll.get(n.dataset.id) ?? 0;
    }
    // Höchstens drei Abfragen zugleich, damit lange Listen den Chart nicht ausbremsen und Yahoo nicht sperrt.
    let loading = false;
    let again = false;
    let loadedAt = 0;
    async function loadChanges() {
        if (loading) { again = true; return; }
        loading = true;
        do {
            again = false;
            const queue = visible().map((w) => w.symbol).sort((x, y) => changes.has(x) - changes.has(y)); // neue zuerst
            const worker = async () => {
                for (let symbol; (symbol = queue.shift());) {
                    try {
                        if (ONLINE) changes.set(symbol, percent((await directory()).by.get(symbol)?.[3])); // ohne die Kursdatei jeder Aktie zu laden
                        else {
                            const bars = await api(`bars?symbol=${encodeURIComponent(symbol)}&tf=D&limit=2`);
                            changes.set(symbol, bars.length > 1 ? bars[1][4] / bars[0][4] - 1 : null);
                        }
                    } catch { if (!changes.has(symbol)) changes.set(symbol, null); }
                    // Aktien aus dem Screener kommen ohne Namen an
                    if (!ONLINE && !lists.known(symbol)) getInfo(symbol).then((i) => { lists.remember(i); for (const n of root.querySelectorAll('.cs-go')) if (n.firstChild.textContent === symbol) { n.lastChild.textContent = i.name; n.title = i.name; } }, () => {});
                    for (const node of root.querySelectorAll('.cs-chg')) if (node.dataset.symbol === symbol) showChange(node, changes.get(symbol));
                }
            };
            await Promise.all([worker(), worker(), worker()]);
        } while (again && visible().some((w) => !changes.has(w.symbol)));
        loadedAt = Date.now();
        loading = false;
    }
    function paintList() {
        paintItems();
        loadChanges();
    }
    // nur nachladen, solange das Panel wirklich zu sehen ist
    const timer = setInterval(() => { if (!document.hidden && root.offsetParent && Date.now() - loadedAt >= visible().length * 5000) loadChanges(); }, REFRESH);

    const update = (chart) => {
        ticker = tickerOf(chart.market.symbol);
        paintInfo();
        paintList();
    };
    document.addEventListener('cs:watchlist', paintList);
    return {
        onChart(chart) {
            off.forEach((f) => typeof f === 'function' && f());
            off = [chart.on('market:changed', () => update(chart))];
            update(chart);
        },
        onOpen: () => { if (ticker) paintInfo(); loadChanges(); },
        destroy: () => { clearInterval(timer); document.removeEventListener('cs:watchlist', paintList); },
    };
}
