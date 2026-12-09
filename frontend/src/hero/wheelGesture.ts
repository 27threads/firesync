// A roda do mouse e o trackpad mandam um gesto como uma rajada de eventos; no trackpad a rajada continua por inércia
// depois que o dedo sai. Um gesto que já passou do globo ao mapa (ou do mapa ao globo) não pode, com o resto dessa
// rajada, fazer a passagem de volta: depois de `hold`, só vale um gesto novo, que começa depois de uma pausa.

/** Pausa que separa um gesto do outro (ms). Na inércia, os eventos chegam a cada 8 a 50 ms. */
export const GESTURE_GAP_MS = 350;

export type WheelStep = 'start' | 'continue' | 'held';

export function createWheelGate(now: () => number = () => Date.now()) {
  let last = -Infinity;
  let held = false;
  return {
    /** Chamado a cada evento de roda: diz se ele começa um gesto, continua o atual ou deve ser ignorado. */
    pass(): WheelStep {
      const t = now();
      // Um relógio que voltou (ajuste do sistema) também conta como pausa.
      const fresh = t - last >= GESTURE_GAP_MS || t < last;
      last = t;
      if (held && !fresh) return 'held';
      held = false;
      return fresh ? 'start' : 'continue';
    },
    /** Depois de uma passagem: o resto do gesto atual não age. */
    hold(): void {
      held = true;
    },
  };
}

/** Um só para o globo e o mapa: a rajada que começa num termina no outro. */
export const wheelGate = createWheelGate();

/** Por quanto tempo um aviso de como usar a roda fica na tela (ms): ele não pode poluir o mapa nem o globo. */
export const HINT_MS = 5000;
