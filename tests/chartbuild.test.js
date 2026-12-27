/* docs/chart/app.js ist gebaut und liegt im Repository. Dieser Test meldet, wenn sie nicht mehr zu ihren Quellen passt. */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');
const root = path.join(__dirname, '..');

test('der Online-Chart ist aus dem jetzigen Quelltext gebaut', () => {
  const stand = JSON.parse(fs.readFileSync(path.join(root, 'docs/chart/stand.json'), 'utf8'));
  const old = Object.keys(stand).filter((f) => createHash('sha256').update(fs.readFileSync(path.join(root, f))).digest('hex').slice(0, 16) !== stand[f]);
  assert.deepEqual(old, [], 'Neu bauen: npm ci --prefix chart --ignore-scripts && node chart/build.mjs chart chart docs/chart/app.js docs');
  assert.equal(fs.readFileSync(path.join(root, 'chart/app.css'), 'utf8'), fs.readFileSync(path.join(root, 'docs/chart/app.css'), 'utf8'));
});
