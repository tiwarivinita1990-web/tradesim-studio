import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';

const DIST = path.resolve(import.meta.dirname, '..', 'dist');
assert.ok(fs.existsSync(DIST), 'dist/ must exist (run npm run build first)');

const indexHtml = fs.readFileSync(path.join(DIST, 'index.html'), 'utf8');
assert.ok(indexHtml.includes('TradeSim Studio'), 'index.html must include TradeSim Studio branding');
assert.ok(indexHtml.includes('NIFTY') || indexHtml.includes('Payoff'), 'index.html must include options payoff UI');
assert.ok(fs.existsSync(path.join(DIST, 'sitemap.xml')) || fs.readdirSync(DIST).some((f) => f.endsWith('.html')), 'dist must contain built HTML pages');

console.log('PASS: TradeSim Studio build & smoke checks passed.');
