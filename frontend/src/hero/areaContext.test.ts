import { describe, expect, it } from 'vitest';
import type { RecentWindow, SeasonalityMonth } from '../api/types';
import { AREA_MIN_ZOOM, nearPlace, panelArea, recentText, seasonText } from './areaContext';
import type { Place } from './places';

const season = (medians: (number | null)[]): SeasonalityMonth[] =>
  medians.map((median, i) => ({ month_of_year: i + 1, median, mean: median, min: median, max: median, n_years: median === null ? 0 : 13 }));

const win = (over: Partial<RecentWindow> = {}): RecentWindow => ({
  start: '2026-12-04',
  end: '2026-12-10',
  detections: 120,
  typical_median: 70,
  typical_p25: 50,
  typical_p75: 90,
  difference: 50,
  difference_pct: 0.71,
  n_years: 14,
  n_windows: 434,
  n_high: 3,
  high_share: 0.03,
  ...over,
});

describe('panelArea: a área do painel segue o que está na tela', () => {
  const chosen = { area: { type: 'region' as const, region_id: 3 }, label: 'Cerrado', bounds: [-60, -24, -41, -2] as [number, number, number, number] };

  it('usa o lugar escolhido na busca enquanto o centro da tela está dentro dele', () => {
    expect(panelArea({ bbox: [-50, -17, -48, -15], zoom: 8 }, chosen)).toEqual({ area: chosen.area, label: 'Cerrado', name: 'Cerrado' });
  });

  it('esquece o lugar escolhido quando a pessoa leva o mapa para fora dele e usa a tela', () => {
    const got = panelArea({ bbox: [-62, -4, -60, -2], zoom: 8 }, chosen, 'Manaus');
    expect(got).toEqual({
      area: { type: 'geojson', geometry: { type: 'Polygon', coordinates: [[[-62, -4], [-60, -4], [-60, -2], [-62, -2], [-62, -4]]] } },
      label: 'Na tela: perto de Manaus',
      // Na página de Dados, longe do mapa, o nome diz de onde veio o retângulo.
      name: 'Área da tela perto de Manaus',
    });
  });

  it(`sem lugar escolhido, usa o retângulo da tela a partir do zoom ${AREA_MIN_ZOOM}`, () => {
    expect(panelArea({ bbox: [-50, -17, -48, -15], zoom: AREA_MIN_ZOOM }, null)).toMatchObject({ label: 'Na tela', name: 'Área da tela do mapa' });
  });

  it('de longe e sem lugar escolhido, pede para aproximar em vez de mandar o país inteiro', () => {
    expect(panelArea({ bbox: [-75, -34, -34, 6], zoom: 4 }, null)).toEqual({ need: 'zoom' });
    expect(panelArea(null, null)).toEqual({ need: 'zoom' });
  });
});

describe('nearPlace: o nome que diz onde a tela está', () => {
  const place = (name: string, lat: number, lon: number, over: Partial<Place> = {}): Place => ({ name, cls: 'city', rank: 5, capital: 0, lat, lon, ...over });

  it('escolhe a cidade mais perto do centro', () => {
    expect(nearPlace([place('Anápolis', -16.33, -48.95), place('Goiânia', -16.68, -49.25)], [-49.3, -16.7])).toBe('Goiânia');
  });

  it('prefere cidade a vila quando as duas estão perto', () => {
    expect(nearPlace([place('Vila Boa', -16.7, -49.3, { cls: 'village' }), place('Goiânia', -16.68, -49.25)], [-49.3, -16.7])).toBe('Goiânia');
  });

  it('sem nome nenhum na tela, não inventa', () => {
    expect(nearPlace([], [-49.3, -16.7])).toBeNull();
  });
});

describe('seasonText: a temporada numa frase', () => {
  it('diz os meses em que o fogo costuma vir e o pico', () => {
    expect(seasonText(season([2, 1, 1, 2, 5, 20, 80, 300, 600, 250, 30, 5]))).toBe('A temporada aqui costuma ir de julho a outubro, com pico em setembro.');
  });

  it('atravessa a virada do ano', () => {
    expect(seasonText(season([200, 150, 10, 2, 1, 1, 1, 1, 2, 10, 60, 180]))).toBe('A temporada aqui costuma ir de novembro a fevereiro, com pico em janeiro.');
  });

  it('com um mês só, diz o mês', () => {
    expect(seasonText(season([1, 1, 1, 1, 1, 1, 1, 1, 400, 1, 1, 1]))).toBe('A temporada aqui se concentra em setembro.');
  });

  it('com fogo quase o ano todo, não inventa uma temporada', () => {
    expect(seasonText(season([60, 50, 55, 70, 80, 90, 100, 110, 120, 100, 80, 70]))).toBe('Aqui o fogo aparece o ano todo, com pico em setembro.');
  });

  it('com pouquíssimo fogo, diz isso em vez de uma temporada', () => {
    expect(seasonText(season([0, 0, 0, 0, 0, 0, 1, 2, 1, 0, 0, 0]))).toBe('O satélite quase não vê fogo aqui em nenhum mês.');
  });

  it('sem anos completos, não mostra zeros', () => {
    expect(seasonText(season(Array(12).fill(null)))).toBe('Ainda não há anos completos para dizer a temporada desta área.');
  });
});

describe('recentText: o agora ao lado do que costuma haver, sem alarme', () => {
  it('últimos 7 dias com a faixa do normal', () => {
    expect(recentText(win(), 'week')).toBe('Últimos 7 dias: 120 focos. Nesta época costuma haver de 50 a 90.');
  });

  it('mês até agora', () => {
    expect(recentText(win({ detections: 1240, typical_p25: 700, typical_p75: 1100 }), 'month')).toBe('Este mês até agora: 1.240 focos. Nas mesmas datas costuma haver de 700 a 1.100.');
  });

  it('quando a faixa é um número só, diz cerca de', () => {
    expect(recentText(win({ detections: 0, typical_median: 0, typical_p25: 0, typical_p75: 0 }), 'week')).toBe('Últimos 7 dias: nenhum foco. Nesta época costuma haver cerca de 0.');
  });

  it('um foco no singular', () => {
    expect(recentText(win({ detections: 1 }), 'week')).toBe('Últimos 7 dias: 1 foco. Nesta época costuma haver de 50 a 90.');
  });

  it('sem anos de referência, só o número de agora', () => {
    expect(recentText(win({ n_years: 0 }), 'week')).toBe('Últimos 7 dias: 120 focos.');
  });
});
