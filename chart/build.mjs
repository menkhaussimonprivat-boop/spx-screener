// Baut die Chart-Oberfläche. Aufruf: node build.mjs <Quellordner> <Ordner mit node_modules> <Zieldatei> [<docs-Ordner des Screeners>]
// Mit dem vierten Wert entsteht die Online-Fassung. Die gemeinsamen Dateien (screener/…) kommen dann direkt aus docs/.
import { createHash } from 'node:crypto';
import { readdir, readFile, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import path from 'node:path';

const [src, deps, out, docs] = process.argv.slice(2);
const esbuild = createRequire(path.join(deps, 'package.json'))('esbuild');

// Diese Stellen in den Paketen lassen sich nicht per Option ändern und werden hier beim Bauen ersetzt.
// Passt eine Fundstelle nach einem Paket-Update nicht mehr, bricht der Bau mit einer Meldung ab.
const PATCHES = [
    {
        // PineTS bricht jede Schleife nach 500.000 Durchläufen ab; PineWorkerEngine bietet dafür keine Option.
        file: /vela-pinets[\\/]dist[\\/]index\.js$/,
        find: '"_maxLoops",5e5',
        replace: '"_maxLoops",20000000',
    },
    {
        // PineTS schneidet bei request.security das "yahoo:" ab. Vela kennt nackte Ticker aber nur aus der
        // Watchlist und liefert sonst na. Da Yahoo hier die einzige Quelle ist, geht jeder Ticker dorthin.
        file: /vela[\\/]dist[\\/].*\.js$/,
        find: 'if (e.settled && e.index == null) return { provider: only, ticker };',
        near: 'if (opts.lenient && this.entries.size === 1) {',
        replace: 'return { provider: only, ticker };',
        nearReplace: 'if (this.entries.size === 1) {',
    },
    {
        // PineTS rundet jede Zahl auf 10 Nachkommastellen. Sehr kleine Werte, etwa ein Alterungsfaktor, der über
        // viele Balken schrumpft, würden dadurch ungenau und schließlich 0. TradingView rechnet ungerundet.
        file: /vela-pinets[\\/]dist[\\/]index\.js$/,
        find: 'precision(e,n=10){if(typeof e!="number")return e;',
        replace: 'precision(e,n=10){if(typeof e!="number"||n===10&&e<1e-3&&e>-1e-3)return e;',
    },
    {
        // PineTS lässt je Position nur eine Tabelle zu, auch wenn die eine mit force_overlay im Hauptchart
        // und die andere im eigenen Feld liegt. In TradingView zählt jedes Feld für sich.
        file: /vela-pinets[\\/]dist[\\/]index\.js$/,
        find: 'n!==e&&!n._deleted&&n.position===e.position&&(n._deleted=!0)',
        replace: 'n!==e&&!n._deleted&&n.position===e.position&&!n.force_overlay==!e.force_overlay&&(n._deleted=!0)',
    },
    {
        // Vela lässt Linien mit display.none bei der Skala weg, auch wenn fill() dazwischen eine sichtbare
        // Fläche zeichnet. Die Fläche wäre dann abgeschnitten, in TradingView ist sie ganz zu sehen.
        file: /vela[\\/]dist[\\/].*\.js$/,
        find: 'considerSeries(s, i0, i1, off, considerModel);',
        replace: 'considerSeries(s.visible === false && model.fills.some((f) => f.overlay !== true && (f.fromSeriesId === s.id || f.toSeriesId === s.id)) ? { ...s, visible: true, display: undefined } : s, i0, i1, off, considerModel);',
    },
    {
        // PineTS lädt für request.security nur 30 Tage (oder zwei Kerzen) vor dem ersten Chartbalken. Auf kleinen
        // Zeiteinheiten bleiben lange Schnitte wie die 200-Wochen-Linie dann leer. Hier: 1500 Kerzen Vorlauf für
        // jede höhere Zeiteinheit (oe: angefragte Zeiteinheit ist kleiner als die des Charts, te: ihre Sekunden).
        file: /vela-pinets[\\/]dist[\\/]index\.js$/,
        find: 've=Math.max(1e3*60*60*24*30,2*te*1e3)',
        replace: 've=Math.max(1e3*60*60*24*30,(oe?2:1500)*te*1e3)',
    },
    {
        // Volumenbalken in denselben Farben wie die Kerzen (UP und DOWN in theme.js). Eine Option gibt es dafür nicht.
        file: /vela[\\/]dist[\\/].*\.js$/,
        find: 'var DEFAULT_UP = BULLISH;\nvar DEFAULT_DOWN = BEARISH;',
        replace: 'var DEFAULT_UP = "#1C8238";\nvar DEFAULT_DOWN = "#DE241A";',
    },
];

const shared = {
    name: 'shared',
    setup(build) {
        if (docs) build.onResolve({ filter: /^\.\/screener\// }, ({ path: p }) => ({ path: path.resolve(docs, path.basename(p)) }));
    },
};

const applied = new Set();
const patches = {
    name: 'patches',
    setup(build) {
        // esbuild nimmt je Datei nur den ersten passenden onLoad, deshalb alle Ersetzungen in einem Durchgang
        build.onLoad({ filter: /vela(-pinets)?[\\/]dist[\\/].*\.js$/ }, async ({ path: file }) => {
            let text = await readFile(file, 'utf8');
            let changed = false;
            for (const p of PATCHES) {
                const hits = p.file.test(file) ? text.split(p.find).length - 1 : 0;
                if (!hits) continue;
                if (hits !== 1 || applied.has(p) || (p.near && text.split(p.near).length !== 2)) {
                    throw new Error(`Anpassung nicht eindeutig: ${p.find}`);
                }
                applied.add(p);
                changed = true;
                text = text.replace(p.find, () => p.replace);
                if (p.near) text = text.replace(p.near, () => p.nearReplace);
            }
            return changed ? { contents: text, loader: 'js' } : undefined;
        });
        build.onEnd(() => {
            const missing = PATCHES.filter((p) => !applied.has(p));
            if (missing.length) throw new Error(`Fundstelle fehlt (Paketversion geändert?): ${missing.map((p) => p.find).join(' | ')}`);
        });
    },
};

const { metafile } = await esbuild.build({
    metafile: true,
    entryPoints: [path.join(src, 'app.js')],
    outfile: out,
    bundle: true,
    minify: true,
    format: 'esm',
    target: 'es2022',
    nodePaths: [path.join(deps, 'node_modules')],
    legalComments: 'linked',
    define: { ONLINE: String(Boolean(docs)) },
    plugins: [shared, patches],
    logLevel: 'info',
});

// Online werden die Bibliotheken weitergegeben: Ihre Lizenztexte gehören dazu. stand.json hält fest, aus welchen Quellen app.js
// entstanden ist; tests/chartbuild.test.js meldet damit, wenn jemand nach einer Änderung das Bauen vergessen hat.
if (docs) {
    const inputs = Object.keys(metafile.inputs).map((f) => path.resolve(f)).sort();
    const packages = [...new Set(inputs.map((f) => /^.*[\\/]node_modules[\\/](?:@[^\\/]+[\\/])?[^\\/]+/.exec(f)?.[0]).filter(Boolean))];
    let text = 'Der Chart ist freie Software unter der GNU AGPL-3.0. Quellcode: https://github.com/menkhaussimonprivat-boop/spx-screener/tree/main/chart\nEr enthält diese Bibliotheken:\n';
    for (const dir of packages) {
        const { name, version, license } = JSON.parse(await readFile(path.join(dir, 'package.json'), 'utf8'));
        text += `\n${'='.repeat(80)}\n${name} ${version} (${license})\n${'='.repeat(80)}\n`;
        for (const f of (await readdir(dir)).filter((x) => /^(licen[cs]e|notice)/i.test(x)).sort()) text += `\n${await readFile(path.join(dir, f), 'utf8')}`;
    }
    await writeFile(path.join(path.dirname(out), 'lizenzen.txt'), text);
    const root = path.resolve(docs, '..');
    const own = {};
    for (const f of inputs.filter((x) => !packages.some((p) => x.startsWith(p)))) own[path.relative(root, f).replaceAll('\\', '/')] = createHash('sha256').update(await readFile(f)).digest('hex').slice(0, 16);
    await writeFile(path.join(path.dirname(out), 'stand.json'), `${JSON.stringify(own, null, 1)}\n`);
}
