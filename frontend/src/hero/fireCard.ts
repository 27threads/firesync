// Card de um foco, na ordem em que quem combate o fogo precisa da informação:
// 1. quando e onde; 2. vento e terreno; 3. próximas 48 h e luz do dia; 4. força e chama provável; 5. estrada e água;
// 6. comparado ao usual e risco.
// Funções puras: o mapa busca o vento, o relevo e o acesso e chama de novo quando cada um chega.
import type { AlertLevel, GoesStatus, RecentPointProperties, RiskTier } from '../api/types';
import { bearingDeg, distanceM, type Access, type Nearest } from './access';
import { estimateFire, TACTIC_TEXT, type Tactic } from './fireBehavior';
import type { MyPosition } from './myLocation';
import { forecastLine, forecastWindows, nextPassLine, nextSunLine, type PointOutlook } from './forecast';
import { agoLabel, brasiliaLabel, levelName, place, TIER_LABEL } from './heroMapModel';
import { SLOPE_TEXT, slopeClass, type PointTerrain, type SlopeClass } from './terrain';
import { compassWord, downwindDeg, type Weather } from './weather';

/** Algo que o card busca fora: ainda chegando, falhou, ou o valor. */
export type Pending<T> = T | 'loading' | 'error' | undefined;

export interface CellContext {
  alertLevel?: AlertLevel | null;
  riskTier?: RiskTier | null;
  /** Em quantos casos parecidos do passado houve fogo, para a faixa de risco. */
  riskShare?: number | null;
}

export interface FireCardInput {
  point: RecentPointProperties;
  lat: number;
  lon: number;
  now?: number;
  weather?: Pending<Weather>;
  /** Previsão de 48 h e nascer e pôr do sol, da mesma chamada do vento. */
  outlook?: Pending<PointOutlook>;
  terrain?: Pending<PointTerrain>;
  access?: Pending<Access>;
  cell?: CellContext | null;
  /** Onde a pessoa está, se ela pediu para mostrar no mapa. */
  me?: Pick<MyPosition, 'lat' | 'lon' | 'role'> | null;
  /** Quando o clique foi numa frente de vários pixels: o resumo dela. `point` é o pixel mais recente da frente. */
  front?: FrontSummary;
}

export interface FrontSummary {
  pixels: number;
  /** Potência somada (MW); null quando a API ainda não manda o FRP. */
  frpSum: number | null;
  saturated: boolean;
  lengthKm: number;
  /** Primeira detecção da frente (UTC, ISO), quando é anterior à passagem mais recente. */
  earliestUtc?: string;
  satellites: string[];
  /** O que o GOES-19 vê agora na frente (o melhor dos pixels: basta um ativo). */
  goes?: GoesStatus;
}

/** Ícones do card (SVG em HeroMap): os dados mais comuns ganham ícone para bater o olho. */
export type CardIcon = 'wind' | 'drop' | 'temp' | 'slope' | 'power' | 'ruler' | 'pixels';

/** Um número grande com rótulo curto: vento, umidade, inclinação, potência. */
export interface CardTile {
  icon: CardIcon;
  label: string;
  value: string;
  hint?: string;
  /** Destaque de atenção (ar seco, morro forte, sensor no limite). */
  warn?: boolean;
}

/** Uma vegetação na estimativa de chama: nome curto, chama, avanço e o que fazer. */
export interface FuelRow {
  name: string;
  flame: string | null;
  spread: string | null;
  action: string;
  level: 'umido' | Tactic;
}

export interface CardSection {
  heading: string;
  lines: string[];
  /** Frase em destaque no topo da seção, com seta girada para `headlineDeg` (para onde o fogo vai). */
  headline?: string;
  headlineDeg?: number;
  tiles?: CardTile[];
  fuels?: FuelRow[];
  /** Linhas que continuam como texto quando a seção tem blocos (ex.: "Vento: buscando…"). */
  extra?: string[];
  /** Nota pequena embaixo da seção (fonte, aviso de estimativa). */
  note?: string;
}

/** O que o GOES-19 vê agora, em destaque no topo do card: a informação mais recente (a cada 10 min). */
export interface NowBlock {
  tone: GoesStatus['status'];
  /** "Atualização mais recente · GOES-19 · há 10 min". */
  when: string;
  title: string;
  detail: string;
  /** Grau de incerteza, em palavras: baixa, alta ou sem como saber. */
  grade: 'Incerteza baixa' | 'Incerteza alta' | 'Sem como saber';
  why: string;
}

export interface FireCard {
  title: string;
  now?: NowBlock;
  sections: CardSection[];
}

const SATELLITE_NAME: Record<string, string> = { N20: 'NOAA-20', N21: 'NOAA-21', SNPP: 'Suomi NPP' };
const STRENGTH: Record<string, string> = { high: 'forte', medium: 'média', low: 'fraca' };
const CONFIDENCE: Record<string, string> = { high: 'alta', nominal: 'média', low: 'baixa' };
const num = (n: number, digits = 0) => n.toLocaleString('pt-BR', { minimumFractionDigits: digits, maximumFractionDigits: digits });

export function distanceText(m: number): string {
  return m < 1000 ? `${num(Math.round(m / 10) * 10)} m` : `${num(m / 1000, 1)} km`;
}

const SLOPE_SHORT: Record<SlopeClass, string> = {
  plano: 'plano',
  suave: 'suave',
  forte: 'forte: sobe rápido',
  muito_forte: 'muito forte: sobe muito rápido',
};

/** O que fazer, em poucas palavras. */
const ACTION: Record<Tactic, string> = {
  manual: 'Ataque direto, ferramentas manuais',
  maquinas: 'Máquinas, caminhão-pipa ou aceiro',
  dificil: 'Ataque indireto, aceiro, apoio aéreo',
  indireto: 'Não atacar de frente: proteger pessoas',
};

/** Blocos de vento e terreno: só os que já chegaram. */
export function weatherTiles(w: Weather | null, t: PointTerrain | null): CardTile[] {
  const tiles: CardTile[] = [];
  if (w) {
    tiles.push({
      icon: 'wind',
      label: 'Vento',
      value: `${num(w.windKmh)} km/h`,
      hint: `de ${compassWord(w.windFromDeg)}` + (w.gustKmh > w.windKmh ? ` · rajadas ${num(w.gustKmh)}` : ''),
      warn: w.windKmh >= 20,
    });
    tiles.push({ icon: 'drop', label: 'Umidade', value: `${num(w.rh)}%`, hint: w.rh < 30 ? 'ar seco' : w.rh >= 70 ? 'ar úmido' : undefined, warn: w.rh < 30 });
    tiles.push({ icon: 'temp', label: 'Temperatura', value: `${num(w.tempC)} °C`, warn: w.tempC >= 35 });
  }
  if (t) {
    const cls = slopeClass(t.slope);
    tiles.push({
      icon: 'slope',
      label: 'Inclinação',
      value: `${num(t.slope * 100)}%`,
      hint: `${SLOPE_SHORT[cls]} · ${num(t.elevationM)} m alt.`,
      warn: cls === 'forte' || cls === 'muito_forte',
    });
  }
  return tiles;
}

/** Potência em blocos: de um pixel ou da frente inteira. */
export function powerTiles(p: Pick<RecentPointProperties, 'frp' | 'confidence' | 'intensity'>, f?: FrontSummary): CardTile[] {
  const strength = STRENGTH[p.intensity] ?? p.intensity;
  if (f) {
    const extent: CardTile = { icon: 'ruler', label: 'Extensão', value: `${num(Math.max(f.lengthKm, 0.4), 1)} km`, hint: 'de ponta a ponta' };
    if (f.frpSum === null) return [{ icon: 'pixels', label: 'Pixels com fogo', value: `${f.pixels}` }, extent];
    const mw = num(f.frpSum, f.frpSum < 10 ? 1 : 0);
    return [
      { icon: 'power', label: 'Potência total', value: `${f.saturated ? '> ' : ''}${mw} MW`, hint: `${f.pixels} pixels` + (f.saturated ? ' · sensor no limite' : ''), warn: f.saturated },
      extent,
    ];
  }
  if (typeof p.frp !== 'number') return [{ icon: 'power', label: 'Força do foco', value: strength }];
  const mw = num(p.frp, p.frp < 10 ? 1 : 0);
  const saturated = p.confidence === 'high';
  return [{ icon: 'power', label: 'Potência', value: `${saturated ? '> ' : ''}${mw} MW`, hint: `força ${strength}` + (saturated ? ' · sensor no limite' : ''), warn: saturated }];
}

/** Distância e rumo de quem está usando o mapa até o fogo. */
export function fromMeLine(me: Pick<MyPosition, 'lat' | 'lon' | 'role'>, lat: number, lon: number): string {
  const who = me.role === 'command' ? 'do centro de comando' : 'de você';
  return `A ${distanceText(distanceM(me.lat, me.lon, lat, lon))} ${who}, para ${compassWord(bearingDeg(me.lat, me.lon, lat, lon))}`;
}

const nearestText = (n: Nearest) => `${n.label}, a ${distanceText(n.distanceM)} para ${compassWord(n.bearingDeg)}`;

function pendingLine<T>(value: Pending<T>, what: string): string | null {
  if (value === 'loading' || value === undefined) return `${what}: buscando…`;
  if (value === 'error') return `${what}: indisponível agora`;
  return null;
}

/** Potência medida (FRP) com a força. No pixel saturado o sensor chegou ao limite: a potência real é maior. */
export function powerLine(p: Pick<RecentPointProperties, 'frp' | 'confidence' | 'intensity'>): string {
  const strength = STRENGTH[p.intensity] ?? p.intensity;
  if (typeof p.frp !== 'number') return `Força do foco: ${strength}`;
  const mw = num(p.frp, p.frp < 10 ? 1 : 0);
  return p.confidence === 'high'
    ? `Potência: mais de ${mw} MW, força ${strength} (pixel saturado: o sensor chegou ao limite)`
    : `Potência: ${mw} MW, força ${strength}`;
}

const GOES_RANK: Record<GoesStatus['status'], number> = { active: 3, not_seen: 2, cloud: 1, no_reading: 0 };

/** Status do GOES de uma frente: basta um pixel ativo; entre ativos, o fogo mais recente e a maior potência. */
export function frontGoes(list: (GoesStatus | undefined)[]): GoesStatus | undefined {
  const known = list.filter((g): g is GoesStatus => g !== undefined);
  if (known.length === 0) return undefined;
  const best = Math.max(...known.map((g) => GOES_RANK[g.status]));
  const top = known.filter((g) => GOES_RANK[g.status] === best);
  const latest = (key: 'last_fire_utc' | 'checked_utc') =>
    top.map((g) => g[key]).filter((v): v is string => v !== null).sort().at(-1) ?? null;
  const mws = top.map((g) => g.last_fire_mw).filter((v): v is number => v !== null);
  return {
    status: top[0]!.status,
    checked_utc: latest('checked_utc'),
    last_fire_utc: latest('last_fire_utc') ?? known.map((g) => g.last_fire_utc).filter((v): v is string => v !== null).sort().at(-1) ?? null,
    last_fire_mw: mws.length ? Math.max(...mws) : null,
  };
}

/** O bloco "agora" do card: o que o GOES-19 vê no lugar (lido a cada 10 min), há quanto tempo e a incerteza. */
export function goesNow(g: GoesStatus | undefined, now: number): NowBlock | null {
  if (!g) return null;
  const fresh = g.status !== 'no_reading';
  const when =
    fresh && g.checked_utc
      ? `Atualização mais recente · GOES-19 · ${agoLabel(g.checked_utc, now)}`
      : `GOES-19 · ${g.checked_utc ? `última leitura ${agoLabel(g.checked_utc, now)}` : 'sem leitura recente'}`;
  if (g.status === 'active') {
    const mw = g.last_fire_mw !== null ? ` (~${num(g.last_fire_mw, g.last_fire_mw < 10 ? 1 : 0)} MW no pixel de 2 a 3 km)` : '';
    return {
      tone: 'active',
      when,
      title: 'Fogo ainda ativo',
      detail: `O GOES-19 viu fogo aqui ${agoLabel(g.last_fire_utc ?? g.checked_utc!, now)}${mw}.`,
      grade: 'Incerteza baixa',
      why: 'O fogo está lá. A posição tem margem de 2 a 3 km, o tamanho do pixel do GOES.',
    };
  }
  if (g.status === 'not_seen')
    return {
      tone: 'not_seen',
      when,
      title: 'Não confirmado agora',
      detail: 'O GOES-19 não vê fogo aqui, com céu limpo.' + (g.last_fire_utc ? ` Última vez com fogo: ${agoLabel(g.last_fire_utc, now)}.` : ''),
      grade: 'Incerteza alta',
      why: 'O pixel tem 2 a 3 km, e fogo pequeno, rasteiro ou sob a copa pode não aparecer. Não quer dizer apagado: confirme em campo.',
    };
  if (g.status === 'cloud')
    return {
      tone: 'cloud',
      when,
      title: 'Sem visão agora',
      detail: 'Nuvem sobre o lugar na última hora.',
      grade: 'Sem como saber',
      why: 'A nuvem esconde o fogo do satélite.',
    };
  return {
    tone: 'no_reading',
    when,
    title: 'Sem leitura agora',
    detail: 'O GOES-19 não leu este lugar na última hora (reflexo do sol, ângulo ou atraso no envio).',
    grade: 'Sem como saber',
    why: 'Vale a última passagem do VIIRS, abaixo.',
  };
}

/** Potência somada de uma frente, com quantos pixels e a extensão. */
export function frontPowerLines(f: FrontSummary): string[] {
  const extent = `Extensão: cerca de ${num(Math.max(f.lengthKm, 0.4), 1)} km de ponta a ponta`;
  if (f.frpSum === null) return [`${f.pixels} pixels com fogo`, extent];
  const mw = num(f.frpSum, f.frpSum < 10 ? 1 : 0);
  return [
    f.saturated
      ? `Potência total: mais de ${mw} MW em ${f.pixels} pixels (há pixel saturado: o sensor chegou ao limite)`
      : `Potência total: ${mw} MW em ${f.pixels} pixels`,
    extent,
  ];
}

export function buildFireCard(input: FireCardInput): FireCard {
  const { point: p, lat, lon, weather, outlook, terrain, access, cell, front, me } = input;
  const now = input.now ?? Date.now();
  const sections: CardSection[] = [];
  const goes = front ? front.goes : p.goes;

  // 1. Quando e onde. O GOES, mais recente, vai em destaque acima (campo `now`); aqui fica a imagem detalhada do VIIRS.
  sections.push({
    heading: 'Quando e onde',
    lines: [
      `${front ? 'Última passagem do VIIRS' : 'Visto pelo VIIRS'} ${agoLabel(p.acquired_utc, now)} (${brasiliaLabel(p.acquired_utc)}, horário de Brasília)`,
      ...(front?.earliestUtc ? [`Primeira detecção nesta ocorrência: ${agoLabel(front.earliestUtc, now)}`] : []),
      nextPassLine(lon, now),
      place(lat, lon),
      ...(me ? [fromMeLine(me, lat, lon)] : []),
    ],
    note:
      (front
        ? `Satélites ${front.satellites.map((s) => SATELLITE_NAME[s] ?? s).join(' e ')} (VIIRS, pixel de 375 m, duas passagens por dia) · área estimada a partir dos pixels com fogo, não o limite do que queimou`
        : `Satélite ${SATELLITE_NAME[p.satellite] ?? p.satellite} (VIIRS, pixel de 375 m), de ${p.daynight === 'D' ? 'dia' : 'noite'} · confiança ${CONFIDENCE[p.confidence] ?? p.confidence}`) +
      (goes ? ' · Em destaque acima: GOES-19 (NOAA), a cada 10 min, menos detalhado' : ''),
  });

  // 2. Vento e terreno.
  const windLines: string[] = [];
  const wPending = pendingLine(weather, 'Vento');
  if (wPending) windLines.push(wPending);
  else {
    const w = weather as Weather;
    windLines.push(
      `Vento de ${compassWord(w.windFromDeg)} a ${num(w.windKmh)} km/h (rajadas de ${num(w.gustKmh)}): o fogo tende a avançar para ${compassWord(downwindDeg(w.windFromDeg))}`,
    );
    windLines.push(`Ar: ${num(w.tempC)} °C, umidade ${num(w.rh)}%`);
  }
  const tPending = pendingLine(terrain, 'Terreno');
  if (tPending) windLines.push(tPending);
  else {
    const t = terrain as PointTerrain;
    windLines.push(`Terreno: ${num(t.slope * 100)}% de inclinação, ${SLOPE_TEXT[slopeClass(t.slope)]} · altitude ${num(t.elevationM)} m`);
  }
  const wOk = wPending ? null : (weather as Weather);
  const tOk = tPending ? null : (terrain as PointTerrain);
  sections.push({
    heading: 'Vento e terreno',
    lines: windLines,
    ...(wOk ? { headline: `Fogo tende a ir para ${compassWord(downwindDeg(wOk.windFromDeg))}`, headlineDeg: downwindDeg(wOk.windFromDeg) } : {}),
    tiles: weatherTiles(wOk, tOk),
    extra: [wPending, tPending].filter((l): l is string => l !== null),
    note: 'Vento: Open-Meteo (GFS/NOAA), agora · Relevo: SRTM da NASA',
  });

  // 3. Próximas 48 h e luz do dia: o pôr do sol encerra a operação aérea; a previsão diz quando o fogo fica mais perigoso.
  const oPending = pendingLine(outlook, 'Previsão e pôr do sol');
  const outlookLines: string[] = [];
  if (oPending) outlookLines.push(oPending);
  else {
    const o = outlook as PointOutlook;
    const sun = nextSunLine(o, now);
    if (sun) outlookLines.push(sun);
    outlookLines.push(...forecastWindows(o.hours, now).map(forecastLine));
  }
  sections.push({
    heading: 'Próximas 48 h e luz do dia',
    lines: outlookLines,
    note: 'Previsão e sol: Open-Meteo (GFS/NOAA). O pior de cada janela: o vento mais forte e o ar mais seco.',
  });

  // 4. Força e chama provável.
  const fireLines = front ? frontPowerLines(front) : [powerLine(p)];
  const fuels: FuelRow[] = [];
  let fireNote: string | undefined;
  if (weather && weather !== 'loading' && weather !== 'error') {
    const slope = terrain && terrain !== 'loading' && terrain !== 'error' ? terrain.slope : 0;
    for (const e of estimateFire(weather, slope)) {
      const flame = e.fire.flameM;
      const ros = e.fire.rosMPerMin;
      fuels.push(
        flame <= 0
          ? { name: e.model.name.split(' (')[0]!, flame: null, spread: null, action: 'Úmido demais: não avança', level: 'umido' }
          : {
              name: e.model.name.split(' (')[0]!,
              flame: `${num(flame, 1)} m`,
              spread: ros < 0.1 ? '< 0,1 m/min' : `${num(ros, ros < 10 ? 1 : 0)} m/min`,
              action: ACTION[e.tactic],
              level: e.tactic,
            },
      );
      fireLines.push(
        flame <= 0
          ? `${e.model.name}: úmido demais para o fogo avançar`
          : `${e.model.name}: chama de ~${num(flame, 1)} m, avança ~${num(e.fire.rosMPerMin, e.fire.rosMPerMin < 10 ? 1 : 0)} m/min → ${TACTIC_TEXT[e.tactic]}`,
      );
    }
    fireNote = 'Estimativa pelo modelo de Rothermel com o vento e a umidade de agora, sem calibração para o Brasil. Confira no campo.';
  } else {
    fireLines.push('Chama provável: espera o vento');
  }
  sections.push({
    heading: 'Força e chama provável',
    lines: fireLines,
    tiles: powerTiles(p, front),
    fuels,
    extra: fuels.length ? [] : ['Chama provável: espera o vento'],
    note: fireNote,
  });

  // 5. Estrada e água.
  const aPending = pendingLine(access, 'Estrada e água');
  const accessLines: string[] = [];
  if (aPending) accessLines.push(aPending);
  else {
    const a = access as Access;
    accessLines.push(a.road ? `Estrada: ${nearestText(a.road)}` : 'Estrada: nenhuma a menos de 5 km no OpenStreetMap');
    accessLines.push(a.water ? `Água: ${nearestText(a.water)}` : 'Água: nenhuma a menos de 5 km no OpenStreetMap');
  }
  sections.push({ heading: 'Estrada e água', lines: accessLines, note: 'OpenStreetMap: pode faltar estrada de terra ou aceiro. Confira no local.' });

  // 6. Comparado ao usual e risco.
  const contextLines: string[] = [];
  if (cell?.alertLevel) contextLines.push(`Esta área está ${levelName(cell.alertLevel).toLowerCase()} para a época`);
  if (cell?.riskTier) {
    contextLines.push(
      `Risco nos próximos 14 dias: ${TIER_LABEL[cell.riskTier].toLowerCase()}` +
        (cell.riskShare != null ? ` (houve fogo em ${Math.round(cell.riskShare * 100)}% dos casos parecidos)` : ''),
    );
  }
  if (contextLines.length === 0) contextLines.push('Sem comparação com o usual para esta área');
  sections.push({ heading: 'Comparado ao usual', lines: contextLines });

  const strong: Record<string, string> = { high: 'forte', medium: 'médio', low: 'fraco' };
  const nowBlock = goesNow(goes, now) ?? undefined;
  const title = front ? 'Ocorrência de fogo vista pelo satélite' : `Foco ${strong[p.intensity] ?? ''} detectado por satélite`.replace('  ', ' ');
  return nowBlock ? { title, now: nowBlock, sections } : { title, sections };
}
