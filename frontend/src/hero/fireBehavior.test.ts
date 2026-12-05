import { deadFuelMoisture, estimateFire, FUEL_MODELS, midflameMph, rothermel, tacticFor } from './fireBehavior';

const model = (id: string) => FUEL_MODELS.find((m) => m.id === id)!;
const CHAINS_PER_HOUR = 20.1168 / 60; // 1 ch/h em m/min
const FEET = 0.3048;

// Anderson (1982), tabela dos 13 modelos: umidade morta 8%, viva 100%, vento na altura da chama 5 mi/h, sem inclinação.
describe('Rothermel contra a tabela de Anderson (1982)', () => {
  const at = (id: string) => rothermel(model(id), { dead1h: 0.08, liveHerb: 1.0 }, 5, 0);

  it('campo (modelo 1): cerca de 78 ch/h e 4 pés de chama', () => {
    const f = at('campo');
    expect(f.rosMPerMin / CHAINS_PER_HOUR).toBeGreaterThan(78 * 0.85);
    expect(f.rosMPerMin / CHAINS_PER_HOUR).toBeLessThan(78 * 1.15);
    expect(f.flameM / FEET).toBeGreaterThan(4 * 0.85);
    expect(f.flameM / FEET).toBeLessThan(4 * 1.15);
  });

  it('cerrado (modelo 2): cerca de 35 ch/h e 6 pés de chama', () => {
    const f = at('cerrado');
    expect(f.rosMPerMin / CHAINS_PER_HOUR).toBeGreaterThan(35 * 0.85);
    expect(f.rosMPerMin / CHAINS_PER_HOUR).toBeLessThan(35 * 1.15);
    expect(f.flameM / FEET).toBeGreaterThan(6 * 0.85);
    expect(f.flameM / FEET).toBeLessThan(6 * 1.15);
  });

  it('floresta (modelo 9): cerca de 7,5 ch/h e 2,6 pés de chama', () => {
    const f = at('floresta');
    expect(f.rosMPerMin / CHAINS_PER_HOUR).toBeGreaterThan(7.5 * 0.85);
    expect(f.rosMPerMin / CHAINS_PER_HOUR).toBeLessThan(7.5 * 1.15);
    expect(f.flameM / FEET).toBeGreaterThan(2.6 * 0.85);
    expect(f.flameM / FEET).toBeLessThan(2.6 * 1.15);
  });

  it('mais vento e mais inclinação deixam o fogo mais rápido; mais umidade, mais lento', () => {
    const base = rothermel(model('campo'), { dead1h: 0.08, liveHerb: 1 }, 5, 0).rosMPerMin;
    expect(rothermel(model('campo'), { dead1h: 0.08, liveHerb: 1 }, 10, 0).rosMPerMin).toBeGreaterThan(base);
    expect(rothermel(model('campo'), { dead1h: 0.08, liveHerb: 1 }, 5, 0.4).rosMPerMin).toBeGreaterThan(base);
    expect(rothermel(model('campo'), { dead1h: 0.11, liveHerb: 1 }, 5, 0).rosMPerMin).toBeLessThan(base);
  });

  it('acima da umidade de extinção o fogo não avança', () => {
    const f = rothermel(model('campo'), { dead1h: 0.2, liveHerb: 1 }, 5, 0);
    expect(f.rosMPerMin).toBe(0);
    expect(f.flameM).toBe(0);
  });
});

describe('entradas do tempo', () => {
  it('umidade do combustível morto cai com o ar seco e quente (Simard, 1968)', () => {
    expect(deadFuelMoisture(35, 15)).toBeLessThan(deadFuelMoisture(25, 60));
    expect(deadFuelMoisture(30, 30)).toBeGreaterThan(0.03);
    expect(deadFuelMoisture(30, 30)).toBeLessThan(0.08);
  });

  it('a floresta segura mais o vento que o campo', () => {
    expect(midflameMph(20, model('floresta'))).toBeLessThan(midflameMph(20, model('campo')));
  });
});

describe('tática pela altura da chama (Andrews e Rothermel, 1982)', () => {
  it('segue os limites de 1,2, 2,4 e 3,4 m', () => {
    expect(tacticFor(0.8)).toBe('manual');
    expect(tacticFor(1.5)).toBe('maquinas');
    expect(tacticFor(3.0)).toBe('dificil');
    expect(tacticFor(4.0)).toBe('indireto');
  });

  it('dá uma estimativa para cada tipo de vegetação', () => {
    const out = estimateFire({ windKmh: 20, tempC: 34, rh: 25 }, 0.1);
    expect(out.map((e) => e.model.id)).toEqual(['campo', 'cerrado', 'floresta']);
    for (const e of out) expect(e.fire.flameM).toBeGreaterThan(0);
  });
});
