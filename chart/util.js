import { api as onlineApi } from './online.js';

// ONLINE setzt build.mjs: true für die Fassung auf der Webseite, false für das Programm auf dem Mac.
export const api = ONLINE ? onlineApi : serverApi;
async function serverApi(path, init) {
    const res = await fetch(`/api/${path}`, init);
    const data = await res.json().catch(() => ({ error: `HTTP ${res.status}` }));
    if (!res.ok) throw Object.assign(new Error(data.error ?? `HTTP ${res.status}`), { status: res.status });
    return data;
}

export function el(tag, props = {}, ...children) {
    const node = document.createElement(tag);
    for (const [k, v] of Object.entries(props)) {
        if (k.startsWith('on')) node.addEventListener(k.slice(2), v);
        else if (k in node) node[k] = v;
        else node.setAttribute(k, v);
    }
    node.append(...children.filter((c) => c != null));
    return node;
}

const PATHS = {
    suche: '<circle cx="11" cy="11" r="6.5"/><path d="M16 16l4.5 4.5"/>',
    zurueck: '<path d="M14.5 5 7.5 12l7 7"/>',
    auf: '<path d="m9 6 6 6-6 6"/>',
    runter: '<path d="m6 9.5 6 6 6-6"/>',
    haken: '<path d="m5 12.5 4.5 4.5L19 7.5"/>',
    plus: '<path d="M12 5v14M5 12h14"/>',
    mehr: '<g fill="currentColor" stroke="none"><circle cx="5.5" cy="12" r="1.7"/><circle cx="12" cy="12" r="1.7"/><circle cx="18.5" cy="12" r="1.7"/></g>',
    tausch: '<path d="M4 8.5h15M15.5 5 19 8.5 15.5 12M20 15.5H5M8.5 12 5 15.5 8.5 19"/>',
    weg: '<path d="M5 7h14M10 7V5h4v2M7 7l1 12h8l1-12"/>',
    zu: '<path d="m7 7 10 10M17 7 7 17"/>',
};
/** Zeichen im selben Strich wie im Screener. */
export const icon = (name) => el('i', { className: 'cs-ic', 'aria-hidden': 'true', innerHTML: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${PATHS[name]}</svg>` });

/** Rückfrage in einem eigenen Fenster. Liefert true, wenn jemand zustimmt. */
export function ask({ title, text, ok, danger = false }) {
    return new Promise((done) => {
        let yes = false;
        const button = (label, className, value) => el('button', { type: 'button', className, onclick: () => { yes = value; dialog.close(); } }, label);
        const dialog = el('dialog', { className: 'cs-alert', 'aria-label': title }, el('h2', {}, title), text ? el('p', {}, text) : null,
            el('div', { className: 'cs-alert-b' }, button('Cancel', '', false), button(ok, danger ? 'danger' : 'main', true)));
        dialog.addEventListener('keydown', (e) => e.stopPropagation()); // sonst reagieren die Tasten des Charts
        dialog.addEventListener('close', () => { dialog.remove(); done(yes); });
        document.body.append(dialog);
        dialog.showModal();
    });
}

/** Kleines Menü an einem Knopf. items: [{ label, icon, danger, run }], zum Auswählen { label, detail, on, run } mit Haken vor dem gewählten. */
export function menu(anchor, items) {
    const node = el('div', { className: 'cs-menu', role: 'menu', popover: 'auto' }, ...items.map((i) => {
        const b = el('button', { type: 'button', role: i.on == null ? 'menuitem' : 'menuitemradio', className: i.danger ? 'danger' : '', onclick: () => { node.hidePopover(); i.run(); } },
            i.on == null ? icon(i.icon) : i.on ? icon('haken') : el('i', { className: 'cs-ic' }), i.on == null ? i.label : el('span', {}, i.label), i.detail ? el('small', {}, i.detail) : null);
        if (i.on != null) b.setAttribute('aria-checked', String(Boolean(i.on)));
        return b;
    }));
    node.addEventListener('toggle', (e) => { if (e.newState === 'closed') { node.remove(); anchor.setAttribute('aria-expanded', 'false'); } });
    node.addEventListener('keydown', (e) => {
        const list = [...node.children];
        const step = { ArrowDown: 1, ArrowUp: -1 }[e.key];
        if (step) { e.preventDefault(); list[(list.indexOf(document.activeElement) + step + list.length) % list.length].focus(); }
        e.stopPropagation();
    });
    document.body.append(node);
    node.showPopover();
    anchor.setAttribute('aria-expanded', 'true');
    const a = anchor.getBoundingClientRect();
    const { offsetWidth: w, offsetHeight: h } = node;
    const below = a.bottom + 6 + h <= innerHeight - 8;
    node.style.left = `${Math.max(8, Math.min(a.left < innerWidth / 2 ? a.left : a.right - w, innerWidth - w - 8))}px`;
    node.style.top = `${below ? a.bottom + 6 : Math.max(8, a.top - 6 - h)}px`;
    (node.querySelector('[aria-checked=true]') ?? node.firstChild).focus({ focusVisible: false });
}

const int = new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 });
const big = new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 2 });
const pct = new Intl.NumberFormat('en-US', { style: 'percent', minimumFractionDigits: 2, maximumFractionDigits: 2 });
export const fmtInt = (n) => (n == null ? '–' : int.format(n));
export const fmtBig = (n) => (n == null ? '–' : big.format(n));
export const fmtPct = (n) => (n == null || !Number.isFinite(n) ? '–' : pct.format(n));
export const fmtChange = (n) => (n == null || !Number.isFinite(n) ? '–' : `${n > 0 ? '+' : ''}${pct.format(n)}`);
