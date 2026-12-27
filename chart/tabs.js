import { el } from './util.js';

// Nur ein Tab speichert. Öffnet sich ein neuer, übernimmt er: Der alte schreibt Offenes noch weg und zeigt einen Hinweis.
const WAIT = 400; // so lange wartet der neue Tab höchstens auf den alten

export function takeOver(finish) {
    const channel = new BroadcastChannel('charting');
    return new Promise((ready) => {
        const timer = setTimeout(ready, WAIT);
        channel.onmessage = async ({ data }) => {
            if (data === 'fertig') { clearTimeout(timer); ready(); return; }
            if (data !== 'neu') return;
            channel.onmessage = null;
            await finish();
            channel.postMessage('fertig');
            channel.close();
            document.body.append(el('div', { className: 'cs-away' }, el('h2', {}, 'In einem anderen Tab geöffnet'), el('p', {}, 'Die Charts laufen immer nur in einem Tab.'), el('button', { type: 'button', className: 'main', onclick: () => location.reload() }, 'Hier weiterarbeiten')));
        };
        channel.postMessage('neu');
    });
}
