import { api, el } from './util.js';

// Eigene Pine-Skripte als feste Indikatoren: Liste mit Schaltern, erreichbar über „My scripts“ in der Leiste des Charts.
// Ein eingeschaltetes Skript steht im Layout dieses Geräts und läuft damit bei jeder Aktie und nach jedem Neuladen weiter.

/**
 * initial: [{ name, script }]. cell: () => das aktive Chartfeld, cells: () => alle Felder (ChartCell von Vela).
 * Vela liest seine Liste der Skripte nur beim Aufbau. Alle Felder teilen sich aber dieselbe Reihe (cell.manifest), hier wird sie
 * mitgeführt: So lassen sich neue Skripte ohne Neuladen einschalten und stehen auch im Fenster „Indicators“.
 */
export function createScripts({ initial, cell, cells }) {
    const texts = new Map(initial.map((s) => [s.name, s.script]));
    const watchers = new Set();
    const tell = () => watchers.forEach((fn) => fn());
    const running = (c, name) => c.instances.filter((i) => i.entry.name === name && !i.external);

    function entry(name) {
        const list = cell().manifest;
        let e = list.find((x) => x.name === name);
        if (!e) { e = { name, script: texts.get(name), language: 'pine', enabled: false }; list.push(e); }
        return e;
    }
    function off(c, name) {
        for (const i of running(c, name)) c.removeFromChart(c.onChartRows().length - c.instances.length + c.instances.indexOf(i)); // eingebaute Indikatoren stehen vorn
    }
    /** Der Text hat sich geändert: Wo das Skript läuft, läuft ab jetzt die neue Fassung, mit den eigenen Einstellungen. */
    function put(name, text) {
        const same = texts.get(name) === text;
        texts.set(name, text);
        entry(name).script = text;
        if (!same) for (const c of cells()) {
            if (!running(c, name).length) continue;
            const old = running(c, name)[0];
            off(c, name);
            c.addManifestInstance(entry(name), { ...old.values }); // beim Entfernen merkt sich Vela darin die geänderten Einstellungen
        }
        tell();
    }
    function drop(name) {
        for (const c of cells()) off(c, name);
        texts.delete(name);
        const list = cell().manifest;
        const at = list.findIndex((x) => x.name === name);
        if (at >= 0) list.splice(at, 1);
        tell();
    }
    return {
        names: () => [...texts.keys()].sort((a, b) => a.localeCompare(b, 'en')),
        has: (name) => texts.has(name),
        text: (name) => texts.get(name),
        isOn: (name) => running(cell(), name).length > 0,
        set(name, on) {
            if (on && !running(cell(), name).length) cell().addManifestInstance(entry(name), { presetDefault: true });
            if (!on) off(cell(), name);
            tell();
        },
        async save(name, text) { await api(`scripts/${encodeURIComponent(name)}`, { method: 'PUT', body: text }); put(name, text); },
        async remove(name) { await api(`scripts/${encodeURIComponent(name)}`, { method: 'DELETE' }); drop(name); },
        /** Neuer Stand aus dem Konto oder einem anderen Tab. */
        replace(next) {
            for (const name of [...texts.keys()]) if (!(name in next)) drop(name);
            for (const [name, text] of Object.entries(next)) put(name, text);
        },
        watch(fn) { watchers.add(fn); return () => watchers.delete(fn); },
    };
}

/** Name eines Skripts aus dem Dateinamen. Handys hängen bei einer zweiten Fassung „ (1)“ an, gemeint ist dasselbe Skript. */
export const nameOf = (file) => file.normalize('NFC').replace(/\.(pine|txt)$/i, '').replace(/ ?\(\d+\)$/, '').trim();

/** Dateien vom Gerät speichern. overwrite(name) fragt nach, bevor ein anderes Skript ersetzt wird. Liefert { names, error }. */
export async function loadFiles(files, scripts, overwrite) {
    const names = [];
    try {
        for (const f of files) {
            const name = nameOf(f.name);
            const text = await f.text();
            if (scripts.has(name) && scripts.text(name) !== text && !await overwrite(name)) continue;
            await scripts.save(name, text);
            names.push(name);
        }
    } catch (e) { return { names, error: e.message }; }
    return { names, error: '' };
}

/** Das Fenster „My scripts“. edit() öffnet den Pine-Editor. */
export function openScripts({ scripts, overwrite, edit }) {
    if (document.querySelector('.cs-scripts')) return;
    const list = el('div', { className: 'cs-switches' });
    const out = el('p', { className: 'cs-note', role: 'status' });
    const file = el('input', { type: 'file', accept: '.pine,.txt', multiple: true, hidden: true, onchange: async () => {
        const { names, error } = await loadFiles([...file.files], scripts, overwrite);
        file.value = '';
        out.textContent = error ? `Not loaded: ${error}` : names.length ? 'Loaded. Switch a script on to add it to the chart.' : '';
    } });
    const paint = () => {
        const focus = document.activeElement?.dataset?.name;
        list.replaceChildren(...scripts.names().map((name) => {
            const on = scripts.isOn(name);
            const b = el('button', { type: 'button', role: 'switch', className: 'cs-switch', onclick: () => { out.textContent = ''; scripts.set(name, !on); } }, el('span', {}, name), el('i', { 'aria-hidden': 'true' }));
            b.setAttribute('aria-checked', String(on));
            b.dataset.name = name;
            return b;
        }));
        if (!list.childElementCount) list.append(el('p', { className: 'cs-note' }, ONLINE ? 'No scripts yet. Load your .pine files, or write one in the editor.' : 'No scripts yet. Put .pine files into the “pine” folder, or write one in the editor.'));
        if (focus) [...list.children].find((x) => x.dataset.name === focus)?.focus();
    };
    const dialog = el('dialog', { className: 'cs-alert cs-scripts', 'aria-label': 'My scripts' },
        el('h2', {}, 'My scripts'), el('p', {}, 'Scripts you switch on stay in the chart, for every stock and after reloading.'), list, out,
        el('div', { className: 'cs-alert-b' }, ONLINE ? el('button', { type: 'button', onclick: () => file.click() }, 'Load files') : null,
            el('button', { type: 'button', onclick: () => { dialog.close(); edit(); } }, 'Editor'), el('button', { type: 'button', className: 'main', onclick: () => dialog.close() }, 'Done')), file);
    const stop = scripts.watch(paint);
    paint();
    dialog.addEventListener('keydown', (e) => e.stopPropagation()); // sonst reagieren die Tasten des Charts
    dialog.addEventListener('click', (e) => { if (e.target === dialog) dialog.close(); });
    dialog.addEventListener('close', () => { stop(); dialog.remove(); });
    document.body.append(dialog);
    dialog.showModal();
}
