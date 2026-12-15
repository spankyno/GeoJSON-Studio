/**
 * Bundle budget. Run after `npm run build` (it is part of `npm run check`).
 *
 * Vite's own "chunk too large" warning cannot express what matters here, because MapLibre (about
 * 1 MB) is a legitimate, lazily loaded chunk that would trigger it forever. This script checks:
 *  1. what is downloaded AT START-UP (index.html -> main chunk -> its static imports) stays under a
 *     gzip budget and does NOT include the heavy lazy parts (MapLibre, the buffer engine, the polygon
 *     clipper, dialogs and tool panels);
 *  2. no chunk grows past its own limit.
 * When a limit is hit on purpose, raise it here in the same commit, so the growth is visible in review.
 */
import { readFileSync, readdirSync, statSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';

const dist = new URL('../dist/', import.meta.url).pathname;
if (!existsSync(join(dist, 'index.html'))) {
  console.error('dist/ not found: run `npm run build` first.');
  process.exit(2);
}

const KB = 1024;
const budgets = {
  // JS downloaded to show the app (gzip): the main chunk plus ONE language pack (the user's language is
  // fetched before the first paint). 193 KB main + 18 KB language = 211 KB; the limit leaves ~2 % headroom.
  startupGzipKB: 215,
  perChunk: [
    // [file name prefix, max raw KB]
    ['index-', 650],
    ['geoWorker-', 200],
    ['maplibre-gl-', 1100],
    ['jsts.min-', 290],
    ['esm-', 60], // polyclip-ts + bignumber.js
  ],
  otherChunkKB: 60, // every dialog / panel chunk
};
// Must never be part of the start-up download
// Dictionaries (src/i18n/locales): one per language, only the active one is downloaded
const LANG_PACK = /^(es|en)-[\w-]+\.js$/;
const lazyOnly = [/^maplibre-gl-/, /^togeojson/, /^jsts\.min-/, /^geoWorker-/, /^esm-/, /Modal-/, /Tab-/, /Console-/];

const assets = join(dist, 'assets');
const files = readdirSync(assets).filter((f) => f.endsWith('.js'));
const raw = (f) => statSync(join(assets, f)).size;
const gz = (f) => gzipSync(readFileSync(join(assets, f))).length;

// ---- start-up set: scripts in index.html + static imports, transitively ----
const html = readFileSync(join(dist, 'index.html'), 'utf8');
const entry = [...html.matchAll(/(?:src|href)="\/?assets\/([^"]+\.js)"/g)].map((m) => m[1]);
const startup = new Set();
const visit = (f) => {
  if (startup.has(f) || !files.includes(f)) return;
  startup.add(f);
  const code = readFileSync(join(assets, f), 'utf8');
  // static imports look like  from"./x.js"  /  import"./x.js"; dynamic ones are import("./x.js")
  for (const m of code.matchAll(/(?:from|import)\s*"\.\/([^"]+\.js)"/g)) visit(m[1]);
};
entry.forEach(visit);

let failed = false;
const fail = (msg) => {
  failed = true;
  console.error('  ✗ ' + msg);
};

console.log('Start-up download (gzip):');
let startupGz = 0;
for (const f of startup) {
  const g = gz(f);
  startupGz += g;
  console.log(`  ${f.padEnd(40)} ${(raw(f) / KB).toFixed(1).padStart(8)} KB   gzip ${(g / KB).toFixed(1).padStart(6)} KB`);
  if (lazyOnly.some((re) => re.test(f))) fail(`${f} is lazy by design but is loaded at start-up`);
}
// The active language is loaded before the first paint, so it counts as start-up (only one is downloaded: the biggest is used)
const packs = files.filter((f) => LANG_PACK.test(f));
if (packs.length) {
  const biggest = packs.reduce((a, b) => (gz(b) > gz(a) ? b : a));
  const g = gz(biggest);
  startupGz += g;
  console.log(
    `  ${(biggest + '  (one language pack)').padEnd(40)} ${(raw(biggest) / KB).toFixed(1).padStart(8)} KB   gzip ${(g / KB).toFixed(1).padStart(6)} KB`,
  );
}
console.log(
  `  ${'TOTAL'.padEnd(40)} ${' '.repeat(11)}   gzip ${(startupGz / KB).toFixed(1).padStart(6)} KB   (budget ${budgets.startupGzipKB} KB)`,
);
if (startupGz / KB > budgets.startupGzipKB)
  fail(`start-up JS is ${(startupGz / KB).toFixed(1)} KB gzip, over the ${budgets.startupGzipKB} KB budget`);

console.log('\nPer-chunk limits (raw):');
for (const f of files.sort()) {
  const limit = (budgets.perChunk.find(([p]) => f.startsWith(p)) ?? [null, budgets.otherChunkKB])[1];
  const size = raw(f) / KB;
  const over = size > limit;
  if (over || size > 20) console.log(`  ${over ? '✗' : ' '} ${f.padEnd(40)} ${size.toFixed(1).padStart(8)} KB  (limit ${limit})`);
  if (over) fail(`${f} is ${size.toFixed(1)} KB, over its ${limit} KB limit`);
}

if (failed) {
  console.error('\nBundle budget exceeded.');
  process.exit(1);
}
console.log('\nBundle budget OK.');
