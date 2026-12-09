import { describe, expect, it } from 'vitest';
import { PIN_LABEL, PINS_KEY, loadPins, parseCoord, pinMarkerHtml, savePins, type Pin } from './pins';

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

describe('pontos marcados no mapa (equipe de combate e centro de comando)', () => {
  it('guarda os pontos neste aparelho e lê de volta na próxima visita', () => {
    const storage = memoryStorage();
    const pins: Pin[] = [
      { id: 'a', lat: -3.1, lon: -60.02, kind: 'team' },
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
        { id: 'fora', lat: 120, lon: -50, kind: 'team' },
        { lat: -10, lon: -50, kind: 'team' },
      ]),
    );
    expect(loadPins(storage).map((p) => p.id)).toEqual(['ok']);
  });

  it('um ponto marcado antes como "frente de combate" volta como equipe de combate', () => {
    const storage = memoryStorage();
    storage.setItem(PINS_KEY, JSON.stringify([{ id: 'antigo', lat: -10, lon: -50, kind: 'front' }]));
    expect(loadPins(storage)).toEqual([{ id: 'antigo', lat: -10, lon: -50, kind: 'team' }]);
  });

  it('dá nome a cada tipo', () => {
    expect(PIN_LABEL.team).toBe('Equipe de combate');
    expect(PIN_LABEL.command).toBe('Centro de comando');
  });

  it('lê a latitude e a longitude digitadas, com vírgula ou ponto, e recusa o que estiver fora do mapa', () => {
    expect(parseCoord('-3,10123', 90)).toBe(-3.10123);
    expect(parseCoord(' -60.025 ', 180)).toBe(-60.025);
    expect(parseCoord('95', 90)).toBeNull();
    expect(parseCoord('-181', 180)).toBeNull();
    expect(parseCoord('', 90)).toBeNull();
    expect(parseCoord('abc', 90)).toBeNull();
  });

  it('desenha a equipe com o capacete e o comando com a bandeira, cada um com a etiqueta', () => {
    const team = pinMarkerHtml('team');
    expect(team).toContain('hm-pin--team');
    expect(team).toContain('<span>Equipe</span>');
    const command = pinMarkerHtml('command');
    expect(command).toContain('hm-pin--command');
    expect(command).toContain('<span>Comando</span>');
    expect(pinMarkerHtml(null)).toContain('hm-pin--draft');
  });
});
