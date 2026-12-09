import type { PriorityCell, RecentHexagonFeature } from '../api/types';
import { triageFromFronts, triageFromHexagons, triageSummary } from './triage';

const hex = (h3: string, alertCell: string, p: Partial<RecentHexagonFeature['properties']>, lon = -50, lat = -5): RecentHexagonFeature => ({
  type: 'Feature',
  geometry: {
    type: 'Polygon',
    coordinates: [[[lon - 0.1, lat - 0.1], [lon + 0.1, lat - 0.1], [lon + 0.1, lat + 0.1], [lon - 0.1, lat + 0.1], [lon - 0.1, lat - 0.1]]],
  },
  properties: { h3, alert_cell: alertCell, detections: 0, n_low: 0, n_medium: 0, n_high: 0, ...p },
});

const priority = (h3: string, place: PriorityCell['place']): PriorityCell => ({
  h3,
  alert_level: 'normal',
  detections_7d: 9,
  typical_median: 3,
  share_followed_by_high: null,
  center: [-50, -5],
  place,
});

describe('fila de triagem', () => {
  it('junta os hexágonos da mesma célula numa ocorrência e ordena da mais forte para a mais fraca', () => {
    const items = triageFromHexagons(
      [
        hex('a1', 'A', { detections: 3, n_low: 3, frp_sum: 12, frp_low: 12, frp_medium: 0, frp_high: 0 }),
        hex('a2', 'A', { detections: 2, n_medium: 2, frp_sum: 30, frp_low: 0, frp_medium: 30, frp_high: 0 }),
        hex('b1', 'B', { detections: 1, n_high: 1, frp_sum: 400, frp_low: 0, frp_medium: 0, frp_high: 400 }),
      ],
      [],
    );
    expect(items.map((i) => i.id)).toEqual(['B', 'A']);
    expect(items[1]).toMatchObject({ mw: 42, pixels: 5, strong: 0 });
    expect(items[0]).toMatchObject({ mw: 400, pixels: 1, strong: 1 });
  });

  it('com o filtro de força, soma só os pixels e a potência das forças marcadas', () => {
    const items = triageFromHexagons(
      [hex('a1', 'A', { detections: 4, n_low: 3, n_high: 1, frp_sum: 110, frp_low: 10, frp_medium: 0, frp_high: 100 }), hex('b1', 'B', { detections: 2, n_low: 2, frp_sum: 8, frp_low: 8, frp_medium: 0, frp_high: 0 })],
      [],
      ['high'],
    );
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({ id: 'A', mw: 100, pixels: 1, strong: 1 });
  });

  it('traz o nome do lugar e as áreas protegidas quando a API conhece a célula', () => {
    const place = { municipality: 'Altamira', state: 'PA', conservation_units: ['Flona de Altamira'], indigenous_lands: [] };
    const [item] = triageFromHexagons([hex('a1', 'A', { detections: 1, n_low: 1, frp_sum: 5 })], [priority('A', place)]);
    expect(item!.place).toEqual(place);
  });

  it('nas ocorrências de perto, conta o GOES e não inventa nome de lugar', () => {
    const items = triageFromFronts([
      { id: 'f1', lat: -5, lon: -50, mw: 20, pixels: 2, strong: 0, lengthKm: 0.4, goesActive: false },
      { id: 'f2', lat: -5.1, lon: -50.2, mw: 300, pixels: 9, strong: 3, lengthKm: 2.1, goesActive: true },
    ]);
    expect(items.map((i) => i.id)).toEqual(['f2', 'f1']);
    expect(items[0]).toMatchObject({ goesActive: true, lengthKm: 2.1, place: null, center: [-50.2, -5.1] });
  });

  it('resume a fila: quantas ocorrências e quantas têm fogo forte', () => {
    expect(triageSummary([{ strong: 2 }, { strong: 0 }, { strong: 1 }])).toEqual({ total: 3, strong: 2 });
  });
});
