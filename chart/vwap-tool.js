import { getDrawingType, registerDrawingType } from '@luxalgo/vela/plugin';

// Velas „Verankerter VWAP“ rechnet fest mit dem Mittelkurs (H+L+C)/3. Diese Fassung ergänzt die Quelle und
// kommt als zwei Werkzeuge mit Simons TradingView-Einstellungen, beide mit 1 Standardabweichung und Preisschild:
//   Low:  Quelle Tief, nur das untere Band sichtbar (grün)
//   High: Quelle Hoch, nur das obere Band sichtbar (rot)

const GREEN = '#4CAF50';
const RED = '#F23645';
const HIDDEN = '#2962FF00';
const SOURCES = {
    low: ['Tief', (b) => b.low],
    high: ['Hoch', (b) => b.high],
    close: ['Schluss', (b) => b.close],
    open: ['Eröffnung', (b) => b.open],
    hl2: ['(H+T)/2', (b) => (b.high + b.low) / 2],
    hlc3: ['(H+T+S)/3', (b) => (b.high + b.low + b.close) / 3],
    ohlc4: ['(E+H+T+S)/4', (b) => (b.open + b.high + b.low + b.close) / 4],
};
const LOW = {
    source: 'low', multiplier: 1,
    midColor: HIDDEN, midStyle: 'solid',
    upperColor: HIDDEN, upperStyle: 'solid',
    lowerColor: GREEN, lowerStyle: 'solid',
    bandFill: HIDDEN,
};
const HIGH = { ...LOW, source: 'high', upperColor: RED, lowerColor: HIDDEN };
const visible = (color) => !!color && !/^#[0-9a-f]{6}00$/i.test(color) && color !== 'transparent';

/** Volumengewichteter Schnitt und Standardabweichung ab dem ersten Balken. Ohne Volumen zählt jeder Balken gleich. */
export function anchoredVwap(bars, source, mult) {
    const pick = (SOURCES[source] ?? SOURCES.hlc3)[1];
    const useVol = bars.some((b) => b.volume > 0);
    let w = 0;
    let mean = 0;
    let s = 0;
    return bars.map((b) => {
        const v = useVol ? Math.max(0, b.volume || 0) : 1;
        const x = pick(b);
        if (v > 0) {
            w += v;
            const d = x - mean;
            mean += (d * v) / w;
            s += v * d * (x - mean);
        }
        const mid = w > 0 ? mean : x;
        const dev = w > 0 ? Math.sqrt(Math.max(0, s / w)) * mult : 0;
        return { time: b.time, mid, upper: mid + dev, lower: mid - dev };
    });
}

/** Index der letzten Kerze, die bei `time` schon begonnen hat (-1: keine). */
function startIndex(bars, time) {
    let lo = 0;
    let hi = bars.length;
    while (lo < hi) {
        const m = (lo + hi) >> 1;
        if (bars[m].time <= time) lo = m + 1; else hi = m;
    }
    return lo - 1;
}

const base = getDrawingType('anchoredvwap');
const VelaVwap = base.create({ paneId: 'price', anchors: [] }).constructor;

class SourceVwap extends VelaVwap {
    constructor(init) {
        super(init);
        if (!init.props) this.vwap = { ...this.preset };
    }

    get preset() { return LOW; }

    // Zeichnungen aus der alten Fassung haben keine Quelle und behalten ihren Mittelkurs
    readProps(props) { this.vwap = { ...this.preset, source: 'hlc3', ...props }; }

    // Vela merkt sich den genauen Klickpunkt zwischen zwei Kerzen. Hier rastet der Anker wie in TradingView auf
    // der nächsten Kerze ein, sonst fehlte je nach Klick die angeklickte Kerze in der Rechnung.
    snap(time, proj = this.proj) {
        const bars = proj?.barsInRange?.(Number.NEGATIVE_INFINITY, Number.POSITIVE_INFINITY);
        if (!bars?.length) return time;
        const x = proj.xOf(time);
        const i = Math.max(0, startIndex(bars, time));
        const next = bars[i + 1];
        return next && Math.abs(proj.xOf(next.time) - x) < Math.abs(proj.xOf(bars[i].time) - x) ? next.time : bars[i].time;
    }

    placeAnchor(_index, point, proj) { return { ...point, time: this.snap(point.time, proj) }; }

    dragHandle(_index, pt) { this.anchors[0].time = this.snap(pt.time); }

    translateBody(dt, _dp, orig) { return orig.map((o) => ({ ...o, time: this.snap(o.time + dt) })); }

    series(proj) {
        this.proj = proj;
        const all = this.anchors[0] && proj.barsInRange?.(Number.NEGATIVE_INFINITY, Number.POSITIVE_INFINITY);
        if (!all?.length) return null;
        // ab der Kerze, in der der Anker liegt: im Wochenchart also ab der ganzen Woche
        const bars = all.slice(Math.max(0, startIndex(all, this.anchors[0].time)));
        const pts = anchoredVwap(bars, this.vwap.source, this.vwap.multiplier);
        this.cachedRange = { min: Math.min(...pts.map((p) => p.lower)), max: Math.max(...pts.map((p) => p.upper)) };
        this.cachedExtent = { min: pts[0].time, max: pts.at(-1).time };
        this.last = pts.at(-1);
        return pts;
    }

    // Greifen nur an sichtbaren Linien, sonst fängt die durchsichtige VWAP-Linie Klicks ab
    hitTest(px, py, proj, tol) {
        const L = this.layout(proj);
        if (!L) return false;
        const near = (pts) => pts.some(([bx, by], i) => {
            if (!i) return false;
            const [ax, ay] = pts[i - 1];
            const dx = bx - ax;
            const dy = by - ay;
            const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy || 1)));
            return Math.hypot(px - ax - t * dx, py - ay - t * dy) <= tol;
        });
        return ['mid', 'upper', 'lower'].some((k) => visible(this.vwap[`${k}Color`]) && near(L[k]));
    }

    // Preisschild: letzter Wert jeder sichtbaren Linie
    priceLabelPrices() {
        return this.last ? ['upper', 'mid', 'lower'].filter((k) => visible(this.vwap[`${k}Color`])).map((k) => this.last[k]) : [];
    }

    priceLabelsByDefault() { return true; }

    schema() {
        const s = super.schema();
        return {
            ...s,
            fields: [
                { path: 'vwap.source', label: 'Quelle', kind: 'select', options: Object.entries(SOURCES).map(([value, [label]]) => ({ value, label })), group: 'behavior' },
                ...s.fields,
            ],
        };
    }
}

class HighVwap extends SourceVwap {
    constructor(init) {
        super(init);
        this.type = 'cs-vwap-high';
    }

    get preset() { return HIGH; }
}

const tool = (type, label, color, Tool) => registerDrawingType({
    ...base, type, label,
    icon: base.icon.replaceAll('currentColor', color),
    defaultStyle: { lineColor: color, lineWidth: 1, lineStyle: 'solid' },
    create: (init) => new Tool(init),
});
tool('anchoredvwap', 'Anchored VWAP Low (grün)', GREEN, SourceVwap);
tool('cs-vwap-high', 'Anchored VWAP High (rot)', RED, HighVwap);
