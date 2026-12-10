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
  await expect(page.getByRole('heading', { name: /cada minuto conta/i })).toBeVisible();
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

test('A8: os botões do mapa têm o mesmo texto: legenda, abas, camadas, fila e temporada', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('firesync.boasvindas', '1'));
  await page.goto('/');
  await expect(page.locator('.hm[data-active="true"]')).toBeAttached();
  await expect(page.locator('.hm-key__head')).toBeVisible();
  const fontes = await page.evaluate(() =>
    ['.hm-key__head', '.hm-tabs button', '.hm-tool', '.hm-layers button', '.hm-indicators', '.hm-next'].flatMap((sel) =>
      [...document.querySelectorAll<HTMLElement>(sel)]
        .filter((el) => el.getBoundingClientRect().width > 0)
        .map((el) => {
          // O texto do botão: o elemento mais fundo que tem letra (a legenda e a fila têm o texto num filho).
          const texto = [...el.querySelectorAll<HTMLElement>('*')].find((n) => n.children.length === 0 && n.textContent?.trim() && !n.classList.contains('hm-count')) ?? el;
          const cs = getComputedStyle(texto);
          return `${cs.fontSize} ${cs.fontWeight}`;
        }),
    ),
  );
  expect(fontes.length).toBeGreaterThan(5);
  expect(new Set(fontes)).toEqual(new Set(['12px 600']));
});

test.describe('roda do mouse', () => {
  test.skip(({ isMobile }) => isMobile, 'no celular o zoom é a pinça');

  const vistaZoom = (page: import('@playwright/test').Page) =>
    page.evaluate(() => Number(localStorage.getItem('firesync.vista')?.split(',')[2] ?? '4'));

  // Um giro da roda: os eventos saem de dentro da página, num ritmo fixo. Mandados um a um pelo Playwright, num CI
  // lento a folga entre eles passava de GESTURE_GAP_MS e o giro virava vários.
  const giro = (page: import('@playwright/test').Page, deltaY: number, vezes: number, x = 640, y = 360) =>
    page.evaluate(
      async ([dy, n, px, py]) => {
        for (let i = 0; i < n; i += 1) {
          const alvo = document.elementFromPoint(px, py) ?? document.body;
          alvo.dispatchEvent(new WheelEvent('wheel', { deltaY: dy, clientX: px, clientY: py, bubbles: true, cancelable: true }));
          await new Promise((r) => setTimeout(r, 40));
        }
      },
      [deltaY, vezes, x, y] as const,
    );

  test('A6: no mapa, como no Google Maps, rolar para cima aproxima e para baixo afasta; no Brasil inteiro, um giro novo para baixo volta ao globo', async ({ page }) => {
    await page.addInitScript(() => localStorage.setItem('firesync.boasvindas', '1'));
    await page.goto('/');
    await expect(page.locator('.hm[data-active="true"]')).toBeAttached();
    const dica = page.locator('.hm-zoom-hint');
    await expect(dica).toHaveAttribute('data-on', 'true');
    const caixa = (await page.locator('.hm .leaflet-container').boundingBox())!;
    const meio = [caixa.x + caixa.width / 2, caixa.y + caixa.height / 2] as const;

    await giro(page, -120, 2, ...meio);
    await expect.poll(() => vistaZoom(page)).toBeGreaterThan(4.5);
    await expect(dica).toHaveAttribute('data-on', 'false');

    const pergunta = page.getByRole('dialog', { name: 'Quer ver o fogo perto de você?' });
    // Afastar até o Brasil inteiro, num giro só, para ali: não sobe ao globo.
    await giro(page, 120, 12, ...meio);
    await expect.poll(() => vistaZoom(page)).toBeLessThan(4.05);
    await expect(pergunta).toHaveCount(0);
    // Um giro novo para baixo, depois de uma pausa, sobe ao globo.
    await page.waitForTimeout(600);
    await giro(page, 120, 2, ...meio);
    await expect(pergunta).toBeVisible();
  });

  test('A7: no globo só rolar para cima aproxima: para baixo não sai do lugar; para cima desce ao mapa, e o resto do giro (inércia do trackpad) não mexe no mapa', async ({ page }) => {
    await page.goto('/');
    const pergunta = page.getByRole('dialog', { name: 'Quer ver o fogo perto de você?' });
    await expect(pergunta).toBeVisible();
    await giro(page, 300, 1);
    await page.waitForTimeout(1600);
    await expect(pergunta).toBeVisible();
    await page.waitForTimeout(500);
    await giro(page, -60, 45);
    await expect(pergunta).toHaveCount(0);
    await page.waitForTimeout(800);
    await expect(pergunta).toHaveCount(0);
    await expect(page.locator('.hm[data-active="true"]')).toBeAttached();
    // O resto do giro que desceu o globo não aproximou o mapa: ele abre no Brasil inteiro.
    expect(await vistaZoom(page)).toBeLessThan(4.05);
  });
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

  test('A9: o botão de localização no mapa só leva o mapa até a pessoa, sem pedir se ela é comando ou equipe', async ({ page }) => {
    await page.goto('/');
    await page.getByRole('button', { name: 'Ver o Brasil inteiro' }).click();
    await expect(page.getByRole('dialog', { name: 'Quer ver o fogo perto de você?' })).toBeHidden();
    await page.getByRole('button', { name: 'Ir para onde estou' }).click();
    await expect(page.locator('.hm-me')).toBeVisible({ timeout: 15_000 });
    await expect(page.getByRole('region', { name: 'Onde estou' })).toHaveCount(0);
    await expect(page.locator('.hm-pin-card')).toHaveCount(0);
    // O mapa vai até a pessoa e chega perto (zoom 12 ou mais), guardando a vista: "lat,lon,zoom".
    await expect.poll(() => page.evaluate(() => localStorage.getItem('firesync.vista'))).toMatch(/^-10\.18,-48\.33,(1[2-9]|[2-9]\d)/);
  });
});
