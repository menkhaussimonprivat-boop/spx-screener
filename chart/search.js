import { api, el } from './util.js';

const TYPES = { EQUITY: 'Aktie', ETF: 'ETF', INDEX: 'Index', CURRENCY: 'Währung', CRYPTOCURRENCY: 'Krypto', FUTURE: 'Future', MUTUALFUND: 'Fonds' };

export function createSearch({ onPick }) {
    let hits = [];
    let active = 0;
    let timer;
    let run = 0;
    let target; // Liste, in die der Treffer soll

    const input = el('input', { type: 'text', placeholder: 'Name, Ticker oder ISIN, z. B. Rational, SAP.DE, AAPL', autocomplete: 'off', spellcheck: false, 'aria-label': 'Aktie suchen' });
    const list = el('div', { className: 'cs-hits', role: 'listbox' });
    const dialog = el('dialog', { className: 'cs-search' }, input, list);
    document.body.append(dialog);

    const note = (text) => list.replaceChildren(el('p', { className: 'cs-note' }, text));
    const pick = (hit) => { dialog.close(); onPick(hit, target); };
    const paint = () => {
        if (!hits.length) return note(ONLINE ? 'Nichts gefunden. Online gibt es die Aktien des Screeners, je Unternehmen an der Hauptbörse.' : 'Nichts gefunden. Tipp: Xetra-Ticker enden auf .DE, Wien auf .VI, Amsterdam auf .AS, Paris auf .PA.');
        list.replaceChildren(...hits.map((h, i) => el('button', { type: 'button', role: 'option', className: i === active ? 'on' : '', 'aria-selected': String(i === active), onclick: () => pick(h) },
            el('b', {}, h.symbol), el('span', {}, h.name), el('small', {}, `${h.exchange} · ${TYPES[h.type] ?? h.type}`))));
        list.children[active]?.scrollIntoView({ block: 'nearest' });
    };
    const load = async () => {
        const q = input.value.trim();
        const mine = ++run;
        if (!q) { hits = []; return note('Tippe einen Namen, Ticker oder eine ISIN.'); }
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
    input.addEventListener('keydown', (e) => {
        if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
            e.preventDefault();
            if (hits.length) { active = (active + (e.key === 'ArrowDown' ? 1 : hits.length - 1)) % hits.length; paint(); }
        } else if (e.key === 'Enter' && hits[active]) { e.preventDefault(); pick(hits[active]); }
        e.stopPropagation();
    });
    dialog.addEventListener('click', (e) => { if (e.target === dialog) dialog.close(); });

    return {
        open(seed = '', list) {
            target = list;
            input.value = seed;
            hits = [];
            note('Tippe einen Namen, Ticker oder eine ISIN.');
            dialog.showModal();
            input.focus();
            if (seed) { clearTimeout(timer); timer = setTimeout(load, 220); }
        },
    };
}
