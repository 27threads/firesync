// No intercepted API responses: browser -> Vite proxy -> FastAPI -> PostGIS fixture.
const { test, expect } = require('../../../frontend/e2e/node_modules/@playwright/test');
const { readFile } = require('node:fs/promises');

// The globe opening shows only on the first visit; these journeys start as someone who already went through it.
test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('firesync.boasvindas', '1'));
});

test('uses all five real endpoints and downloads the audit ZIP', async ({ page }) => {
  // The fire map is the first screen (phase 1): it asks for the recent hot spots as soon as the page opens, and the
  // area is chosen on it.
  const mapResponse = page.waitForResponse(r => r.url().includes('/api/v1/detections/recent') && r.status() === 200);
  await page.goto('/');
  const map = await (await mapResponse).json();
  expect(map.type).toBe('FeatureCollection');
  expect(map.total_detections).toBeGreaterThan(0);

  // The map search finds the biomes from GET /regions too (unified search, no region select). The "Esta área" panel
  // shows the season of the chosen place without leaving the map (RFC 0007).
  const search = page.locator('.hm').getByRole('combobox', { name: /buscar local/i });
  await search.fill('synthetic');
  await page.locator('.hm').getByRole('option', { name: 'Bioma · Synthetic demo' }).click();
  const panelResponse = page.waitForResponse(r => r.url().includes('/api/v1/calendar') && r.status() === 200);
  await page.getByText('Ver o histórico de').click();
  const panel = await (await panelResponse).json();
  expect(panel.area.biomes[0].name).toBe('Synthetic demo');
  await expect(page.getByRole('region', { name: 'Esta área', exact: true })).toContainText('Synthetic demo');

  // Every year of the area is on the Dados page, which opens on the area the map handed over.
  const calendarResponse = page.waitForResponse(r => r.url().includes('/api/v1/calendar') && r.status() === 200 && r.request().postDataJSON()?.start === '2003-01');
  await page.getByRole('button', { name: 'Ver todos os anos desta área' }).click();
  const calendar = await (await calendarResponse).json();
  expect(calendar.area.biomes[0].name).toBe('Synthetic demo');
  expect(calendar.months[0].detections).toBe(15);
  await expect(page.locator('.selection-bar')).toContainText('Synthetic demo');
  await expect(page.getByRole('grid', { name: /calendário do fogo/i })).toBeVisible();
  await page.getByText('Comparado ao usual da época').click();
  await expect(page.getByRole('region', { name: /últimos 7 dias/i })).toContainText('7');
  await expect(page.getByText(/NASA FIRMS/).first()).toBeVisible();

  const exported = page.waitForResponse(r => r.url().includes('/api/v1/export'));
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: /baixar pacote de auditoria/i }).click();
  expect((await exported).status()).toBe(200);
  const file = await download;
  expect(file.suggestedFilename()).toMatch(/^firesync-\d{4}-\d{2}-\d{2}\.zip$/);
  const bytes = await readFile(await file.path());
  expect(bytes.subarray(0, 2).toString()).toBe('PK');
  expect(bytes.includes(Buffer.from('metadata.json'))).toBe(true);
  expect(bytes.includes(Buffer.from('detections.csv'))).toBe(true);

  // A point outside coverage: the panel says so, from the API message, instead of showing zeros.
  await page.goto('/');
  await page.getByRole('button', { name: 'Mais opções' }).click();
  await page.getByRole('button', { name: /coordenadas/i }).click();
  await page.getByLabel(/latitude/i).fill('48.8');
  await page.getByLabel(/longitude/i).fill('2.3');
  await page.getByLabel(/raio/i).fill('25');
  await page.getByRole('button', { name: /mostrar esta área/i }).click();
  await page.getByText('Ver o histórico de').click();
  await expect(page.getByRole('region', { name: 'Esta área', exact: true })).toContainText(/Current coverage: Brazil/);
});
