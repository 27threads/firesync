// Vento e tempo de agora pelo Open-Meteo (modelo GFS da NOAA, dados CC BY 4.0). Sem chave; o navegador chama direto.

export const OPEN_METEO = 'https://api.open-meteo.com/v1/forecast';

export interface Weather {
  lat: number;
  lon: number;
  /** Vento a 10 m (km/h). */
  windKmh: number;
  /** De onde o vento vem, em graus (0 = norte, 90 = leste). */
  windFromDeg: number;
  gustKmh: number;
  tempC: number;
  rh: number;
  /** Hora da leitura (UTC, ISO). */
  time: string;
}

interface OpenMeteoCurrent {
  latitude: number;
  longitude: number;
  current?: {
    time: string;
    wind_speed_10m: number;
    wind_direction_10m: number;
    wind_gusts_10m: number;
    temperature_2m: number;
    relative_humidity_2m: number;
  };
}

export function weatherUrl(points: [number, number][]): string {
  const lat = points.map(([la]) => la.toFixed(3)).join(',');
  const lon = points.map(([, lo]) => lo.toFixed(3)).join(',');
  return (
    `${OPEN_METEO}?latitude=${lat}&longitude=${lon}` +
    '&current=wind_speed_10m,wind_direction_10m,wind_gusts_10m,temperature_2m,relative_humidity_2m' +
    '&wind_speed_unit=kmh&timezone=GMT&models=gfs_seamless'
  );
}

/** Lê a resposta do Open-Meteo, que é um objeto para um ponto e uma lista para vários. */
export function parseWeather(body: unknown): Weather[] {
  const list = (Array.isArray(body) ? body : [body]) as OpenMeteoCurrent[];
  return list
    .filter((x) => x?.current)
    .map((x) => ({
      lat: x.latitude,
      lon: x.longitude,
      windKmh: x.current!.wind_speed_10m,
      windFromDeg: x.current!.wind_direction_10m,
      gustKmh: x.current!.wind_gusts_10m,
      tempC: x.current!.temperature_2m,
      rh: x.current!.relative_humidity_2m,
      time: x.current!.time,
    }));
}

export async function fetchWeather(points: [number, number][], signal?: AbortSignal): Promise<Weather[]> {
  if (points.length === 0) return [];
  const response = await fetch(weatherUrl(points), { signal });
  if (!response.ok) throw new Error(`Open-Meteo ${response.status}`);
  return parseWeather(await response.json());
}

const COMPASS = ['N', 'NE', 'L', 'SE', 'S', 'SO', 'O', 'NO'];
const COMPASS_WORDS: Record<string, string> = {
  N: 'norte',
  NE: 'nordeste',
  L: 'leste',
  SE: 'sudeste',
  S: 'sul',
  SO: 'sudoeste',
  O: 'oeste',
  NO: 'noroeste',
};

/** Rumo em 8 pontos, com L e O como no Brasil. */
export function compass(deg: number): string {
  return COMPASS[Math.round((((deg % 360) + 360) % 360) / 45) % 8]!;
}

export const compassWord = (deg: number): string => COMPASS_WORDS[compass(deg)]!;

/** Para onde o vento empurra o fogo: o oposto de onde ele vem. */
export const downwindDeg = (fromDeg: number): number => (fromDeg + 180) % 360;

/**
 * Pontos de uma grade sobre a vista do mapa, para as setas de vento: `cols` × `rows`, no centro de cada célula.
 * Arredonda a 0,25° para reaproveitar respostas quando o mapa anda pouco.
 */
export function windGrid(bbox: [number, number, number, number], cols = 6, rows = 4): [number, number][] {
  const [west, south, east, north] = bbox;
  const out: [number, number][] = [];
  const seen = new Set<string>();
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const lat = Math.round((south + ((r + 0.5) * (north - south)) / rows) * 4) / 4;
      const lon = Math.round((west + ((c + 0.5) * (east - west)) / cols) * 4) / 4;
      const key = `${lat},${lon}`;
      if (seen.has(key)) continue;
      seen.add(key);
      out.push([lat, lon]);
    }
  }
  return out;
}

export interface WindVector {
  /** Velocidade (km/h). */
  speed: number;
  /** Para onde o vento vai, em graus (0 = norte). */
  toDeg: number;
}

/**
 * Vento num ponto qualquer, interpolado das leituras vizinhas pelo inverso do quadrado da distância.
 * Interpola as componentes leste e norte, não o ângulo: assim 350° e 10° dão norte, e não sul.
 */
export function interpolateWind(samples: Weather[], lat: number, lon: number): WindVector | null {
  if (samples.length === 0) return null;
  let u = 0;
  let v = 0;
  let total = 0;
  for (const s of samples) {
    const to = (downwindDeg(s.windFromDeg) * Math.PI) / 180;
    const d2 = (s.lat - lat) ** 2 + ((s.lon - lon) * Math.cos((lat * Math.PI) / 180)) ** 2;
    if (d2 < 1e-10) return { speed: s.windKmh, toDeg: downwindDeg(s.windFromDeg) };
    const w = 1 / d2;
    u += w * s.windKmh * Math.sin(to);
    v += w * s.windKmh * Math.cos(to);
    total += w;
  }
  u /= total;
  v /= total;
  return { speed: Math.hypot(u, v), toDeg: ((Math.atan2(u, v) * 180) / Math.PI + 360) % 360 };
}

/** Comprimento da seta na tela (px): cresce com o vento e para de crescer em 40 km/h. */
export const arrowLength = (speedKmh: number): number => 10 + (Math.min(speedKmh, 40) / 40) * 26;

/**
 * Seta de vento em pixels de tela (y para baixo), centrada em (x, y): a haste e as duas pontas da cabeça.
 * Devolve duas linhas: [cauda, ponta] e [aba esquerda, ponta, aba direita].
 */
export function arrowShape(x: number, y: number, wind: WindVector): [number, number][][] {
  const len = arrowLength(wind.speed);
  const a = (wind.toDeg * Math.PI) / 180;
  const dx = Math.sin(a);
  const dy = -Math.cos(a);
  const tail: [number, number] = [x - (dx * len) / 2, y - (dy * len) / 2];
  const tip: [number, number] = [x + (dx * len) / 2, y + (dy * len) / 2];
  const head = Math.min(7, len * 0.4);
  const wing = (side: number): [number, number] => {
    const b = a + side * (Math.PI * 0.82);
    return [tip[0] + Math.sin(b) * head, tip[1] - Math.cos(b) * head];
  };
  return [[tail, tip], [wing(1), tip, wing(-1)]];
}
