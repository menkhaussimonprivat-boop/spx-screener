import { ask, el, icon } from './util.js';

// Anmeldung mit Google: Zeile im Panel „Watchlist & Float“ und ein Fenster mit den Einzelheiten.
export function createAccount(session, diary, { onLogin, onLogout }) {
    const line = el('div', { className: 'cs-account' });
    const dialog = el('dialog', { className: 'cs-konto', 'aria-label': 'Account' });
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
        const lose = () => ask({ title: 'Sign out anyway?', text: 'The latest changes are not saved in the account yet and would be lost.', ok: 'Sign out', danger: true });
        const saved = ONLINE || await diary.sync(); // online gehören die Trades zur Sitzung
        if (!saved && !await lose()) return;
        let r = await session.signOut(!saved);
        if (r === 'offen' && await lose()) r = await session.signOut(true);
        if (r === true && ONLINE) { onLogout(); return; }
        if (r === true) await diary.clear();
        if (r === true) { note = 'You are signed out.'; paint(); }
    }
    function paint() {
        const s = session.status();
        if (s.user && s.sync !== 'läuft') note = '';
        const sync = s.sync === 'läuft' ? 'syncing …' : s.sync === 'ok' ? 'saved' : 'not everything saved';
        line.replaceChildren(el('span', {}, s.user ? `Account: ${s.user.name || s.user.email}, ${sync}` : ONLINE ? 'Saved only in this browser' : 'Lists only on this computer'), button(s.user ? 'Account' : 'Sign in', open));
        const text = ONLINE ? (s.user ? [
            p(`Signed in as ${s.user.name || s.user.email}. Status: ${sync}.`),
            p('Watchlists, trades, drawings, Pine scripts and layout are available on every device you sign in on. Computer and phone each have their own layout. When you sign out, everything disappears from this browser and stays in your account.', 'cs-note'),
            p('You can delete the account in the screener, under your name.', 'cs-note'),
        ] : [
            p('With your Google account, watchlists, trades, drawings, Pine scripts and layout are available on every device.'),
            p('When you first sign in, everything in this browser is added to your account. It is stored with Firebase, a Google service.', 'cs-note'),
        ]) : s.user ? [
            p(`Signed in as ${s.user.name || s.user.email}. Status: ${sync}.`),
            p('Watchlists, Owned and trades are the same as in the stock screener. When you sign out they disappear from this program and stay in your account. A backup of the trades remains in daten/sicherung.', 'cs-note'),
        ] : [
            p('With your Google account, watchlists, Owned and trades are the same here and in the stock screener.'),
            p('When you first sign in, both programs are merged and nothing is deleted. The data is stored with Firebase, a Google service. This includes the reasons recorded in your trades. Drawings and float values stay on this computer.', 'cs-note'),
        ];
        const acts = s.user
            ? [button('Sync now', () => { session.sync(); diary?.sync(); }), button('Sign out', logout)]
            : [button(s.loaded || s.message ? 'Sign in with Google' : 'Loading …', () => { onLogin(); session.signIn(); }, { className: 'main', disabled: !s.loaded })];
        dialog.replaceChildren(...[el('div', { className: 'cs-sheet-h' }, el('h2', {}, s.user ? 'Your account' : 'Sign in'), el('button', { type: 'button', className: 'cs-round', 'aria-label': 'Close', onclick: () => dialog.close() }, icon('zu'))),
            note ? p(note) : null, ...[s.message, s.user && diary?.message()].filter(Boolean).map((m) => p(m, 'cs-warn')), ...text, el('div', { className: 'cs-acts' }, ...acts)].filter(Boolean));
    }
    document.addEventListener('cs:account', paint);
    paint();
    return line;
}
