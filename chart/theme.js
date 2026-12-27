// Farbschema des Charts: hell und in denselben Farben wie der Aktien-Screener (docs/app.css).
// Ohne Abhängigkeiten, damit die Umstellung alter Layouts ohne Browser testbar bleibt.

const FONT = '-apple-system, BlinkMacSystemFont, Inter, system-ui, sans-serif';
export const UP = '#1C8238';
export const DOWN = '#DE241A';

export const theme = {
    background: '#FFFFFF', textColor: '#66666B', gridColor: '#F0F0F3', borderColor: '#E3E3E8', upColor: UP, downColor: DOWN, fontFamily: FONT,
    ui: {
        accent: '#0071E3',
        tokens: {
            fg: '#1D1D1F', 'fg-muted': '#66666B', 'fg-faint': '#8E8E93', 'fg-bright': '#000000',
            'surface-elev': '#F2F2F7', 'surface-overlay': '#E3E3E8', 'surface-sunken': '#F2F2F7',
            'border-strong': '#D1D1D6', 'border-faint': '#EFEFF2',
            hover: 'rgba(118, 118, 128, .12)', active: 'rgba(118, 118, 128, .18)', 'hover-strong': 'rgba(118, 118, 128, .2)',
            focus: 'rgba(0, 113, 227, .55)', 'focus-soft': 'rgba(0, 113, 227, .22)', scroll: '#C7C7CC',
            'accent-bright': '#0062C4', highlight: '#C27400', 'selected-bg': '#0071E3', 'selected-fg': '#FFFFFF',
            up: '#15762F', down: '#CC0014', profit: '#15762F', loss: '#CC0014', danger: '#CC0014',
            shadow: '0 10px 40px rgba(0, 0, 0, .16), 0 0 0 .5px rgba(0, 0, 0, .08)', 'shadow-dialog': '0 24px 80px rgba(0, 0, 0, .22), 0 0 0 .5px rgba(0, 0, 0, .08)', backdrop: 'rgba(0, 0, 0, .28)',
            'radius-sm': '8px', 'radius-md': '11px', 'radius-lg': '26px',
            'font-size-sm': '12px', 'font-size-md': '13px', 'font-size-lg': '15px',
            ease: 'cubic-bezier(.32, .72, 0, 1)', 'dur-fast': '140ms', 'dur-med': '260ms',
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

/**
 * Ein gespeichertes Layout für das helle Schema. Jedes Layout trägt seine Farben in sich, ein dunkles bliebe also dunkel.
 * Entfernt werden die Farben der Fläche und die unveränderten Kerzenfarben, dafür gelten dann die des Schemas. Selbst gewählte
 * Kerzenfarben bleiben. Helle Layouts gehen unverändert durch.
 */
export function brighten(state) {
    if (!state || !Array.isArray(state.charts)) return state;
    const charts = state.charts.map((chart) => {
        const c = chart?.rendererConfig;
        if (!c || !((lightness(c.layout?.background) ?? 1) < 0.5)) return chart;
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
