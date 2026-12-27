import { ask, el, icon } from './util.js';

// Anmeldung mit Google: Zeile im Panel „Watchlist & Float“ und ein Fenster mit den Einzelheiten.
export function createAccount(session, diary, { onLogin, onLogout }) {
    const line = el('div', { className: 'cs-account' });
    const dialog = el('dialog', { className: 'cs-konto', 'aria-label': 'Konto' });
    document.body.append(dialog);
    dialog.addEventListener('click', (e) => { if (e.target === dialog) dialog.close(); });
    dialog.addEventListener('keydown', (e) => e.stopPropagation()); // sonst reagieren die Tasten des Charts
    const button = (text, onclick, props = {}) => el('button', { type: 'button', onclick, ...props }, text);
    const p = (text, className = '') => el('p', { className }, text);

    let note = ''; // bleibt stehen, bis das Fenster neu aufgeht oder jemand angemeldet ist
    function open() {
        note = '';
        paint();
        dialog.showModal();
        // Jetzt schon laden: Der Browser öffnet das Google-Fenster nur, wenn es unmittelbar auf den Klick folgt.
        session.load().catch(() => { /* die Meldung steht im Fenster */ });
    }
    async function logout() {
        const lose = () => ask({ title: 'Trotzdem abmelden?', text: 'Die letzten Änderungen sind noch nicht im Konto gespeichert und gehen dann verloren.', ok: 'Abmelden', danger: true });
        const saved = ONLINE || await diary.sync(); // online gehören die Trades zur Sitzung
        if (!saved && !await lose()) return;
        let r = await session.signOut(!saved);
        if (r === 'offen' && await lose()) r = await session.signOut(true);
        if (r === true && ONLINE) { onLogout(); return; }
        if (r === true) await diary.clear();
        if (r === true) { note = 'Du bist abgemeldet.'; paint(); }
    }
    function paint() {
        const s = session.status();
        if (s.user && s.sync !== 'läuft') note = '';
        const sync = s.sync === 'läuft' ? 'wird abgeglichen …' : s.sync === 'ok' ? 'gespeichert' : 'nicht alles gespeichert';
        line.replaceChildren(el('span', {}, s.user ? `Konto: ${s.user.name || s.user.email}, ${sync}` : ONLINE ? 'Nur in diesem Browser gespeichert' : 'Listen nur auf diesem Rechner'), button(s.user ? 'Konto' : 'Anmelden', open));
        const text = ONLINE ? (s.user ? [
            p(`Angemeldet als ${s.user.name || s.user.email}. Stand: ${sync}.`),
            p('Watchlists, Trades, Zeichnungen, Pine-Skripte und Layout sind auf jedem Gerät da, auf dem du dich anmeldest. Rechner und Handy haben je ein eigenes Layout. Beim Abmelden verschwindet alles aus diesem Browser, im Konto bleibt es.', 'cs-note'),
            p('Löschen kannst du das Konto im Screener, unter deinem Namen.', 'cs-note'),
        ] : [
            p('Mit deinem Google-Konto sind Watchlists, Trades, Zeichnungen, Pine-Skripte und Layout auf jedem Gerät da.'),
            p('Beim ersten Anmelden kommt das, was in diesem Browser liegt, ins Konto dazu. Gespeichert wird bei Firebase, einem Dienst von Google.', 'cs-note'),
        ]) : s.user ? [
            p(`Angemeldet als ${s.user.name || s.user.email}. Listen: ${sync}.`),
            p('Watchlists, Owned und Trades sind dieselben wie im Aktien-Screener. Beim Abmelden verschwinden sie aus diesem Programm, im Konto bleiben sie. Von den Trades bleibt eine Sicherung in daten/sicherung.', 'cs-note'),
        ] : [
            p('Mit deinem Google-Konto sind Watchlists, Owned und Trades hier und im Aktien-Screener gleich.'),
            p('Beim ersten Anmelden wird der Stand beider Programme zusammengeführt, gelöscht wird nichts. Gespeichert wird bei Firebase, einem Dienst von Google. Dazu gehören auch die Gründe, die in deinen Trades stehen. Zeichnungen und Float-Werte bleiben auf diesem Rechner.', 'cs-note'),
        ];
        const acts = s.user
            ? [button('Jetzt abgleichen', () => { session.sync(); diary?.sync(); }), button('Abmelden', logout)]
            : [button(s.loaded || s.message ? 'Mit Google anmelden' : 'Wird geladen …', () => { onLogin(); session.signIn(); }, { className: 'main', disabled: !s.loaded })];
        dialog.replaceChildren(...[el('div', { className: 'cs-sheet-h' }, el('h2', {}, s.user ? 'Dein Konto' : 'Anmelden'), el('button', { type: 'button', className: 'cs-round', 'aria-label': 'Schließen', onclick: () => dialog.close() }, icon('zu'))),
            note ? p(note) : null, ...[s.message, s.user && diary?.message()].filter(Boolean).map((m) => p(m, 'cs-warn')), ...text, el('div', { className: 'cs-acts' }, ...acts)].filter(Boolean));
    }
    document.addEventListener('cs:account', paint);
    paint();
    return line;
}
