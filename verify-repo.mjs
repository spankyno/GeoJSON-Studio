#!/usr/bin/env node
// Compara tu repo con la versión correcta de GeoJSON Studio, fichero a fichero.
// Uso (desde la raíz de tu repo):   node verify-repo.mjs
// Ignora los saltos de línea (CRLF/LF), node_modules, dist y package-lock.json.
import { readFileSync, readdirSync, statSync, existsSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { join, extname } from 'node:path';

const MANIFEST = {
 ".env.example": "4b690c81afb752dd",
 ".github/dependabot.yml": "69bbe13f1319ab04",
 ".github/workflows/ci.yml": "a95fb4a7dda91ad6",
 ".gitignore": "aee5fc60744cc573",
 ".npmrc": "77ec85a9bc168be5",
 ".nvmrc": "f14b4987904bcb58",
 ".prettierignore": "5b1c61bfc2618304",
 ".prettierrc.json": "dab93b76ef497cd3",
 "DOCUMENTATION.md": "d3bbf152fd982d06",
 "LICENSE": "d98b57b6898e7f8d",
 "README.md": "d966ee676607b04a",
 "ROADMAP.md": "c048f58c040f53b1",
 "SECURITY.md": "bc9eafd9c4407813",
 "THIRD_PARTY.md": "243a7dff5f44072d",
 "e2e/fixtures.ts": "93d1c1dea20a35a0",
 "e2e/persistence.spec.ts": "f4b03a9a9d8c3d4e",
 "e2e/smoke.spec.ts": "60a13c8fe0efc479",
 "e2e/workflow.spec.ts": "2bbdfc28b87db021",
 "eslint.config.js": "82e77ef2f4cad28f",
 "index.html": "3784c67dcb12b5df",
 "package.json": "48b93ff5b5469955",
 "playwright.config.ts": "0cd7e37ed16328ab",
 "public/.well-known/security.txt": "c000c072bd4d0680",
 "public/_headers": "28a2fe610dcb800e",
 "public/apple-touch-icon.png": "06d6459217a8a518",
 "public/favicon.svg": "a14ee1fe5e475bca",
 "public/icon-192.png": "1937a3d71a3f0323",
 "public/icon-512.png": "692795978c86655d",
 "public/og-image.jpg": "832a568f803001ff",
 "public/robots.txt": "707e278aa3b642e4",
 "public/site.webmanifest": "17a014d7e5a981ce",
 "public/sitemap.xml": "5cdd47e7e06c188d",
 "scripts/benchmark.ts": "4af20f18a0ed471c",
 "scripts/check-bundle.mjs": "d9713649fc67d135",
 "src/App.tsx": "f3f4826831aa3ad7",
 "src/components/__tests__/attributeTable.test.tsx": "ae2536fdd8850dd9",
 "src/components/__tests__/modals.test.tsx": "dc85d87425fcefdf",
 "src/components/__tests__/sqlConsole.test.tsx": "ee7e4b245d8a2d3a",
 "src/components/bottom/AttributeTable.tsx": "ee7732388c976f0c",
 "src/components/bottom/ChangelogTab.tsx": "1d24e944ac9642f7",
 "src/components/bottom/OperationsConsole.tsx": "33291093f5e046fe",
 "src/components/bottom/SqlConsole.tsx": "d6dc12bca625f1a9",
 "src/components/bottom/StatsBottomTab.tsx": "a5f87499834f36db",
 "src/components/common/ContextMenu.tsx": "dc7511cc68d35d3c",
 "src/components/common/ToastContainer.tsx": "992c978dc225ebbc",
 "src/components/common/lazy.tsx": "16cea9fa53ce1bd2",
 "src/components/common/prefetch.ts": "4e3053a4745cb661",
 "src/components/layout/AppFooter.tsx": "89c3e24318a52b59",
 "src/components/layout/BottomDataPanel.tsx": "9590e42f3b4aa33f",
 "src/components/layout/LeftLayerPanel.tsx": "552d77325abe8284",
 "src/components/layout/RightToolsPanel.tsx": "fe64bf762f08cd55",
 "src/components/layout/TopBar.tsx": "26ffe40927cdf782",
 "src/components/layout/panels.ts": "6af0fa51b7d3199c",
 "src/components/map/BasemapSwitcher.tsx": "b4839f16da13fc5a",
 "src/components/map/CursorReadout.tsx": "9dcb9d7b3319b89c",
 "src/components/map/FeaturePopup.tsx": "147a025d1bd9fcb8",
 "src/components/map/MapLegend.tsx": "fc3c4f56e37b3e89",
 "src/components/map/MapToolbar.tsx": "ed8bcee96ab9e50f",
 "src/components/map/MapViewport.tsx": "f2fc0576adc397e3",
 "src/components/map/ScaleBarBadge.tsx": "9c9cd56008079410",
 "src/components/map/VectorBasemap.tsx": "f60e1c7ef6385722",
 "src/components/map/exportMapImage.ts": "db7cdb00592a5039",
 "src/components/map/exportScale.ts": "03fabaf8f77e8e72",
 "src/components/map/layerIndex.ts": "38bb9624f2ea0348",
 "src/components/map/mapMath.ts": "e0d913938221467a",
 "src/components/map/paintMap.ts": "e4471efbca8e4dd3",
 "src/components/map/rasterTiles.ts": "0f95632570b2d8fa",
 "src/components/map/useFrameScheduler.ts": "6760d2edad91d950",
 "src/components/modals/AboutModal.tsx": "7e431cf151bfbba3",
 "src/components/modals/ConfirmDialog.tsx": "f27b82bb14158d78",
 "src/components/modals/CrsSelectModal.tsx": "7576e12da998063c",
 "src/components/modals/ExportWizardModal.tsx": "ae74623a160756eb",
 "src/components/modals/MarkdownView.tsx": "39c32ac2a8934662",
 "src/components/modals/PreferencesModal.tsx": "d97324c216a2c4d8",
 "src/components/modals/PrivacyModal.tsx": "c58e49d060a10942",
 "src/components/tools/CleaningToolTab.tsx": "b0b4c5c31e0431ca",
 "src/components/tools/DataToolTab.tsx": "0b891d6b8444be22",
 "src/components/tools/FieldsToolTab.tsx": "16dec3faf3cc0c79",
 "src/components/tools/GeometryToolTab.tsx": "ec7c2546f2b0f845",
 "src/components/tools/SimplificationToolTab.tsx": "d3294d822ffbf569",
 "src/components/tools/StatsToolTab.tsx": "6dab24f849afbbaa",
 "src/components/tools/StylePanel.tsx": "38f5dbd1812d2632",
 "src/content/privacidad.md": "c432ace1f370b8a3",
 "src/content/privacy.en.md": "d736f61763faca4b",
 "src/core/__tests__/classifier.test.ts": "ecc3b3da275fde5a",
 "src/core/__tests__/cleaning.test.ts": "f1ed5b708b5e27f1",
 "src/core/__tests__/crs.test.ts": "31d31fce15e39741",
 "src/core/__tests__/crsAwareTools.test.ts": "847281bccd2f731e",
 "src/core/__tests__/crsPrompt.test.ts": "bd1f4662d07d7a10",
 "src/core/__tests__/exportEstimate.test.ts": "99c0c82b133ff100",
 "src/core/__tests__/exportFormats.test.ts": "34d672ba5d012684",
 "src/core/__tests__/exportWorker.test.ts": "f1dcab366c047297",
 "src/core/__tests__/fileService.test.ts": "8c57ab7611b39977",
 "src/core/__tests__/geometryOps.test.ts": "1d3cb5d5bd2d7a22",
 "src/core/__tests__/history.test.ts": "397a86f8fb697ecd",
 "src/core/__tests__/i18n.test.ts": "afa426993005003d",
 "src/core/__tests__/i18nComponents.test.ts": "803d9a48a77662cf",
 "src/core/__tests__/largeLayers.test.ts": "9b96044696530ef6",
 "src/core/__tests__/lazyLoading.test.ts": "bbcd86f14c2d2284",
 "src/core/__tests__/lineOverlap.test.ts": "84d0319d2b0f2aca",
 "src/core/__tests__/mapView.test.ts": "bc7f23762e7d08d9",
 "src/core/__tests__/miniMarkdown.test.ts": "318004535bd24c60",
 "src/core/__tests__/projectStorage.test.ts": "ca3703ea5a1a062b",
 "src/core/__tests__/safeEvaluator.test.ts": "d54bd2c6977e3b87",
 "src/core/__tests__/security.test.ts": "2914bcb1c63917a1",
 "src/core/__tests__/seo.test.ts": "9af317f9629279ee",
 "src/core/__tests__/simplification.test.ts": "8abb6438a1187a94",
 "src/core/__tests__/snapVertices.test.ts": "c438733d12ef0d78",
 "src/core/__tests__/sql.test.ts": "52948007c496138d",
 "src/core/__tests__/topologicalSimplification.test.ts": "5870dd4dfc96ba89",
 "src/core/__tests__/workerJobs.test.ts": "5fdaa2f630ce79e8",
 "src/core/basemaps.ts": "5f660dbb9fc3db8d",
 "src/core/export/csv.ts": "4a699001df970faa",
 "src/core/export/exportJob.ts": "afa6e0a10b80a745",
 "src/core/export/formatRules.ts": "14d8f5ad3b1bf957",
 "src/core/export/generate.ts": "44d88f1d234c0561",
 "src/core/export/gpx.ts": "f67ce39e555f8f3b",
 "src/core/export/kml.ts": "5d83a408f807d377",
 "src/core/export/rfc7946.ts": "db4e044ccf143579",
 "src/core/export/sizeEstimate.ts": "5e589e5f543d4448",
 "src/core/export/xml.ts": "416af0fe07c5a44e",
 "src/core/expressions/safeEvaluator.ts": "506676606916e86e",
 "src/core/geometry/bufferEngine.ts": "d0bc9655a4ee6c20",
 "src/core/geometry/clipper.ts": "b8d86012084df163",
 "src/core/geometry/lineOverlap.ts": "48fc4e1ecb2ba34e",
 "src/core/geometry/polygonOps.ts": "6950a1133dd473e7",
 "src/core/geometry/simplify.ts": "908afeb3a1304dad",
 "src/core/history/snapshot.ts": "d2ad1cfa07dedf47",
 "src/core/ids.ts": "8363d1f549667a63",
 "src/core/import/kmlGpx.ts": "2ef50a7bca8c8d86",
 "src/core/markdown/miniMarkdown.ts": "a0535f51e5e980c3",
 "src/core/projections/crs.ts": "dc1a6c3e2b0093a1",
 "src/core/projections/frame.ts": "d1e64012239e2e49",
 "src/core/spatial/featureIndex.ts": "6bb240b7463fe801",
 "src/core/style/classifier.ts": "95c7b5e9cb216961",
 "src/data/demoGeoJSON.ts": "1321dc4d12fe5c75",
 "src/env.d.ts": "9185610162cdb87b",
 "src/i18n/Trans.tsx": "c60dba7ef580814e",
 "src/i18n/format.ts": "8997d102616e5fdc",
 "src/i18n/index.ts": "105e07eba94801f3",
 "src/i18n/locales/en.ts": "0b4297329dbaf6b0",
 "src/i18n/locales/es.ts": "2617a8885f6676df",
 "src/i18n/react.ts": "7201e12ef72c1741",
 "src/index.css": "f09c63efb284fff3",
 "src/main.tsx": "254afd18c30b52eb",
 "src/services/dataOperationsService.ts": "12e43f058b06e11f",
 "src/services/fileService.ts": "34840b7b1184b1d5",
 "src/services/geoWorkerClient.ts": "d77e4e6941fd9e65",
 "src/services/geometryOpsService.ts": "3eb94a355de1cf95",
 "src/services/geospatialService.ts": "b21e5ad1724c97cd",
 "src/services/mapCapture.ts": "33aceb1886b8597a",
 "src/services/projectStorage.ts": "9064ea2283502ac3",
 "src/store/useStudioStore.ts": "5ef0bbbc329795f9",
 "src/test/fixtures.ts": "fa1a063167760e46",
 "src/test/setup.ts": "addf73b677f720b9",
 "src/types/gis.ts": "0813f262c4ec1a35",
 "src/types/turf-jsts.d.ts": "13f88bfbc4f70af0",
 "src/workers/geoWorker.ts": "df9d0d55883451ba",
 "tsconfig.json": "58423159d2f41e58",
 "vite.config.ts": "fad1008c40dd2427",
 "vitest.config.ts": "e2848034ab26f62a"
};
const BIN = new Set(['.png', '.jpg', '.jpeg', '.gif', '.webp', '.ico', '.woff', '.woff2']);
const root = process.cwd();

if (!existsSync(join(root, 'package.json'))) {
  console.error('Ejecútalo desde la raíz del repo (donde está package.json).');
  process.exit(2);
}

const hash = (path) => {
  let buf = readFileSync(path);
  if (!BIN.has(extname(path).toLowerCase())) buf = Buffer.from(buf.toString('latin1').replace(/\r\n/g, '\n'), 'latin1');
  return createHash('sha256').update(buf).digest('hex').slice(0, 16);
};

const missing = [];
const different = [];
for (const [rel, expected] of Object.entries(MANIFEST)) {
  const full = join(root, rel);
  if (!existsSync(full) || !statSync(full).isFile()) missing.push(rel);
  else if (hash(full) !== expected) different.push(rel);
}

// Files of yours that are not in the manifest (informative only: the old copy of a file you should delete, etc.)
const SKIP = new Set(['node_modules', 'dist', '.git', 'test-results', 'playwright-report', 'coverage']);
const extra = [];
(function walk(dir, prefix) {
  for (const name of readdirSync(dir)) {
    if (SKIP.has(name)) continue;
    const rel = prefix + name;
    const full = join(dir, name);
    if (statSync(full).isDirectory()) walk(full, rel + '/');
    else if (!(rel in MANIFEST) && name !== 'package-lock.json' && name !== 'verify-repo.mjs') extra.push(rel);
  }
})(root, '');

const tag = (p) => (p.split('/').some((s) => s.startsWith('.')) ? '  ← carpeta/fichero OCULTO' : '');
const show = (title, list) => {
  if (!list.length) return;
  console.log(`\n${title} (${list.length})`);
  for (const p of list) console.log(`  ${p}${tag(p)}`);
};

show('FALTAN en tu repo', missing);
show('DIFERENTES (versión antigua o editada)', different);
show('Solo existen en tu repo (revisa si sobran)', extra);

const bad = missing.length + different.length;
console.log(`\n${Object.keys(MANIFEST).length - bad} de ${Object.keys(MANIFEST).length} ficheros coinciden.`);
if (bad === 0) console.log('✔ Tu repo es idéntico a la versión correcta.');
else console.log('✘ Copia los ficheros de las listas FALTAN y DIFERENTES desde el zip (incluidas las carpetas ocultas .github y .well-known).');
process.exit(bad ? 1 : 0);
