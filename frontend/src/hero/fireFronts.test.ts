import { describe, expect, it } from 'vitest';
import { convexHull, groupFronts, type FirePixel } from './fireFronts';

const px = (lat: number, lon: number, frp = 10, extra: Partial<FirePixel> = {}): FirePixel => ({
  lat,
  lon,
  frp,
  saturated: false,
  time: Date.parse('2026-12-05T04:30:00Z'),
  satellite: 'N20',
  ...extra,
});
const STEP = 375 / 111_320; // um pixel, em graus de latitude

describe('frentes de fogo', () => {
  it('junta pixels vizinhos, inclusive na diagonal, e separa os distantes', () => {
    const fronts = groupFronts([px(-3, -60), px(-3 + STEP, -60), px(-3 + 2 * STEP, -60 + STEP), px(-3.1, -60.1, 5)]);
    expect(fronts.map((f) => f.members.length)).toEqual([3, 1]);
    expect(fronts[0]!.frpSum).toBe(30);
  });

  it('ordena da frente mais potente para a menos, e soma a potência', () => {
    const fronts = groupFronts([px(-3, -60, 4), px(-4, -61, 50), px(-4 + STEP, -61, 70)]);
    expect(fronts.map((f) => f.frpSum)).toEqual([120, 4]);
  });

  it('marca a frente com pixel saturado, guarda a passagem mais recente e os satélites', () => {
    const [front] = groupFronts([
      px(-3, -60, 10, { time: Date.parse('2026-12-05T04:30:00Z'), satellite: 'N20' }),
      px(-3 + STEP, -60, 8, { time: Date.parse('2026-12-05T05:20:00Z'), satellite: 'N21', saturated: true }),
    ]);
    expect(front!.saturated).toBe(true);
    expect(new Date(front!.latest).toISOString()).toBe('2026-12-05T05:20:00.000Z');
    expect(front!.satellites).toEqual(['N20', 'N21']);
    expect(front!.lead).toBe(1);
  });

  it('mede a extensão pelo contorno: uma linha de 10 pixels tem cerca de 3,75 km', () => {
    const [front] = groupFronts(Array.from({ length: 10 }, (_, i) => px(-3 + i * STEP, -60)));
    expect(front!.lengthKm).toBeGreaterThan(3.7);
    expect(front!.lengthKm).toBeLessThan(3.85);
  });

  it('contorno convexo descarta pontos de dentro', () => {
    const hull = convexHull([
      [0, 0],
      [2, 0],
      [2, 2],
      [0, 2],
      [1, 1],
    ]);
    expect(hull).toHaveLength(4);
    expect(hull).not.toContainEqual([1, 1]);
  });
});
