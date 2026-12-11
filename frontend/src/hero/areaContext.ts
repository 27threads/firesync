// Painel "Esta área" (RFC 0007, passo 1): o contexto do lugar que está na tela, dentro do mapa, no lugar da página de
// baixo. Funções puras: qual área pedir à API, o nome que diz onde a tela está e as frases curtas da temporada e do
// agora. O agora vem ao lado do que costuma haver, como contexto, sem alarme (decisão de 09/12/2026).
import type { AreaInput, RecentWindow, SeasonalityMonth } from '../api/types';
import type { Place } from './places';

/** A partir deste zoom (~300 km de largura), o retângulo da tela vira a área do painel. Mais longe, pede para aproximar. */
export const AREA_MIN_ZOOM = 7;

type Box = [number, number, number, number]; // oeste, sul, leste, norte

export interface ChosenArea {
  area: AreaInput;
  label: string;
  bounds: Box;
}

/** `label`: o que o painel mostra, ao lado do mapa; `name`: o nome da área na página de Dados, já longe do mapa. */
export type PanelArea = { area: AreaInput; label: string; name: string } | { need: 'zoom' };

const inside = ([lon, lat]: [number, number], [w, s, e, n]: Box) => lon >= w && lon <= e && lat >= s && lat <= n;

/**
 * O lugar escolhido na busca (ou desenhado) vale enquanto o centro da tela está dentro dele. Fora dele, ou sem escolha,
 * vale o retângulo da tela, a partir do zoom mínimo.
 */
export function panelArea(view: { bbox: Box; zoom: number } | null, chosen: ChosenArea | null, placeName: string | null = null): PanelArea {
  if (!view) return { need: 'zoom' };
  const [w, s, e, n] = view.bbox;
  const center: [number, number] = [(w + e) / 2, (s + n) / 2];
  if (chosen && inside(center, chosen.bounds)) return { area: chosen.area, label: chosen.label, name: chosen.label };
  if (view.zoom < AREA_MIN_ZOOM) return { need: 'zoom' };
  return {
    area: { type: 'geojson', geometry: { type: 'Polygon', coordinates: [[[w, s], [e, s], [e, n], [w, n], [w, s]]] } },
    label: placeName ? `Na tela: perto de ${placeName}` : 'Na tela',
    name: placeName ? `Área da tela perto de ${placeName}` : 'Área da tela do mapa',
  };
}

/** A cidade (ou, sem cidade, a vila) mais perto do centro da tela. */
export function nearPlace(places: Place[], [lon, lat]: [number, number]): string | null {
  const towns = places.filter((p) => p.cls !== 'village');
  const pool = towns.length ? towns : places;
  const k = Math.cos((lat * Math.PI) / 180);
  let best: Place | null = null;
  let bestD = Infinity;
  for (const p of pool) {
    const d = ((p.lon - lon) * k) ** 2 + (p.lat - lat) ** 2;
    if (d < bestD) {
      bestD = d;
      best = p;
    }
  }
  return best?.name ?? null;
}

const MONTHS = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
/** Um mês entra na temporada quando a mediana dele passa desta fração do mês mais forte. */
const SEASON_SHARE = 0.1;
/** Abaixo disto no mês mais forte (focos por mês, mediana), o satélite quase não vê fogo no lugar. */
const LITTLE_FIRE = 3;
/** Com tantos meses acima do limite, o fogo não tem temporada marcada. */
const ALL_YEAR = 10;

export function seasonText(seasonality: SeasonalityMonth[]): string {
  const medians = Array.from({ length: 12 }, (_, i) => seasonality.find((m) => m.month_of_year === i + 1)?.median ?? null);
  if (medians.every((m) => m === null)) return 'Ainda não há anos completos para dizer a temporada desta área.';
  const values = medians.map((m) => m ?? 0);
  const peak = values.indexOf(Math.max(...values));
  if (values[peak]! < LITTLE_FIRE) return 'O satélite quase não vê fogo aqui em nenhum mês.';
  const limit = Math.max(values[peak]! * SEASON_SHARE, 1);
  const on = (i: number) => values[(i + 12) % 12]! >= limit;
  let first = peak;
  let last = peak;
  while (last - first < 11 && on(first - 1)) first--;
  while (last - first < 11 && on(last + 1)) last++;
  const peakName = MONTHS[peak]!;
  if (last - first + 1 >= ALL_YEAR) return `Aqui o fogo aparece o ano todo, com pico em ${peakName}.`;
  if (first === last) return `A temporada aqui se concentra em ${peakName}.`;
  return `A temporada aqui costuma ir de ${MONTHS[(first + 12) % 12]} a ${MONTHS[last % 12]}, com pico em ${peakName}.`;
}

const num = (n: number) => Math.round(n).toLocaleString('pt-BR');
const fires = (n: number) => (n === 0 ? 'nenhum foco' : `${num(n)} ${n === 1 ? 'foco' : 'focos'}`);

export function recentText(window: RecentWindow, span: 'week' | 'month'): string {
  const now = `${span === 'week' ? 'Últimos 7 dias' : 'Este mês até agora'}: ${fires(window.detections)}.`;
  if (window.n_years === 0) return now;
  const low = Math.round(window.typical_p25);
  const high = Math.round(window.typical_p75);
  const usual = low === high ? `cerca de ${num(window.typical_median)}` : `de ${num(low)} a ${num(high)}`;
  return `${now} ${span === 'week' ? 'Nesta época' : 'Nas mesmas datas'} costuma haver ${usual}.`;
}
