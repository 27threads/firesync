import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { areaPlaces, outlineOf } from './areaPlaces';
import { placeLabel, searchPlaces } from './placeSearch';

const BIOMES = [
  { region_id: 1, name: 'Amazônia', source: 'IBGE', bbox: [-74, -16.3, -43.9, 5.3] as [number, number, number, number] },
  { region_id: 3, name: 'Cerrado', source: 'IBGE', bbox: [-60.1, -24.7, -41.5, -2.3] as [number, number, number, number] },
];

function outlineBoxes(file: string, key: string): Record<string, [number, number, number, number]> {
  const fc = JSON.parse(readFileSync(join(__dirname, '..', '..', 'public', file), 'utf-8')) as {
    features: { properties: Record<string, string>; geometry: { coordinates: unknown } }[];
  };
  const out: Record<string, [number, number, number, number]> = {};
  for (const f of fc.features) {
    const xs: number[] = [];
    const ys: number[] = [];
    const walk = (c: unknown): void => {
      if (Array.isArray(c) && typeof c[0] === 'number') {
        xs.push(c[0] as number);
        ys.push(c[1] as number);
      } else if (Array.isArray(c)) c.forEach(walk);
    };
    walk(f.geometry.coordinates);
    out[f.properties[key]!] = [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
  }
  return out;
}

describe('busca unificada: regiões, estados e biomas', () => {
  const areas = areaPlaces(BIOMES);

  it('tem as 5 regiões, os 27 estados e os biomas que a API conhece', () => {
    expect(areas.filter((p) => p.kind === 'region')).toHaveLength(5);
    expect(areas.filter((p) => p.kind === 'state')).toHaveLength(27);
    expect(areas.filter((p) => p.kind === 'biome').map((p) => p.name)).toEqual(['Amazônia', 'Cerrado']);
  });

  it('a caixa de cada estado e de cada região é a do contorno que vai para a API', () => {
    const states = outlineBoxes('brazil-states.geojson', 'state');
    const regions = outlineBoxes('brazil-regions.geojson', 'region');
    for (const place of areas.filter((p) => p.kind === 'state' || p.kind === 'region')) {
      const key = place.area?.type === 'outline' ? place.area.key : '';
      const [w, s, e, n] = (place.kind === 'state' ? states : regions)[key]!;
      expect(place.bounds[0][0]).toBeCloseTo(s, 1);
      expect(place.bounds[0][1]).toBeCloseTo(w, 1);
      expect(place.bounds[1][0]).toBeCloseTo(n, 1);
      expect(place.bounds[1][1]).toBeCloseTo(e, 1);
    }
  });

  it('acha o estado pela sigla ou pelo nome, antes do município de mesmo nome', () => {
    const index = [...areas, ...[{ name: 'São Paulo', kind: 'municipality' as const, state: 'SP', bounds: [[-24, -47], [-23, -46]] as [[number, number], [number, number]], key: 'sao paulo' }]];
    expect(placeLabel(searchPlaces(index, 'pa')[0]!)).toBe('Estado · Pará (PA)');
    expect(searchPlaces(index, 'sp').map(placeLabel)[0]).toBe('Estado · São Paulo (SP)');
    expect(searchPlaces(index, 'são paulo').map(placeLabel)).toEqual(['Estado · São Paulo (SP)', 'São Paulo, SP']);
  });

  it('acha a região e o bioma pelo nome, sem hífen nem acento', () => {
    expect(searchPlaces(areas, 'centro oeste').map(placeLabel)).toEqual(['Região · Centro-Oeste']);
    expect(searchPlaces(areas, 'amazonia').map(placeLabel)).toEqual(['Bioma · Amazônia']);
  });

  it('o estado e a região levam o contorno; o bioma, o id da API', () => {
    const [mt] = searchPlaces(areas, 'mato grosso do sul');
    expect(mt?.area).toEqual({ type: 'outline', file: 'states', key: 'MS' });
    expect(searchPlaces(areas, 'sudeste')[0]?.area).toEqual({ type: 'outline', file: 'regions', key: 'Sudeste' });
    expect(searchPlaces(areas, 'cerrado')[0]?.area).toEqual({ type: 'region', region_id: 3 });
  });

  it('pega no arquivo o contorno do estado pela sigla e o da região pelo nome', () => {
    const square = { type: 'Polygon' as const, coordinates: [[[0, 0], [1, 0], [1, 1], [0, 0]]] };
    const states = { features: [{ properties: { state: 'PA' }, geometry: square }] };
    const regions = { features: [{ properties: { region: 'Norte' }, geometry: square }] };
    expect(outlineOf(states, { type: 'outline', file: 'states', key: 'PA' })).toBe(square);
    expect(outlineOf(regions, { type: 'outline', file: 'regions', key: 'Norte' })).toBe(square);
    expect(outlineOf(states, { type: 'outline', file: 'states', key: 'AM' })).toBeNull();
  });
});
