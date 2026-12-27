// Farbschema des Charts: hell und in denselben Farben wie der Aktien-Screener (docs/app.css).
// Ohne Abhängigkeiten, damit die Umstellung alter Layouts ohne Browser testbar bleibt.

const FONT = '"Hanken Grotesk", system-ui, sans-serif';
export const UP = '#1F7A45';
export const DOWN = '#C0392B';

export const theme = {
    background: '#FFFFFF', textColor: '#56636D', gridColor: '#EEF1F3', borderColor: '#DDE2E6', upColor: UP, downColor: DOWN, fontFamily: FONT,
    ui: {
        accent: '#12475E',
        tokens: {
            fg: '#15222B', 'fg-muted': '#56636D', 'fg-faint': '#87929A', 'fg-bright': '#15222B',
            'surface-elev': '#F2F4F5', 'surface-overlay': '#DDE2E6', 'surface-sunken': '#F2F4F5',
            'border-strong': '#C5CED4', 'border-faint': '#E9EDF0',
            hover: 'rgba(18, 71, 94, .06)', active: 'rgba(18, 71, 94, .12)', 'hover-strong': 'rgba(18, 71, 94, .14)',
            focus: 'rgba(15, 90, 124, .5)', 'focus-soft': 'rgba(15, 90, 124, .2)', scroll: '#C3CAD0',
            'accent-bright': '#0F5A7C', highlight: '#C07A14', 'selected-bg': '#12475E', 'selected-fg': '#FFFFFF',
            up: '#1B6E3C', down: '#B3261E', profit: '#1B6E3C', loss: '#B3261E', danger: '#B3261E',
            shadow: '0 10px 30px rgba(21, 34, 43, .16), 0 0 0 1px rgba(21, 34, 43, .1)', 'shadow-dialog': '0 20px 60px rgba(21, 34, 43, .28)', backdrop: 'rgba(21, 34, 43, .38)',
            'radius-sm': '4px', 'radius-md': '6px', 'radius-lg': '12px',
            'font-size-sm': '12px', 'font-size-md': '13px', 'font-size-lg': '15px',
            ease: 'cubic-bezier(.3, .7, .2, 1)', 'dur-fast': '140ms', 'dur-med': '220ms',
        },
    },
};

/** Helligkeit einer Farbe von 0 bis 1; null, wenn sie nicht als #rrggbb oder rgb() dasteht. */
function lightness(color) {
    const hex = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})/i.exec(color ?? '');
    const rgb = hex ? hex.slice(1).map((h) => parseInt(h, 16)) : /^rgba?\(\s*(\d+)[\s,]+(\d+)[\s,]+(\d+)/i.exec(color ?? '')?.slice(1).map(Number);
    return rgb ? (0.299 * rgb[0] + 0.587 * rgb[1] + 0.114 * rgb[2]) / 255 : null;
}

// Kerzenfarben der Bibliothek, solange niemand eigene gewählt hat.
const OLD_UP = /^(#089981|rgba\(8, ?153, ?129)/i;
const OLD_DOWN = /^(#f23645|rgba\(242, ?54, ?69)/i;

// Farben und Schrift des ersten hellen Schemas. Auch sie stehen in jedem gespeicherten Layout und verdeckten sonst das heutige.
const BEFORE = /^(#1C8238|#DE241A|#66666B|#F0F0F3|#E3E3E8|rgba\((28, ?130, ?56|222, ?36, ?26), ?0?\.5\)|-apple-system, BlinkMacSystemFont, Inter\b.*)$/i;
const isMap = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const renew = (o) => Object.fromEntries(Object.entries(o).filter(([, v]) => !(typeof v === 'string' && BEFORE.test(v))).map(([k, v]) => [k, isMap(v) ? renew(v) : v]));

/**
 * Ein gespeichertes Layout für das heutige Schema. Jedes Layout trägt seine Farben in sich, ein dunkles bliebe also dunkel.
 * Entfernt werden die Farben der Fläche und die unveränderten Kerzenfarben, dafür gelten dann die des Schemas. Selbst gewählte
 * Farben bleiben. Aus hellen Layouts fallen nur die Vorgaben des vorigen hellen Schemas weg.
 */
export function brighten(state) {
    if (!state || !Array.isArray(state.charts)) return state;
    const charts = state.charts.map((chart) => {
        const c = chart?.rendererConfig;
        if (!c) return chart;
        if (!((lightness(c.layout?.background) ?? 1) < 0.5)) return { ...chart, rendererConfig: renew(c) };
        const { background, textColor, fontFamily, ...layout } = c.layout;
        const line = ({ color, ...rest } = {}) => rest;
        const config = { ...c, layout, grid: { vertLines: line(c.grid?.vertLines), horzLines: line(c.grid?.horzLines) } };
        delete config.crosshair;
        if (c.priceScale) { const { borderColor, ...rest } = c.priceScale; config.priceScale = rest; }
        delete config.panes;
        for (const part of ['candles', 'bars', 'baseline', 'columns']) {
            if (c[part]) config[part] = Object.fromEntries(Object.entries(c[part]).filter(([, v]) => !(typeof v === 'string' && (OLD_UP.test(v) || OLD_DOWN.test(v)))));
        }
        return { ...chart, watermark: false, rendererConfig: config };
    });
    return { ...state, charts };
}
