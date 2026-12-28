// Kopiert die Module des Dashboards, die der Connector braucht, nach connector/shared/, dazu Schrift und Symbol nach
// connector/public/. Läuft vor jedem Bereitstellen (firebase.json).
import { copyFileSync, mkdirSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';

const here = import.meta.dirname;
const docs = path.join(here, '..', 'docs');
const out = path.join(here, 'shared');
const { FILES } = createRequire(import.meta.url)('./shared.js');

rmSync(out, { recursive: true, force: true });
mkdirSync(out);
for (const name of [...FILES, 'firebase-config']) copyFileSync(path.join(docs, name + '.js'), path.join(out, name + '.js'));
// Schrift und Symbol der Seiten im Browser
copyFileSync(path.join(docs, 'fonts', 'hanken-latin.woff2'), path.join(here, 'public', 'hanken-latin.woff2'));
copyFileSync(path.join(docs, 'icons', 'icon.svg'), path.join(here, 'public', 'icon.svg'));
console.log(`connector/shared: ${FILES.length + 1} Dateien aus docs/ übernommen`);
