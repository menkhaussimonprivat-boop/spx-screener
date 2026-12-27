import { api, ask, el } from './util.js';

const TEMPLATE = `//@version=6\nindicator("My indicator", overlay=true)\nlen = input.int(20, "Length")\nplot(ta.ema(close, len), "EMA", color.orange, 2)
`;

export function mountPinePanel(ctx, body, scripts) {
    const byName = new Map(scripts.map((s) => [s.name, s.script]));
    let chart;
    let handle; // Testlauf aus dem Editor, wird beim nächsten Lauf ersetzt

    const select = el('select', { 'aria-label': 'Open saved script' });
    const name = el('input', { type: 'text', placeholder: 'Script name', 'aria-label': 'Script name' });
    const code = el('textarea', { spellcheck: false, value: TEMPLATE, 'aria-label': 'Pine code' });
    const out = el('pre', { className: 'cs-out', role: 'status' });
    const say = (text, bad) => { out.textContent = text; out.classList.toggle('bad', !!bad); };
    const options = () => select.replaceChildren(el('option', { value: '' }, 'New script'),
        ...[...byName.keys()].sort((a, b) => a.localeCompare(b, 'de')).map((n) => el('option', { value: n }, n)));

    const overwrite = (n) => ask({ title: `“${n}”?`, text: 'A script with this name already exists.', ok: 'Overwrite' });

    async function run() {
        if (!chart) return;
        say('Calculating …');
        const target = chart;
        try { handle?.remove(); } catch { /* war schon entfernt */ }
        handle = undefined;
        const res = await target.runIndicator(code.value, { language: 'pine' });
        if (res.ok) { handle = res.handle; say('Running in the chart. Save the script to keep it.'); }
        else say(res.error?.message ?? String(res.error), true);
    }
    async function save() {
        const n = name.value.trim();
        if (!n) { name.focus(); return say('Please enter a script name first.', true); }
        if (byName.has(n) && select.value !== n && !await overwrite(n)) return;
        try {
            await api(`scripts/${encodeURIComponent(n)}`, { method: 'PUT', body: code.value });
            byName.set(n, code.value);
            options();
            select.value = n;
            saved(ONLINE ? `“${n}” is saved. ` : `Saved as pine/${n}.pine. `);
        } catch (e) { say(`Not saved: ${e.message}`, true); }
    }
    function saved(text) {
        say(text);
        out.append(el('button', { type: 'button', className: 'cs-link', onclick: () => location.reload() }, 'Reload page'), ', then it is in the “Indicators” menu.');
    }

    // ---------- Nur online: Dort gibt es keinen Ordner, in den man Dateien legen oder aus dem man sie löschen kann. ----------
    async function load(files) {
        const names = [];
        try {
            for (const f of files) {
                const n = f.name.normalize('NFC').replace(/\.(pine|txt)$/i, '').trim();
                if (byName.has(n) && !await overwrite(n)) continue;
                const text = await f.text();
                await api(`scripts/${encodeURIComponent(n)}`, { method: 'PUT', body: text });
                byName.set(n, text);
                names.push(n);
            }
        } catch (e) { say(`Not loaded: ${e.message}`, true); }
        if (!names.length) return;
        options();
        select.value = names[0];
        select.dispatchEvent(new Event('change'));
        saved(`Loaded: ${names.join(', ')}. `);
    }
    async function remove() {
        const n = select.value;
        if (!n) return say('Select a saved script above first.', true);
        if (!await ask({ title: `“${n}”?`, text: 'If you are signed in, the script disappears on all your devices.', ok: 'Delete', danger: true })) return;
        try { await api(`scripts/${encodeURIComponent(n)}`, { method: 'DELETE' }); } catch (e) { return say(`Not deleted: ${e.message}`, true); }
        byName.delete(n);
        options();
        select.dispatchEvent(new Event('change'));
        say(`“${n}” is deleted.`);
    }
    const file = el('input', { type: 'file', accept: '.pine,.txt', multiple: true, hidden: true, onchange: () => { load([...file.files]); file.value = ''; } });
    const extra = ONLINE ? el('div', { className: 'cs-acts' }, el('button', { type: 'button', title: 'Files ending in .pine', onclick: () => file.click() }, 'Load files'), el('button', { type: 'button', className: 'danger', onclick: remove }, 'Delete'), file) : null;

    select.addEventListener('change', () => { name.value = select.value; code.value = byName.get(select.value) ?? TEMPLATE; say(''); });
    code.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) { e.preventDefault(); run(); }
        else if (e.key === 's' && (e.metaKey || e.ctrlKey)) { e.preventDefault(); save(); }
        else if (e.key === 'Tab' && !e.shiftKey) { e.preventDefault(); code.setRangeText('    ', code.selectionStart, code.selectionEnd, 'end'); }
        e.stopPropagation();
    });
    options();
    body.append(el('div', { className: 'cs-panel cs-pine' },
        el('div', { className: 'cs-form' }, select, name), code,
        el('div', { className: 'cs-acts' }, el('button', { type: 'button', className: 'main', title: '⌘↵ or Ctrl+Enter', onclick: run }, 'Run'), el('button', { type: 'button', title: '⌘S or Ctrl+S', onclick: save }, 'Save')), extra, out));

    return { onChart: (c) => { if (c !== chart) { chart = c; handle = undefined; } } };
}
