// Regras do mapa em tela cheia do hero (Fire now e Risk, next 14 days). Funções puras: a tela só desenha.
import type { AlertLevel, AreaInput, IntensityClass, PriorityCell, RecentHexagonProperties, RecentPointProperties, RiskTier } from '../api/types';
import { makeColorScale } from '../calendar/colorScale';

export type HeroMode = 'fire' | 'risk';

export const TIERS: RiskTier[] = ['very_high', 'high', 'medium', 'lower'];
export const TIER_LABEL: Record<RiskTier, string> = { very_high: 'Muito alto', high: 'Alto', medium: 'Médio', lower: 'Mais baixo' };
export const TIER_COLOR: Record<RiskTier, string> = { very_high: '#c62828', high: '#ef6c1a', medium: '#f5bf2a', lower: '#cdd2d8' };

export const INTENSITIES: IntensityClass[] = ['high', 'medium', 'low'];

/** Opacidade da cor dos hexágonos: deixa o relevo e a vegetação do mapa aparecerem por baixo. */
// Over the dark Blue Marble the 0.55 of the first version hid the weak cells (review on 15/11).
export const HEX_FILL_OPACITY = 0.8;

// Zooming in, the API switches to finer H3 cells (resolution 5, then 6) that read as dots on the satellite image (review on 15/11).
// Asking for zoom 4 at most keeps resolution 4, the cells of the opening view: they grow with the zoom instead of shrinking.
const MAX_HEX_QUERY_ZOOM = 4;
export const hexQueryZoom = (zoom: number): number => Math.min(zoom, MAX_HEX_QUERY_ZOOM);

// Escala logarítmica cividis (acessível a daltonismo, RD03 e RD04). O zero tem cor própria, fora da rampa.
export const COUNT_DOMAIN: [number, number] = [1, 100];
export const ZERO_COLOR = '#d9dde3';
const countScale = makeColorScale(COUNT_DOMAIN);
export const countColor = (detections: number): string => (detections > 0 ? countScale(detections) : ZERO_COLOR);
export const COUNT_GRADIENT = `linear-gradient(to right, ${[1, 2, 4, 8, 16, 32, 64, 100].map(countColor).join(', ')})`;

// Potência do fogo (FRP, MW): a medida principal do mapa de agora. Uma escala só, logarítmica de 1 a 1.000 MW, para o
// pixel, a frente de fogo (soma dos pixels) e o hexágono (soma na área): a legenda vale em qualquer zoom.
export const FRP_DOMAIN: [number, number] = [1, 1000];
const frpScale = makeColorScale(FRP_DOMAIN);
export const powerColor = (mw: number): string => frpScale(Math.min(FRP_DOMAIN[1], Math.max(FRP_DOMAIN[0], mw)));
export const isSaturated = (p: Pick<RecentPointProperties, 'confidence'>): boolean => p.confidence === 'high';
/** No pixel saturado o FRP medido sai menor que o real: para a cor ele conta como pelo menos forte (regra da classe). */
export const SATURATED_MIN_MW = 25;
// Sem `frp` (API ainda na versão anterior), usa a classe de força, como antes.
const CLASS_MW: Record<IntensityClass, number> = { high: 100, medium: 10, low: 1 };
export const effectiveMw = (p: Pick<RecentPointProperties, 'confidence' | 'frp' | 'intensity'>): number =>
  typeof p.frp !== 'number' ? CLASS_MW[p.intensity] : isSaturated(p) ? Math.max(p.frp, SATURATED_MIN_MW) : p.frp;
export const frpColor = (p: Pick<RecentPointProperties, 'confidence' | 'frp' | 'intensity'>): string => powerColor(effectiveMw(p));
/** Cor do hexágono: pela potência somada; sem ela (API anterior), pela contagem. */
const FRP_BY_CLASS = { low: 'frp_low', medium: 'frp_medium', high: 'frp_high' } as const;
type HexPower = Pick<RecentHexagonProperties, 'frp_sum' | 'frp_low' | 'frp_medium' | 'frp_high'>;
/**
 * Potência da área só nas forças marcadas no filtro: com "só fortes", o mais amarelo é onde há mais fogo forte.
 * Sem a divisão por força (API anterior), a soma de tudo; sem potência nenhuma, undefined.
 */
export function shownMw(p: HexPower, intensities: readonly IntensityClass[] = INTENSITIES): number | undefined {
  if (typeof p.frp_sum !== 'number') return undefined;
  if (intensities.length >= INTENSITIES.length || INTENSITIES.some((c) => typeof p[FRP_BY_CLASS[c]] !== 'number')) return p.frp_sum;
  return intensities.reduce((sum, c) => sum + (p[FRP_BY_CLASS[c]] ?? 0), 0);
}
/**
 * A força de cada pixel pelo FRP, em faixas da mesma escala de cor do mapa. Os limites são os de
 * config/alert_rules.json (intensity: medium_min_mw e high_min_mw); um teste confere que continuam iguais.
 */
export const STRENGTH_BANDS = [
  { strength: 'low', label: 'Fracos', range: '< 5', from: FRP_DOMAIN[0], to: 5 },
  { strength: 'medium', label: 'Médios', range: '5–25', from: 5, to: 25 },
  { strength: 'high', label: 'Fortes', range: '≥ 25 MW', from: 25, to: FRP_DOMAIN[1] },
] as const satisfies readonly { strength: IntensityClass; label: string; range: string; from: number; to: number }[];
export type StrengthBand = (typeof STRENGTH_BANDS)[number];
const logSpan = (from: number, to: number) => Math.log10(to) - Math.log10(from);
/** Largura da faixa na barra (0 a 1), na escala logarítmica da cor. */
export const bandWidth = (b: StrengthBand): number => logSpan(b.from, b.to) / logSpan(...FRP_DOMAIN);
/** O pedaço da escala de cor que a faixa cobre. */
export const bandGradient = (b: StrengthBand): string =>
  `linear-gradient(to right, ${[0, 0.25, 0.5, 0.75, 1].map((t) => powerColor(b.from * (b.to / b.from) ** t)).join(', ')})`;
/** Toque numa faixa: mostra só ela; tocar de novo na mesma volta a mostrar todas. */
export const soloStrength = (current: readonly IntensityClass[], v: IntensityClass): IntensityClass[] =>
  current.length === 1 && current[0] === v ? [...INTENSITIES] : [v];
/** Quando só uma força está à mostra, o nome dela para a legenda fechada. */
export const SOLO_LABEL: Record<IntensityClass, string> = { low: 'só fracos', medium: 'só médios', high: 'só fortes' };

export const hexFireColor = (p: HexPower & Pick<RecentHexagonProperties, 'detections'>, intensities?: readonly IntensityClass[]): string => {
  const mw = shownMw(p, intensities);
  return mw === undefined ? countColor(p.detections) : powerColor(mw);
};

export interface HeroFilters {
  intensities: IntensityClass[];
  tiers: RiskTier[];
  quietOnly: boolean;
}

export const DEFAULT_FILTERS: HeroFilters = {
  intensities: [...INTENSITIES],
  tiers: [...TIERS],
  quietOnly: false,
};

/** Quantos filtros estão estreitando a vista (o contador do card de legenda e filtros): cada item escondido conta um. */
export function filterCount(mode: HeroMode, f: HeroFilters): number {
  if (mode === 'fire') {
    return f.intensities.length < INTENSITIES.length ? 1 : 0;
  }
  return TIERS.length - f.tiers.length + (f.quietOnly ? 1 : 0);
}

/** Um hexágono aparece no mapa conforme a aba e os filtros. */
export function hexVisible(p: RecentHexagonProperties, mode: HeroMode, f: HeroFilters): boolean {
  if (mode === 'risk') {
    return (!p.risk_tier || f.tiers.includes(p.risk_tier)) && (!f.quietOnly || !(p.detections > 0));
  }
  const noClasses = p.n_low == null && p.n_medium == null && p.n_high == null;
  const hasStrength =
    (p.n_low > 0 && f.intensities.includes('low')) || (p.n_medium > 0 && f.intensities.includes('medium')) || (p.n_high > 0 && f.intensities.includes('high'));
  return noClasses || hasStrength;
}

/** O mesmo filtro para a lista de áreas de risco. No fogo agora, a fila de triagem (triage.ts) segue a força. */
export function priorityVisible(cell: PriorityCell, mode: HeroMode, f: HeroFilters): boolean {
  if (mode === 'risk') {
    return (!cell.risk_tier || f.tiers.includes(cell.risk_tier)) && (!f.quietOnly || !((cell.detections_7d ?? 0) > 0));
  }
  return true;
}

export interface TierGroup {
  tier: RiskTier;
  cells: PriorityCell[];
}

/** Agrupa a lista por faixa de risco, da mais alta para a menor, e só devolve grupos com áreas. */
export function groupByTier(cells: PriorityCell[]): TierGroup[] {
  return TIERS.map((tier) => ({ tier, cells: cells.filter((c) => c.risk_tier === tier) })).filter((g) => g.cells.length > 0);
}

/** Muito alto e alto começam abertos; médio e menor, fechados. */
export const tierStartsOpen = (tier: RiskTier): boolean => tier === 'very_high' || tier === 'high';

const BRASILIA = new Intl.DateTimeFormat('pt-BR', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'America/Sao_Paulo' });
/** "15 Nov, 11:54" no horário de Brasília. */
export function brasiliaLabel(iso: string): string {
  return BRASILIA.format(new Date(iso));
}

/** "35 min ago" ou "2 h ago", a partir de updated_at. */
export function agoLabel(updatedIso: string, now: number = Date.now()): string {
  const hours = Math.max(0, (now - Date.parse(updatedIso)) / 3_600_000);
  return hours < 1 ? `há ${Math.floor(hours * 60)} min` : `há ${Math.floor(hours)} h`;
}

/** A passagem de satélite mais recente entre os pixels na vista (ISO, UTC). Sem pixel com hora válida, null. */
export function latestPass(times: readonly string[]): string | null {
  let best: string | null = null;
  let bestMs = -Infinity;
  for (const t of times) {
    const ms = Date.parse(t);
    if (Number.isFinite(ms) && ms > bestMs) {
      best = t;
      bestMs = ms;
    }
  }
  return best;
}

export type Staleness = 'current' | 'delayed' | 'outdated';
export function staleness(updatedIso: string, now: number = Date.now()): Staleness {
  const hours = (now - Date.parse(updatedIso)) / 3_600_000;
  return hours > 24 ? 'outdated' : hours > 6 ? 'delayed' : 'current';
}

export const levelName = (level: AlertLevel): string => (level === 'normal' ? 'Dentro do usual' : level === 'critical' ? 'Muito acima do usual' : 'Acima do usual');

/** "3.10°S, 52.40°W": hemispheres in words, so nobody has to read a minus sign. */
export function place(lat: number, lon: number): string {
  return `${Math.abs(lat).toFixed(2)}°${lat >= 0 ? 'N' : 'S'}, ${Math.abs(lon).toFixed(2)}°${lon >= 0 ? 'L' : 'O'}`;
}

export interface MapSummary {
  title: string;
  lines: string[];
}

const LEVEL_SENTENCE: Record<AlertLevel, string> = {
  normal: 'Fogo dentro do usual para a época do ano',
  attention: 'Mais fogo que o usual para a época do ano',
  critical: 'Muito mais fogo que o usual para a época do ano',
};

/** What a click on a hexagon tells, in plain words. `shares` = how often fire followed each risk tier in the past. */
export function hexSummary(
  p: RecentHexagonProperties,
  lat: number,
  lon: number,
  hours: number,
  shares: Partial<Record<RiskTier, number>> = {},
  intensities: readonly IntensityClass[] = INTENSITIES,
): MapSummary {
  const lines = [p.detections > 0 ? `${p.detections} focos nas últimas ${hours} h` : `Nenhum foco nas últimas ${hours} h`];
  if (p.detections > 0 && typeof p.frp_sum === 'number')
    lines.push(`Potência somada: ${p.frp_sum.toLocaleString('pt-BR', { maximumFractionDigits: p.frp_sum < 10 ? 1 : 0 })} MW`);
  const shown = shownMw(p, intensities);
  if (p.detections > 0 && shown !== undefined && shown !== p.frp_sum)
    lines.push(`Nas forças marcadas no filtro: ${shown.toLocaleString('pt-BR', { maximumFractionDigits: shown < 10 ? 1 : 0 })} MW`);
  if (p.detections > 0) lines.push(`Força do foco: ${p.n_high} forte · ${p.n_medium} médio · ${p.n_low} fraco`);
  if (p.alert_level) lines.push(LEVEL_SENTENCE[p.alert_level]);
  if (p.risk_tier) {
    const share = shares[p.risk_tier];
    lines.push(
      `Próximos 14 dias: risco ${TIER_LABEL[p.risk_tier].toLowerCase()}` +
        (share != null ? ` (houve fogo em ${Math.round(share * 100)}% dos casos parecidos no passado)` : ''),
    );
  }
  lines.push('Aproxime para ver cada foco.');
  return { title: `Área perto de ${place(lat, lon)}`, lines };
}

const SATELLITE_NAME: Record<string, string> = { N20: 'NOAA-20', N21: 'NOAA-21', SNPP: 'Suomi NPP' };
const CONFIDENCE_WORD: Record<string, string> = { high: 'alta', nominal: 'média', low: 'baixa' };

/** What a click on one detection tells: where, when, which satellite and how strong. */
export function pointSummary(p: RecentPointProperties, lat: number, lon: number): MapSummary {
  return {
    title: 'Foco detectado por satélite',
    lines: [
      `Onde: ${place(lat, lon)}`,
      `Quando: ${brasiliaLabel(p.acquired_utc)} (horário de Brasília)`,
      `Visto por: ${SATELLITE_NAME[p.satellite] ?? p.satellite} (sensor VIIRS), de ${p.daynight === 'D' ? 'dia' : 'noite'}`,
      `Força do foco: ${p.intensity === 'high' ? 'forte' : p.intensity === 'medium' ? 'média' : 'fraca'}`,
      `Confiança da detecção: ${CONFIDENCE_WORD[p.confidence] ?? p.confidence}`,
    ],
  };
}

/** A área que o mapa passa à página de Dados (RFC 0007): fica na sessão do navegador e a página abre nela. */
export const AREA_HANDOFF_KEY = 'firesync.area';

export interface HandedArea {
  area: AreaInput;
  label: string;
}

export function handOffArea(storage: Storage | null, handed: HandedArea): void {
  try {
    storage?.setItem(AREA_HANDOFF_KEY, JSON.stringify(handed));
  } catch {
    // Sem o armazenamento, a página de Dados abre no exemplo.
  }
}

export function handedArea(storage: Storage | null): HandedArea | null {
  try {
    const value = JSON.parse(storage?.getItem(AREA_HANDOFF_KEY) ?? 'null') as Partial<HandedArea> | null;
    const type = value?.area?.type;
    if (typeof value?.label !== 'string' || (type !== 'region' && type !== 'geojson' && type !== 'point')) return null;
    return value as HandedArea;
  } catch {
    return null;
  }
}
