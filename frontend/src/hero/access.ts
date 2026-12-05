// Estrada e água mais próximas de um foco, pelo OpenStreetMap (Overpass API, dados ODbL).
// Os servidores públicos do Overpass às vezes ficam fora: o card diz isso e aponta a camada do mapa.

export const OVERPASS_SERVERS = ['https://overpass-api.de/api/interpreter', 'https://overpass.private.coffee/api/interpreter'];
/** Raio da busca (m). Mais longe que isso, o card diz "nada a menos de 5 km". */
export const SEARCH_RADIUS_M = 5000;

const ROAD = 'motorway|trunk|primary|secondary|tertiary|unclassified|residential|track|service';

export function overpassQuery(lat: number, lon: number, radius = SEARCH_RADIUS_M): string {
  const at = `(around:${radius},${lat.toFixed(5)},${lon.toFixed(5)})`;
  return (
    '[out:json][timeout:20];(' +
    `way${at}[highway~"^(${ROAD})$"];` +
    `way${at}[waterway~"^(river|stream|canal)$"];` +
    `way${at}[natural=water];` +
    `node${at}[emergency~"^(fire_hydrant|suction_point|water_tank|fire_water_pond)$"];` +
    ');out tags geom;'
  );
}

interface OsmElement {
  type: 'node' | 'way';
  lat?: number;
  lon?: number;
  geometry?: { lat: number; lon: number }[];
  tags?: Record<string, string>;
}

export interface Nearest {
  /** Distância em metros. */
  distanceM: number;
  /** Rumo do foco até o alvo, em graus. */
  bearingDeg: number;
  /** Nome ou tipo, para o card. */
  label: string;
}

export interface Access {
  road: Nearest | null;
  water: Nearest | null;
}

const R = 6371008.8;
const rad = (d: number) => (d * Math.PI) / 180;

export function distanceM(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const a = Math.sin(rad(lat2 - lat1) / 2) ** 2 + Math.cos(rad(lat1)) * Math.cos(rad(lat2)) * Math.sin(rad(lon2 - lon1) / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(a)));
}

export function bearingDeg(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const y = Math.sin(rad(lon2 - lon1)) * Math.cos(rad(lat2));
  const x = Math.cos(rad(lat1)) * Math.sin(rad(lat2)) - Math.sin(rad(lat1)) * Math.cos(rad(lat2)) * Math.cos(rad(lon2 - lon1));
  return ((Math.atan2(y, x) * 180) / Math.PI + 360) % 360;
}

/** Ponto mais próximo de um segmento, numa projeção local plana (bom para alguns km). */
function closestOnSegment(lat: number, lon: number, a: { lat: number; lon: number }, b: { lat: number; lon: number }) {
  const k = Math.cos(rad(lat));
  const ax = (a.lon - lon) * k;
  const ay = a.lat - lat;
  const bx = (b.lon - lon) * k;
  const by = b.lat - lat;
  const dx = bx - ax;
  const dy = by - ay;
  const len = dx * dx + dy * dy;
  const t = len > 0 ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / len)) : 0;
  return { lat: a.lat + t * (b.lat - a.lat), lon: a.lon + t * (b.lon - a.lon) };
}

const ROAD_KIND: Record<string, string> = {
  motorway: 'rodovia',
  trunk: 'rodovia',
  primary: 'estrada principal',
  secondary: 'estrada',
  tertiary: 'estrada',
  unclassified: 'estrada vicinal',
  residential: 'rua',
  track: 'estrada de terra',
  service: 'acesso',
};
const WATER_KIND: Record<string, string> = {
  river: 'rio',
  stream: 'córrego',
  canal: 'canal',
  water: 'lago ou represa',
  fire_hydrant: 'hidrante',
  suction_point: 'ponto de captação',
  water_tank: 'reservatório',
  fire_water_pond: 'açude de combate',
};

function labelOf(tags: Record<string, string> = {}, water: boolean): string {
  const kind = water ? WATER_KIND[tags.emergency ?? tags.waterway ?? tags.natural ?? ''] ?? 'água' : ROAD_KIND[tags.highway ?? ''] ?? 'estrada';
  const name = tags.ref && !water ? tags.ref : tags.name;
  if (!name) return kind;
  return name.toLowerCase().startsWith(kind.split(' ')[0]!) ? name : `${kind} ${name}`;
}

/** A estrada e a água mais próximas do ponto, entre os elementos que o Overpass devolveu. */
export function nearestAccess(lat: number, lon: number, elements: OsmElement[]): Access {
  let road: Nearest | null = null;
  let water: Nearest | null = null;
  for (const el of elements) {
    const isWater = Boolean(el.tags?.waterway || el.tags?.natural === 'water' || el.tags?.emergency);
    const isRoad = Boolean(el.tags?.highway);
    if (!isWater && !isRoad) continue;
    let best: { lat: number; lon: number } | null = null;
    let bestD = Infinity;
    const consider = (p: { lat: number; lon: number }) => {
      const d = distanceM(lat, lon, p.lat, p.lon);
      if (d < bestD) {
        bestD = d;
        best = p;
      }
    };
    if (el.type === 'node' && el.lat != null && el.lon != null) consider({ lat: el.lat, lon: el.lon });
    const g = el.geometry ?? [];
    for (let i = 0; i + 1 < g.length; i++) consider(closestOnSegment(lat, lon, g[i]!, g[i + 1]!));
    if (g.length === 1) consider(g[0]!);
    if (!best) continue;
    const hit: Nearest = { distanceM: bestD, bearingDeg: bearingDeg(lat, lon, (best as { lat: number }).lat, (best as { lon: number }).lon), label: labelOf(el.tags, isWater) };
    if (isWater && (!water || hit.distanceM < water.distanceM)) water = hit;
    if (isRoad && !isWater && (!road || hit.distanceM < road.distanceM)) road = hit;
  }
  return { road, water };
}

/** Pergunta ao Overpass, tentando o segundo servidor se o primeiro falhar. */
export async function fetchAccess(lat: number, lon: number, signal?: AbortSignal): Promise<Access> {
  const body = `data=${encodeURIComponent(overpassQuery(lat, lon))}`;
  let last: unknown = null;
  for (const server of OVERPASS_SERVERS) {
    try {
      const response = await fetch(server, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body,
        // Um servidor lento não segura o card: depois de 15 s tenta o próximo.
        signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(15_000)]) : AbortSignal.timeout(15_000),
      });
      if (!response.ok) throw new Error(`Overpass ${response.status}`);
      const json = (await response.json()) as { elements?: OsmElement[] };
      return nearestAccess(lat, lon, json.elements ?? []);
    } catch (e) {
      if (signal?.aborted) throw e;
      last = e;
    }
  }
  throw last instanceof Error ? last : new Error('Overpass indisponível');
}
