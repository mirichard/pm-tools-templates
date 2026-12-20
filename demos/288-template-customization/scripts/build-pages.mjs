// Builds the editor for the GitHub Pages artifact at /pm-tools-templates/customize/
// into a caller-supplied directory and verifies every emitted URL uses that base.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'vite';

const BASE = '/pm-tools-templates/customize/';
const outDir = process.argv[2];
if (!outDir) throw new Error('Usage: node scripts/build-pages.mjs <output directory>');
const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const target = path.resolve(outDir);

await build({ root, base: BASE, logLevel: 'warn', build: { outDir: target, emptyOutDir: true } });

const html = fs.readFileSync(path.join(target, 'index.html'), 'utf8');
const refs = [...html.matchAll(/(?:src|href)="([^"#]+)"/g)].map(m => m[1]);
const assets = refs.filter(ref => !/^(?:https?:)?\/\//.test(ref));
if (!assets.length || assets.some(ref => !ref.startsWith(`${BASE}assets/`))) {
  throw new Error(`Editor HTML references outside ${BASE}assets/: ${assets.join(', ')}`);
}
for (const ref of assets) {
  const file = path.join(target, ref.slice(BASE.length));
  if (!fs.existsSync(file)) throw new Error(`Missing built asset ${ref}`);
  const body = fs.readFileSync(file, 'utf8');
  for (const m of body.matchAll(/["'`](\/assets\/[^"'`]+)["'`]/g)) throw new Error(`Root-relative chunk URL ${m[1]} in ${ref}`);
}
console.log(`Built editor for ${BASE} into ${target} (${assets.length} assets verified).`);
