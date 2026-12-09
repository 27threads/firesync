// Previsão de 24 a 48 h, pôr do sol e próxima passagem do satélite para o card de um foco.
// O tempo vem do Open-Meteo (modelo GFS da NOAA, dados CC BY 4.0) numa chamada só, junto com o vento de agora.
import { compassWord, OPEN_METEO, type Weather } from './weather';

export interface HourReading {
  /** Hora da previsão (UTC, ISO com "Z"). */
  time: string;
  windKmh: number;
  windFromDeg: number;
  gustKmh: number;
  tempC: number;
  rh: number;
}

export interface PointOutlook {
  now: Weather;
  hours: HourReading[];
  /** Nascer e pôr do sol dos próximos dias (UTC, ISO com "Z"). */
  sunrises: string[];
  sunsets: string[];
}

const VARS = 'wind_speed_10m,wind_direction_10m,wind_gusts_10m,temperature_2m,relative_humidity_2m';

export function outlookUrl(lat: number, lon: number): string {
  return (
    `${OPEN_METEO}?latitude=${lat.toFixed(3)}&longitude=${lon.toFixed(3)}` +
    `&current=${VARS}&hourly=${VARS}&daily=sunrise,sunset&forecast_days=3` +
    '&wind_speed_unit=kmh&timezone=GMT&models=gfs_seamless'
  );
}

// Com timezone=GMT o Open-Meteo manda "2026-12-09T15:00", sem fuso: é UTC.
const utc = (t: string) => (/[zZ]|[+-]\d\d:?\d\d$/.test(t) ? t : `${t}Z`);

interface OpenMeteoOutlook {
  latitude: number;
  longitude: number;
  current?: Record<string, number> & { time: string };
  hourly?: Record<string, number[]> & { time: string[] };
  daily?: { sunrise: string[]; sunset: string[] };
}

/** Lê a resposta; sem o agora ou sem as horas, null. */
export function parseOutlook(body: unknown): PointOutlook | null {
  const b = body as OpenMeteoOutlook;
  if (!b?.current || !b.hourly?.time) return null;
  const c = b.current;
  const h = b.hourly;
  return {
    now: {
      lat: b.latitude,
      lon: b.longitude,
      windKmh: c.wind_speed_10m!,
      windFromDeg: c.wind_direction_10m!,
      gustKmh: c.wind_gusts_10m!,
      tempC: c.temperature_2m!,
      rh: c.relative_humidity_2m!,
      time: utc(c.time),
    },
    hours: h.time.map((t, i) => ({
      time: utc(t),
      windKmh: h.wind_speed_10m![i]!,
      windFromDeg: h.wind_direction_10m![i]!,
      gustKmh: h.wind_gusts_10m![i]!,
      tempC: h.temperature_2m![i]!,
      rh: h.relative_humidity_2m![i]!,
    })),
    sunrises: (b.daily?.sunrise ?? []).map(utc),
    sunsets: (b.daily?.sunset ?? []).map(utc),
  };
}

export async function fetchOutlook(lat: number, lon: number, signal?: AbortSignal): Promise<PointOutlook> {
  const response = await fetch(outlookUrl(lat, lon), { signal });
  if (!response.ok) throw new Error(`Open-Meteo ${response.status}`);
  const outlook = parseOutlook(await response.json());
  if (!outlook) throw new Error('Open-Meteo sem previsão');
  return outlook;
}

export interface ForecastWindow {
  /** Horas a partir de agora: 0–24 ou 24–48. */
  fromH: number;
  toH: number;
  maxWindKmh: number;
  /** De onde vem o vento na hora do vento mais forte. */
  windFromDeg: number;
  maxGustKmh: number;
  minRh: number;
  minRhTime: string;
  maxTempC: number;
}

const HOUR = 3_600_000;

/** O pior de cada janela de 24 h a partir de agora: vento mais forte, maior rajada, ar mais seco e mais quente. */
export function forecastWindows(hours: HourReading[], now: number): ForecastWindow[] {
  const out: ForecastWindow[] = [];
  for (const [fromH, toH] of [
    [0, 24],
    [24, 48],
  ] as const) {
    const inside = hours.filter((h) => {
      const t = Date.parse(h.time);
      return t >= now + fromH * HOUR && t < now + toH * HOUR;
    });
    if (inside.length === 0) continue;
    const windiest = inside.reduce((a, b) => (b.windKmh > a.windKmh ? b : a));
    const driest = inside.reduce((a, b) => (b.rh < a.rh ? b : a));
    out.push({
      fromH,
      toH,
      maxWindKmh: windiest.windKmh,
      windFromDeg: windiest.windFromDeg,
      maxGustKmh: Math.max(...inside.map((h) => h.gustKmh)),
      minRh: driest.rh,
      minRhTime: driest.time,
      maxTempC: Math.max(...inside.map((h) => h.tempC)),
    });
  }
  return out;
}

const num = (n: number) => Math.round(n).toLocaleString('pt-BR');
const CLOCK = new Intl.DateTimeFormat('pt-BR', { hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'America/Sao_Paulo' });
/** "18:40" no horário de Brasília. */
const brasiliaClock = (ms: number): string => CLOCK.format(new Date(ms));

/** "em 6 h 40 min", "em 25 min". */
function inLabel(target: number, now: number): string {
  const minutes = Math.max(0, Math.round((target - now) / 60_000));
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  if (h === 0) return `em ${m} min`;
  return m === 0 ? `em ${h} h` : `em ${h} h ${m} min`;
}

export function forecastLine(w: ForecastWindow): string {
  const when = w.fromH === 0 ? 'Próximas 24 h' : 'De 24 a 48 h';
  return (
    `${when}: vento até ${num(w.maxWindKmh)} km/h de ${compassWord(w.windFromDeg)} (rajadas de ${num(w.maxGustKmh)}), ` +
    `ar mais seco ${num(w.minRh)}% por volta das ${brasiliaClock(Date.parse(w.minRhTime))}, máxima ${num(w.maxTempC)} °C`
  );
}

/** De dia, o pôr do sol (limite usual da operação aérea); de noite, o nascer. */
export function nextSunLine(o: PointOutlook, now: number): string | null {
  const next = (list: string[]) => list.map((t) => Date.parse(t)).find((t) => t > now);
  const sunset = next(o.sunsets);
  const sunrise = next(o.sunrises);
  if (sunset !== undefined && (sunrise === undefined || sunset < sunrise))
    return `Pôr do sol às ${brasiliaClock(sunset)} (Brasília), ${inLabel(sunset, now)}: limite usual da operação aérea`;
  if (sunrise !== undefined) return `Noite: o sol nasce às ${brasiliaClock(sunrise)} (Brasília), ${inLabel(sunrise, now)}`;
  return null;
}

// Os três VIIRS (Suomi NPP, NOAA-20, NOAA-21) estão em órbita que cruza o equador por volta de 13:30 e 01:30 da hora
// solar local. Conforme a faixa vista e o satélite, a passagem num lugar cai até cerca de 1 h 30 antes ou depois.
const PASS_LST = [1.5, 13.5];
const PASS_SPREAD_H = 1.5;

/** A próxima janela de passagem do VIIRS sobre a longitude (ms UTC), ou a que está aberta agora. */
export function nextViirsWindow(lon: number, now: number): { from: number; to: number } {
  const day0 = Math.floor(now / (24 * HOUR)) * 24 * HOUR;
  const windows: { from: number; to: number }[] = [];
  for (let d = -1; d <= 2; d++) {
    for (const lst of PASS_LST) {
      const center = day0 + d * 24 * HOUR + (lst - lon / 15) * HOUR;
      windows.push({ from: center - PASS_SPREAD_H * HOUR, to: center + PASS_SPREAD_H * HOUR });
    }
  }
  return windows.sort((a, b) => a.from - b.from).find((w) => w.to > now)!;
}

export function nextPassLine(lon: number, now: number): string {
  const w = nextViirsWindow(lon, now);
  if (w.from <= now) return `Satélite VIIRS na janela de passagem agora, até ${brasiliaClock(w.to)} (Brasília), estimada pela órbita`;
  return `Próxima passagem do VIIRS: entre ${brasiliaClock(w.from)} e ${brasiliaClock(w.to)} (Brasília), estimada pela órbita`;
}
