import { registerNativeIndicator } from '@luxalgo/vela/plugin';
import { api } from './util.js';
import L from './screener/logic.js';
import T from './screener/trades.js';

// Käufe und Verkäufe aus dem Trading Diary (daten/trades.json) als Marken an den Kerzen.
// Bewusst keine Zeichnungen: die würden in daten/zeichnungen landen und ließen sich im Chart verschieben.

const TYPE = 'cs-trades';
const REFRESH = 60_000;
const SIDE = {
    kauf: { one: 'Buy', short: 'B', style: 'label_up', yloc: 'belowbar', color: '#1E60A4' },
    verkauf: { one: 'Sell', short: 'S', style: 'label_down', yloc: 'abovebar', color: '#7B52AB' },
};
const REASONS = [['technicals', 'Technicals'], ['fundamentals', 'Fundamentals'], ['hypothese', 'Hypothesis'], ['invalidation', 'Invalidation']];
const num = new Intl.NumberFormat('en-US', { maximumFractionDigits: 8 });

let trades = [];
let seen = '';
let onChange = () => {};
const running = new Set();
const ownIds = new Set();

export async function refresh() {
    try {
        const next = (await api('trades')).trades;
        const text = JSON.stringify(next);
        if (text === seen) return;
        seen = text;
        trades = next;
        running.forEach((r) => r.paint());
        onChange();
    } catch { /* älterer oder beendeter Server: Chart läuft ohne Marken weiter, nächster Versuch folgt */ }
}

const describe = (t) => [
    `${SIDE[t.seite].one} ${num.format(t.menge)} at ${num.format(t.preis)} ${t.waehrung}, ${L.fmtDate(t.datum)}${t.zeit ? ` ${t.zeit}` : ''}`,
    ...REASONS.filter(([k]) => t[k]).map(([k, label]) => `${label}: ${t[k]}`),
].join('\n');

/** Index der letzten Kerze, für die `ok` gilt (-1: keine); `ok` muss vorne wahr und hinten falsch sein. */
function lastWhere(bars, ok) {
    let lo = 0;
    let hi = bars.length;
    while (lo < hi) {
        const m = (lo + hi) >> 1;
        if (ok(bars[m])) lo = m + 1; else hi = m;
    }
    return lo - 1;
}

/**
 * Kerze eines Trades. Verglichen wird der Kalendertag in Börsenzeit, weil Tagesbalken erst zum Börsenstart beginnen:
 * Ein vorbörslicher Kauf gehört trotzdem zu diesem Tag. Ohne Uhrzeit zählt im Intraday-Chart die erste Kerze des Tages.
 */
export function barOf(trade, bars, dayOf, intraday, live = true) {
    const day = trade.ms ? dayOf(trade.ms) : trade.datum;
    const i = lastWhere(bars, (b) => dayOf(b.time) <= day);
    if (i < 0) return null; // vor der geladenen Historie
    if (!live && i === bars.length - 1 && dayOf(bars[i].time) < day) return null; // Replay: noch nicht passiert
    if (!intraday || dayOf(bars[i].time) !== day) return bars[i];
    const first = lastWhere(bars, (b) => dayOf(b.time) < day) + 1;
    return bars[trade.ms ? Math.max(first, lastWhere(bars, (b) => b.time <= trade.ms)) : first];
}

export function setupTrades({ getInfo, tickerOf, changed }) {
    onChange = changed;
    registerNativeIndicator({
        type: TYPE, title: 'Trades from the trading journal', paneHint: 'price', overlay: true, legend: false, catalog: false,
        inputsSchema: () => [],
        defaultInputs: () => ({}),
        create() {
            let ctx;
            let dayOf;
            const self = {
                paint() {
                    if (!ctx || !dayOf) return;
                    const bars = ctx.bars();
                    const symbols = T.family(tickerOf(ctx.symbol)); // Trades erscheinen auch bei anderen Notierungen derselben Aktie
                    const intraday = /^\d+$/.test(ctx.timeframe);
                    const groups = new Map(); // je Kerze und Seite eine Marke, sonst lägen sie übereinander
                    for (const t of trades) {
                        const bar = symbols.includes(t.symbol) && t.art !== 'gutschrift' && bars.length ? barOf(t, bars, dayOf, intraday, ctx.live) : null;
                        if (!bar) continue;
                        const key = `${t.seite}|${bar.time}`;
                        if (!groups.has(key)) groups.set(key, { bar, side: SIDE[t.seite], list: [] });
                        groups.get(key).list.push(t);
                    }
                    ctx.emit({
                        labels: [...groups].map(([key, { bar, side, list }]) => ({
                            id: `${TYPE}|${key}`, paneId: 'price', xloc: 'bar_time', x: bar.time, y: side.yloc === 'belowbar' ? bar.low : bar.high,
                            yloc: side.yloc, style: side.style, color: side.color, textColor: '#ffffff', size: 'small', textAlign: 'center', fontFamily: 'default',
                            text: `${side.short} ${num.format(Number(list.reduce((sum, t) => sum + t.menge, 0).toPrecision(12)))}`,
                            tooltip: list.map(describe).join('\n\n'),
                        })),
                    });
                },
            };
            const run = async (c) => {
                running.add(self);
                const info = await getInfo(tickerOf(c.symbol)).catch(() => null);
                if (ctx !== c) return;
                const f = new Intl.DateTimeFormat('sv-SE', { timeZone: info?.timezone ?? 'UTC' });
                dayOf = (ms) => f.format(ms);
                self.paint();
            };
            return {
                start(c) { ctx = c; run(c); },
                onBars: () => self.paint(),
                onViewport() {},
                setInputs() {},
                suspend: () => running.delete(self),
                resume() { running.add(self); self.paint(); },
                stop() { running.delete(self); ctx = null; },
            };
        },
    });
    refresh();
    setInterval(() => { if (!document.hidden) refresh(); }, REFRESH);
    document.addEventListener('visibilitychange', () => { if (!document.hidden) refresh(); });
}

/** Erst nach den gespeicherten Indikatoren hinzufügen, damit deren Ids und Ebenen bleiben, wie sie im Layout stehen. */
export async function showTrades(chart) {
    await chart.ready().catch(() => {});
    const { id } = chart.addNativeIndicator(TYPE);
    ownIds.add(id);
    chart.renderer.applyConfig({ stacking: { series: { [id]: 1 } } }); // vor Kerzen (0) und Indikatoren (negativ)
}

/** Die Marken gehören nicht ins gespeicherte Layout, sie kommen bei jedem Laden neu aus dem Diary. */
export function withoutTrades(stateText) {
    const state = JSON.parse(stateText);
    for (const c of state.charts ?? []) {
        if (c.indicators?.natives) c.indicators.natives = c.indicators.natives.filter((n) => (n?.type ?? n) !== TYPE);
        for (const id of ownIds) delete c.rendererConfig?.stacking?.series?.[id];
    }
    return JSON.stringify(state);
}
