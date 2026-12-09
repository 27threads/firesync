/**
 * Abertura da primeira visita: o mundo, a proposta de valor e a pergunta da localização.
 * Sem API: o que se mede é a abertura e para onde o mapa vai, não os focos.
 */
import { expect, test } from '@playwright/test';

test.beforeEach(async ({ page }) => {
  await page.route('**/api/v1/**', (r) => r.fulfill({ status: 502, body: '' }));
});

test('A1: na primeira visita, pergunta se quer ver o fogo perto; "Ver o Brasil inteiro" abre o mapa e não pergunta de novo', async ({ page }) => {
  await page.goto('/');
  const pergunta = page.getByRole('dialog', { name: 'Quer ver o fogo perto de você?' });
  await expect(pergunta).toBeVisible();
  await expect(page.getByRole('heading', { name: /cada hora conta/i })).toBeVisible();
  await page.getByRole('button', { name: 'Ver o Brasil inteiro' }).click();
  await expect(pergunta).toBeHidden();
  await expect(page.locator('.hm[data-active="true"]')).toBeAttached();
  await page.reload();
  await expect(page.locator('.hm[data-active="true"]')).toBeAttached();
  await expect(pergunta).toBeHidden();
});

test('A2: um link de área abre direto no lugar, sem a abertura', async ({ page }) => {
  await page.goto('/?at=-4.94,-42.08&view=fire');
  await expect(page.locator('.hm[data-active="true"]')).toBeAttached();
  await expect(page.getByRole('dialog', { name: 'Quer ver o fogo perto de você?' })).toHaveCount(0);
});

test('A4: no Brasil inteiro, afastar o mapa volta ao globo visto de longe', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('firesync.boasvindas', '1'));
  await page.goto('/');
  await expect(page.locator('.hm[data-active="true"]')).toBeAttached();
  const pergunta = page.getByRole('dialog', { name: 'Quer ver o fogo perto de você?' });
  await expect(pergunta).toHaveCount(0);
  await page.getByRole('button', { name: 'Afastar' }).click();
  await expect(pergunta).toBeVisible();
  await page.getByRole('button', { name: 'Ver o Brasil inteiro' }).click();
  await expect(pergunta).toBeHidden();
});

test('A5: o mapa abre limpo, com o vento desligado e a legenda recolhida', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('firesync.boasvindas', '1'));
  await page.goto('/');
  await expect(page.locator('.hm[data-active="true"]')).toBeAttached();
  await expect(page.getByRole('button', { name: /vento agora/i })).toHaveAttribute('aria-pressed', 'false');
  await expect(page.locator('.hm-key__head')).toHaveAttribute('aria-expanded', 'false');
});

test.describe('com a localização liberada', () => {
  test.use({ geolocation: { latitude: -10.18, longitude: -48.33 }, permissions: ['geolocation'] });

  test('A3: "Usar minha localização" leva o mapa até a pessoa e marca onde ela está', async ({ page }) => {
    await page.goto('/');
    await page.getByRole('button', { name: 'Usar minha localização' }).click();
    await expect(page.getByRole('dialog', { name: 'Quer ver o fogo perto de você?' })).toBeHidden();
    await expect(page.locator('.hm-me')).toBeVisible({ timeout: 15_000 });
    const vista = await page.evaluate(() => localStorage.getItem('firesync.vista'));
    expect(vista).toMatch(/^-10\.18,-48\.33,/);
  });
});
