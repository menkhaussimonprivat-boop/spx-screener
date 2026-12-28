import { ask, el } from './util.js';
import { loadFiles } from './scripts.js';

const TEMPLATE = `//@version=6\nindicator("My indicator", overlay=true)\nlen = input.int(20, "Length")\nplot(ta.ema(close, len), "EMA", color.orange, 2)
`;

export function mountPinePanel(ctx, body, scripts, overwrite) {
    let chart;
    let handle; // Testlauf aus dem Editor, wird beim nächsten Lauf ersetzt

    const select = el('select', { 'aria-label': 'Open saved script' });
    const name = el('input', { type: 'text', placeholder: 'Script name', 'aria-label': 'Script name' });
    const code = el('textarea', { spellcheck: false, value: TEMPLATE, 'aria-label': 'Pine code' });
    const out = el('pre', { className: 'cs-out', role: 'status' });
    const say = (text, bad) => { out.textContent = text; out.classList.toggle('bad', !!bad); };
    const options = () => select.replaceChildren(el('option', { value: '' }, 'New script'),
        ...scripts.names().map((n) => el('option', { value: n }, n)));

    async function run() {
        if (!chart) return;
        say('Calculating …');
        const target = chart;
        try { handle?.remove(); } catch { /* war schon entfernt */ }
        handle = undefined;
        const res = await target.runIndicator(code.value, { language: 'pine' });
        if (res.ok) { handle = res.handle; say('Test run, it ends when you reload. “Add to chart” keeps the script in the chart.'); }
        else say(res.error?.message ?? String(res.error), true);
    }
    /** Speichert unter dem eingetragenen Namen. Liefert ihn, oder '' wenn nichts gespeichert wurde. */
    async function save() {
        const n = name.value.trim();
        if (!n) { name.focus(); say('Please enter a script name first.', true); return ''; }
        if (scripts.has(n) && select.value !== n && !await overwrite(n)) return '';
        try { await scripts.save(n, code.value); } catch (e) { say(`Not saved: ${e.message}`, true); return ''; }
        options();
        select.value = n;
        say(ONLINE ? `“${n}” is saved.` : `Saved as pine/${n}.pine.`);
        return n;
    }
    /** Dauerhaft in den Chart: Das gespeicherte Skript ersetzt den Testlauf. */
    async function keep() {
        const n = await save();
        if (!n) return;
        try { handle?.remove(); } catch { /* war schon entfernt */ }
        handle = undefined;
        scripts.set(n, true);
        say(`“${n}” is in the chart and stays there, for every stock. You can switch it off under “My scripts”.`);
    }

    // ---------- Nur online: Dort gibt es keinen Ordner, in den man Dateien legen oder aus dem man sie löschen kann. ----------
    async function load(files) {
        const { names, error } = await loadFiles(files, scripts, overwrite);
        if (names.length) { options(); select.value = names[0]; select.dispatchEvent(new Event('change')); }
        if (error) say(`Not loaded: ${error}`, true);
        else if (names.length) say(`Loaded: ${names.join(', ')}. Switch them on under “My scripts”.`);
    }
    async function remove() {
        const n = select.value;
        if (!n) return say('Select a saved script above first.', true);
        if (!await ask({ title: `“${n}”?`, text: 'If you are signed in, the script disappears on all your devices.', ok: 'Delete', danger: true })) return;
        try { await scripts.remove(n); } catch (e) { return say(`Not deleted: ${e.message}`, true); }
        options();
        select.dispatchEvent(new Event('change'));
        say(`“${n}” is deleted.`);
    }
    const file = el('input', { type: 'file', accept: '.pine,.txt', multiple: true, hidden: true, onchange: () => { load([...file.files]); file.value = ''; } });
    const extra = ONLINE ? el('div', { className: 'cs-acts' }, el('button', { type: 'button', title: 'Files ending in .pine', onclick: () => file.click() }, 'Load files'), el('button', { type: 'button', className: 'danger', onclick: remove }, 'Delete'), file) : null;

    select.addEventListener('change', () => { name.value = select.value; code.value = scripts.text(select.value) ?? TEMPLATE; say(''); });
    code.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) { e.preventDefault(); run(); }
        else if (e.key === 's' && (e.metaKey || e.ctrlKey)) { e.preventDefault(); save(); }
        else if (e.key === 'Tab' && !e.shiftKey) { e.preventDefault(); code.setRangeText('    ', code.selectionStart, code.selectionEnd, 'end'); }
        e.stopPropagation();
    });
    options();
    const stop = scripts.watch(() => { const n = select.value; options(); select.value = scripts.has(n) ? n : ''; });
    body.append(el('div', { className: 'cs-panel cs-pine' },
        el('div', { className: 'cs-form' }, select, name), code,
        el('div', { className: 'cs-acts' }, el('button', { type: 'button', className: 'main', title: '⌘↵ or Ctrl+Enter', onclick: run }, 'Run'), el('button', { type: 'button', title: 'Saves the script and keeps it in the chart', onclick: keep }, 'Add to chart'), el('button', { type: 'button', title: '⌘S or Ctrl+S', onclick: save }, 'Save')), extra, out));

    return { destroy: stop, onChart: (c) => { if (c !== chart) { chart = c; handle = undefined; } } };
}
