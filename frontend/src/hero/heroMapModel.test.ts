import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { PriorityCell, RecentHexagonProperties } from '../api/types';
import {
  latestPass,
  DEFAULT_FILTERS,
  handOffArea,
  handedArea,
  hexQueryZoom,
  STRENGTH_BANDS,
  bandWidth,
  hexFireColor,
  soloStrength,
  hexSummary,
  powerColor,
  shownMw,
  place,
  pointSummary,
  ZERO_COLOR,
  agoLabel,
  brasiliaLabel,
  countColor,
  filterCount,
  groupByTier,
  hexVisible,
  priorityVisible,
  staleness,
  tierStartsOpen,
} from './heroMapModel';

const hex = (over: Partial<RecentHexagonProperties> = {}): RecentHexagonProperties => ({
  h3: 'a',
  detections: 10,
  n_low: 5,
  n_medium: 3,
  n_high: 2,
  ...over,
});
const cell = (over: Partial<PriorityCell> = {}): PriorityCell => ({
  h3: 'a',
  alert_level: 'normal',
  detections_7d: 10,
  typical_median: 5,
  share_followed_by_high: null,
  center: [-60, -3],
  ...over,
});

const luminance = (rgb: string) => {
  const m = rgb.match(/\d+/g)!.map(Number);
  return 0.2126 * m[0]! + 0.7152 * m[1]! + 0.0722 * m[2]!;
};

describe('escala de cor dos hot spots (cividis, logarítmica)', () => {
  test('zero tem cor própria, fora da rampa', () => {
    expect(countColor(0)).toBe(ZERO_COLOR);
    expect(countColor(1)).not.toBe(ZERO_COLOR);
  });
  test('a luminosidade cresce com a contagem e acima de 100 a cor não muda', () => {
    expect(luminance(countColor(10))).toBeGreaterThan(luminance(countColor(1)));
    expect(luminance(countColor(100))).toBeGreaterThan(luminance(countColor(10)));
    expect(countColor(5000)).toBe(countColor(100));
  });
});

describe('legenda em faixas de força do pixel', () => {
  it('as faixas cobrem a barra inteira, na escala logarítmica da cor', () => {
    expect(STRENGTH_BANDS.map((b) => b.strength)).toEqual(['low', 'medium', 'high']);
    expect(STRENGTH_BANDS.reduce((sum, b) => sum + bandWidth(b), 0)).toBeCloseTo(1);
    expect(bandWidth(STRENGTH_BANDS[0])).toBeCloseTo(Math.log10(5) / 3);
  });

  it('os limites são os mesmos da API (config/alert_rules.json)', () => {
    const rules = JSON.parse(readFileSync(resolve(__dirname, '../../../config/alert_rules.json'), 'utf-8')) as {
      intensity: { medium_min_mw: number; high_min_mw: number };
    };
    expect(STRENGTH_BANDS[1].from).toBe(rules.intensity.medium_min_mw);
    expect(STRENGTH_BANDS[2].from).toBe(rules.intensity.high_min_mw);
  });

  it('um toque mostra só a faixa; o segundo toque na mesma volta a mostrar todas', () => {
    const all = [...DEFAULT_FILTERS.intensities];
    expect(soloStrength(all, 'high')).toEqual(['high']);
    expect(soloStrength(['high'], 'low')).toEqual(['low']);
    expect(soloStrength(['high'], 'high')).toEqual(all);
  });
});

describe('cor do hexágono segue o filtro de força', () => {
  // 20 pixels fracos somam mais que 1 forte: com tudo marcado, a área fraca é a mais amarela.
  const weakArea = { detections: 20, frp_sum: 60, frp_low: 60, frp_medium: 0, frp_high: 0 };
  const strongArea = { detections: 3, frp_sum: 52, frp_low: 2, frp_medium: 0, frp_high: 50 };

  it('com todas as forças, a cor é a soma de tudo', () => {
    expect(shownMw(weakArea)).toBe(60);
    expect(hexFireColor(weakArea)).toBe(powerColor(60));
  });

  it('com só fortes, a área de fogo forte fica mais amarela que a de muitos fracos', () => {
    expect(shownMw(strongArea, ['high'])).toBe(50);
    expect(shownMw(weakArea, ['high'])).toBe(0);
    expect(hexFireColor(strongArea, ['high'])).toBe(powerColor(50));
  });

  it('com só fracos, a área forte perde o amarelo', () => {
    expect(shownMw(strongArea, ['low'])).toBe(2);
    expect(shownMw(strongArea, ['low', 'medium'])).toBe(2);
  });

  it('sem a divisão por força (API anterior), volta à soma de tudo', () => {
    expect(shownMw({ frp_sum: 52 }, ['high'])).toBe(52);
    expect(shownMw({}, ['high'])).toBeUndefined();
  });

  it('o card diz quanto da potência está nas forças marcadas', () => {
    const p = { h3: 'x', n_low: 2, n_medium: 0, n_high: 1, ...strongArea } as RecentHexagonProperties;
    expect(hexSummary(p, 0, 0, 24, {}, ['low']).lines).toContain('Nas forças marcadas no filtro: 2 MW');
    expect(hexSummary(p, 0, 0, 24).lines.some((l) => l.startsWith('Nas forças'))).toBe(false);
  });
});

describe('filtros do mapa', () => {
  test('sem filtro nenhum, o contador é zero e tudo aparece', () => {
    expect(filterCount('fire', DEFAULT_FILTERS)).toBe(0);
    expect(filterCount('risk', DEFAULT_FILTERS)).toBe(0);
    expect(hexVisible(hex(), 'fire', DEFAULT_FILTERS)).toBe(true);
  });
  test('o contador soma só os filtros que estreitam a vista', () => {
    // Legenda e filtros são um card só: a força escolhida na barra de cor também conta.
    expect(filterCount('fire', { ...DEFAULT_FILTERS, intensities: ['high'] })).toBe(1);
    expect(filterCount('risk', { ...DEFAULT_FILTERS, tiers: ['very_high', 'high'], quietOnly: true })).toBe(3);
  });
  test('Fire now filtra só pela força do fogo: o "acima do usual" não esconde nem destaca nada no mapa', () => {
    const onlyHigh = { ...DEFAULT_FILTERS, intensities: ['high' as const] };
    expect(hexVisible(hex({ n_high: 0 }), 'fire', onlyHigh)).toBe(false);
    expect(hexVisible(hex({ n_high: 4 }), 'fire', onlyHigh)).toBe(true);
    expect(hexVisible(hex({ alert_level: 'normal' }), 'fire', DEFAULT_FILTERS)).toBe(true);
  });
  test('Risk filtra pela faixa e por "No hot spots now"', () => {
    const tiers = { ...DEFAULT_FILTERS, tiers: ['very_high' as const] };
    expect(hexVisible(hex({ risk_tier: 'lower' }), 'risk', tiers)).toBe(false);
    expect(hexVisible(hex({ risk_tier: 'very_high' }), 'risk', tiers)).toBe(true);
    const quiet = { ...DEFAULT_FILTERS, quietOnly: true };
    expect(hexVisible(hex({ detections: 0, risk_tier: 'high' }), 'risk', quiet)).toBe(true);
    expect(hexVisible(hex({ detections: 3, risk_tier: 'high' }), 'risk', quiet)).toBe(false);
  });
  test('a lista de prioridades segue as mesmas regras', () => {
    expect(priorityVisible(cell({ risk_tier: 'lower' }), 'risk', { ...DEFAULT_FILTERS, tiers: ['high'] })).toBe(false);
    expect(priorityVisible(cell({ alert_level: 'normal' }), 'fire', DEFAULT_FILTERS)).toBe(true);
  });
});

describe('Where to look first agrupado por risco', () => {
  const cells = [cell({ h3: 'm', risk_tier: 'medium' }), cell({ h3: 'v1', risk_tier: 'very_high' }), cell({ h3: 'v2', risk_tier: 'very_high' }), cell({ h3: 'x' })];
  test('agrupa da faixa mais alta para a menor, sem grupos vazios e sem áreas sem faixa', () => {
    const groups = groupByTier(cells);
    expect(groups.map((g) => g.tier)).toEqual(['very_high', 'medium']);
    expect(groups[0]!.cells.map((c) => c.h3)).toEqual(['v1', 'v2']);
  });
  test('muito alto e alto começam abertos; médio e menor, fechados', () => {
    expect([tierStartsOpen('very_high'), tierStartsOpen('high'), tierStartsOpen('medium'), tierStartsOpen('lower')]).toEqual([true, true, false, false]);
  });
});

describe('horário e frescor', () => {
  test('a passagem mais recente na vista é a do pixel visto por último; sem pixel, não há', () => {
    expect(latestPass(['2026-12-09T04:10:00Z', '2026-12-09T16:42:00Z', '2026-12-08T17:05:00Z'])).toBe('2026-12-09T16:42:00Z');
    expect(latestPass([])).toBeNull();
    expect(latestPass(['não é data'])).toBeNull();
  });
  test('o horário do risco sai em Brasília', () => {
    expect(brasiliaLabel('2026-11-15T14:54:13Z')).toBe('15 de nov., 11:54');
  });
  test('há quanto tempo e se o dado está atrasado', () => {
    const now = Date.parse('2026-11-15T15:00:00Z');
    expect(agoLabel('2026-11-15T14:25:00Z', now)).toBe('há 35 min');
    expect(agoLabel('2026-11-15T13:00:00Z', now)).toBe('há 2 h');
    expect(staleness('2026-11-15T13:00:00Z', now)).toBe('current');
    expect(staleness('2026-11-15T07:00:00Z', now)).toBe('delayed');
    expect(staleness('2026-11-14T10:00:00Z', now)).toBe('outdated');
  });
});

describe('what a click on the map tells', () => {
  it('writes places with hemispheres instead of minus signs', () => {
    expect(place(-3.1, -52.4)).toBe('3.10°S, 52.40°O');
    expect(place(1.5, 10)).toBe('1.50°N, 10.00°L');
  });

  it('summarises a hexagon: hot spots, strength, compared with usual and risk with its past share', () => {
    const p = { h3: 'x', detections: 12, n_high: 2, n_medium: 4, n_low: 6, alert_level: 'critical', risk_tier: 'very_high' } as RecentHexagonProperties;
    const summary = hexSummary(p, -3.1, -52.4, 24, { very_high: 0.82 });
    expect(summary.title).toBe('Área perto de 3.10°S, 52.40°O');
    expect(summary.lines).toEqual([
      '12 focos nas últimas 24 h',
      'Força do foco: 2 forte · 4 médio · 6 fraco',
      'Muito mais fogo que o usual para a época do ano',
      'Próximos 14 dias: risco muito alto (houve fogo em 82% dos casos parecidos no passado)',
      'Aproxime para ver cada foco.',
    ]);
  });

  it('says so when a cell has no fire now', () => {
    const p = { h3: 'x', detections: 0, n_high: 0, n_medium: 0, n_low: 0 } as RecentHexagonProperties;
    expect(hexSummary(p, 0, 0, 72).lines[0]).toBe('Nenhum foco nas últimas 72 h');
  });

  it('summarises one detection: where, when, satellite, strength and confidence', () => {
    const summary = pointSummary(
      { satellite: 'N20', acquired_utc: '2026-11-15T17:30:00Z', confidence: 'nominal', intensity: 'high', daynight: 'D', frp: 31 },
      -10.5,
      -48.25,
    );
    expect(summary.lines[0]).toBe('Onde: 10.50°S, 48.25°O');
    expect(summary.lines[2]).toBe('Visto por: NOAA-20 (sensor VIIRS), de dia');
    expect(summary.lines[3]).toBe('Força do foco: forte');
    expect(summary.lines[4]).toBe('Confiança da detecção: média');
  });
});

describe('área passada do mapa à página de Dados', () => {
  it('guarda a área e o nome, e a página de Dados lê de volta', () => {
    sessionStorage.clear();
    handOffArea(sessionStorage, { area: { type: 'region', region_id: 6 }, label: 'Cerrado' });
    expect(handedArea(sessionStorage)).toEqual({ area: { type: 'region', region_id: 6 }, label: 'Cerrado' });
  });

  it('ignora o que não é uma área', () => {
    sessionStorage.setItem('firesync.area', '{"area":{"type":"x"},"label":"?"}');
    expect(handedArea(sessionStorage)).toBeNull();
    sessionStorage.setItem('firesync.area', 'não é json');
    expect(handedArea(sessionStorage)).toBeNull();
    expect(handedArea(null)).toBeNull();
  });
});

describe('hexQueryZoom', () => {
  it('keeps the hexagons of the opening view when zooming in: never asks for a zoom past 4 (H3 resolution 4)', () => {
    expect(hexQueryZoom(3.2)).toBe(3.2);
    expect(hexQueryZoom(4)).toBe(4);
    expect(hexQueryZoom(9.3)).toBe(4);
  });
});
