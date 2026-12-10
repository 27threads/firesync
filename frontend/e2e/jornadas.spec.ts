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
  test('J1: escolhe uma região pronta e vê o calendário de 2003 até hoje', async ({ page }) => {
    await simularApi(page);
    await page.goto('/');
    await escolherRegiao(page);
    const calendario = page.getByRole('grid', { name: /calendário do fogo/i });
    await expect(calendario).toBeVisible();
    await expect(calendario.getByRole('row')).toHaveCount(1 + 24); // cabeçalho + 2003..2026
    await expect(page.getByText(/NASA FIRMS/).first()).toBeVisible(); // crédito visível (submissão)
  });

  test('J3: digita latitude, longitude e raio (RD02)', async ({ page }) => {
    await simularApi(page);
    // Ao abrir, o site já pede o calendário da primeira região; esta jornada espera o pedido do ponto digitado.
    const pedido = page.waitForRequest((r) => r.url().includes('/api/v1/calendar') && r.postDataJSON()?.area?.type === 'point');
    await page.goto('/');
    await digitarPonto(page, '-3.1', '-60.0', '25');
    expect((await pedido).postDataJSON().area).toMatchObject({ type: 'point', lat: -3.1, lon: -60, radius_km: 25 });
  });

  test('J12: escolhe uma região no mapa do hero e o calendário logo abaixo passa a ser dela', async ({ page }) => {
    await simularApi(page);
    await page.goto('/');
    // A busca inicial da primeira região terminou (ela também pede a região 1).
    await expect(page.locator('.selection-bar__fields dd').first()).toHaveText('Amazônia');
    const pedido = page.waitForRequest((r) => r.url().includes('/api/v1/calendar'));
    await escolherRegiao(page);
    expect((await pedido).postDataJSON().area).toEqual({ type: 'region', region_id: 1 });
    await expect(page.getByText('O calendário abaixo agora mostra')).toBeVisible();
  });

  test('J13: busca um estado pela sigla e a temporada passa a ser a do contorno dele', async ({ page }) => {
    await simularApi(page);
    await page.goto('/');
    await expect(page.locator('.selection-bar__fields dd').first()).toHaveText('Amazônia');
    const pedido = page.waitForRequest((r) => r.url().includes('/api/v1/calendar') && r.postDataJSON()?.area?.type === 'geojson');
    await buscarNoMapa(page, 'pa', 'Estado · Pará (PA)');
    const area = (await pedido).postDataJSON().area;
    expect(['Polygon', 'MultiPolygon']).toContain(area.geometry.type);
    expect(area.name).toBeUndefined();
    await expect(page.locator('.selection-bar__fields dd').first()).toHaveText('Pará');
  });

  test('J4: área fora da cobertura mostra aviso, nunca um calendário de zeros', async ({ page }) => {
    const fora = { meta: exemplo.meta, area: exemplo.area,
      coverage: { status: 'none', covered_fraction: 0, message: 'No data for this area yet. Current coverage: Brazil.' } };
    await simularApi(page, fora);
    await page.goto('/');
    await digitarPonto(page, '48.8', '2.3', '25');
    await expect(page.getByText(/Current coverage: Brazil/)).toBeVisible();
    await expect(page.getByRole('grid', { name: /calendário do fogo/i })).toHaveCount(0);
  });

  test('J5: abre a comparação com o usual e vê os últimos 7 dias, com a hora da atualização', async ({ page }) => {
    await simularApi(page);
    await page.goto('/');
    await escolherRegiao(page);
    await page.getByText('Comparado ao usual da época').click();
    const card = page.getByRole('region', { name: /últimos 7 dias/i });
    await expect(card).toContainText(String(exemplo.recent.last_7_days.detections));
    await expect(card).toContainText(/\+54%/);
    await expect(page.getByText(/atualizado em/i)).toBeVisible();
  });

  test('J6: mês estimado mostra a faixa de incerteza e o mês incompleto vem marcado', async ({ page }) => {
    await simularApi(page);
    await page.goto('/');
    await escolherRegiao(page);
    await page.getByRole('gridcell', { name: /2010.*Set|Set.*2010/ }).hover();
    await expect(page.getByRole('tooltip')).toContainText(/faixa/i);
    await expect(page.getByRole('gridcell', { name: /2026.*Nov|Nov.*2026/ })).toHaveAttribute('aria-label', /incompleto/i);
  });

  test('J7: baixa o pacote de auditoria (RF13)', async ({ page }) => {
    await simularApi(page);
    await page.route('**/api/v1/export', (r) =>
      r.fulfill({ status: 200, contentType: 'application/zip', body: Buffer.from('PK'), headers: { 'content-disposition': 'attachment; filename="firesync-2026-11-14.zip"' } }));
    await page.goto('/');
    await escolherRegiao(page);
    const download = page.waitForEvent('download');
    await page.getByRole('button', { name: /pacote de auditoria/i }).click();
    expect((await download).suggestedFilename()).toMatch(/^firesync-\d{4}-\d{2}-\d{2}\.zip$/);
  });

  test('J8: dado velho (mais de 6 h) mostra aviso de desatualizado (RNF07)', async ({ page }) => {
    const velho = { ...exemplo, meta: { ...exemplo.meta, updated_at: '2026-11-13T00:00:00Z' } };
    await simularApi(page, velho);
    await page.clock.setFixedTime(new Date('2026-11-14T15:00:00Z'));
    await page.goto('/');
    await escolherRegiao(page);
    await expect(page.getByRole('alert')).toContainText(/podem estar desatualizados/i);
  });

  test('J9: muitos pedidos seguidos mostram aviso amigável, não erro (RNF06)', async ({ page }) => {
    await simularApi(page);
    await page.route('**/api/v1/calendar', (r) =>
      r.fulfill({ status: 429, headers: { 'retry-after': '30' }, json: { error: { code: 'rate_limited', message: 'Too many requests. Try again in 30 seconds.' } } }));
    await page.goto('/');
    await escolherRegiao(page);
    await expect(page.getByRole('alert')).toContainText(/30 segundos/i);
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

  test('J15: o comando cria a operação, dá o código a uma equipe, vê o ponto de outra equipe e manda o posto de comando', async ({ page }) => {
    await simularApi(page);
    const command = { id: 'team-c', name: 'Comando', role: 'command' };
    const operation = { id: '6f1c2a3b-0000-4000-8000-000000000001', name: 'Serra do Rio Preto' };
    const lotes: { points: { type: string }[] }[] = [];
    await page.route('**/api/v1/ops', (r) => r.fulfill({ status: 201, json: { operation, team: command, token: 'tok-c', code: 'RPT7 K4XQ' } }));
    await page.route('**/api/v1/ops/*/equipes', (r) =>
      r.request().method() === 'POST'
        ? r.fulfill({ status: 201, json: { team: { id: 'team-3', name: 'Equipe 3', role: 'crew' }, code: 'ABCD EFGH' } })
        : r.fulfill({ json: { teams: [command] } }));
    await page.route('**/api/v1/ops/*/estado**', (r) =>
      r.fulfill({
        json: {
          server_time: '2026-12-10T14:10:00Z',
          teams: [command, { id: 'team-4', name: 'Equipe 4', role: 'crew' }],
          points: [{ id: 'p-4', team_id: 'team-4', type: 'team', name: 'Equipe 4', lat: -10, lon: -55, at: '2026-12-10T14:00:00Z', received_at: '2026-12-10T14:01:00Z' }],
          reports: [{ id: 'r-1', point_id: 'p-4', team_id: 'team-4', at: '2026-12-10T14:02:00Z', received_at: '2026-12-10T14:03:00Z', status: 'em_combate' }],
        },
      }));
    await page.route('**/api/v1/ops/*/lote', (r) => {
      const body = r.request().postDataJSON() as { points: { id: string; type: string }[]; reports: { id: string }[] };
      lotes.push(body);
      return r.fulfill({ json: { server_time: 'x', accepted: [...body.points, ...body.reports].map((item) => item.id), rejected: [] } });
    });
    await page.goto('/');
    await irAoMapa(page);

    await page.getByRole('button', { name: 'Operação: dividir os pontos com as equipes' }).click();
    const painel = page.getByRole('region', { name: 'Operação' });
    await painel.getByLabel('Nome da operação').fill('Serra do Rio Preto');
    await painel.getByRole('button', { name: 'Criar operação' }).click();
    await expect(page.getByRole('region', { name: 'Código de Comando' })).toContainText('RPT7 K4XQ');
    await page.getByLabel('Nome da equipe').fill('Equipe 3');
    await page.getByRole('button', { name: 'Adicionar equipe' }).click();
    const convite = page.getByRole('region', { name: 'Código de Equipe 3' });
    await expect(convite).toContainText('ABCD EFGH');
    await expect(convite.getByRole('link', { name: 'Mandar no WhatsApp' })).toHaveAttribute('href', /wa\.me\/\?text=.*ABCD%20EFGH/);

    // O ponto da Equipe 4 chega do servidor, com o último status.
    await expect(page.locator('.hm-pin__label', { hasText: 'Equipe 4 · Em combate' })).toBeVisible();

    // O posto de comando marcado aqui vai para a operação.
    await page.getByRole('button', { name: 'Fechar' }).first().click();
    const mapa = page.locator('.hm .leaflet-container');
    const caixa = (await mapa.boundingBox())!;
    await page.getByRole('button', { name: /marcar um ponto/i }).dragTo(mapa, { targetPosition: { x: caixa.width * 0.45, y: caixa.height * 0.55 } });
    const novo = page.getByRole('region', { name: 'Marcar este ponto' });
    await expect(novo).toContainText('O ponto vai para a operação Serra do Rio Preto.');
    await novo.getByRole('button', { name: 'Centro de comando' }).click();
    await expect.poll(() => lotes.flatMap((lote) => lote.points.map((point) => point.type))).toContain('command');
    await expect(page.getByRole('region', { name: 'Centro de comando' })).toContainText('Dividido com a operação Serra do Rio Preto.');
  });

  test('J16: sem sinal, a equipe marca o ponto, passa o informe por QR e a fila sobe sozinha quando a rede volta', async ({ page, context }) => {
    await simularApi(page);
    const operation = { id: '6f1c2a3b-0000-4000-8000-000000000001', name: 'Serra do Rio Preto' };
    const team = { id: 'a1b2c3d4-0000-4000-8000-000000000003', name: 'Equipe 3', role: 'crew' };
    const lotes: { points: unknown[]; reports: unknown[]; compact: string[] }[] = [];
    let semRede = false;
    await page.route('**/api/v1/ops/entrar', (r) => r.fulfill({ json: { operation, team, token: 'tok-3' } }));
    await page.route('**/api/v1/ops/*/estado**', (r) =>
      semRede ? r.abort('internetdisconnected') : r.fulfill({ json: { server_time: '2026-12-10T14:10:00Z', teams: [team], points: [], reports: [] } }));
    await page.route('**/api/v1/ops/*/lote', (r) => {
      if (semRede) return r.abort('internetdisconnected');
      const body = r.request().postDataJSON() as { points: { id: string }[]; reports: { id: string }[]; compact: string[] };
      lotes.push(body);
      const ids = [...body.points, ...body.reports].map((item) => item.id);
      return r.fulfill({ json: { server_time: 'x', accepted: ids.concat(body.compact.length ? ['7b1c2d3e-4f50-4617-8899-aabbccddeeff'] : []), rejected: [] } });
    });
    await page.goto('/');
    await irAoMapa(page);
    await page.getByRole('button', { name: 'Operação: dividir os pontos com as equipes' }).click();
    await page.getByLabel('Código da equipe').fill('ABCD EFGH');
    await page.getByRole('button', { name: 'Entrar' }).click();
    await expect(page.getByRole('region', { name: 'Operação' })).toContainText('Você entrou como Equipe 3');
    await page.getByRole('button', { name: 'Fechar' }).first().click();

    // A rede cai: o ponto e a atualização ficam na fila, e o botão Operação mostra quantos esperam.
    semRede = true;
    await context.setOffline(true);
    const mapa = page.locator('.hm .leaflet-container');
    const caixa = (await mapa.boundingBox())!;
    await page.getByRole('button', { name: /marcar um ponto/i }).dragTo(mapa, { targetPosition: { x: caixa.width * 0.45, y: caixa.height * 0.55 } });
    await page.getByRole('region', { name: 'Marcar este ponto' }).getByRole('button', { name: 'Equipe de combate' }).click();
    const ponto = page.getByRole('region', { name: 'Equipe de combate' });
    await ponto.getByRole('button', { name: 'Em combate' }).click();
    await ponto.getByRole('button', { name: 'Registrar atualização' }).click();
    await page.getByRole('button', { name: 'Fechar' }).first().click();
    const botao = page.getByRole('button', { name: 'Operação Serra do Rio Preto, 2 esperando sinal' });
    await expect(botao).toBeVisible();

    // O informe vai em QR para outro celular; e a linha recebida por SMS de outra equipe entra na fila.
    await botao.click();
    const semSinal = page.getByRole('region', { name: 'Sem sinal' });
    await expect(semSinal.getByRole('status')).toHaveText(/2 envios esperando sinal/);
    await semSinal.getByRole('button', { name: 'Passar por QR' }).click();
    await expect(semSinal.getByRole('img', { name: 'QR 1 de 1 dos informes' })).toBeVisible();
    const linha = 'F1|b2c3d4|Pyp8Hp1LTiqMHwobLD1OXw|exwtPk9QRheImaq7zN3u_w|tpuag0|-10|-55|s1|Fogo na encosta';
    await semSinal.getByLabel('Informe recebido por mensagem').fill(linha);
    await semSinal.getByRole('button', { name: 'Adicionar' }).click();
    await expect(semSinal).toContainText('1 informe adicionado.');

    // A rede volta: tudo sobe sem esperar a próxima consulta, e o aviso some.
    semRede = false;
    await context.setOffline(false);
    await expect.poll(() => lotes.flatMap((lote) => lote.compact)).toContain(linha);
    expect(lotes.flatMap((lote) => lote.points)).toHaveLength(1);
    expect(lotes.flatMap((lote) => lote.reports)).toHaveLength(1);
    await expect(page.getByRole('button', { name: 'Operação Serra do Rio Preto' })).toBeVisible();
    await expect(semSinal.getByText(/esperando sinal/)).toHaveCount(0);
  });

  test('J17: a equipe registra o que viu ao chegar com um toque, e o comando marca a frente prevista', async ({ page }) => {
    await simularApi(page);
    await page.goto('/');
    await irAoMapa(page);
    const mapa = page.locator('.hm .leaflet-container');
    const caixa = (await mapa.boundingBox())!;
    const pino = page.getByRole('button', { name: /marcar um ponto/i });

    await pino.dragTo(mapa, { targetPosition: { x: caixa.width * 0.4, y: caixa.height * 0.5 } });
    await page.getByRole('region', { name: 'Marcar este ponto' }).getByRole('button', { name: 'Equipe de combate' }).click();
    const ponto = page.getByRole('region', { name: 'Equipe de combate' });
    await ponto.getByRole('button', { name: 'Em combate' }).click();
    await ponto.getByRole('group', { name: 'Comportamento do fogo' }).getByRole('button', { name: 'Avançando rápido' }).click();
    await ponto.getByRole('group', { name: 'O que está ameaçado' }).getByRole('button', { name: 'Casas' }).click();
    await ponto.getByRole('button', { name: 'Registrar atualização' }).click();
    await expect(ponto.getByRole('listitem')).toContainText('Avançando rápido · ameaça casas');
    await ponto.getByRole('button', { name: 'Fechar' }).click();

    await pino.dragTo(mapa, { targetPosition: { x: caixa.width * 0.6, y: caixa.height * 0.5 } });
    await page.getByRole('region', { name: 'Marcar este ponto' }).getByRole('button', { name: 'Frente prevista' }).click();
    await expect(page.locator('.hm-pin--planned_front')).toBeVisible();
    await expect(page.locator('.hm-pin--planned_front .hm-pin__label')).toHaveText('Frente');
  });

  test('J18: o comando baixa o relatório, manda por e-mail e encerra a operação', async ({ page }) => {
    await simularApi(page);
    const command = { id: 'team-c', name: 'Comando', role: 'command' };
    const operation = { id: '6f1c2a3b-0000-4000-8000-000000000001', name: 'Serra do Rio Preto' };
    const emails: string[][] = [];
    await page.addInitScript((session) => window.localStorage.setItem('firesync.operacao', JSON.stringify(session)), { operation, team: command, token: 'tok-c' });
    await page.route('**/api/v1/ops/*/equipes', (r) => r.fulfill({ json: { teams: [command] } }));
    await page.route('**/api/v1/ops/*/estado**', (r) =>
      r.fulfill({ json: { server_time: '2026-12-10T14:10:00Z', teams: [command], points: [], reports: [], report_email: true } }));
    await page.route('**/api/v1/ops/*/relatorio.csv', (r) =>
      r.fulfill({
        body: 'Hora (Brasília);Equipe\r\n',
        headers: { 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': 'attachment; filename="firesync-operacao-2026-12-10.csv"', 'Access-Control-Expose-Headers': 'Content-Disposition' },
      }));
    await page.route('**/api/v1/ops/*/relatorio/email', (r) => {
      const to = (r.request().postDataJSON() as { to: string[] }).to;
      emails.push(to);
      return r.fulfill({ json: { sent: to.length } });
    });
    await page.route('**/api/v1/ops/*/encerrar', (r) => r.fulfill({ json: { closed_at: '2026-12-10T19:00:00Z', delete_after: '2027-03-10T19:00:00Z' } }));
    await page.goto('/');
    await irAoMapa(page);

    await page.getByRole('button', { name: 'Operação Serra do Rio Preto' }).click();
    const painel = page.getByRole('region', { name: 'Operação' });
    const baixando = page.waitForEvent('download');
    await painel.getByRole('button', { name: 'Baixar CSV' }).click();
    expect((await baixando).suggestedFilename()).toBe('firesync-operacao-2026-12-10.csv');

    await painel.getByLabel('Mandar por e-mail').fill('ana@exemplo.org, bruno@exemplo.org');
    await painel.getByRole('button', { name: 'Enviar' }).click();
    await expect(painel.getByRole('status')).toHaveText('Relatório enviado para 2 endereços.');
    expect(emails).toEqual([['ana@exemplo.org', 'bruno@exemplo.org']]);

    await painel.getByRole('button', { name: 'Encerrar operação' }).click();
    await painel.getByRole('button', { name: 'Confirmar encerramento' }).click();
    await expect(painel).toContainText('Operação encerrada em');
    await expect(painel.getByRole('heading', { name: 'Equipes' })).toHaveCount(0);
    await expect(painel.getByRole('button', { name: 'Baixar PDF' })).toBeVisible();
  });
});

