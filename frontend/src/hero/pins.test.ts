import { describe, expect, it } from 'vitest';
import { PIN_LABEL, PINS_KEY, coordText, loadPins, pinMarkerHtml, savePins, type Pin } from './pins';

function memoryStorage(): Storage {
  const data = new Map<string, string>();
  return {
    get length() {
      return data.size;
    },
    clear: () => data.clear(),
    getItem: (k) => data.get(k) ?? null,
    key: (i) => [...data.keys()][i] ?? null,
    removeItem: (k) => void data.delete(k),
    setItem: (k, v) => void data.set(k, v),
  };
}

describe('pontos marcados no mapa (frente de combate e centro de comando)', () => {
  it('guarda os pontos neste aparelho e lê de volta na próxima visita', () => {
    const storage = memoryStorage();
    const pins: Pin[] = [
      { id: 'a', lat: -3.1, lon: -60.02, kind: 'front' },
      { id: 'b', lat: -3.2, lon: -60.1, kind: 'command' },
    ];
    savePins(storage, pins);
    expect(JSON.parse(storage.getItem(PINS_KEY)!)).toHaveLength(2);
    expect(loadPins(storage)).toEqual(pins);
  });

  it('ignora o que não for um ponto válido, sem quebrar o mapa', () => {
    const storage = memoryStorage();
    expect(loadPins(storage)).toEqual([]);
    storage.setItem(PINS_KEY, 'isto não é json');
    expect(loadPins(storage)).toEqual([]);
    storage.setItem(
      PINS_KEY,
      JSON.stringify([
        { id: 'ok', lat: -10, lon: -50, kind: 'command' },
        { id: 'tipo', lat: -10, lon: -50, kind: 'base' },
        { id: 'fora', lat: 120, lon: -50, kind: 'front' },
        { lat: -10, lon: -50, kind: 'front' },
      ]),
    );
    expect(loadPins(storage).map((p) => p.id)).toEqual(['ok']);
  });

  it('dá nome a cada tipo e mostra a coordenada como se dita no rádio', () => {
    expect(PIN_LABEL.front).toBe('Frente de combate');
    expect(PIN_LABEL.command).toBe('Centro de comando');
    expect(coordText(-3.10123, -60.02519)).toBe('-3,10123, -60,02519');
  });

  it('desenha a frente com o fogo e o comando com a bandeira, cada um com a etiqueta', () => {
    const front = pinMarkerHtml('front');
    expect(front).toContain('hm-pin--front');
    expect(front).toContain('<span>Frente</span>');
    const command = pinMarkerHtml('command');
    expect(command).toContain('hm-pin--command');
    expect(command).toContain('<span>Comando</span>');
    expect(pinMarkerHtml(null)).toContain('hm-pin--draft');
  });
});
