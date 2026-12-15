import { denseGeoJson, expect, importText, test } from './fixtures';

test('saving stores the project in IndexedDB and a reload brings it back', async ({ app }) => {
  await importText(app, 'guardada.geojson', denseGeoJson(50));
  await expect(app.getByText('Capa activa').locator('strong')).toContainText('guardada');
  await expect(app.getByText('Modificado (sin guardar)')).toBeVisible();

  await app.getByRole('button', { name: 'Guardar', exact: true }).click();
  await expect(app.getByText(/·\s*Guardado$/)).toBeVisible();

  await app.reload();
  await expect(app.getByText('Explorador de capas')).toBeVisible();
  await expect(app.getByText('guardada').first()).toBeVisible();
});

test('Ctrl+S saves too', async ({ app }) => {
  await importText(app, 'atajo.geojson', denseGeoJson(20));
  await expect(app.getByText('Modificado (sin guardar)')).toBeVisible();
  await app.keyboard.press('Control+S');
  await expect(app.getByText(/·\s*Guardado$/)).toBeVisible();
});

test('without saving, a reload starts again from the demo project', async ({ app }) => {
  await importText(app, 'efimera.geojson', denseGeoJson(20));
  await expect(app.getByText('efimera').first()).toBeVisible();
  await app.reload();
  await expect(app.getByText('Distritos_Madrid').first()).toBeVisible();
  await expect(app.getByText('efimera')).toHaveCount(0);
});
