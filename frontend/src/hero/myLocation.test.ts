import { buildFireCard, fromMeLine } from './fireCard';
import { meMarkerHtml, toMyPosition } from './myLocation';
import type { RecentPointProperties } from '../api/types';

describe('minha localização: o mapa vai até onde a pessoa está, sem pedir o papel', () => {
  it('lê a posição do GPS com a precisão e o rumo; parado, o rumo do GPS não vale', () => {
    const coords = { latitude: -5.1, longitude: -42.8, accuracy: 25.4, heading: 90, speed: 3, altitude: null, altitudeAccuracy: null };
    expect(toMyPosition({ coords, timestamp: 1000 } as GeolocationPosition)).toEqual({
      lat: -5.1,
      lon: -42.8,
      accuracyM: 25.4,
      headingDeg: 90,
      time: 1000,
    });
    const still = { ...coords, speed: 0 };
    expect(toMyPosition({ coords: still, timestamp: 1000 } as GeolocationPosition).headingDeg).toBeNull();
    const noHeading = { ...coords, heading: null };
    expect(toMyPosition({ coords: noHeading, timestamp: 1000 } as GeolocationPosition).headingDeg).toBeNull();
  });

  it('a pessoa é um ponto azul "Você", com a seta do rumo quando anda', () => {
    const moving = meMarkerHtml(45);
    expect(moving).toContain('hm-me--you');
    expect(moving).toContain('Você');
    expect(moving).toContain('rotate(45deg)');
    expect(meMarkerHtml(null)).not.toContain('rotate(');
  });

  it('diz a distância e o rumo de você até o fogo', () => {
    const me = { lat: -5, lon: -42 };
    expect(fromMeLine(me, -4.9, -42.1)).toBe('A 15,7 km de você, para noroeste');
    expect(fromMeLine(me, -5.003, -42)).toBe('A 330 m de você, para sul');
  });

  it('com a posição conhecida, o card diz a que distância o fogo está', () => {
    const point: RecentPointProperties = { satellite: 'N20', acquired_utc: '2026-12-09T05:00:00Z', confidence: 'nominal', intensity: 'high', daynight: 'N', frp: 31 };
    const me = { lat: -5, lon: -42 };
    const card = buildFireCard({ point, lat: -4.9, lon: -42.1, now: Date.parse('2026-12-09T15:00:00Z'), me });
    expect(card.sections[0]!.lines).toContain('A 15,7 km de você, para noroeste');
    const without = buildFireCard({ point, lat: -4.9, lon: -42.1, now: Date.parse('2026-12-09T15:00:00Z') });
    expect(without.sections[0]!.lines.some((l) => l.startsWith('A '))).toBe(false);
  });
});
