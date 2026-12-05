// Relevo para a inclinação do terreno. As imagens "terrarium" do AWS Terrain Tiles guardam a altitude em cada pixel
// (R·256 + G + B/256 − 32768 m). No Brasil a fonte é o SRTM da NASA (30 m); o NASADEM é o reprocessamento desse
// mesmo SRTM e fica como próxima troca de fonte. O cabeçalho x-amz-meta-x-imagery-sources de cada imagem diz a fonte.

export const TERRAIN_URL = 'https://elevation-tiles-prod.s3.amazonaws.com/terrarium/{z}/{x}/{y}.png';
/** Zoom das imagens de relevo usado para a inclinação: pixel de ~38 m no equador, perto da resolução do SRTM. */
export const TERRAIN_ZOOM = 12;
const EARTH = 40075016.686;

export const terrainTileUrl = (z: number, x: number, y: number): string =>
  TERRAIN_URL.replace('{z}', String(z)).replace('{x}', String(x)).replace('{y}', String(y));

/** Altitude (m) de um pixel terrarium. */
export const elevation = (r: number, g: number, b: number): number => r * 256 + g + b / 256 - 32768;

/** Tile e pixel (0–255) que contêm um ponto, em Web Mercator. */
export function tileOf(lat: number, lon: number, z: number): { x: number; y: number; px: number; py: number } {
  const n = 2 ** z;
  const fx = ((lon + 180) / 360) * n;
  const rad = (lat * Math.PI) / 180;
  const fy = ((1 - Math.log(Math.tan(rad) + 1 / Math.cos(rad)) / Math.PI) / 2) * n;
  const x = Math.floor(fx);
  const y = Math.floor(fy);
  return { x, y, px: Math.min(255, Math.floor((fx - x) * 256)), py: Math.min(255, Math.floor((fy - y) * 256)) };
}

/** Tamanho de um pixel no chão (m), na latitude dada. */
export const pixelMeters = (lat: number, z: number): number => (EARTH * Math.cos((lat * Math.PI) / 180)) / 2 ** z / 256;

/**
 * Inclinação (tangente, 0.3 = 30%) num pixel de uma grade de altitudes 256×256, pelo método de Horn (3×3).
 * Nas bordas usa os vizinhos que existem.
 */
export function slopeAt(heights: Float32Array, px: number, py: number, cell: number): number {
  const h = (x: number, y: number) => heights[Math.min(255, Math.max(0, y)) * 256 + Math.min(255, Math.max(0, x))]!;
  const dzdx = (h(px + 1, py - 1) + 2 * h(px + 1, py) + h(px + 1, py + 1) - (h(px - 1, py - 1) + 2 * h(px - 1, py) + h(px - 1, py + 1))) / (8 * cell);
  const dzdy = (h(px - 1, py + 1) + 2 * h(px, py + 1) + h(px + 1, py + 1) - (h(px - 1, py - 1) + 2 * h(px, py - 1) + h(px + 1, py - 1))) / (8 * cell);
  return Math.hypot(dzdx, dzdy);
}

/** Converte os pixels RGBA de uma imagem terrarium em altitudes. */
export function heightsFromRgba(rgba: Uint8ClampedArray): Float32Array {
  const out = new Float32Array(256 * 256);
  for (let i = 0; i < out.length; i++) out[i] = elevation(rgba[i * 4]!, rgba[i * 4 + 1]!, rgba[i * 4 + 2]!);
  return out;
}

/** Faixas de inclinação para quem combate: o fogo sobe mais rápido morro acima. */
export type SlopeClass = 'plano' | 'suave' | 'forte' | 'muito_forte';
export function slopeClass(tan: number): SlopeClass {
  const pct = tan * 100;
  return pct < 10 ? 'plano' : pct < 20 ? 'suave' : pct < 35 ? 'forte' : 'muito_forte';
}
export const SLOPE_COLOR: Record<SlopeClass, [number, number, number, number]> = {
  plano: [0, 0, 0, 0],
  suave: [245, 191, 42, 110],
  forte: [239, 108, 26, 150],
  muito_forte: [198, 40, 40, 175],
};
export const SLOPE_TEXT: Record<SlopeClass, string> = {
  plano: 'plano',
  suave: 'inclinação suave',
  forte: 'inclinação forte: o fogo sobe mais rápido morro acima',
  muito_forte: 'inclinação muito forte: o fogo sobe muito rápido morro acima',
};

const tileCache = new Map<string, Promise<Float32Array>>();

/** Baixa uma imagem de relevo e devolve as altitudes. Precisa de canvas (navegador). */
export function loadHeights(z: number, x: number, y: number): Promise<Float32Array> {
  const key = `${z}/${x}/${y}`;
  const hit = tileCache.get(key);
  if (hit) return hit;
  const job = fetch(terrainTileUrl(z, x, y))
    .then((r) => {
      if (!r.ok) throw new Error(`relevo ${r.status}`);
      return r.blob();
    })
    .then((blob) => createImageBitmap(blob))
    .then((bitmap) => {
      const canvas = document.createElement('canvas');
      canvas.width = 256;
      canvas.height = 256;
      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      if (!ctx) throw new Error('sem canvas');
      ctx.drawImage(bitmap, 0, 0);
      return heightsFromRgba(ctx.getImageData(0, 0, 256, 256).data);
    });
  job.catch(() => tileCache.delete(key));
  tileCache.set(key, job);
  if (tileCache.size > 200) tileCache.delete(tileCache.keys().next().value!);
  return job;
}

export interface PointTerrain {
  elevationM: number;
  slope: number;
}

/** Altitude e inclinação no ponto clicado. */
export async function terrainAt(lat: number, lon: number): Promise<PointTerrain> {
  const t = tileOf(lat, lon, TERRAIN_ZOOM);
  const heights = await loadHeights(TERRAIN_ZOOM, t.x, t.y);
  return { elevationM: heights[t.py * 256 + t.px]!, slope: slopeAt(heights, t.px, t.py, pixelMeters(lat, TERRAIN_ZOOM)) };
}

/** Pinta uma imagem 256×256 de inclinação (RGBA) a partir das altitudes de um tile. */
export function paintSlope(heights: Float32Array, lat: number, z: number): Uint8ClampedArray {
  const cell = pixelMeters(lat, z);
  const out = new Uint8ClampedArray(256 * 256 * 4);
  for (let py = 0; py < 256; py++) {
    for (let px = 0; px < 256; px++) {
      const color = SLOPE_COLOR[slopeClass(slopeAt(heights, px, py, cell))];
      out.set(color, (py * 256 + px) * 4);
    }
  }
  return out;
}

/** Latitude do centro de um tile (para o tamanho do pixel). */
export function tileCenterLat(y: number, z: number): number {
  const n = Math.PI - (2 * Math.PI * (y + 0.5)) / 2 ** z;
  return (180 / Math.PI) * Math.atan(0.5 * (Math.exp(n) - Math.exp(-n)));
}
