import { expect, test as base, type Page } from '@playwright/test';

/** App errors seen while a test ran; every test fails if this is not empty at the end. */
type Fixtures = { appErrors: string[]; app: Page };

export const test = base.extend<Fixtures>({
  // Playwright requires the first argument to be a destructuring pattern, even an empty one
  // eslint-disable-next-line no-empty-pattern
  appErrors: async ({}, use) => {
    await use([]);
  },

  app: async ({ page, appErrors }, use) => {
    page.on('pageerror', (err) => appErrors.push(`pageerror: ${err.message}`));
    page.on('console', (msg) => {
      if (msg.type() === 'error' && !/Failed to load resource|net::ERR/i.test(msg.text())) appErrors.push(`console.error: ${msg.text()}`);
    });
    // Tests must not depend on the internet (map tiles, fonts, Geoapify): block everything that is not the local server
    await page.route(
      (url) => !['localhost', '127.0.0.1'].includes(url.hostname) && url.protocol.startsWith('http'),
      (route) => route.abort(),
    );
    await page.goto('/');
    await expect(page.getByText('Explorador de capas')).toBeVisible();
    await use(page);
    expect(appErrors, 'the app logged errors').toEqual([]);
  },
});

export { expect };

// ---- Data -----------------------------------------------------------------------------------

/** A closed ring of `n` vertices around Madrid, with ~1 m of noise: lots of vertices that simplification can drop. */
export function denseCircle(n: number): number[][] {
  const ring: number[][] = [];
  for (let i = 0; i < n; i++) {
    const a = (i / n) * 2 * Math.PI;
    const jitter = 1e-5 * Math.sin(i * 12.9898);
    ring.push([-3.7 + (0.05 + jitter) * Math.cos(a), 40.4 + (0.05 + jitter) * Math.sin(a)]);
  }
  ring.push(ring[0]);
  return ring;
}

export function denseGeoJson(vertices: number): string {
  return JSON.stringify({
    type: 'FeatureCollection',
    features: [
      { type: 'Feature', id: 1, properties: { name: 'Anillo denso' }, geometry: { type: 'Polygon', coordinates: [denseCircle(vertices)] } },
    ],
  });
}

/** Number of vertices of every polygon/line in a GeoJSON text. */
export function countVertices(geojson: string): number {
  const fc = JSON.parse(geojson) as { features: Array<{ geometry: { type: string; coordinates: unknown } }> };
  const walk = (c: unknown): number =>
    Array.isArray(c) && typeof c[0] === 'number' ? 1 : Array.isArray(c) ? c.reduce((s: number, x) => s + walk(x), 0) : 0;
  return fc.features.reduce((s, f) => s + walk(f.geometry.coordinates), 0);
}

/** "1.234" / "1,234" / "1 234" -> 1234 */
export const toInt = (text: string | null) => Number((text ?? '').replace(/\D/g, ''));

// ---- Page helpers ---------------------------------------------------------------------------

export async function importText(page: Page, name: string, text: string, mimeType = 'application/geo+json') {
  // There are two hidden file inputs (top bar and Data tab); both feed the same importer. Use the top bar's.
  await page
    .getByRole('banner')
    .locator('input[type="file"]')
    .setInputFiles({ name, mimeType, buffer: Buffer.from(text) });
}

/** Name of the active layer, as shown in the right-hand panel header. */
export const activeLayer = (page: Page) => page.getByTestId('active-layer');

/** Top-bar buttons (scoped to the header: "Deshacer" / "Exportar" also exist elsewhere). */
export const topBarButton = (page: Page, name: string) => page.getByRole('banner').getByRole('button', { name, exact: true });

/** Reads the "Original vertices" figure of the Simplify tab. */
export async function originalVertices(page: Page): Promise<number> {
  const value = page.getByText('Vértices originales', { exact: true }).locator('xpath=following-sibling::div[1]');
  return toInt(await value.textContent());
}
