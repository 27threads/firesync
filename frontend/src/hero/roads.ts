// Estradas desenhadas por cima da imagem, em amarelo, para quem combate achar o acesso. Vêm dos tiles vetoriais do
// OpenFreeMap (dados do OpenStreetMap, ODbL, esquema OpenMapTiles), sem chave. No raster do OSM em multiplicação com o
// satélite, as estradas brancas e de terra sumiam. O Overpass, que o card usa, cai com frequência: não serve para isso.
import { VectorTile } from '@mapbox/vector-tile';
import Pbf from 'pbf';

export const ROAD_COLOR = '#ffd400';
export const ROAD_OPACITY = 0.6;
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

export interface RoadName {
  name: string;
  extent: number;
  line: { x: number; y: number }[];
}

/** Cidade, vila ou povoado da camada `place`, na posição dentro do tile (places.ts leva para o mapa). */
export interface TilePlace {
  name: string;
  cls: string;
  rank: number;
  capital: number;
  x: number;
  y: number;
  extent: number;
}

export interface RoadTile {
  roads: RoadLine[];
  names: RoadName[];
  places: TilePlace[];
}

/** Nomes a partir deste zoom: antes disso viram poluição. */
export const ROAD_NAMES_MIN_ZOOM = 12;

export function readRoads(buffer: ArrayBuffer): RoadTile {
  const tile = new VectorTile(new Pbf(new Uint8Array(buffer)));
  const names: RoadName[] = [];
  const named = tile.layers.transportation_name;
  for (let i = 0; named && i < named.length; i++) {
    const f = named.feature(i);
    const name = String(f.properties.name ?? f.properties.ref ?? '').trim();
    if (f.type !== 2 || !name) continue;
    for (const line of f.loadGeometry()) if (line.length > 1) names.push({ name, extent: f.extent, line });
  }
  const places: TilePlace[] = [];
  const placed = tile.layers.place;
  for (let i = 0; placed && i < placed.length; i++) {
    const f = placed.feature(i);
    const name = String(f.properties['name:pt'] ?? f.properties.name ?? '').trim();
    const point = f.type === 1 ? f.loadGeometry()[0]?.[0] : undefined;
    if (!name || !point) continue;
    const { rank, capital } = f.properties;
    places.push({ name, cls: String(f.properties.class ?? ''), rank: Number(rank ?? 99), capital: Number(capital ?? 0), x: point.x, y: point.y, extent: f.extent });
  }
  const layer = tile.layers.transportation;
  if (!layer) return { roads: [], names, places };
  const out: RoadLine[] = [];
  for (let i = 0; i < layer.length; i++) {
    const f = layer.feature(i);
    const cls = String(f.properties.class ?? '');
    if (f.type !== 2 || roadWidth(cls) === null) continue;
    out.push({ cls, extent: f.extent, lines: f.loadGeometry() });
  }
  return { roads: out, names, places };
}

/** Ponto do meio de uma linha (pelo comprimento) e o ângulo ali, para o nome seguir a estrada sem ficar de ponta-cabeça. */
export function labelAnchor(points: [number, number][]): { x: number; y: number; angle: number } | null {
  const lens = points.slice(1).map((p, i) => Math.hypot(p[0] - points[i]![0], p[1] - points[i]![1]));
  const total = lens.reduce((a, b) => a + b, 0);
  if (total === 0) return null;
  let half = total / 2;
  for (let i = 0; i < lens.length; i++) {
    if (half <= lens[i]!) {
      const [ax, ay] = points[i]!;
      const [bx, by] = points[i + 1]!;
      const k = half / lens[i]!;
      let angle = Math.atan2(by - ay, bx - ax);
      if (angle > Math.PI / 2) angle -= Math.PI;
      if (angle < -Math.PI / 2) angle += Math.PI;
      return { x: ax + (bx - ax) * k, y: ay + (by - ay) * k, angle };
    }
    half -= lens[i]!;
  }
  return null;
}

/** Nomes em preto, opacos, com halo branco, num canvas próprio acima de tudo. Um nome por estrada em cada tile. */
export function paintRoadNames(ctx: CanvasRenderingContext2D, names: RoadName[], s: { scale: number; dx: number; dy: number }): void {
  ctx.font = '600 11px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.lineJoin = 'round';
  const seen = new Set<string>();
  for (const n of names) {
    if (seen.has(n.name)) continue;
    const pts = n.line.map((p) => toPixel(p, n.extent, s));
    const a = labelAnchor(pts);
    if (!a) continue;
    const w = ctx.measureText(n.name).width;
    // Fora da borda o nome seria cortado: fica para o tile vizinho, se couber lá.
    if (a.x - w / 2 < 2 || a.x + w / 2 > 254 || a.y < 8 || a.y > 248) continue;
    seen.add(n.name);
    ctx.save();
    ctx.translate(a.x, a.y);
    ctx.rotate(a.angle);
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 3;
    ctx.strokeText(n.name, 0, 0);
    ctx.fillStyle = '#000000';
    ctx.fillText(n.name, 0, 0);
    ctx.restore();
  }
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

const cache = new Map<string, Promise<RoadTile>>();
export function loadRoads(z: number, x: number, y: number): Promise<RoadTile> {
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
