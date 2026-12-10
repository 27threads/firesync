import { describe, expect, it } from 'vitest';
import { PIN_LABEL, PINS_KEY, STATUS_LABEL, addUpdate, loadPins, parseCoord, pinMarkerHtml, pinName, pinStatus, savePins, type Pin } from './pins';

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

  it('desenha o pino em gota, como no Maps: a equipe com o capacete, o comando com a bandeira, e o nome embaixo', () => {
    const team = pinMarkerHtml({ kind: 'team' });
    expect(team).toContain('hm-pin--team');
    expect(team).toContain('hm-pin__drop');
    expect(team).toContain('<span class="hm-pin__label">Equipe</span>');
    const command = pinMarkerHtml({ kind: 'command', name: 'Posto Rio Preto' });
    expect(command).toContain('hm-pin--command');
    expect(command).toContain('<span class="hm-pin__label">Posto Rio Preto</span>');
    expect(pinMarkerHtml(null)).toContain('hm-pin--draft');
  });

  // Pedido do Weberson (09/12/2026): as equipes têm nome ou número, e cada ponto recebe atualizações com a hora, a ação
  // ou o comentário da equipe e o status.
  it('o nome dado ao ponto (número ou nome) aparece no mapa, sem virar HTML', () => {
    expect(pinName({ kind: 'team', name: '  Equipe 3 ' })).toBe('Equipe 3');
    expect(pinName({ kind: 'team', name: '' })).toBe('Equipe');
    expect(pinName({ kind: 'command' })).toBe('Comando');
    expect(pinMarkerHtml({ kind: 'team', name: '<b>7</b>' })).toContain('&#60;b&#62;7');
  });

  it('cada atualização guarda a hora, o status e a ação ou comentário; o mapa mostra o último status junto do nome', () => {
    const pin: Pin = { id: 'a', lat: -3, lon: -60, kind: 'team', name: 'Brigada 2' };
    const one = addUpdate(pin, { status: 'a_caminho', text: 'Saindo da base' }, '2026-12-09T13:00:00Z');
    const two = addUpdate(one, { status: null, text: '  Aceiro de 200 m pronto na face norte ' }, '2026-12-09T14:30:00Z');
    expect(two.updates).toEqual([
      { at: '2026-12-09T13:00:00Z', status: 'a_caminho', text: 'Saindo da base' },
      { at: '2026-12-09T14:30:00Z', status: null, text: 'Aceiro de 200 m pronto na face norte' },
    ]);
    expect(pin.updates).toBeUndefined();
    expect(pinStatus(two)).toBe('a_caminho');
    expect(pinStatus(addUpdate(two, { status: 'em_combate', text: '' }, '2026-12-09T15:00:00Z'))).toBe('em_combate');
    expect(pinStatus(pin)).toBeNull();
    expect(pinMarkerHtml(two)).toContain('<span class="hm-pin__label">Brigada 2 · A caminho</span>');
    expect(Object.values(STATUS_LABEL)).toEqual(['A caminho', 'Em combate', 'Controlado', 'Extinto', 'Falso alarme']);
  });

  it('a atualização guarda os campos do informe; a frente prevista é um tipo de ponto', () => {
    const pin: Pin = { id: 'f', lat: -3, lon: -60, kind: 'planned_front' };
    const next = addUpdate(pin, { status: null, text: '', fields: { size: '10_100' } }, '2026-12-09T13:00:00Z');
    expect(next.updates).toEqual([{ at: '2026-12-09T13:00:00Z', status: null, text: '', fields: { size: '10_100' } }]);
    const storage = memoryStorage();
    savePins(storage, [next]);
    storage.setItem(PINS_KEY, storage.getItem(PINS_KEY)!.replace('"size":"10_100"', '"size":"10_100","pessoas":3'));
    expect(loadPins(storage)).toEqual([next]);
    expect(pinMarkerHtml(next)).toContain('hm-pin--planned_front');
    expect(pinName(next)).toBe('Frente');
  });

  it('guarda o nome e as atualizações e lê de volta; o que estiver estragado fica de fora', () => {
    const storage = memoryStorage();
    storage.setItem(
      PINS_KEY,
      JSON.stringify([
        {
          id: 'a',
          lat: -3,
          lon: -60,
          kind: 'team',
          name: 'Equipe 12 com um nome comprido demais para caber no mapa',
          updates: [
            { at: '2026-12-09T13:00:00Z', status: 'em_combate', text: 'ok' },
            { at: 'ontem', status: 'em_combate', text: 'sem hora' },
            { at: '2026-12-09T14:00:00Z', status: 'dormindo', text: 'status que não existe' },
            { at: '2026-12-09T15:00:00Z', status: null, text: 'só comentário' },
          ],
        },
      ]),
    );
    const [p] = loadPins(storage);
    expect(p!.name).toHaveLength(40);
    expect(p!.updates!.map((u) => u.text)).toEqual(['ok', 'só comentário']);
  });
});
