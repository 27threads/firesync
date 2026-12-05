// Estradas desenhadas por cima da imagem, em amarelo, para quem combate achar o acesso. Vêm dos tiles vetoriais do
// OpenFreeMap (dados do OpenStreetMap, ODbL, esquema OpenMapTiles), sem chave. No raster do OSM em multiplicação com o
// satélite, as estradas brancas e de terra sumiam. O Overpass, que o card usa, cai com frequência: não serve para isso.
import { VectorTile } from '@mapbox/vector-tile';
import Pbf from 'pbf';

export const ROAD_COLOR = '#ffd400';
export const ROAD_OPACITY = 0.4;
/** Antes disso a vista é larga demais para estrada servir de referência. */
export const ROADS_MIN_ZOOM = 8;
/** Os tiles vetoriais vão até o 14; mais perto, desenha o pedaço do tile 14 ampliado, com as linhas ainda nítidas. */
export const ROADS_MAX_DATA_ZOOM = 14;
export const OPENFREEMAP_TILEJSON = 'https://tiles.openfreemap.org/planet';

/** Espessura na tela (px) por classe do OpenMapTiles: rodovia mais grossa, estrada de terra fina. Null: não desenha. */
export function roadWidth(cls: string): number | null {
  if (cls === 'motorway' || cls === 'trunk') return 5;
  if (cls === 'primary' || cls === 'secondary') return 4;
  if (cls === 'tertiary') return 3;
  if (cls === 'minor' || cls === 'track') return 2;
  if (cls === 'service') return 1.5;
  return null;
}

/** Mais longe, linhas mais finas: senão, na cidade, as ruas viram uma mancha amarela. */
export const zoomFactor = (z: number): number => (z <= 11 ? 0.4 : z <= 13 ? 0.6 : 0.8);

/** Estrada de terra tracejada, como nos mapas de campo. */
export const roadDash = (cls: string): number[] => (cls === 'track' ? [6, 4] : []);

/** Tile de dados que cobre um tile da tela: o próprio até o zoom 14; acima, o ancestral no 14 e o pedaço dele. */
export function sourceTile(z: number, x: number, y: number): { z: number; x: number; y: number; scale: number; dx: number; dy: number } {
  if (z <= ROADS_MAX_DATA_ZOOM) return { z, x, y, scale: 1, dx: 0, dy: 0 };
  const d = z - ROADS_MAX_DATA_ZOOM;
  const scale = 2 ** d;
  const px = Math.floor(x / scale);
  const py = Math.floor(y / scale);
  return { z: ROADS_MAX_DATA_ZOOM, x: px, y: py, scale, dx: x - px * scale, dy: y - py * scale };
}

/** Ponto do tile de dados (0..extent) em pixel do tile da tela de 256 px. */
export function toPixel(p: { x: number; y: number }, extent: number, s: { scale: number; dx: number; dy: number }): [number, number] {
  return [(p.x / extent) * 256 * s.scale - s.dx * 256, (p.y / extent) * 256 * s.scale - s.dy * 256];
}

export interface RoadLine {
  cls: string;
  extent: number;
  lines: { x: number; y: number }[][];
}

export function readRoads(buffer: ArrayBuffer): RoadLine[] {
  const layer = new VectorTile(new Pbf(new Uint8Array(buffer))).layers.transportation;
  if (!layer) return [];
  const out: RoadLine[] = [];
  for (let i = 0; i < layer.length; i++) {
    const f = layer.feature(i);
    const cls = String(f.properties.class ?? '');
    if (f.type !== 2 || roadWidth(cls) === null) continue;
    out.push({ cls, extent: f.extent, lines: f.loadGeometry() });
  }
  return out;
}

let template: Promise<string> | null = null;
/** O endereço dos tiles muda a cada versão do OpenFreeMap: vem do TileJSON. */
function tileTemplate(): Promise<string> {
  template ??= fetch(OPENFREEMAP_TILEJSON)
    .then((r) => {
      if (!r.ok) throw new Error(`OpenFreeMap ${r.status}`);
      return r.json() as Promise<{ tiles: string[] }>;
    })
    .then((j) => j.tiles[0]!);
  template.catch(() => (template = null));
  return template;
}

const cache = new Map<string, Promise<RoadLine[]>>();
export function loadRoads(z: number, x: number, y: number): Promise<RoadLine[]> {
  const key = `${z}/${x}/${y}`;
  const hit = cache.get(key);
  if (hit) return hit;
  const job = tileTemplate()
    .then((t) => fetch(t.replace('{z}', String(z)).replace('{x}', String(x)).replace('{y}', String(y))))
    .then((r) => {
      if (!r.ok) throw new Error(`tile ${r.status}`);
      return r.arrayBuffer();
    })
    .then(readRoads);
  job.catch(() => cache.delete(key));
  cache.set(key, job);
  if (cache.size > 150) cache.delete(cache.keys().next().value!);
  return job;
}

/** Desenha as estradas de um tile no canvas de 256 px, das menores para as maiores (a rodovia fica por cima). */
export function paintRoads(ctx: CanvasRenderingContext2D, roads: RoadLine[], s: { scale: number; dx: number; dy: number }, zoom: number): void {
  ctx.strokeStyle = ROAD_COLOR;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  const sorted = [...roads].sort((a, b) => (roadWidth(a.cls) ?? 0) - (roadWidth(b.cls) ?? 0));
  for (const road of sorted) {
    ctx.lineWidth = Math.max(1, roadWidth(road.cls)! * zoomFactor(zoom));
    ctx.setLineDash(roadDash(road.cls));
    ctx.beginPath();
    for (const line of road.lines) {
      line.forEach((p, i) => {
        const [px, py] = toPixel(p, road.extent, s);
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      });
    }
    ctx.stroke();
  }
}
