import { activeLayer, expect, test } from './fixtures';

test('the app starts with the demo project and no errors', async ({ app }) => {
  await expect(app.getByText('Explorador de capas')).toBeVisible();
  await expect(app.getByText('Distritos_Madrid').first()).toBeVisible();
  // the capture/footer and the map canvas are there
  await expect(app.locator('canvas').first()).toBeVisible();
});

test('the language can be switched, and the choice survives a reload', async ({ app }) => {
  await app.getByRole('button', { name: 'Preferencias' }).click();
  await app.getByLabel('Idioma').selectOption('en');
  await expect(app.getByText('Interface theme')).toBeVisible();

  await app.reload();
  await expect(app.getByText('Layer explorer')).toBeVisible();
  await expect(app.getByText('Explorador de capas')).toHaveCount(0);
});

test('the right-hand tools can be opened one by one without errors', async ({ app }) => {
  for (const tab of ['Geometría', 'Simplificar', 'Limpieza', 'Campos', 'Datos']) {
    await app.getByRole('button', { name: tab, exact: true }).click();
    await expect(activeLayer(app)).toBeVisible();
  }
});
