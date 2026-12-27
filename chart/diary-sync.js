// Gleicht daten/trades.json mit dem Konto ab. Dieselben Trades zeigt das Trading Journal im Aktien-Screener auf jedem Gerät.
// Die Datei bleibt hier die Arbeitskopie: Das Terminal kann jederzeit hineinschreiben, deshalb wird sie jedes Mal frisch gelesen
// und nur ersetzt, wenn sie sich seitdem nicht geändert hat.
import A from './screener/account.js';
import T from './screener/trades.js';
import { api } from './util.js';

const TOO_BIG = 'konto/trades-zu-gross';

export function createDiary({ session, cloud, applyTrades, changed }) {
    let running = null;
    let again = false;
    let stopped = false;
    let message = '';
    let uidSeen = '';
    const user = () => session.status().user;
    const put = (d) => api('trades/roh', { method: 'PUT', body: JSON.stringify(d) });

    async function once(uid) {
        for (let i = 0; i < 5; i++) {
            const file = await api('trades/roh');
            const here = T.sanitize({ trades: file.trades });
            if (here.trades.length !== file.trades.length) throw new Error('Ein Trade in daten/trades.json ist nicht lesbar. Es wurde nichts übertragen.');
            try {
                // Ab dem ersten Versuch gehören die Trades zu diesem Konto. So bekommt sie nie der nächste, der sich hier anmeldet.
                if (!file.uid) { await put({ trades: file.trades, stand: file.stand, uid, basis: null }); file.uid = uid; }
                const own = file.uid === uid;
                const local = own ? here : T.empty();
                const base = own && file.basis ? T.sanitize(file.basis) : null;
                let merged;
                await cloud.transact(uid, (text) => {
                    if (text === null && base) throw { code: 'konto/weg' };
                    let remote = null;
                    try { remote = JSON.parse(text); } catch { /* unlesbar: der Stand von hier ersetzt ihn */ }
                    merged = T.merge(base, local, T.sanitize(remote));
                    const out = JSON.stringify(merged);
                    if (out.length > A.MAX_TEXT) throw { code: TOO_BIG };
                    return out === text ? null : out;
                }, 'trades');
                if (stopped || user()?.uid !== uid) return;
                await put({ trades: merged.trades, stand: file.stand, uid, basis: merged });
                applyTrades(base?.trades ?? [], local.trades); // was hier im Terminal dazukam; Trades aus dem Screener hat er schon selbst verbucht
                changed();
                return;
            } catch (e) {
                if (e.status !== 409) throw e; // sonst: inzwischen im Terminal geändert, noch einmal von vorn
            }
        }
        throw new Error('Die Trades ändern sich gerade laufend.');
    }
    function sync() {
        if (stopped || !user()) return Promise.resolve(false);
        if (running) { again = true; return running; }
        again = false;
        running = once(user().uid).then(() => { message = ''; return true; }, async (e) => {
            message = `Trades: ${e instanceof Error && !e.code ? e.message : A.errorText(e)}`;
            // Konto anderswo gelöscht: Die Trades bleiben hier und gehören wieder niemandem
            if (e.code === 'konto/weg') { const f = await api('trades/roh'); await put({ trades: f.trades, stand: f.stand, uid: '', basis: null }); }
            return false;
        }).catch(() => false).then((ok) => {
            running = null;
            document.dispatchEvent(new CustomEvent('cs:account'));
            return ok && again ? sync() : ok;
        });
        return running;
    }
    document.addEventListener('cs:account', () => {
        const uid = user()?.uid ?? '';
        if (uid === uidSeen) return;
        uidSeen = uid;
        if (uid) sync();
    });
    document.addEventListener('visibilitychange', () => { if (!document.hidden) sync(); });

    return {
        sync,
        message: () => message,
        /** Nach dem Abmelden: Die Trades stehen im Konto, der Server legt vorher noch eine Sicherung an. */
        async clear() {
            const f = await api('trades/roh');
            if (f.uid) await put({ trades: [], stand: f.stand, uid: '', basis: null });
            message = '';
            changed();
        },
        async stop() { await running; stopped = true; },
    };
}
