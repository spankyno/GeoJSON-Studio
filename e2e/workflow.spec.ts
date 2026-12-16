import { activeLayer, countVertices, denseGeoJson, expect, importText, originalVertices, test, topBarButton } from './fixtures';
import { readFile } from 'node:fs/promises';

const VERTICES = 3000;

/** The whole journey a user does: import -> simplify -> (undo) -> export -> re-import what was exported. */
test('import, simplify, export and re-import keeps the simplified geometry', async ({ app }) => {
  // 1. import ------------------------------------------------------------------------------
  await importText(app, 'anillo_denso.geojson', denseGeoJson(VERTICES));
  await expect(activeLayer(app)).toContainText('anillo_denso');

  // 2. simplify ----------------------------------------------------------------------------
  await app.getByRole('button', { name: 'Simplificar', exact: true }).click();
  await expect.poll(() => originalVertices(app)).toBe(VERTICES + 1); // the ring closes on its first vertex

  // "Preserve outer borders" is on by default and leaves the outline of the data untouched. A lone polygon is
  // all outline, so without this nothing would be simplified.
  await app.getByRole('checkbox', { name: 'Preservar bordes exteriores' }).uncheck();
  await app.getByRole('complementary').filter({ hasText: 'Vértices originales' }).getByRole('spinbutton').first().fill('60');
  await app.getByRole('button', { name: 'Aplicar simplificación' }).click();
  // once applied, the layer IS the simplified one, so "original vertices" drops
  await expect.poll(() => originalVertices(app), { timeout: 30_000 }).toBeLessThan(VERTICES / 4);
  const simplified = await originalVertices(app);
  expect(simplified).toBeGreaterThanOrEqual(4); // still a valid polygon

  // 3. undo brings every vertex back, redo takes the simplification again ---------------------
  await topBarButton(app, 'Deshacer').click();
  await expect.poll(() => originalVertices(app)).toBe(VERTICES + 1);
  await topBarButton(app, 'Rehacer').click();
  await expect.poll(() => originalVertices(app)).toBe(simplified);

  // 4. export GeoJSON ------------------------------------------------------------------------
  await topBarButton(app, 'Exportar').click();
  const download = app.waitForEvent('download');
  await app.getByRole('button', { name: 'Descargar GEOJSON' }).click();
  const file = await download;
  expect(file.suggestedFilename()).toMatch(/\.geojson$/);
  const exported = await readFile((await file.path())!, 'utf8');
  expect(countVertices(exported)).toBe(simplified);
  const fc = JSON.parse(exported);
  expect(fc.type).toBe('FeatureCollection');
  expect(fc.crs).toBeUndefined(); // RFC 7946: always WGS84, no `crs` member

  // 5. re-import the exported file as a new layer --------------------------------------------
  await app.keyboard.press('Escape');
  await importText(app, 'reimportado.geojson', exported);
  await expect(activeLayer(app)).toContainText('reimportado');
  await expect.poll(() => originalVertices(app)).toBe(simplified);
});

test('a file that is not GeoJSON is refused with a message, and nothing is added', async ({ app }) => {
  await importText(app, 'roto.geojson', '{ esto no es json');
  await expect(app.getByText('Error al abrir archivo')).toBeVisible();
  // the active layer is still the demo one: nothing was added
  await expect(activeLayer(app)).toContainText('Distritos_Madrid');
});

test('CSV with coordinates becomes a point layer', async ({ app }) => {
  await importText(app, 'puntos.csv', 'name,lat,lon\nSol,40.4168,-3.7038\nAtocha,40.4065,-3.6895\n', 'text/csv');
  await expect(activeLayer(app)).toContainText('puntos');
  await expect(app.getByText('2 reg').first()).toBeVisible();
});
