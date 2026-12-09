import { buildFireCard } from './fireCard';
import { forecastLine, forecastWindows, nextPassLine, nextSunLine, nextViirsWindow, outlookUrl, parseOutlook } from './forecast';
import type { RecentPointProperties } from '../api/types';

// Resposta do Open-Meteo com horário em GMT (sem o "Z"), como vem com timezone=GMT.
function openMeteo(hours: { t: string; wind: number; from: number; gust: number; temp: number; rh: number }[]) {
  return {
    latitude: -10.5,
    longitude: -48.25,
    current: { time: '2026-12-09T15:00', wind_speed_10m: 12, wind_direction_10m: 90, wind_gusts_10m: 20, temperature_2m: 33, relative_humidity_2m: 30 },
    hourly: {
      time: hours.map((h) => h.t),
      wind_speed_10m: hours.map((h) => h.wind),
      wind_direction_10m: hours.map((h) => h.from),
      wind_gusts_10m: hours.map((h) => h.gust),
      temperature_2m: hours.map((h) => h.temp),
      relative_humidity_2m: hours.map((h) => h.rh),
    },
    daily: {
      time: ['2026-12-09', '2026-12-10', '2026-12-11'],
      sunrise: ['2026-12-09T08:40', '2026-12-10T08:40', '2026-12-11T08:41'],
      sunset: ['2026-12-09T21:40', '2026-12-10T21:41', '2026-12-11T21:41'],
    },
  };
}

// 72 horas a partir de 09/12 00:00 UTC: o vento mais forte e o ar mais seco às 18 UTC (15 h em Brasília) de cada dia.
const hours = Array.from({ length: 72 }, (_, i) => {
  const d = new Date(Date.UTC(2026, 11, 9, i));
  const peak = d.getUTCHours() === 18;
  const day = Math.floor(i / 24);
  return {
    t: d.toISOString().slice(0, 16),
    wind: peak ? 20 + day * 5 : 8,
    from: peak ? 45 : 180,
    gust: peak ? 35 + day * 5 : 12,
    temp: peak ? 36 - day : 24,
    rh: peak ? 22 + day * 6 : 70,
  };
});
const outlook = parseOutlook(openMeteo(hours))!;
const now = Date.parse('2026-12-09T15:00:00Z'); // 12:00 em Brasília

describe('previsão de 24 a 48 h (Open-Meteo)', () => {
  it('pede o agora, a previsão hora a hora e o nascer e o pôr do sol numa chamada só', () => {
    const url = outlookUrl(-10.5, -48.25);
    expect(url).toContain('latitude=-10.500&longitude=-48.250');
    expect(url).toContain('current=wind_speed_10m');
    expect(url).toContain('hourly=wind_speed_10m,wind_direction_10m,wind_gusts_10m,temperature_2m,relative_humidity_2m');
    expect(url).toContain('daily=sunrise,sunset');
    expect(url).toContain('forecast_days=3');
  });

  it('lê as horas em UTC, mesmo sem o "Z" na resposta', () => {
    expect(outlook.now.windKmh).toBe(12);
    expect(outlook.hours).toHaveLength(72);
    expect(outlook.hours[0]!.time).toBe('2026-12-09T00:00Z');
    expect(outlook.sunsets[0]).toBe('2026-12-09T21:40Z');
    expect(parseOutlook({})).toBeNull();
  });

  it('resume as próximas 24 h e de 24 a 48 h: vento mais forte, rajada, ar mais seco e a hora dele, temperatura máxima', () => {
    const [first, second] = forecastWindows(outlook.hours, now);
    expect(first).toMatchObject({ fromH: 0, toH: 24, maxWindKmh: 20, windFromDeg: 45, maxGustKmh: 35, minRh: 22, maxTempC: 36 });
    expect(first!.minRhTime).toBe('2026-12-09T18:00Z');
    expect(second).toMatchObject({ fromH: 24, toH: 48, maxWindKmh: 25, maxGustKmh: 40, minRh: 28, maxTempC: 35 });
    expect(forecastLine(first!)).toBe('Próximas 24 h: vento até 20 km/h de nordeste (rajadas de 35), ar mais seco 22% por volta das 15:00, máxima 36 °C');
    expect(forecastLine(second!)).toBe('De 24 a 48 h: vento até 25 km/h de nordeste (rajadas de 40), ar mais seco 28% por volta das 15:00, máxima 35 °C');
  });

  it('sem horas suficientes, não inventa a janela', () => {
    expect(forecastWindows(outlook.hours.slice(0, 20), now)).toHaveLength(1);
    expect(forecastWindows([], now)).toEqual([]);
  });
});

describe('pôr do sol: o limite da operação aérea', () => {
  it('de dia, diz quando o sol se põe e quanto falta', () => {
    expect(nextSunLine(outlook, now)).toBe('Pôr do sol às 18:40 (Brasília), em 6 h 40 min: limite usual da operação aérea');
  });

  it('de noite, diz quando o sol nasce', () => {
    expect(nextSunLine(outlook, Date.parse('2026-12-09T23:00:00Z'))).toBe('Noite: o sol nasce às 05:40 (Brasília), em 9 h 40 min');
  });

  it('perto do pôr do sol, conta em minutos', () => {
    expect(nextSunLine(outlook, Date.parse('2026-12-09T21:15:00Z'))).toBe('Pôr do sol às 18:40 (Brasília), em 25 min: limite usual da operação aérea');
  });
});

describe('próxima passagem do VIIRS (estimada pela órbita)', () => {
  // Os três VIIRS (Suomi NPP, NOAA-20, NOAA-21) cruzam por volta de 13:30 e 01:30 da hora solar do lugar.
  it('a janela vai de 1 h 30 antes a 1 h 30 depois de 13:30 e de 01:30 na hora solar do lugar', () => {
    // Em 45°O a hora solar está 3 h atrás de UTC: 13:30 solar = 16:30 UTC = 13:30 em Brasília.
    const w = nextViirsWindow(-45, Date.parse('2026-12-09T10:00:00Z'));
    expect(new Date(w.from).toISOString()).toBe('2026-12-09T15:00:00.000Z');
    expect(new Date(w.to).toISOString()).toBe('2026-12-09T18:00:00.000Z');
  });

  it('depois da janela da tarde, a próxima é a da madrugada', () => {
    const w = nextViirsWindow(-45, Date.parse('2026-12-09T19:00:00Z'));
    expect(new Date(w.from).toISOString()).toBe('2026-12-10T03:00:00.000Z');
  });

  it('diz a janela no horário de Brasília e avisa que é estimada', () => {
    expect(nextPassLine(-45, Date.parse('2026-12-09T10:00:00Z'))).toBe('Próxima passagem do VIIRS: entre 12:00 e 15:00 (Brasília), estimada pela órbita');
    expect(nextPassLine(-45, Date.parse('2026-12-09T16:00:00Z'))).toBe('Satélite VIIRS na janela de passagem agora, até 15:00 (Brasília), estimada pela órbita');
  });
});

describe('card com a previsão e o pôr do sol', () => {
  const point: RecentPointProperties = { satellite: 'N20', acquired_utc: '2026-12-09T05:00:00Z', confidence: 'nominal', intensity: 'high', daynight: 'N', frp: 31 };

  it('traz a próxima passagem logo abaixo da hora da detecção e uma seção para as próximas 48 h', () => {
    const card = buildFireCard({ point, lat: -10.5, lon: -45, now, weather: outlook.now, outlook, terrain: 'loading', access: 'loading' });
    expect(card.sections[0]!.lines[1]).toBe('Satélite VIIRS na janela de passagem agora, até 15:00 (Brasília), estimada pela órbita');
    const next = card.sections.find((s) => s.heading === 'Próximas 48 h e luz do dia')!;
    expect(next.lines).toEqual([
      'Pôr do sol às 18:40 (Brasília), em 6 h 40 min: limite usual da operação aérea',
      'Próximas 24 h: vento até 20 km/h de nordeste (rajadas de 35), ar mais seco 22% por volta das 15:00, máxima 36 °C',
      'De 24 a 48 h: vento até 25 km/h de nordeste (rajadas de 40), ar mais seco 28% por volta das 15:00, máxima 35 °C',
    ]);
    expect(next.note).toMatch(/Open-Meteo/);
  });

  it('enquanto a previsão chega, a seção diz que está buscando', () => {
    const card = buildFireCard({ point, lat: -10.5, lon: -45, now, weather: 'loading', outlook: 'loading', terrain: 'loading', access: 'loading' });
    expect(card.sections.find((s) => s.heading === 'Próximas 48 h e luz do dia')!.lines).toEqual(['Previsão e pôr do sol: buscando…']);
  });
});
