import { api, el, icon } from './util.js';

const TYPES = { ETF: 'ETF', INDEX: 'Index', CURRENCY: 'Currency', CRYPTOCURRENCY: 'Crypto', FUTURE: 'Future', MUTUALFUND: 'Fund' }; // Aktien brauchen keinen Zusatz
const START = 'Type a name, a ticker or an ISIN.';

export function createSearch({ onPick }) {
    let hits = [];
    let active = 0;
    let timer;
    let run = 0;
    let target; // Liste, in die der Treffer soll

    const input = el('input', { type: 'text', placeholder: 'Search stocks', autocomplete: 'off', spellcheck: false, enterKeyHint: 'search', 'aria-label': 'Search stocks: name, ticker or ISIN' });
    const list = el('div', { className: 'cs-hits', role: 'listbox', 'aria-label': 'Results' });
    const dialog = el('dialog', { className: 'cs-search', 'aria-label': 'Search stocks' },
        el('div', { className: 'cs-find' }, icon('suche'), input, el('button', { type: 'button', className: 'cs-link', onclick: () => dialog.close() }, 'Cancel')), list);
    document.body.append(dialog);

    const note = (text) => list.replaceChildren(el('p', { className: 'cs-note' }, text));
    const pick = (hit) => { dialog.close(); onPick(hit, target); };
    const paint = () => {
        if (!hits.length) return note(ONLINE ? 'Nothing found. Online you will find the screener’s stocks, one main listing per company.' : 'Nothing found. Tickers end in .DE on Xetra, .VI in Vienna, .AS in Amsterdam and .PA in Paris.');
        list.replaceChildren(...hits.map((h, i) => el('button', { type: 'button', role: 'option', className: i === active ? 'on' : '', 'aria-selected': String(i === active), onclick: () => pick(h) },
            el('span', { className: 'cs-two' }, el('b', {}, h.symbol), el('span', {}, h.name)), el('small', {}, [TYPES[h.type], h.exchange].filter(Boolean).join(', ')))));
        list.children[active]?.scrollIntoView({ block: 'nearest' });
    };
    const load = async () => {
        const q = input.value.trim();
        const mine = ++run;
        if (!q) { hits = []; return note(START); }
        try {
            const res = await api(`search?q=${encodeURIComponent(q)}`);
            if (mine !== run) return;
            hits = res;
            active = 0;
            paint();
        } catch (e) {
            if (mine === run) { hits = []; note(`Search failed: ${e.message}`); }
        }
    };

    input.addEventListener('input', () => { clearTimeout(timer); hits = []; timer = setTimeout(load, 220); });
    dialog.addEventListener('keydown', (e) => {
        if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
            e.preventDefault();
            if (hits.length) { active = (active + (e.key === 'ArrowDown' ? 1 : hits.length - 1)) % hits.length; paint(); }
        } else if (e.key === 'Enter' && e.target === input && hits[active]) { e.preventDefault(); pick(hits[active]); }
        e.stopPropagation(); // sonst reagieren die Tasten des Charts
    });
    dialog.addEventListener('click', (e) => { if (e.target === dialog) dialog.close(); });

    return {
        open(seed = '', list) {
            target = list;
            input.value = seed;
            hits = [];
            note(START);
            dialog.showModal();
            input.focus();
            if (seed) { clearTimeout(timer); timer = setTimeout(load, 220); }
        },
    };
}
