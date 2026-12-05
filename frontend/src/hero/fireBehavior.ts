// Comportamento do fogo de superfície: modelo de Rothermel (1972), com a ponderação de Albini (1976), e comprimento
// de chama de Byram (1959). Serve para dar uma ordem de grandeza ao combatente (chama baixa, média ou alta) e a tática
// da tabela de Andrews e Rothermel (1982). É uma estimativa: os modelos de combustível são os de Anderson (1982), feitos
// nos EUA, e não foram calibrados para o Brasil.

/** Uma classe de combustível: carga (lb/ft²), razão superfície/volume (1/ft) e umidade (fração). */
interface Particle {
  load: number;
  sav: number;
  live: boolean;
  kind: '1h' | '10h' | '100h' | 'herb';
}

export interface FuelModel {
  id: 'campo' | 'cerrado' | 'floresta';
  /** Nome para quem está em campo. */
  name: string;
  /** Modelo de Anderson (1982) usado. */
  anderson: 1 | 2 | 9;
  /** Profundidade do leito de combustível (ft). */
  depth: number;
  /** Umidade de extinção do combustível morto (fração). */
  mxDead: number;
  /** Fração do vento a 6 m que chega à altura da chama (Albini e Baughman, 1979). */
  windReduction: number;
  particles: Particle[];
}

const TONS_PER_ACRE = 2000 / 43560; // t/ac → lb/ft²
const HEAT = 8000; // BTU/lb
const DENSITY = 32; // lb/ft³
const TOTAL_MINERAL = 0.0555;
const EFFECTIVE_MINERAL = 0.01;

/** Os três tipos de vegetação mostrados no card, com os modelos de Anderson mais próximos. */
export const FUEL_MODELS: FuelModel[] = [
  {
    id: 'campo',
    name: 'Campo ou pastagem',
    anderson: 1,
    depth: 1.0,
    mxDead: 0.12,
    windReduction: 0.4,
    particles: [{ load: 0.74 * TONS_PER_ACRE, sav: 3500, live: false, kind: '1h' }],
  },
  {
    id: 'cerrado',
    name: 'Cerrado (capim com arbustos)',
    anderson: 2,
    depth: 1.0,
    mxDead: 0.15,
    windReduction: 0.4,
    particles: [
      { load: 2.0 * TONS_PER_ACRE, sav: 3000, live: false, kind: '1h' },
      { load: 1.0 * TONS_PER_ACRE, sav: 109, live: false, kind: '10h' },
      { load: 0.5 * TONS_PER_ACRE, sav: 30, live: false, kind: '100h' },
      { load: 0.5 * TONS_PER_ACRE, sav: 1500, live: true, kind: 'herb' },
    ],
  },
  {
    id: 'floresta',
    name: 'Floresta (fogo no folhiço)',
    anderson: 9,
    depth: 0.2,
    mxDead: 0.25,
    windReduction: 0.1,
    particles: [
      { load: 2.92 * TONS_PER_ACRE, sav: 2500, live: false, kind: '1h' },
      { load: 0.41 * TONS_PER_ACRE, sav: 109, live: false, kind: '10h' },
      { load: 0.15 * TONS_PER_ACRE, sav: 30, live: false, kind: '100h' },
    ],
  },
];

export interface Moisture {
  /** Combustível morto fino (1 h), fração. Os de 10 h e 100 h ganham +1 e +2 pontos. */
  dead1h: number;
  /** Capim vivo, fração (1.0 = 100%). */
  liveHerb: number;
}

export interface SurfaceFire {
  /** Velocidade de avanço da frente (m/min). */
  rosMPerMin: number;
  /** Comprimento de chama (m). */
  flameM: number;
  /** Intensidade da linha de fogo de Byram (kW/m). */
  intensityKwM: number;
}

const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);

/**
 * Rothermel (1972) com as classes ponderadas como em Albini (1976).
 * `midflameMph`: vento na altura da chama (mi/h). `slope`: tangente da inclinação (0.3 = 30%).
 */
export function rothermel(model: FuelModel, moisture: Moisture, midflameMph: number, slope: number): SurfaceFire {
  const moistureOf = (p: Particle) =>
    p.kind === 'herb' ? moisture.liveHerb : moisture.dead1h + (p.kind === '10h' ? 0.01 : p.kind === '100h' ? 0.02 : 0);
  const ps = model.particles.filter((p) => p.load > 0);
  const area = (p: Particle) => (p.sav * p.load) / DENSITY;
  const dead = ps.filter((p) => !p.live);
  const live = ps.filter((p) => p.live);
  const groups = [dead, live].filter((g) => g.length > 0);
  const totalArea = sum(ps.map(area));

  const sigma = sum(groups.map((g) => (sum(g.map(area)) / totalArea) * sum(g.map((p) => (area(p) / sum(g.map(area))) * p.sav))));
  const bulk = sum(ps.map((p) => p.load)) / model.depth;
  const beta = bulk / DENSITY;
  const betaOp = 3.348 * sigma ** -0.8189;
  const ratio = beta / betaOp;
  const gammaMax = sigma ** 1.5 / (495 + 0.0594 * sigma ** 1.5);
  const a = 133 * sigma ** -0.7913;
  const gamma = gammaMax * ratio ** a * Math.exp(a * (1 - ratio));

  // Umidade de extinção do capim vivo (Albini, 1976), a partir da razão de cargas finas mortas e vivas.
  const fineDead = sum(dead.map((p) => p.load * Math.exp(-138 / p.sav)));
  const fineLive = sum(live.map((p) => p.load * Math.exp(-500 / p.sav)));
  const fineDeadMoisture = fineDead > 0 ? sum(dead.map((p) => p.load * Math.exp(-138 / p.sav) * moistureOf(p))) / fineDead : 0;
  const mxLive = fineLive > 0 ? Math.max(model.mxDead, 2.9 * (fineDead / fineLive) * (1 - fineDeadMoisture / model.mxDead) - 0.226) : model.mxDead;

  let reaction = 0;
  let heatSink = 0;
  for (const g of groups) {
    const gArea = sum(g.map(area));
    const w = (p: Particle) => area(p) / gArea;
    const netLoad = sum(g.map((p) => w(p) * p.load * (1 - TOTAL_MINERAL)));
    const m = sum(g.map((p) => w(p) * moistureOf(p)));
    const mx = g[0]!.live ? mxLive : model.mxDead;
    const rm = Math.min(1, m / mx);
    const etaM = rm >= 1 ? 0 : Math.max(0, 1 - 2.59 * rm + 5.11 * rm ** 2 - 3.52 * rm ** 3);
    const etaS = Math.min(1, 0.174 * EFFECTIVE_MINERAL ** -0.19);
    reaction += gamma * netLoad * HEAT * etaM * etaS;
    heatSink += (gArea / totalArea) * sum(g.map((p) => w(p) * Math.exp(-138 / p.sav) * (250 + 1116 * moistureOf(p))));
  }
  heatSink *= bulk;

  const xi = Math.exp((0.792 + 0.681 * sigma ** 0.5) * (beta + 0.1)) / (192 + 0.2595 * sigma);
  const c = 7.47 * Math.exp(-0.133 * sigma ** 0.55);
  const b = 0.02526 * sigma ** 0.54;
  const e = 0.715 * Math.exp(-3.59e-4 * sigma);
  // O vento efetivo tem um teto: acima dele a chama não acompanha (Rothermel, 1972).
  const windFtMin = Math.min(midflameMph * 88, 0.9 * reaction);
  const phiW = windFtMin > 0 ? c * windFtMin ** b * ratio ** -e : 0;
  const phiS = 5.275 * beta ** -0.3 * slope ** 2;
  const rosFtMin = heatSink > 0 ? (reaction * xi * (1 + phiW + phiS)) / heatSink : 0;

  const residence = 384 / sigma; // min
  const byram = (reaction * residence * rosFtMin) / 60; // BTU/ft/s
  const flameFt = byram > 0 ? 0.45 * byram ** 0.46 : 0;
  return { rosMPerMin: rosFtMin * 0.3048, flameM: flameFt * 0.3048, intensityKwM: byram * 3.4613 };
}

/**
 * Umidade de equilíbrio do combustível morto (Simard, 1968), a partir da temperatura (°C) e da umidade relativa (%).
 * É a umidade do combustível fino morto (1 h) usada no Rothermel.
 */
export function deadFuelMoisture(tempC: number, rh: number): number {
  const t = tempC * 1.8 + 32;
  const h = Math.max(0, Math.min(100, rh));
  const emc =
    h < 10 ? 0.03229 + 0.281073 * h - 0.000578 * h * t : h < 50 ? 2.22749 + 0.160107 * h - 0.01478 * t : 21.0606 + 0.005565 * h ** 2 - 0.00035 * h * t - 0.483199 * h;
  return Math.max(0.02, Math.min(0.35, emc / 100));
}

/** Vento a 10 m (km/h, como vem da previsão) → vento na altura da chama (mi/h) para um tipo de vegetação. */
export function midflameMph(wind10mKmh: number, model: FuelModel): number {
  const at6m = wind10mKmh / 1.15; // 10 m → 6,1 m (20 pés), a altura de referência do Rothermel
  return (at6m / 1.609344) * model.windReduction;
}

export type Tactic = 'manual' | 'maquinas' | 'dificil' | 'indireto';

/** Tabela de Andrews e Rothermel (1982), em metros de chama. */
export function tacticFor(flameM: number): Tactic {
  if (flameM < 1.2) return 'manual';
  if (flameM < 2.4) return 'maquinas';
  if (flameM < 3.4) return 'dificil';
  return 'indireto';
}

export const TACTIC_TEXT: Record<Tactic, string> = {
  manual: 'ataque direto com ferramentas manuais',
  maquinas: 'pesado demais para ferramentas manuais: máquinas, caminhão-pipa ou aceiro',
  dificil: 'controle difícil: ataque indireto, aceiros e apoio aéreo',
  indireto: 'ataque direto não funciona: ataque indireto e proteger pessoas',
};

export interface FireEstimate {
  model: FuelModel;
  fire: SurfaceFire;
  tactic: Tactic;
}

/** Estima o fogo nos três tipos de vegetação, com o tempo do lugar e a inclinação do terreno. */
export function estimateFire(weather: { windKmh: number; tempC: number; rh: number }, slope: number, liveHerb = 1.0): FireEstimate[] {
  const dead1h = deadFuelMoisture(weather.tempC, weather.rh);
  return FUEL_MODELS.map((model) => {
    const fire = rothermel(model, { dead1h, liveHerb }, midflameMph(weather.windKmh, model), slope);
    return { model, fire, tactic: tacticFor(fire.flameM) };
  });
}
