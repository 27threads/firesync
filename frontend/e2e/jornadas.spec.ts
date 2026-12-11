/**
 * Jornadas de usuário (E2E) do firesync.
 *
 * Cada teste é uma jornada inteira de quem usa o site, do jeito que o jurado e a equipe de resposta usam.
 * A API é simulada com o docs/api-exemplo.json, então as jornadas testam o front sozinho. Quando a API
 * existir, rodem também com FRONTEND_URL apontando para o site completo (sem a simulação).
 *
 * As jornadas rodam no desktop e no celular. Os seletores usam papéis e textos acessíveis
 * (getByRole, getByText), que também validam a acessibilidade pedida no RD04 e no RNF05.
 */
import { expect, Page, test } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

// A abertura com o globo aparece só na primeira visita; estas jornadas começam como quem já passou por ela.
test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('firesync.boasvindas', '1'));
});

const exemplo = JSON.parse(readFileSync(join(__dirname, '..', '..', 'docs', 'api-exemplo.json'), 'utf-8'));

const semFocos = { type: 'FeatureCollection', mode: 'points', hours: 24, updated_at: exemplo.meta.updated_at, total_detections: 0, features: [] };

async function simularApi(page: Page, calendar: object = exemplo, recent: object = semFocos) {
  await page.route('**/api/v1/health', (r) =>
    r.fulfill({ json: { status: 'ok', data_version: '2026-11-14', last_month: '2026-11', updated_at: exemplo.meta.updated_at, h3_resolution: 6 } }));
  await page.route('**/api/v1/regions', (r) =>
    r.fulfill({ json: [{ region_id: 1, name: 'Amazônia', source: 'IBGE', bbox: [-74.0, -16.3, -43.9, 5.3] }] }));
  await page.route('**/api/v1/calendar', (r) => r.fulfill({ json: calendar }));
  await page.route('**/api/v1/detections/recent**', (r) =>
    r.fulfill({ json: recent }));
}

// A área se escolhe no mapa, a primeira tela da página (fase 1): basta esperar o mapa montar.
async function irAoMapa(page: Page) {
  await expect(page.locator('.hm[data-active="true"]')).toBeAttached({ timeout: 15_000 });
}

// A busca do mapa acha também biomas, estados e regiões (busca unificada, sem o seletor de região).
async function buscarNoMapa(page: Page, texto: string, opcao: string) {
  await irAoMapa(page);
  const busca = page.locator('.hm').getByRole('combobox', { name: /buscar local/i });
  await busca.fill(texto);
  await page.locator('.hm').getByRole('option', { name: opcao }).click();
}

async function escolherRegiao(page: Page, nome = 'Amazônia') {
  await buscarNoMapa(page, nome, `Bioma · ${nome}`);
}

// O histórico completo da área fica na página de Dados (RFC 0007): o mapa passa a área pela sessão do navegador.
async function abrirDados(page: Page, area: object, label: string) {
  await page.addInitScript((passada) => sessionStorage.setItem('firesync.area', passada), JSON.stringify({ area, label }));
  await page.goto('/dados/');
}

const AMAZONIA = { type: 'region', region_id: 1 };

async function digitarPonto(page: Page, lat: string, lon: string, raio: string) {
  await irAoMapa(page);
  await page.getByRole('button', { name: 'Mais opções' }).click();
  await page.getByRole('button', { name: /coordenadas/i }).click();
  await page.getByLabel(/latitude/i).fill(lat);
  await page.getByLabel(/longitude/i).fill(lon);
  await page.getByLabel(/raio/i).fill(raio);
  await page.getByRole('button', { name: /mostrar esta área/i }).click();
}

test.describe('Jornadas do usuário', () => {
  test('J1: abre os dados de uma região pronta e vê o calendário de 2003 até hoje', async ({ page }) => {
    await simularApi(page);
    await abrirDados(page, AMAZONIA, 'Amazônia');
    const calendario = page.getByRole('grid', { name: /calendário do fogo/i });
    await expect(calendario).toBeVisible();
    await expect(calendario.getByRole('row')).toHaveCount(1 + 24); // cabeçalho + 2003..2026
    await expect(page.getByText(/NASA FIRMS/).first()).toBeVisible(); // crédito visível (submissão)
  });

  test('J3: digita latitude, longitude e raio (RD02) e o painel da área pede o histórico desse círculo', async ({ page }) => {
    await simularApi(page);
    const pedido = page.waitForRequest((r) => r.url().includes('/api/v1/calendar') && r.postDataJSON()?.area?.type === 'point');
    await page.goto('/');
    await digitarPonto(page, '-3.1', '-60.0', '25');
    await page.getByText('Ver o histórico de').click();
    expect((await pedido).postDataJSON().area).toMatchObject({ type: 'point', lat: -3.1, lon: -60, radius_km: 25 });
  });

  test('J12: escolhe uma região no mapa e o painel da área mostra a temporada dela, sem sair do mapa', async ({ page }) => {
    await simularApi(page);
    await page.goto('/');
    const pedido = page.waitForRequest((r) => r.url().includes('/api/v1/calendar'));
    await escolherRegiao(page);
    await page.getByText('Ver o histórico de').click();
    expect((await pedido).postDataJSON().area).toEqual({ type: 'region', region_id: 1 });
    await expect(page.getByRole('region', { name: 'Esta área', exact: true })).toContainText('Amazônia');
    await expect(page).toHaveURL(/\/$/);
  });

  test('J13: busca um estado pela sigla, vê a temporada no painel e abre todos os anos do contorno na página de Dados', async ({ page }) => {
    await simularApi(page);
    await page.goto('/');
    const pedido = page.waitForRequest((r) => r.url().includes('/api/v1/calendar') && r.postDataJSON()?.area?.type === 'geojson');
    await buscarNoMapa(page, 'pa', 'Estado · Pará (PA)');
    await page.getByText('Ver o histórico de').click();
    const area = (await pedido).postDataJSON().area;
    expect(['Polygon', 'MultiPolygon']).toContain(area.geometry.type);
    expect(area.name).toBeUndefined();
    const doEstado = page.waitForRequest((r) => r.url().includes('/api/v1/calendar') && r.postDataJSON()?.start === '2003-01');
    await page.getByRole('button', { name: 'Ver todos os anos desta área' }).click();
    await expect(page).toHaveURL(/\/dados\/$/);
    expect((await doEstado).postDataJSON().area.geometry.type).toBe(area.geometry.type);
    await expect(page.locator('.selection-bar__fields dd').first()).toHaveText('Pará');
    await expect(page.getByRole('grid', { name: /calendário do fogo/i })).toBeVisible();
  });

  test('J4: área fora da cobertura mostra aviso, nunca um calendário de zeros', async ({ page }) => {
    const fora = { meta: exemplo.meta, area: exemplo.area,
      coverage: { status: 'none', covered_fraction: 0, message: 'No data for this area yet. Current coverage: Brazil.' } };
    await simularApi(page, fora);
    await abrirDados(page, { type: 'point', lat: 48.8, lon: 2.3, radius_km: 25 }, '25 km em volta de 48.8, 2.3');
    await expect(page.getByText(/Current coverage: Brazil/)).toBeVisible();
    await expect(page.getByRole('grid', { name: /calendário do fogo/i })).toHaveCount(0);
  });

  test('J5: abre a comparação com o usual e vê os últimos 7 dias, com a hora da atualização', async ({ page }) => {
    await simularApi(page);
    await abrirDados(page, AMAZONIA, 'Amazônia');
    await page.getByText('Comparado ao usual da época').click();
    const card = page.getByRole('region', { name: /últimos 7 dias/i });
    await expect(card).toContainText(String(exemplo.recent.last_7_days.detections));
    await expect(card).toContainText(/\+54%/);
    await expect(page.getByText(/atualizado em/i)).toBeVisible();
  });

  test('J6: mês estimado mostra a faixa de incerteza e o mês incompleto vem marcado', async ({ page }) => {
    await simularApi(page);
    await abrirDados(page, AMAZONIA, 'Amazônia');
    await page.getByRole('gridcell', { name: /2010.*Set|Set.*2010/ }).hover();
    await expect(page.getByRole('tooltip')).toContainText(/faixa/i);
    await expect(page.getByRole('gridcell', { name: /2026.*Nov|Nov.*2026/ })).toHaveAttribute('aria-label', /incompleto/i);
  });

  test('J7: baixa o pacote de auditoria (RF13)', async ({ page }) => {
    await simularApi(page);
    await page.route('**/api/v1/export', (r) =>
      r.fulfill({ status: 200, contentType: 'application/zip', body: Buffer.from('PK'), headers: { 'content-disposition': 'attachment; filename="firesync-2026-11-14.zip"' } }));
    await abrirDados(page, AMAZONIA, 'Amazônia');
    const download = page.waitForEvent('download');
    await page.getByRole('button', { name: /pacote de auditoria/i }).click();
    expect((await download).suggestedFilename()).toMatch(/^firesync-\d{4}-\d{2}-\d{2}\.zip$/);
  });

  test('J8: dado velho (mais de 6 h) mostra aviso de desatualizado (RNF07)', async ({ page }) => {
    const velho = { ...exemplo, meta: { ...exemplo.meta, updated_at: '2026-11-13T00:00:00Z' } };
    await simularApi(page, velho);
    await page.clock.setFixedTime(new Date('2026-11-14T15:00:00Z'));
    await abrirDados(page, AMAZONIA, 'Amazônia');
    await expect(page.getByRole('alert')).toContainText(/podem estar desatualizados/i);
  });

  test('J9: muitos pedidos seguidos mostram aviso amigável, não erro (RNF06)', async ({ page }) => {
    await simularApi(page);
    await page.route('**/api/v1/calendar', (r) =>
      r.fulfill({ status: 429, headers: { 'retry-after': '30' }, json: { error: { code: 'rate_limited', message: 'Too many requests. Try again in 30 seconds.' } } }));
    await abrirDados(page, AMAZONIA, 'Amazônia');
    await expect(page.getByRole('alert')).toContainText(/30 segundos/i);
  });

  test('J20: abre "Esta área" no mapa e vê a temporada e os últimos dias do lugar que está na tela, sem sair do mapa', async ({ page }) => {
    await simularApi(page);
    await page.addInitScript(() => localStorage.setItem('firesync.vista', '-16.68,-49.25,8'));
    await page.goto('/');
    await irAoMapa(page);
    const pedido = page.waitForRequest((r) => r.url().includes('/api/v1/calendar') && r.postDataJSON()?.area?.geometry?.type === 'Polygon' && r.postDataJSON()?.start === '2012-01');
    await page.getByRole('button', { name: 'Esta área: temporada e últimos dias' }).click();
    const painel = page.getByRole('region', { name: 'Esta área', exact: true });
    await expect(painel).toBeVisible();
    const ring = (await pedido).postDataJSON().area.geometry.coordinates[0];
    // O retângulo pedido é a tela: Goiânia (-49,25; -16,68) fica dentro dele.
    expect(ring[0][0]).toBeLessThan(-49.25);
    expect(ring[2][0]).toBeGreaterThan(-49.25);
    await expect(painel.getByText(/^(A temporada aqui|Aqui o fogo|O satélite quase)/)).toBeVisible();
    await expect(painel.getByText(/^Últimos 7 dias:/)).toBeVisible();
    await expect(painel.getByText(/^Este mês até agora:/)).toBeVisible();
    await painel.getByRole('button', { name: 'Fechar o painel da área' }).click();
    await expect(painel).toHaveCount(0);
  });

  test('J13: digita o nome do município, escolhe na lista e o mapa vai até lá', async ({ page }) => {
    await simularApi(page);
    await page.goto('/');
    await irAoMapa(page);
    const busca = page.getByRole('combobox', { name: /buscar local/i });
    await busca.fill('castanhal');
    const lugar = page.getByRole('option', { name: 'Castanhal, PA' });
    await expect(lugar).toBeVisible();
    await busca.press('Enter');
    await expect(busca).toHaveValue('Castanhal, PA');
    await expect(page.getByRole('listbox', { name: /lugares encontrados/i })).toHaveCount(0);
  });

  test('J14: arrasta o pino até o mapa, diz se é equipe de combate ou centro de comando, dá nome, registra uma atualização, ajusta a coordenada, e o ponto fica para a próxima visita', async ({ page }) => {
    await simularApi(page);
    await page.goto('/');
    await irAoMapa(page);
    // Tocar no mapa não deixa pino: o pino sai do botão e é arrastado até o lugar.
    const mapa = page.locator('.hm .leaflet-container');
    const caixa = (await mapa.boundingBox())!;
    await mapa.click({ position: { x: caixa.width * 0.45, y: caixa.height * 0.55 } });
    await expect(page.getByRole('region', { name: 'Marcar este ponto' })).toHaveCount(0);
    await page.getByRole('button', { name: /marcar um ponto/i }).dragTo(mapa, { targetPosition: { x: caixa.width * 0.45, y: caixa.height * 0.55 } });

    const novo = page.getByRole('region', { name: 'Marcar este ponto' });
    await expect(novo.getByLabel('Latitude')).toHaveValue(/^-?\d+,\d{5}$/);
    await novo.getByRole('button', { name: 'Equipe de combate' }).click();
    await expect(page.locator('.hm-pin--team')).toBeVisible();
    // O cartão continua aberto no ponto novo: nome ou número, e a primeira atualização com status e comentário.
    const novoPonto = page.getByRole('region', { name: 'Equipe de combate' });
    await expect(novoPonto.getByRole('status')).toHaveText('Salvo neste aparelho');
    await novoPonto.getByLabel('Nome ou número').fill('Equipe 3');
    // O ✓ só aparece com o nome mudado, e é ele (ou o Enter) que salva.
    await novoPonto.getByRole('button', { name: 'Salvar nome' }).click();
    await expect(page.getByRole('region', { name: 'Equipe 3' }).getByRole('button', { name: 'Salvar nome' })).toHaveCount(0);
    const equipe = page.getByRole('region', { name: 'Equipe 3' });
    await equipe.getByRole('button', { name: 'Em combate' }).click();
    await equipe.getByLabel('Ação ou comentário').fill('Aceiro pronto na face norte');
    await equipe.getByRole('button', { name: 'Registrar atualização' }).click();
    await expect(page.locator('.hm-pin__label')).toHaveText('Equipe 3 · Em combate');

    await page.reload();
    await irAoMapa(page);
    await page.locator('.hm-pin--team').click();
    const ponto = page.getByRole('region', { name: 'Equipe 3' });
    await expect(ponto.getByRole('listitem')).toContainText('Aceiro pronto na face norte');
    // Mais preciso: a latitude digitada, com vírgula, move o ponto.
    await ponto.getByLabel('Latitude').fill('-10,5');
    await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem('firesync.pinos')!)[0].lat)).toBe(-10.5);
    await ponto.getByRole('button', { name: /trocar para centro de comando/i }).click();
    await expect(page.locator('.hm-pin--command')).toBeVisible();
    await ponto.getByRole('button', { name: /remover ponto/i }).click();
    await expect(page.locator('.hm-pin')).toHaveCount(0);
  });
});
