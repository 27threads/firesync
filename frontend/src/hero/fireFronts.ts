// Frentes de fogo: pixels vizinhos da passagem mais recente viram um incêndio só, com contorno e potência somada.
// É a ideia do mapa de incêndios do Google (um contorno por fogo), feita com os pixels do VIIRS. O contorno é o
// envoltório convexo dos cantos dos pixels: uma área aproximada, não o limite do que queimou.

const M_PER_DEG = 111_320;
/** Meio lado do pixel nominal do VIIRS (375 m), em graus de latitude. */
export const HALF_PIXEL_DEG = 187.5 / M_PER_DEG;
/** Dois pixels com centros a menos disto (m) são do mesmo fogo: cobre o vizinho na diagonal (530 m) e uma folga. */
export const LINK_M = 600;

export interface FirePixel {
  lat: number;
  lon: number;
  /** Potência medida (MW). */
  frp: number;
  /** Pixel saturado: a potência real é maior que a medida. */
  saturated: boolean;
  /** Hora da detecção (ms desde 1970). */
  time: number;
  satellite: string;
}

export interface FireFront {
  /** Índices dos pixels na lista de entrada. */
  members: number[];
  frpSum: number;
  /** Algum pixel saturado: a soma real é maior. */
  saturated: boolean;
  latest: number;
  earliest: number;
  satellites: string[];
  /** Contorno aproximado [lat, lon], fechado pelo desenho. */
  hull: [number, number][];
  /** Maior distância entre dois cantos do contorno (km). */
  lengthKm: number;
  /** Pixel de referência: o mais recente e, entre esses, o mais forte. */
  lead: number;
}

const metres = (a: { lat: number; lon: number }, b: { lat: number; lon: number }) => {
  const k = Math.cos((((a.lat + b.lat) / 2) * Math.PI) / 180);
  return Math.hypot((a.lon - b.lon) * k * M_PER_DEG, (a.lat - b.lat) * M_PER_DEG);
};

/** Envoltório convexo (cadeia monótona). Recebe e devolve [x, y]. */
export function convexHull(points: [number, number][]): [number, number][] {
  const pts = [...new Map(points.map((p) => [`${p[0]},${p[1]}`, p])).values()].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  if (pts.length < 3) return pts;
  const cross = (o: [number, number], a: [number, number], b: [number, number]) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const half = (list: [number, number][]) => {
    const out: [number, number][] = [];
    for (const p of list) {
      while (out.length >= 2 && cross(out[out.length - 2]!, out[out.length - 1]!, p) <= 0) out.pop();
      out.push(p);
    }
    out.pop();
    return out;
  };
  return [...half(pts), ...half([...pts].reverse())];
}

/** Junta os pixels vizinhos em frentes, da mais potente para a menos. */
export function groupFronts(pixels: FirePixel[]): FireFront[] {
  const parent = pixels.map((_, i) => i);
  const find = (i: number): number => {
    while (parent[i] !== i) {
      parent[i] = parent[parent[i]!]!;
      i = parent[i]!;
    }
    return i;
  };
  // Grade com células do tamanho da ligação: cada pixel só olha as 9 células em volta.
  const cellDeg = LINK_M / M_PER_DEG;
  const grid = new Map<string, number[]>();
  pixels.forEach((p, i) => {
    const cx = Math.floor((p.lon * Math.cos((p.lat * Math.PI) / 180)) / cellDeg);
    const cy = Math.floor(p.lat / cellDeg);
    for (let dx = -1; dx <= 1; dx++)
      for (let dy = -1; dy <= 1; dy++)
        for (const j of grid.get(`${cx + dx},${cy + dy}`) ?? []) if (metres(p, pixels[j]!) < LINK_M) parent[find(i)] = find(j);
    const key = `${cx},${cy}`;
    grid.set(key, [...(grid.get(key) ?? []), i]);
  });
  const groups = new Map<number, number[]>();
  pixels.forEach((_, i) => {
    const root = find(i);
    groups.set(root, [...(groups.get(root) ?? []), i]);
  });
  const fronts = [...groups.values()].map((members): FireFront => {
    const ps = members.map((i) => pixels[i]!);
    const corners: [number, number][] = [];
    for (const p of ps) {
      const dLon = HALF_PIXEL_DEG / Math.cos((p.lat * Math.PI) / 180);
      for (const sy of [-1, 1]) for (const sx of [-1, 1]) corners.push([p.lat + sy * HALF_PIXEL_DEG, p.lon + sx * dLon]);
    }
    const hull = convexHull(corners);
    let lengthM = 0;
    for (let a = 0; a < hull.length; a++)
      for (let b = a + 1; b < hull.length; b++)
        lengthM = Math.max(lengthM, metres({ lat: hull[a]![0], lon: hull[a]![1] }, { lat: hull[b]![0], lon: hull[b]![1] }));
    const lead = members.reduce((best, i) => {
      const p = pixels[i]!;
      const q = pixels[best]!;
      return p.time > q.time || (p.time === q.time && p.frp > q.frp) ? i : best;
    }, members[0]!);
    return {
      members,
      frpSum: ps.reduce((s, p) => s + p.frp, 0),
      saturated: ps.some((p) => p.saturated),
      latest: Math.max(...ps.map((p) => p.time)),
      earliest: Math.min(...ps.map((p) => p.time)),
      satellites: [...new Set(ps.map((p) => p.satellite))].sort(),
      hull,
      lengthKm: lengthM / 1000,
      lead,
    };
  });
  return fronts.sort((a, b) => b.frpSum - a.frpSum);
}
