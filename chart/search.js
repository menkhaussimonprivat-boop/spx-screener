import { api, el, icon } from './util.js';

const TYPES = { ETF: 'ETF', INDEX: 'Index', CURRENCY: 'Währung', CRYPTOCURRENCY: 'Krypto', FUTURE: 'Future', MUTUALFUND: 'Fonds' }; // Aktien brauchen keinen Zusatz
const START = 'Tippe einen Namen, ein Kürzel oder eine ISIN.';

export function createSearch({ onPick }) {
    let hits = [];
    let active = 0;
    let timer;
    let run = 0;
    let target; // Liste, in die der Treffer soll

    const input = el('input', { type: 'text', placeholder: 'Aktie suchen', autocomplete: 'off', spellcheck: false, enterKeyHint: 'search', 'aria-label': 'Aktie suchen: Name, Kürzel oder ISIN' });
    const list = el('div', { className: 'cs-hits', role: 'listbox', 'aria-label': 'Treffer' });
    const dialog = el('dialog', { className: 'cs-search', 'aria-label': 'Aktie suchen' },
        el('div', { className: 'cs-find' }, icon('suche'), input, el('button', { type: 'button', className: 'cs-link', onclick: () => dialog.close() }, 'Abbrechen')), list);
    document.body.append(dialog);

    const note = (text) => list.replaceChildren(el('p', { className: 'cs-note' }, text));
    const pick = (hit) => { dialog.close(); onPick(hit, target); };
    const paint = () => {
        if (!hits.length) return note(ONLINE ? 'Nichts gefunden. Online gibt es die Aktien des Screeners, je Unternehmen an der Hauptbörse.' : 'Nichts gefunden. Kürzel an Xetra enden auf .DE, in Wien auf .VI, in Amsterdam auf .AS, in Paris auf .PA.');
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
            if (mine === run) { hits = []; note(`Suche fehlgeschlagen: ${e.message}`); }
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
