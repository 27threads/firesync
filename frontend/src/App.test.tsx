import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import example from '../../docs/api-exemplo.json';
import type { AreaInput } from './api/types';
import { App } from './App';
import { HERO_AREA_EVENT } from './hero/heroMapModel';

type Handler = (url: string, init?: RequestInit) => Response | Promise<Response>;

const REGIONS = [{ region_id: 1, name: 'Amazônia', source: 'IBGE', bbox: [-74, -16.3, -43.9, 5.3] }];
const HEALTH = { status: 'ok', data_version: '2026-11-14T19:48:30Z', last_month: '2026-11', updated_at: example.meta.updated_at, h3_resolution: 6 };

function json(body: unknown, status = 200, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', ...headers } });
}

function mockApi(calendar: Handler) {
  const calls: { url: string; body: unknown }[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init?: RequestInit) => {
      calls.push({ url, body: init?.body ? JSON.parse(String(init.body)) : null });
      if (url.endsWith('/api/v1/health')) return json(HEALTH);
      if (url.endsWith('/api/v1/regions')) return json(REGIONS);
      if (url.includes('/api/v1/detections/recent')) return json({ type: 'FeatureCollection', mode: 'points', hours: 24, updated_at: HEALTH.updated_at, total_detections: 0, features: [] });
      if (url.endsWith('/api/v1/calendar')) return calendar(url, init);
      return new Response('not found', { status: 404 });
    }),
  );
  return calls;
}

// A área se escolhe no mapa do topo, que avisa o painel por este evento (o seletor duplicado saiu na fase 1).
function chooseOnMap(area: AreaInput) {
  act(() => {
    window.dispatchEvent(new CustomEvent(HERO_AREA_EVENT, { detail: area }));
  });
}

const POINT = (lat: number, lon: number, radius_km = 25): AreaInput => ({ type: 'point', lat, lon, radius_km });

function offline() {
  vi.stubGlobal('fetch', vi.fn(async () => Promise.reject(new TypeError('Failed to fetch'))));
}

beforeEach(() => {
  document.body.innerHTML = '';
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('App', () => {
  it('opens on clearly labelled demo data when the API is offline, with the full calendar', async () => {
    offline();
    render(<App />);
    const grid = await screen.findByRole('grid', { name: /calendário do fogo/i });
    expect(within(grid).getAllByRole('row')).toHaveLength(1 + 24);
    expect(screen.getAllByText('Dados de demonstração').length).toBeGreaterThan(0);
    expect(screen.getByRole('region', { name: /últimos 7 dias/i })).toHaveTextContent('+54%');
    expect(screen.getByRole('button', { name: /pacote de auditoria/i })).toBeDisabled();
  });

  it('answers in plain words first: more, about the same or less fire than usual', async () => {
    offline();
    render(<App />);
    // Exemplo do contrato: 61 detecções contra a faixa típica de 35,2 a 45,5.
    const verdict = await screen.findByRole('region', { name: /fogo agora/i });
    expect(within(verdict).getByRole('heading', { name: 'Mais fogo que o usual' })).toBeInTheDocument();
    expect(verdict).toHaveTextContent('satélites viram 61 focos de calor');
  });

  it('has no area selector of its own: the area is chosen on the map', async () => {
    offline();
    render(<App />);
    await screen.findByRole('grid', { name: /calendário do fogo/i });
    expect(screen.queryByRole('combobox', { name: /região/i })).toBeNull();
    expect(screen.queryByLabelText(/latitude/i)).toBeNull();
    expect(screen.getByText(/para mudar a área, escolha uma região, desenhe ou digite coordenadas no mapa/i)).toBeInTheDocument();
  });

  it('keeps the comparison with the usual season in a closed section, as context and not an alert', async () => {
    offline();
    render(<App />);
    const week = await screen.findByRole('region', { name: /últimos 7 dias/i });
    const usual = week.closest('details');
    expect(usual).not.toBeNull();
    expect(usual).not.toHaveAttribute('open');
    expect(within(usual!).getByText('Comparado ao usual da época')).toBeInTheDocument();
    expect(usual).toContainElement(screen.getByRole('region', { name: /fogo agora/i }));
  });

  it('shows one kind of calendar only: no seasonal median, year lines or year ranking', async () => {
    offline();
    render(<App />);
    await screen.findByRole('heading', { name: 'Temporada nesta área' });
    expect(screen.queryByRole('heading', { name: /padrão da estação/i })).toBeNull();
    expect(screen.queryByRole('heading', { name: /anos em ordem de detecções/i })).toBeNull();
    expect(screen.queryByText(/mês típico \(mediana\)/i)).toBeNull();
  });

  it('includes the MODIS-to-VIIRS strip overlay inside the main calendar without duplicating the calendar grid', async () => {
    offline();
    render(<App />);
    const grids = await screen.findAllByRole('grid', { name: /calendário do fogo/i });
    expect(grids).toHaveLength(1);
    const history = document.getElementById('history')!;
    expect(history).toHaveTextContent('MODIS Aqua');
    expect(history).toHaveTextContent('287 meses numa só série');
  });

  it('shows the API message and no calendar when the area is outside coverage', async () => {
    const none = {
      meta: example.meta,
      area: example.area,
      coverage: { status: 'none', covered_fraction: 0, message: 'No data for this area yet. Current coverage: Brazil.' },
    };
    mockApi(() => json(none));
    render(<App />);
    chooseOnMap(POINT(48.8, 2.3));
    expect(await screen.findByText(/sem registro para esta área/i)).toBeInTheDocument();
    expect(screen.queryByRole('grid', { name: /calendário do fogo/i })).toBeNull();
    expect(screen.getAllByText(/current coverage: brazil/i).length).toBeGreaterThan(0);
  });

  it('sends the point request from the contract and shows the returned calendar', async () => {
    const calls = mockApi(() => json(example));
    render(<App />);
    chooseOnMap(POINT(-3.1, -60));
    // The page also asks for the first region on load; this test is about the typed point.
    const isPoint = (c: { url: string; body: unknown }) => c.url.endsWith('/api/v1/calendar') && (c.body as { area: { type: string } }).area.type === 'point';
    await waitFor(() => expect(calls.some(isPoint)).toBe(true));
    const body = calls.find(isPoint)!.body as { area: unknown; start: string; end: string };
    expect(body.area).toEqual({ type: 'point', lat: -3.1, lon: -60, radius_km: 25 });
    expect(body.start).toBe('2003-01');
    expect(await screen.findByRole('button', { name: /pacote de auditoria/i })).toBeEnabled();
  });

  it('shows the calendar of a region chosen on the map, with the area name in the bar', async () => {
    const calls = mockApi(() => json(example));
    render(<App />);
    await waitFor(() => expect(calls.some((c) => c.url.endsWith('/api/v1/regions'))).toBe(true));
    chooseOnMap({ type: 'region', region_id: 1 });
    await screen.findByRole('grid', { name: /calendário do fogo/i });
    await waitFor(() => expect(document.querySelector('.selection-bar__fields dd')).toHaveTextContent('Amazônia'));
    expect(await screen.findByRole('button', { name: /baixar pacote de auditoria/i })).toBeEnabled();
  });

  it('turns a 429 into a friendly alert with the wait time', async () => {
    mockApi(() => json({ error: { code: 'rate_limited', message: 'Too many requests. Try again in 30 seconds.' } }, 429, { 'Retry-After': '30' }));
    render(<App />);
    chooseOnMap({ type: 'region', region_id: 1 });
    expect(await screen.findByRole('alert')).toHaveTextContent(/30 segundos/i);
  });

  it('keeps a drawn selection but says the figures are demo data when the API goes down', async () => {
    mockApi(() => new Response('<html>Bad gateway</html>', { status: 502 }));
    render(<App />);
    chooseOnMap(POINT(-10, -55));
    expect(await screen.findByText(/números abaixo são do exemplo de demonstração/i)).toBeInTheDocument();
    expect(screen.getByText('Dados de demonstração, não desta área')).toBeInTheDocument();
  });

  it('shows the month detail with its uncertainty range when a calendar cell is selected', async () => {
    offline();
    render(<App />);
    const cell = await screen.findByRole('gridcell', { name: /^Set 2010/ });
    fireEvent.click(cell);
    const detail = screen.getByRole('complementary', { name: /detalhe do mês/i });
    expect(detail).toHaveTextContent('Set 2010');
    expect(detail).toHaveTextContent(/P5–P95/);
    expect(detail).toHaveTextContent(/Estimado a partir do MODIS Aqua/);
  });
});
