import { describe, expect, it } from 'vitest';
import { GESTURE_GAP_MS, createWheelGate } from './wheelGesture';

describe('gestos da roda do mouse e do trackpad', () => {
  it('um giro depois de uma pausa começa um gesto novo; os eventos seguidos continuam o mesmo', () => {
    let t = 1000;
    const gate = createWheelGate(() => t);
    expect(gate.pass()).toBe('start');
    t += 16;
    expect(gate.pass()).toBe('continue');
    t += GESTURE_GAP_MS;
    expect(gate.pass()).toBe('start');
  });

  it('depois de uma passagem entre globo e mapa, o resto do giro (a inércia do trackpad) não age', () => {
    let t = 1000;
    const gate = createWheelGate(() => t);
    gate.pass();
    gate.hold();
    // A inércia chega por mais de um segundo, sempre com menos de uma pausa entre um evento e outro.
    for (let i = 0; i < 100; i += 1) {
      t += 20;
      expect(gate.pass()).toBe('held');
    }
    t += GESTURE_GAP_MS;
    expect(gate.pass()).toBe('start');
  });

  it('se a roda já estava parada na passagem, o próximo giro já vale', () => {
    let t = 1000;
    const gate = createWheelGate(() => t);
    gate.hold();
    t += GESTURE_GAP_MS;
    expect(gate.pass()).toBe('start');
  });
});
