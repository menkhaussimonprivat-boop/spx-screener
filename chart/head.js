import { el, fmtChange, icon } from './util.js';

// Kopfzeile auf dem Handy: zurück zur Aktienseite, die gezeigte Aktie, Suche. Am PC stehen dieselben Wege in der Leiste des Charts.
// Sichtbar wird sie über app.css, sobald der Chart in seine Handy-Ansicht wechselt.
export function mountHead({ back, openSearch, getInfo, change }) {
    const symbol = el('b', {});
    const name = el('span', {});
    const move = el('span', { className: 'cs-chg' });
    const node = el('header', { className: 'cs-top' },
        el('button', { type: 'button', className: 'cs-round', 'aria-label': 'Zurück zu den Insights', onclick: back }, icon('zurueck')),
        el('button', { type: 'button', className: 'cs-title', 'aria-label': 'Andere Aktie suchen', onclick: openSearch }, el('span', { className: 'cs-two' }, symbol, name), move),
        el('button', { type: 'button', className: 'cs-round', 'aria-label': 'Aktie suchen', onclick: openSearch }, icon('suche')));
    document.body.prepend(node);
    let shown = '';
    return async (ticker) => {
        shown = ticker;
        symbol.textContent = ticker;
        name.textContent = '';
        move.hidden = true;
        const [info, value] = await Promise.all([getInfo(ticker).catch(() => null), change(ticker).catch(() => null)]);
        if (shown !== ticker) return;
        name.textContent = info?.name ?? '';
        document.title = info?.name ? `${ticker}, ${info.name}` : 'Charts';
        if (value == null) return;
        move.textContent = fmtChange(value);
        move.className = `cs-chg${value > 0 ? ' up' : value < 0 ? ' down' : ''}`;
        move.hidden = false;
    };
}
