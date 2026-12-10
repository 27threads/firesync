import { expect, test } from '@playwright/test';

// Jornada J19 (RFC 0005, passo 9): com o service worker ligado, quem já abriu o mapa uma vez abre de novo sem sinal,
// com os pontos da operação que estavam no aparelho.
test.use({ serviceWorkers: 'allow' });

const crew = { id: 'team-3', name: 'Equipe 3', role: 'crew' };
const operation = { id: '6f1c2a3b-0000-4000-8000-000000000001', name: 'Serra do Rio Preto' };

test('J19: sem sinal, o mapa abre de novo com os pontos da operação', async ({ page, context }) => {
  // context.route (e não page.route): só ele vê os pedidos que passam pelo service worker.
  await context.route('**/api/v1/health', (r) =>
    r.fulfill({ json: { status: 'ok', data_version: '2026-11-14', last_month: '2026-11', updated_at: '2026-11-14T00:00:00Z', h3_resolution: 6 } }));
  await context.route('**/api/v1/regions', (r) => r.fulfill({ json: [] }));
  await context.route('**/api/v1/detections/recent**', (r) => r.fulfill({ json: { type: 'FeatureCollection', mode: 'points', hours: 24, updated_at: '2026-11-14T00:00:00Z', total_detections: 0, features: [] } }));
  await context.route('**/api/v1/ops/*/estado**', (r) =>
    r.fulfill({
      json: {
        server_time: '2026-12-10T14:10:00Z',
        teams: [crew, { id: 'team-4', name: 'Equipe 4', role: 'crew' }],
        points: [{ id: 'p-4', team_id: 'team-4', type: 'team', name: 'Equipe 4', lat: -10, lon: -55, at: '2026-12-10T14:00:00Z', received_at: '2026-12-10T14:01:00Z' }],
        reports: [{ id: 'r-1', point_id: 'p-4', team_id: 'team-4', at: '2026-12-10T14:02:00Z', received_at: '2026-12-10T14:03:00Z', status: 'em_combate' }],
      },
    }));
  await page.addInitScript((session) => {
    if (!window.localStorage.getItem('firesync.operacao')) window.localStorage.setItem('firesync.operacao', JSON.stringify(session));
  }, { operation, team: crew, token: 'tok-3' });

  await page.goto('/');
  await expect(page.locator('.hm[data-active="true"]')).toBeAttached({ timeout: 15_000 });
  await expect(page.locator('.hm-pin__label', { hasText: 'Equipe 4 · Em combate' })).toBeVisible();
  // O service worker assumiu a página e guardou o site.
  await expect.poll(() => page.evaluate(() => Boolean(navigator.serviceWorker.controller)), { timeout: 15_000 }).toBe(true);
  await expect.poll(() => page.evaluate(async () => Boolean(await (await caches.open('firesync-site-v1')).match('/'))), { timeout: 15_000 }).toBe(true);

  await context.setOffline(true);
  const reloaded = await page.reload();
  expect(reloaded?.fromServiceWorker()).toBe(true);
  await expect(page.locator('.hm[data-active="true"]')).toBeAttached({ timeout: 15_000 });
  await expect(page.locator('.hm-pin__label', { hasText: 'Equipe 4 · Em combate' })).toBeVisible();
  await expect(page.getByRole('button', { name: /^Operação Serra do Rio Preto/ })).toBeVisible();
});
