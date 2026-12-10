import { describe, expect, it } from 'vitest';
import { pickPlaces, placesOfTile, placeVisible, tileLatLng, tilesInView, type Place } from './places';

const place = (name: string, cls: Place['cls'], rank: number, lat: number, lon: number, capital = 0): Place => ({ name, cls, rank, capital, lat, lon });

describe('nomes das cidades por cima da imagem de satélite', () => {
  it('leva o ponto do tile vetorial para latitude e longitude', () => {
    const [lat, lon] = tileLatLng(0, 0, 0, 2048, 2048, 4096);
    expect(lat).toBeCloseTo(0, 6);
    expect(lon).toBeCloseTo(0, 6);
    const [north, west] = tileLatLng(1, 0, 0, 0, 0, 4096);
    expect(north).toBeCloseTo(85.0511, 3);
    expect(west).toBeCloseTo(-180, 6);
  });

  it('capital aparece primeiro; cidade e vila só mais perto', () => {
    const capital = place('Goiânia', 'city', 3, -16.68, -49.25, 4);
    const city = place('Anápolis', 'city', 7, -16.33, -48.95);
    const village = place('Alvorada', 'village', 5, -12.48, -49.12);
    expect(placeVisible(capital, 5.9)).toBe(false);
    expect(placeVisible(capital, 6)).toBe(true);
    expect(placeVisible(city, 6.5)).toBe(false);
    expect(placeVisible(city, 7)).toBe(true);
    expect(placeVisible(village, 9.5)).toBe(false);
    expect(placeVisible(village, 10)).toBe(true);
  });

  it('o mesmo lugar vindo de dois tiles aparece uma vez só', () => {
    const a = place('Formosa', 'city', 7, -15.537, -47.334);
    const picked = pickPlaces([a, { ...a }], 9, (lat, lon) => ({ x: lon * 100, y: -lat * 100 }));
    expect(picked.map((p) => p.name)).toEqual(['Formosa']);
  });

  it('dois nomes que se cobririam: fica o mais importante (capital, depois o de rank menor)', () => {
    const project = (lat: number, lon: number) => ({ x: lon * 1000, y: -lat * 1000 });
    const capital = place('Brasília', 'city', 3, -15.794, -47.882, 2);
    const near = place('Guará', 'city', 15, -15.8, -47.88);
    const far = place('Formosa', 'city', 7, -15.537, -47.334);
    const picked = pickPlaces([near, far, capital], 10, project);
    expect(picked.map((p) => p.name)).toEqual(['Brasília', 'Formosa']);
  });

  it('fora do zoom não entra, mesmo sem ninguém por perto', () => {
    const village = place('Alvorada', 'village', 5, -12.48, -49.12);
    expect(pickPlaces([village], 8, (lat, lon) => ({ x: lon, y: lat }))).toEqual([]);
  });

  it('lista os tiles que cobrem a vista, no zoom dado', () => {
    expect(tilesInView({ north: 80, south: -80, west: -170, east: 170 }, 1)).toEqual([
      { z: 1, x: 0, y: 0 },
      { z: 1, x: 1, y: 0 },
      { z: 1, x: 0, y: 1 },
      { z: 1, x: 1, y: 1 },
    ]);
    expect(tilesInView({ north: -15.7, south: -15.9, west: -48, east: -47.9 }, 7)).toEqual([{ z: 7, x: 46, y: 69 }]);
  });
});

describe('lugares lidos do tile vetorial', () => {
  it('só cidade, vila e povoado; a posição vai para o mapa', () => {
    const raw = [
      { name: 'Brasília', cls: 'city', rank: 3, capital: 2, x: 2048, y: 2048, extent: 4096 },
      { name: 'Goiás', cls: 'state', rank: 1, capital: 0, x: 0, y: 0, extent: 4096 },
    ];
    const [brasilia, ...rest] = placesOfTile(raw, 0, 0, 0);
    expect(rest).toEqual([]);
    expect(brasilia).toMatchObject({ name: 'Brasília', cls: 'city', rank: 3, capital: 2 });
    expect(brasilia!.lat).toBeCloseTo(0, 6);
    expect(brasilia!.lon).toBeCloseTo(0, 6);
  });
});
