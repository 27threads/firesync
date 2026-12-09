import { buildFireCard, fromMeLine } from './fireCard';
import { loadRole, meMarkerHtml, ROLE_KEY, ROLE_LABEL, saveRole, toMyPosition } from './myLocation';
import type { RecentPointProperties } from '../api/types';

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
    setItem: (k, v) => void data.set(k, String(v)),
  };
}

describe('minha localização: centro de comando ou equipe em campo', () => {
  it('guarda o papel no aparelho e ignora valor estranho', () => {
    const storage = memoryStorage();
    expect(loadRole(storage)).toBeNull();
    saveRole(storage, 'field');
    expect(loadRole(storage)).toBe('field');
    storage.setItem(ROLE_KEY, 'piloto');
    expect(loadRole(storage)).toBeNull();
    expect(ROLE_LABEL).toEqual({ command: 'Centro de comando', field: 'Equipe em campo' });
  });

  it('lê a posição do GPS com a precisão e o rumo; parado, o rumo do GPS não vale', () => {
    const coords = { latitude: -5.1, longitude: -42.8, accuracy: 25.4, heading: 90, speed: 3, altitude: null, altitudeAccuracy: null };
    expect(toMyPosition({ coords, timestamp: 1000 } as GeolocationPosition, 'field')).toEqual({
      lat: -5.1,
      lon: -42.8,
      accuracyM: 25.4,
      headingDeg: 90,
      role: 'field',
      time: 1000,
    });
    const still = { ...coords, speed: 0 };
    expect(toMyPosition({ coords: still, timestamp: 1000 } as GeolocationPosition, 'field').headingDeg).toBeNull();
    const noHeading = { ...coords, heading: null };
    expect(toMyPosition({ coords: noHeading, timestamp: 1000 } as GeolocationPosition, 'command').headingDeg).toBeNull();
  });

  it('o centro de comando é um posto fixo (quadrado com bandeira); a equipe em campo é um ponto que anda, com a seta do rumo', () => {
    const command = meMarkerHtml('command', null);
    expect(command).toContain('hm-me--command');
    expect(command).toContain('Centro de comando');
    const field = meMarkerHtml('field', 45);
    expect(field).toContain('hm-me--field');
    expect(field).toContain('rotate(45deg)');
    expect(meMarkerHtml('field', null)).not.toContain('rotate(');
  });

  it('diz a distância e o rumo de você até o fogo', () => {
    const me = { lat: -5, lon: -42, role: 'command' as const };
    expect(fromMeLine(me, -4.9, -42.1)).toBe('A 15,7 km do centro de comando, para noroeste');
    expect(fromMeLine({ ...me, role: 'field' }, -5.003, -42)).toBe('A 330 m de você, para sul');
  });

  it('com a posição conhecida, o card diz a que distância o fogo está', () => {
    const point: RecentPointProperties = { satellite: 'N20', acquired_utc: '2026-12-09T05:00:00Z', confidence: 'nominal', intensity: 'high', daynight: 'N', frp: 31 };
    const me = { lat: -5, lon: -42, role: 'field' as const };
    const card = buildFireCard({ point, lat: -4.9, lon: -42.1, now: Date.parse('2026-12-09T15:00:00Z'), me });
    expect(card.sections[0]!.lines).toContain('A 15,7 km de você, para noroeste');
    const without = buildFireCard({ point, lat: -4.9, lon: -42.1, now: Date.parse('2026-12-09T15:00:00Z') });
    expect(without.sections[0]!.lines.some((l) => l.startsWith('A '))).toBe(false);
  });
});
