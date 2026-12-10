import { bearingDeg, distanceM, nearestAccess, overpassQuery } from './access';
import { buildFireCard, distanceText, frontGoes, frontPowerLines, goesNow, powerLine } from './fireCard';
import { cardHtml } from './fireCardHtml';
import { frpColor } from './heroMapModel';
import { elevation, heightsFromRgba, pixelMeters, slopeAt, slopeClass, tileCenterLat, tileOf } from './terrain';
import { arrowLength, arrowShape, compass, compassWord, downwindDeg, interpolateWind, parseWeather, weatherUrl, windGrid, type Weather } from './weather';
import type { RecentPointProperties } from '../api/types';

describe('vento (Open-Meteo)', () => {
  it('pede vários pontos numa chamada só', () => {
    const url = weatherUrl([[-10, -55], [-11.5, -56.25]]);
    expect(url).toContain('latitude=-10.000,-11.500');
    expect(url).toContain('longitude=-55.000,-56.250');
    expect(url).toContain('wind_direction_10m');
  });

  it('lê a resposta de um ponto (objeto) e de vários (lista)', () => {
    const one = { latitude: -10, longitude: -55, current: { time: 't', wind_speed_10m: 12, wind_direction_10m: 45, wind_gusts_10m: 30, temperature_2m: 33, relative_humidity_2m: 30 } };
    expect(parseWeather(one)).toHaveLength(1);
    expect(parseWeather([one, one])[1]!.windFromDeg).toBe(45);
  });

  it('dá o rumo em português e a seta aponta para onde o vento vai', () => {
    expect(compass(0)).toBe('N');
    expect(compass(90)).toBe('L');
    expect(compass(225)).toBe('SO');
    expect(compass(350)).toBe('N');
    expect(compassWord(270)).toBe('oeste');
    expect(downwindDeg(45)).toBe(225);
  });

  const sample = (lat: number, lon: number, fromDeg: number, kmh: number) => ({ lat, lon, windFromDeg: fromDeg, windKmh: kmh }) as Weather;

  it('interpola o vento entre as leituras pelas componentes, não pelo ângulo', () => {
    // De 170° e de 190° (ambos quase do sul): no meio o vento vai para o norte, e não para o sul.
    const mid = interpolateWind([sample(0, 0, 170, 10), sample(0, 1, 190, 10)], 0, 0.5)!;
    expect(Math.round(mid.toDeg) % 360).toBe(0);
    expect(mid.speed).toBeCloseTo(10 * Math.cos((10 * Math.PI) / 180), 5);
    // Em cima de uma leitura, vale a leitura.
    expect(interpolateWind([sample(0, 0, 90, 12), sample(0, 1, 0, 30)], 0, 0)).toEqual({ speed: 12, toDeg: 270 });
    expect(interpolateWind([], 0, 0)).toBeNull();
  });

  it('desenha a seta apontando para onde o vento vai, maior com mais vento', () => {
    const [shaft, head] = arrowShape(100, 100, { speed: 40, toDeg: 90 });
    expect(shaft![0]![0]).toBeLessThan(shaft![1]![0]); // vai para o leste: da esquerda para a direita
    expect(shaft![1]![1]).toBeCloseTo(100, 5);
    expect(head![1]).toEqual(shaft![1]);
    expect(arrowLength(5)).toBeLessThan(arrowLength(30));
    expect(arrowLength(80)).toBe(arrowLength(40));
  });

  it('monta uma grade sem pontos repetidos', () => {
    const grid = windGrid([-60, -15, -50, -5]);
    expect(grid).toHaveLength(24);
    expect(new Set(grid.map((p) => p.join())).size).toBe(grid.length);
    expect(windGrid([-55.01, -10.01, -55, -10]).length).toBe(1);
  });
});

describe('relevo (SRTM, imagens terrarium)', () => {
  it('decodifica a altitude do pixel', () => {
    expect(elevation(128, 0, 0)).toBe(0);
    expect(elevation(129, 44, 128)).toBe(300.5);
  });

  it('acha o tile e o pixel de um ponto', () => {
    const t = tileOf(0.0001, 0.0001, 1);
    expect([t.x, t.y]).toEqual([1, 0]);
    expect(Math.abs(tileCenterLat(0, 1) - 66.51)).toBeLessThan(0.1);
    expect(pixelMeters(0, 12)).toBeCloseTo(38.2, 0);
  });

  it('mede a inclinação: plano dá zero, uma rampa de 30% dá 0,3', () => {
    const flat = new Float32Array(256 * 256).fill(100);
    expect(slopeAt(flat, 10, 10, 30)).toBe(0);
    const ramp = new Float32Array(256 * 256);
    for (let y = 0; y < 256; y++) for (let x = 0; x < 256; x++) ramp[y * 256 + x] = x * 9; // 9 m a cada 30 m
    expect(slopeAt(ramp, 100, 100, 30)).toBeCloseTo(0.3, 5);
    expect(slopeClass(0.05)).toBe('plano');
    expect(slopeClass(0.3)).toBe('forte');
    expect(slopeClass(0.5)).toBe('muito_forte');
  });

  it('converte RGBA em altitudes', () => {
    const rgba = new Uint8ClampedArray(256 * 256 * 4);
    rgba.set([129, 44, 128, 255], 0);
    expect(heightsFromRgba(rgba)[0]).toBe(300.5);
  });
});

describe('estrada e água (OpenStreetMap)', () => {
  it('busca estradas, rios, lagos e pontos de água de combate num raio', () => {
    const q = overpassQuery(-10, -55);
    expect(q).toContain('around:5000,-10.00000,-55.00000');
    expect(q).toContain('highway');
    expect(q).toContain('waterway');
    expect(q).toContain('fire_hydrant');
  });

  it('mede distância e rumo', () => {
    expect(distanceM(0, 0, 0.009, 0)).toBeCloseTo(1000, -1);
    expect(Math.round(bearingDeg(0, 0, 1, 0))).toBe(0);
    expect(Math.round(bearingDeg(0, 0, 0, 1))).toBe(90);
  });

  it('escolhe a estrada e a água mais próximas, pelo segmento e não só pelos vértices', () => {
    const access = nearestAccess(0, 0, [
      { type: 'way', tags: { highway: 'track' }, geometry: [{ lat: 0.01, lon: -1 }, { lat: 0.01, lon: 1 }] },
      { type: 'way', tags: { highway: 'primary', ref: 'BR-163' }, geometry: [{ lat: 0.05, lon: -1 }, { lat: 0.05, lon: 1 }] },
      { type: 'way', tags: { waterway: 'river', name: 'Rio Xingu' }, geometry: [{ lat: -1, lon: 0.02 }, { lat: 1, lon: 0.02 }] },
      { type: 'node', lat: 0, lon: 0.03, tags: { emergency: 'water_tank' } },
    ]);
    expect(access.road?.label).toBe('estrada de terra');
    expect(access.road?.distanceM).toBeCloseTo(1112, -1);
    expect(Math.round(access.road!.bearingDeg)).toBe(0);
    expect(access.water?.label).toBe('Rio Xingu');
    expect(Math.round(access.water!.bearingDeg)).toBe(90);
  });
});

describe('card do foco, na ordem de quem combate', () => {
  const point: RecentPointProperties = { satellite: 'N20', acquired_utc: '2026-11-15T14:00:00Z', confidence: 'nominal', intensity: 'high', daynight: 'D', frp: 31 };
  const now = Date.parse('2026-11-15T17:10:00Z');

  it('sem os dados de fora, mostra o que já sabe e diz o que está chegando', () => {
    const card = buildFireCard({ point, lat: -10.5, lon: -48.25, now, weather: 'loading', terrain: 'error', access: 'loading' });
    expect(card.sections.map((s) => s.heading)).toEqual([
      'Quando e onde',
      'Vento e terreno',
      'Próximas 48 h e luz do dia',
      'Força e chama provável',
      'Estrada e água',
      'Comparado ao usual',
    ]);
    expect(card.sections[0]!.lines[0]).toBe('Visto pelo VIIRS há 3 h (15 de nov., 11:00, horário de Brasília)');
    expect(card.sections[0]!.lines[1]).toMatch(/^Satélite VIIRS na janela de passagem agora|^Próxima passagem do VIIRS/);
    expect(card.sections[0]!.lines[2]).toBe('10.50°S, 48.25°O');
    expect(card.sections[1]!.lines).toEqual(['Vento: buscando…', 'Terreno: indisponível agora']);
    expect(card.sections[2]!.lines).toEqual(['Previsão e pôr do sol: buscando…']);
    expect(card.sections[3]!.lines).toEqual(['Potência: 31 MW, força forte', 'Chama provável: espera o vento']);
  });

  it('com vento, relevo e acesso, dá o rumo do fogo, a chama por vegetação e a tática', () => {
    const card = buildFireCard({
      point,
      lat: -10.5,
      lon: -48.25,
      now,
      weather: { lat: -10.5, lon: -48.25, windKmh: 18, windFromDeg: 45, gustKmh: 35, tempC: 35, rh: 20, time: 't' },
      terrain: { elevationM: 412, slope: 0.12 },
      access: { road: { distanceM: 1234, bearingDeg: 0, label: 'estrada de terra' }, water: null },
      cell: { alertLevel: 'critical', riskTier: 'high', riskShare: 0.31 },
    });
    const [, wind, , fire, access, context] = card.sections;
    expect(wind!.lines[0]).toBe('Vento de nordeste a 18 km/h (rajadas de 35): o fogo tende a avançar para sudoeste');
    expect(wind!.lines[2]).toMatch(/^Terreno: 12% de inclinação, inclinação suave · altitude 412 m$/);
    expect(fire!.lines).toHaveLength(4);
    expect(fire!.lines[1]).toMatch(/^Campo ou pastagem: chama de ~\d+,\d m, avança ~\d+(,\d)? m\/min → /);
    expect(fire!.note).toMatch(/Estimativa/);
    expect(access!.lines).toEqual(['Estrada: estrada de terra, a 1,2 km para norte', 'Água: nenhuma a menos de 5 km no OpenStreetMap']);
    expect(context!.lines).toEqual([
      'Esta área está muito acima do usual para a época',
      'Risco nos próximos 14 dias: alto (houve fogo em 31% dos casos parecidos)',
    ]);
  });

  it('escreve distâncias curtas em metros e longas em km', () => {
    expect(distanceText(812)).toBe('810 m');
    expect(distanceText(2450)).toBe('2,5 km');
  });
});

describe('potência do fogo (FRP) no pixel', () => {
  it('mostra os MW e, no pixel saturado, diz que a potência real é maior', () => {
    expect(powerLine({ frp: 4.26, confidence: 'nominal', intensity: 'low' })).toBe('Potência: 4,3 MW, força fraca');
    expect(powerLine({ frp: 18.2, confidence: 'high', intensity: 'high' })).toBe(
      'Potência: mais de 18 MW, força forte (pixel saturado: o sensor chegou ao limite)',
    );
  });

  it('pinta pela potência numa escala de 1 a 1.000 MW; o pixel saturado conta como pelo menos 25 MW', () => {
    const c = (frp: number, confidence: 'nominal' | 'high' = 'nominal') => frpColor({ frp, confidence, intensity: 'low' });
    expect(c(18, 'high')).toBe(c(25));
    expect(c(40, 'high')).toBe(c(40));
    expect(c(5000)).toBe(c(1000));
    expect(c(0.3)).toBe(c(1));
    expect(c(5)).not.toBe(c(25));
  });

  it('sem FRP da API, volta para a cor e o texto da classe de força', () => {
    const old = { confidence: 'nominal', intensity: 'high' } as unknown as RecentPointProperties;
    expect(frpColor(old)).toBe(frpColor({ frp: 100, confidence: 'nominal', intensity: 'low' }));
    expect(powerLine(old)).toBe('Força do foco: forte');
  });
});

describe('card de uma ocorrência de fogo (pixels vizinhos)', () => {
  const point = { satellite: 'N21', acquired_utc: '2026-12-05T05:20:00Z', confidence: 'nominal', intensity: 'high', daynight: 'N', frp: 40 } as const;
  const front = { pixels: 12, frpSum: 240.4, saturated: false, lengthKm: 3.24, earliestUtc: '2026-12-04T16:30:00Z', satellites: ['N20', 'N21'] };

  it('mostra a potência somada, a extensão, a última passagem e a primeira detecção', () => {
    const card = buildFireCard({ point, lat: -9, lon: -45, front, now: Date.parse('2026-12-05T07:20:00Z') });
    expect(card.title).toBe('Ocorrência de fogo vista pelo satélite');
    expect(card.sections[0]!.lines[0]).toMatch(/^Última passagem do VIIRS há 2 h/);
    expect(card.sections[0]!.lines[1]).toMatch(/^Primeira detecção nesta ocorrência: há 14 h/);
    expect(card.sections[0]!.note).toContain('NOAA-20 e NOAA-21');
    expect(card.sections[3]!.lines.slice(0, 2)).toEqual(['Potência total: 240 MW em 12 pixels', 'Extensão: cerca de 3,2 km de ponta a ponta']);
  });

  it('com pixel saturado, a soma vira "mais de"', () => {
    expect(frontPowerLines({ ...front, saturated: true })[0]).toBe(
      'Potência total: mais de 240 MW em 12 pixels (há pixel saturado: o sensor chegou ao limite)',
    );
  });

  it('sem FRP na resposta, a frente mostra quantos pixels e a extensão', () => {
    expect(frontPowerLines({ ...front, frpSum: null })).toEqual(['12 pixels com fogo', 'Extensão: cerca de 3,2 km de ponta a ponta']);
  });
});

describe('GOES-19: o fogo ainda está ativo?', () => {
  const now = Date.parse('2026-12-05T18:30:00Z');
  const g = (status: 'active' | 'not_seen' | 'cloud' | 'no_reading', fire: string | null = null, mw: number | null = null) => ({
    status,
    checked_utc: '2026-12-05T18:20:00Z',
    last_fire_utc: fire,
    last_fire_mw: mw,
  });

  // Pedido do Weberson (09/12/2026): o GOES é a informação mais recente do card (a cada 10 min) e vem em destaque,
  // acima da passagem do VIIRS de horas atrás, com há quanto tempo foi lido e o grau de incerteza.
  it('diz se está ativo, não confirmado, sem visão ou sem leitura, com há quanto tempo e a incerteza', () => {
    expect(goesNow(g('active', '2026-12-05T18:20:00Z', 55.5), now)).toEqual({
      tone: 'active',
      when: 'Atualização mais recente · GOES-19 · há 10 min',
      title: 'Fogo ainda ativo',
      detail: 'O GOES-19 viu fogo aqui há 10 min (~56 MW no pixel de 2 a 3 km).',
      grade: 'Incerteza baixa',
      why: 'O fogo está lá. A posição tem margem de 2 a 3 km, o tamanho do pixel do GOES.',
    });
    const notSeen = goesNow(g('not_seen', '2026-12-05T15:30:00Z'), now)!;
    expect(notSeen.title).toBe('Não confirmado agora');
    expect(notSeen.detail).toBe('O GOES-19 não vê fogo aqui, com céu limpo. Última vez com fogo: há 3 h.');
    expect(notSeen.grade).toBe('Incerteza alta');
    expect(notSeen.why).toContain('Não quer dizer apagado: confirme em campo.');
    expect(goesNow(g('not_seen'), now)!.detail).toBe('O GOES-19 não vê fogo aqui, com céu limpo.');
    expect(goesNow(g('cloud'), now)).toMatchObject({ title: 'Sem visão agora', grade: 'Sem como saber', detail: 'Nuvem sobre o lugar na última hora.' });
    const old = { ...g('no_reading'), checked_utc: '2026-12-05T15:00:00Z' };
    expect(goesNow(old, now)).toMatchObject({ title: 'Sem leitura agora', when: 'GOES-19 · última leitura há 3 h', grade: 'Sem como saber' });
    expect(goesNow({ ...old, checked_utc: null }, now)!.when).toBe('GOES-19 · sem leitura recente');
    expect(goesNow(undefined, now)).toBeNull();
  });

  it('numa frente, basta um pixel ativo; fica o fogo mais recente e a maior potência', () => {
    const front = frontGoes([g('not_seen', '2026-12-05T12:00:00Z'), g('active', '2026-12-05T18:00:00Z', 20), g('active', '2026-12-05T18:20:00Z', 9), undefined]);
    expect(front).toEqual({ status: 'active', checked_utc: '2026-12-05T18:20:00Z', last_fire_utc: '2026-12-05T18:20:00Z', last_fire_mw: 20 });
    expect(frontGoes([g('cloud'), g('not_seen', '2026-12-05T12:00:00Z')])!.status).toBe('not_seen');
    expect(frontGoes([undefined])).toBeUndefined();
  });

  it('vem em destaque no topo do card, antes da passagem do VIIRS, que fica como a imagem de horas atrás', () => {
    const point = { satellite: 'N21', acquired_utc: '2026-12-05T07:30:00Z', confidence: 'nominal', intensity: 'medium', daynight: 'N', frp: 12, goes: g('not_seen') } as const;
    const card = buildFireCard({ point, lat: -9, lon: -45, now });
    expect(card.now?.title).toBe('Não confirmado agora');
    expect(card.sections[0]!.lines[0]).toMatch(/^Visto pelo VIIRS há 11 h/);
    expect(card.sections[0]!.lines.join(' ')).not.toContain('GOES');
    const html = cardHtml(card);
    expect(html.indexOf('hm-fc-now')).toBeGreaterThan(-1);
    expect(html.indexOf('hm-fc-now')).toBeLessThan(html.indexOf('Visto pelo VIIRS'));
    expect(html).toContain('hm-fc-now--not_seen');
    expect(html).toContain('Atualização mais recente · GOES-19 · há 10 min');
    expect(html).toContain('Incerteza alta');
    expect(buildFireCard({ point: { ...point, goes: undefined }, lat: -9, lon: -45, now }).now).toBeUndefined();
  });
});

describe('card do foco em blocos, para bater o olho', () => {
  const point: RecentPointProperties = { satellite: 'N20', acquired_utc: '2026-11-15T14:00:00Z', confidence: 'nominal', intensity: 'high', daynight: 'D', frp: 31 };
  const now = Date.parse('2026-11-15T17:10:00Z');
  const weather = { lat: -10.5, lon: -48.25, windKmh: 2, windFromDeg: 270, gustKmh: 1, tempC: 22, rh: 96, time: 't' };

  it('vento, umidade, temperatura e inclinação viram números com rótulo curto; rajada menor que o vento não aparece', () => {
    const card = buildFireCard({ point, lat: -10.5, lon: -48.25, now, weather, terrain: { elevationM: 170, slope: 0.03 } });
    const wind = card.sections[1]!;
    expect(wind.headline).toBe('Fogo tende a ir para leste');
    expect(wind.headlineDeg).toBe(90);
    expect(wind.tiles!.map((t) => [t.label, t.value, t.hint])).toEqual([
      ['Vento', '2 km/h', 'de oeste'],
      ['Umidade', '96%', 'ar úmido'],
      ['Temperatura', '22 °C', undefined],
      ['Inclinação', '3%', 'plano · 170 m alt.'],
    ]);
    expect(wind.extra).toEqual([]);
  });

  it('ar seco e morro forte ficam em destaque; a vegetação diz o que fazer em poucas palavras', () => {
    const dry = { ...weather, windKmh: 25, gustKmh: 40, tempC: 36, rh: 18 };
    const card = buildFireCard({ point, lat: -10.5, lon: -48.25, now, weather: dry, terrain: { elevationM: 400, slope: 0.4 } });
    const tiles = card.sections[1]!.tiles!;
    expect(tiles.filter((t) => t.warn).map((t) => t.label)).toEqual(['Vento', 'Umidade', 'Temperatura', 'Inclinação']);
    expect(tiles[0]!.hint).toBe('de oeste · rajadas 40');
    const fire = card.sections[3]!;
    expect(fire.tiles!.map((t) => t.value)).toEqual(['31 MW']);
    expect(fire.fuels!.map((f) => f.name)).toEqual(['Campo ou pastagem', 'Cerrado', 'Floresta']);
    expect(fire.fuels!.every((f) => f.flame && f.action.length < 45)).toBe(true);
  });

  it('úmido demais e sem vento ainda: texto curto', () => {
    const wet = buildFireCard({ point, lat: -10.5, lon: -48.25, now, weather: { ...weather, rh: 100, tempC: 15 }, terrain: 'loading' });
    expect(wet.sections[1]!.extra).toEqual(['Terreno: buscando…']);
    expect(wet.sections[3]!.fuels!.some((f) => f.level === 'umido' && f.action === 'Úmido demais: não avança')).toBe(true);
    const waiting = buildFireCard({ point, lat: -10.5, lon: -48.25, now, weather: 'loading' });
    expect(waiting.sections[3]!.extra).toEqual(['Chama provável: espera o vento']);
  });

  it('o HTML escapa o texto e gira a seta para onde o fogo vai', () => {
    const card = buildFireCard({ point, lat: -10.5, lon: -48.25, now, weather, terrain: { elevationM: 170, slope: 0.03 } });
    const html = cardHtml({ ...card, title: '<b>x</b>' });
    expect(html).toContain('&#60;b&#62;x');
    expect(html).toContain('rotate(90deg)');
    expect(html).toContain('hm-fc-tile');
  });
});
