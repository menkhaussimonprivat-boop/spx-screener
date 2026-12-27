// Kurse der Online-Fassung: Auspacken (Gegenstück zu screener/bars.py), Wochen und Monate bilden, Handelszeiten, Suche.
// Ohne DOM und ohne Netz, getestet in tests/chartbars.test.js.

// Endung des Yahoo-Kürzels -> Zeitzone, regulärer Handel und Name der Börse. Die Zeiten dienen nur dazu, einen Tagesbalken an den
// richtigen Kalendertag zu setzen. Halbe Handelstage und Mittagspausen spielen dafür keine Rolle.
const EXCHANGES = {
    '': ['America/New_York', '0930-1600', 'USA'], T: ['Asia/Tokyo', '0900-1530', 'Tokyo'], NS: ['Asia/Kolkata', '0915-1530', 'NSE India'], BO: ['Asia/Kolkata', '0915-1530', 'BSE India'],
    HK: ['Asia/Hong_Kong', '0930-1600', 'Hong Kong'], TW: ['Asia/Taipei', '0900-1330', 'Taiwan'], TWO: ['Asia/Taipei', '0900-1330', 'Taipei Exchange'],
    SS: ['Asia/Shanghai', '0930-1500', 'Shanghai'], SZ: ['Asia/Shanghai', '0930-1500', 'Shenzhen'], KS: ['Asia/Seoul', '0900-1530', 'KOSPI'], KQ: ['Asia/Seoul', '0900-1530', 'KOSDAQ'],
    AX: ['Australia/Sydney', '1000-1600', 'Australia'], NZ: ['Pacific/Auckland', '1000-1645', 'New Zealand'], SI: ['Asia/Singapore', '0900-1700', 'Singapore'],
    KL: ['Asia/Kuala_Lumpur', '0900-1700', 'Malaysia'], BK: ['Asia/Bangkok', '1000-1630', 'Thailand'], JK: ['Asia/Jakarta', '0900-1600', 'Indonesia'],
    VN: ['Asia/Ho_Chi_Minh', '0900-1500', 'Vietnam'], PS: ['Asia/Manila', '0930-1500', 'Philippines'],
    L: ['Europe/London', '0800-1630', 'London'], IL: ['Europe/London', '0800-1630', 'London International'], IR: ['Europe/Dublin', '0800-1630', 'Dublin'], LS: ['Europe/Lisbon', '0800-1630', 'Lisbon'],
    DE: ['Europe/Berlin', '0900-1730', 'XETRA'], PA: ['Europe/Paris', '0900-1730', 'Paris'], AS: ['Europe/Amsterdam', '0900-1730', 'Amsterdam'], BR: ['Europe/Brussels', '0900-1730', 'Brussels'],
    MI: ['Europe/Rome', '0900-1730', 'Milan'], MC: ['Europe/Madrid', '0900-1730', 'Madrid'], SW: ['Europe/Zurich', '0900-1730', 'Switzerland'], VI: ['Europe/Vienna', '0900-1730', 'Vienna'],
    ST: ['Europe/Stockholm', '0900-1730', 'Stockholm'], CO: ['Europe/Copenhagen', '0900-1700', 'Copenhagen'], HE: ['Europe/Helsinki', '1000-1830', 'Helsinki'], OL: ['Europe/Oslo', '0900-1620', 'Oslo'],
    IC: ['Atlantic/Reykjavik', '0930-1530', 'Iceland'], WA: ['Europe/Warsaw', '0900-1700', 'Warsaw'], PR: ['Europe/Prague', '0900-1620', 'Prague'], BD: ['Europe/Budapest', '0900-1700', 'Budapest'],
    RO: ['Europe/Bucharest', '1000-1750', 'Bucharest'], AT: ['Europe/Athens', '1015-1720', 'Athens'], IS: ['Europe/Istanbul', '1000-1800', 'Istanbul'], TA: ['Asia/Jerusalem', '1000-1725', 'Tel Aviv'],
    SR: ['Asia/Riyadh', '1000-1500', 'Saudi Arabia'], AE: ['Asia/Dubai', '1000-1500', 'Dubai'], AD: ['Asia/Dubai', '1000-1500', 'Abu Dhabi'], QA: ['Asia/Qatar', '0930-1310', 'Qatar'], KW: ['Asia/Kuwait', '0900-1240', 'Kuwait'],
    CA: ['Africa/Cairo', '1000-1430', 'Egypt'], JO: ['Africa/Johannesburg', '0900-1700', 'Johannesburg'],
    TO: ['America/Toronto', '0930-1600', 'Toronto'], MX: ['America/Mexico_City', '0830-1500', 'Mexico'], SA: ['America/Sao_Paulo', '1000-1700', 'São Paulo'], SN: ['America/Santiago', '0930-1600', 'Santiago'], CL: ['America/Bogota', '0930-1600', 'Colombia'],
};

export function exchangeOf(symbol) {
    const [timezone, session, name] = EXCHANGES[/\.([A-Z]+)$/.exec(symbol)?.[1] ?? ''] ?? ['UTC', '0000-2359', ''];
    return { timezone, session, name };
}

const DAY = 86_400_000;
const formats = new Map();
/** Abstand der Zeitzone zu UTC in ms zu einem Zeitpunkt. */
function offset(ms, timeZone) {
    if (!formats.has(timeZone)) formats.set(timeZone, new Intl.DateTimeFormat('en-US', { timeZone, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric' }));
    const p = Object.fromEntries(formats.get(timeZone).formatToParts(ms).map((x) => [x.type, Number(x.value)]));
    return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute) - ms;
}
/** Uhrzeit der Börse („0930“) an einem Tag (seit 1970) als Zeitpunkt. */
function at(day, hhmm, timeZone) {
    const wall = day * DAY + (Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(2))) * 60_000;
    return wall - offset(wall - offset(wall, timeZone), timeZone);
}

/** Datei aus screener/bars.py -> { days, bars }: Tage seit 1970 und Balken [Zeit, Eröffnung, Hoch, Tief, Schluss, Volumen]. */
export function unpack(file, symbol) {
    const { timezone, session } = exchangeOf(symbol);
    const open = session.slice(0, 4);
    const f = 10 ** file.k;
    const days = [];
    let day = 0;
    let c = 0;
    const bars = file.c.map((step, i) => {
        day += file.d[i];
        c += step;
        days.push(day);
        return [at(day, open, timezone), (c + file.o[i]) / f, (c + file.h[i]) / f, (c - file.l[i]) / f, c / f, file.v[i]];
    });
    return { days, bars };
}

const PERIOD = {
    W: (day) => Math.floor((day + 3) / 7), // Tag 0 war ein Donnerstag, die Woche beginnt montags
    M: (day) => { const d = new Date(day * DAY); return d.getUTCFullYear() * 12 + d.getUTCMonth(); },
};
/** Tagesbalken zu Wochen (W) oder Monaten (M) zusammenfassen. Die Zeit ist die des ersten Balkens. */
export function group({ days, bars }, tf) {
    if (!PERIOD[tf]) return bars;
    const out = [];
    let last;
    bars.forEach((b, i) => {
        const key = PERIOD[tf](days[i]);
        if (key !== last) { out.push([...b]); last = key; return; }
        const a = out.at(-1);
        a[2] = Math.max(a[2], b[2]);
        a[3] = Math.min(a[3], b[3]);
        a[4] = b[4];
        a[5] += b[5];
    });
    return out;
}

/** Handelsfenster [von, bis) in ms für alle Tage mit Kursen. */
export function windows({ days, bars }, symbol, from, to) {
    const { timezone, session } = exchangeOf(symbol);
    return days.map((day, i) => [bars[i][0], at(day, session.slice(5), timezone)]).filter(([a, b]) => b > from && a < to);
}

const plain = (s) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase();
/** Suche nach Kürzel, Name oder ISIN. rows: [Kürzel, Name, ISIN, …], große Unternehmen zuerst. */
export function find(rows, query, max = 20) {
    const q = plain(query.trim());
    if (!q) return [];
    const words = q.split(/\s+/);
    const hits = [];
    rows.forEach((r, i) => {
        const name = plain(r[1]);
        const rank = r[0] === q || r[2] === q ? 0 : r[0].split(/[.-]/)[0] === q ? 1 : name.startsWith(q) ? 2 : r[0].startsWith(q) ? 3
            : words.every((w) => name.startsWith(w) || name.includes(` ${w}`)) ? 4 : q.length > 2 && name.includes(q) ? 5 : 9;
        if (rank < 9) hits.push([rank, i]);
    });
    return hits.sort((a, b) => a[0] - b[0] || a[1] - b[1]).slice(0, max).map(([, i]) => rows[i]);
}
