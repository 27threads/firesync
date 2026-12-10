// Nomes das cidades por cima da imagem de satélite, para quem olha o mapa saber onde está sem ligar a camada de
// estradas. Vêm da camada `place` dos mesmos tiles vetoriais do OpenFreeMap que as estradas usam (roads.ts). Funções
// puras: a tela só põe os nomes escolhidos aqui.
import type { TilePlace } from './roads';

export interface Place {
  name: string;
  cls: 'city' | 'town' | 'village';
  /** Importância no esquema OpenMapTiles: quanto menor, mais importante. */
  rank: number;
  /** 2: capital do país; 4: capital de estado; 0: nenhuma. */
  capital: number;
  lat: number;
  lon: number;
}

const PLACE_CLASSES: readonly Place['cls'][] = ['city', 'town', 'village'];

/** Zoom a partir do qual cada nome aparece: antes disso, o mapa vira uma lista de nomes. */
const CAPITAL_MIN_ZOOM = 6;
const CITY_MIN_ZOOM = 7;
const VILLAGE_MIN_ZOOM = 10;
export const PLACES_MIN_ZOOM = CAPITAL_MIN_ZOOM;

export function placeVisible(place: Place, zoom: number): boolean {
  if (place.capital > 0) return zoom >= CAPITAL_MIN_ZOOM;
  return zoom >= (place.cls === 'village' ? VILLAGE_MIN_ZOOM : CITY_MIN_ZOOM);
}

/** Um ponto do tile vetorial (0..extent) em latitude e longitude. */
export function tileLatLng(z: number, x: number, y: number, px: number, py: number, extent: number): [number, number] {
  const n = 2 ** z;
  const lon = ((x + px / extent) / n) * 360 - 180;
  const lat = (Math.atan(Math.sinh(Math.PI * (1 - (2 * (y + py / extent)) / n))) * 180) / Math.PI;
  return [lat, lon];
}

/** Os tiles que cobrem a vista, no zoom dado. */
export function tilesInView(bounds: { north: number; south: number; west: number; east: number }, z: number): { z: number; x: number; y: number }[] {
  const n = 2 ** z;
  const clamp = (v: number) => Math.min(n - 1, Math.max(0, Math.floor(v)));
  const tx = (lon: number) => clamp(((lon + 180) / 360) * n);
  const ty = (lat: number) => {
    const r = (Math.max(-85.05, Math.min(85.05, lat)) * Math.PI) / 180;
    return clamp(((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2) * n);
  };
  const tiles: { z: number; x: number; y: number }[] = [];
  for (let y = ty(bounds.north); y <= ty(bounds.south); y++) {
    for (let x = tx(bounds.west); x <= tx(bounds.east); x++) tiles.push({ z, x, y });
  }
  return tiles;
}

const priority = (a: Place, b: Place) =>
  (b.capital > 0 ? 1 : 0) - (a.capital > 0 ? 1 : 0) || (a.capital || 9) - (b.capital || 9) || a.rank - b.rank ||
  PLACE_CLASSES.indexOf(a.cls) - PLACE_CLASSES.indexOf(b.cls);

/** Largura e altura aproximadas do nome na tela (px), com uma folga para os nomes não encostarem. */
const box = (place: Place) => ({ w: place.name.length * 7 + 12, h: 20 });

/**
 * Os nomes a pôr na tela: só os do zoom, um por lugar (o mesmo lugar vem de mais de um tile) e, quando dois se
 * cobririam, fica o mais importante (capital, depois o de rank menor). `project` leva o lugar para o pixel da tela.
 */
export function pickPlaces(places: Place[], zoom: number, project: (lat: number, lon: number) => { x: number; y: number }): Place[] {
  const unique = new Map<string, Place>();
  for (const place of places) {
    const key = `${place.name}|${place.lat.toFixed(3)}|${place.lon.toFixed(3)}`;
    if (placeVisible(place, zoom) && !unique.has(key)) unique.set(key, place);
  }
  const taken: { x: number; y: number; w: number; h: number }[] = [];
  const picked: Place[] = [];
  for (const place of [...unique.values()].sort(priority)) {
    const { x, y } = project(place.lat, place.lon);
    const { w, h } = box(place);
    if (taken.some((t) => Math.abs(t.x - x) * 2 < t.w + w && Math.abs(t.y - y) * 2 < t.h + h)) continue;
    taken.push({ x, y, w, h });
    picked.push(place);
  }
  return picked;
}

/** Os lugares de um tile vetorial (roads.ts lê a camada `place`), em latitude e longitude; estado e país ficam fora. */
export function placesOfTile(raw: TilePlace[], z: number, x: number, y: number): Place[] {
  return raw
    .filter((item): item is TilePlace & { cls: Place['cls'] } => (PLACE_CLASSES as readonly string[]).includes(item.cls))
    .map(({ name, cls, rank, capital, x: px, y: py, extent }) => {
      const [lat, lon] = tileLatLng(z, x, y, px, py, extent);
      return { name, cls, rank, capital, lat, lon };
    });
}
