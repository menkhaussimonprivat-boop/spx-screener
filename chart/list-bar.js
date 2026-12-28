import { el, fmtChange, icon, menu } from './util.js';

// Leiste über dem Chart zum Durchblättern der eigenen Listen: links die Liste, daneben ihre Aktien in einer Reihe. Ein Tipp wechselt die Aktie,
// ohne dass eine Seitenleiste aufgehen muss. Die gezeigte Aktie rückt in die Mitte, ihre Nachbarn sind so immer einen Tipp entfernt.
const KEY = 'charting-leiste'; // zuletzt gewählte Liste, nur eine Ansicht dieses Geräts
const FROM = 'screener-folge'; // schreibt der Screener: die Reihe, aus der die Aktienseite geöffnet wurde (docs/detail.js)
const MOST = 400; // längere Reihen, etwa „alle Aktien“, sind keine Liste zum Durchblättern

/** Die Reihe aus dem Screener, etwa die Kandidaten von heute, wenn sie keine eigene Liste ist. */
function fromScreener(lists, toChart) {
    let s = null;
    try { s = JSON.parse(sessionStorage.getItem(FROM)); } catch { /* unlesbar oder gesperrt */ }
    if (!s || !Array.isArray(s.list) || s.list.length < 2 || s.list.length > MOST || lists.some((l) => l.title === s.name)) return null;
    return { id: '*', title: String(s.name), items: s.list.map((t) => ({ symbol: toChart(String(t)), name: '' })) };
}

/**
 * Welche Liste die Leiste zeigt. Bei einer neuen Aktie (switched) bleibt die gewählte, solange die Aktie darin steht, sonst gilt die erste, in
 * der sie steht. Eine von Hand gewählte Liste bleibt dagegen auch ohne die gezeigte Aktie stehen, sonst käme man nie in eine andere Liste.
 */
export function listFor(lists, chosen, ticker, switched) {
    const has = (l) => l.items.some((w) => w.symbol === ticker);
    const own = lists.find((l) => l.id === chosen) ?? null;
    if (own && (!switched || has(own))) return own;
    return lists.find(has) ?? own ?? lists.find((l) => l.items.length) ?? null;
}

/** Die Aktie, zu der ein Wechsel in diese Liste springt, oder null: Die gezeigte steht schon darin, oder die Liste ist leer. */
export const firstOf = (list, ticker) => (!list?.items.length || list.items.some((w) => w.symbol === ticker) ? null : list.items[0].symbol);

/**
 * all: () => Listen aus lists.js. goTo: zur Aktie wechseln. toChart: Ticker des Screeners in den des Charts.
 * change: Tagesveränderung einer Aktie oder null, darf fehlen. Rückgabe: { show(ticker), step(n), use(id) }.
 */
export function mountListBar({ all, goTo, toChart, change }) {
    let ticker = '';
    let list = null;
    let chosen = '';
    try { chosen = localStorage.getItem(KEY) ?? ''; } catch { /* ohne Speicher gilt die erste Liste */ }

    const name = el('span', {});
    const pick = el('button', { type: 'button', className: 'cs-pick', 'aria-haspopup': 'menu', 'aria-expanded': 'false', title: 'Choose a list', onclick: () => menu(pick, groups().map((l) => ({
        label: l.title, detail: String(l.items.length), on: l === list || l.id === list?.id, run: () => open(l.id),
    }))) }, name, icon('runter'));
    const arrow = (n, label, sign, key) => el('button', { type: 'button', className: 'cs-step', 'aria-label': label, title: `${label} (${key})`, onclick: () => step(n) }, icon(sign));
    const before = arrow(-1, 'Previous stock', 'zurueck', 'Shift+Space');
    const after = arrow(1, 'Next stock', 'auf', 'Space');
    const strip = el('div', { className: 'cs-strip', role: 'group' });
    const node = el('nav', { className: 'cs-lists', 'aria-label': 'Browse lists', hidden: true }, pick, before, after, strip);
    document.getElementById('app').before(node);

    function groups() {
        const own = all();
        const extra = fromScreener(own, toChart);
        return extra ? [extra, ...own] : own;
    }
    /** follow: die gezeigte Aktie in die Mitte rücken. switched: Es ist eine andere Aktie als zuvor. */
    function paint(follow, switched) {
        const every = groups();
        list = listFor(every, chosen, ticker, switched);
        node.hidden = !every.some((l) => l.items.length);
        if (node.hidden || !list) return;
        const at = strip.dataset.id === list.id ? strip.scrollLeft : 0;
        const moved = strip.dataset.id === list.id;
        strip.dataset.id = list.id;
        name.textContent = list.title;
        strip.setAttribute('aria-label', list.title);
        strip.replaceChildren(...(list.items.length ? list.items.map(chip) : [el('p', {}, 'This list is empty.')]));
        strip.scrollLeft = at;
        const i = list.items.findIndex((w) => w.symbol === ticker);
        before.disabled = !list.items.length || i === 0;
        after.disabled = !list.items.length || i === list.items.length - 1;
        const on = strip.children[i];
        if (on && follow) strip.scrollTo({ left: on.offsetLeft - (strip.clientWidth - on.offsetWidth) / 2, behavior: moved && !matchMedia('(prefers-reduced-motion: reduce)').matches ? 'smooth' : 'instant' });
    }
    function chip(w) {
        const value = change?.(w.symbol);
        const b = el('button', { type: 'button', title: w.name || w.symbol, onclick: () => goTo(w.symbol) }, el('b', {}, w.symbol),
            value == null ? null : el('span', { className: value > 0 ? 'up' : value < 0 ? 'down' : '' }, fmtChange(value)));
        if (w.symbol === ticker) b.setAttribute('aria-current', 'true');
        return b;
    }
    function use(id) {
        chosen = id;
        try { localStorage.setItem(KEY, id); } catch { /* dann eben nur bis zum Neuladen */ }
        paint(true);
    }
    /** Liste aus dem Menü: Steht die gezeigte Aktie nicht darin, geht es mit der ersten der neuen Liste weiter. */
    function open(id) {
        use(id);
        const first = firstOf(list, ticker);
        if (first) goTo(first);
    }
    /** Weiter oder zurück in der Liste. Steht die Aktie nicht darin, geht es vorn oder hinten los. */
    function step(n) {
        if (node.hidden || !list?.items.length) return;
        const i = list.items.findIndex((w) => w.symbol === ticker);
        const next = list.items[i < 0 ? (n > 0 ? 0 : list.items.length - 1) : i + n];
        if (next) goTo(next.symbol);
    }
    document.addEventListener('cs:watchlist', () => paint(false));
    // Leertaste wie in TradingView. Auf der gerade gezeigten Aktie täte sie sonst nichts, dort blättert sie auch.
    addEventListener('keydown', (e) => {
        if (e.key !== ' ' || e.metaKey || e.ctrlKey || e.altKey || e.defaultPrevented || document.querySelector('dialog[open]')) return;
        const at = e.target.closest?.('button, a, input, textarea, select, summary, [contenteditable], [role=dialog], [role=menu], [role=button]');
        if (at && !at.matches('.cs-strip [aria-current]')) return;
        e.preventDefault();
        step(e.shiftKey ? -1 : 1);
    });
    return {
        step, use,
        show(next) { if (next === ticker) return; ticker = next; paint(true, true); },
        repaint: () => paint(true),
    };
}
