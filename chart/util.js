import { api as onlineApi } from './online.js';

// ONLINE setzt build.mjs: true für die Fassung auf der Webseite, false für das Programm auf dem Mac.
export const api = ONLINE ? onlineApi : serverApi;
async function serverApi(path, init) {
    const res = await fetch(`/api/${path}`, init);
    const data = await res.json().catch(() => ({ error: `HTTP ${res.status}` }));
    if (!res.ok) throw Object.assign(new Error(data.error ?? `HTTP ${res.status}`), { status: res.status });
    return data;
}

export function el(tag, props = {}, ...children) {
    const node = document.createElement(tag);
    for (const [k, v] of Object.entries(props)) {
        if (k.startsWith('on')) node.addEventListener(k.slice(2), v);
        else if (k in node) node[k] = v;
        else node.setAttribute(k, v);
    }
    node.append(...children.filter((c) => c != null));
    return node;
}

const int = new Intl.NumberFormat('de-DE', { maximumFractionDigits: 0 });
const big = new Intl.NumberFormat('de-DE', { notation: 'compact', maximumFractionDigits: 2 });
const pct = new Intl.NumberFormat('de-DE', { style: 'percent', minimumFractionDigits: 2, maximumFractionDigits: 2 });
export const fmtInt = (n) => (n == null ? '–' : int.format(n));
export const fmtBig = (n) => (n == null ? '–' : big.format(n));
export const fmtPct = (n) => (n == null || !Number.isFinite(n) ? '–' : pct.format(n));
