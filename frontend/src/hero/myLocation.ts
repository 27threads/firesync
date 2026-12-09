// Onde a pessoa está, pelo GPS do aparelho: um posto fixo para o centro de comando, um ponto que anda para a equipe em
// campo. A posição fica só neste aparelho; o papel escolhido fica guardado para a próxima visita.
import { iconSvg } from '../ui/icons';

export type Role = 'command' | 'field';

export const ROLE_LABEL: Record<Role, string> = { command: 'Centro de comando', field: 'Equipe em campo' };

export const ROLE_KEY = 'firesync.papel';

export function loadRole(storage: Storage): Role | null {
  const value = storage.getItem(ROLE_KEY);
  return value === 'command' || value === 'field' ? value : null;
}

export function saveRole(storage: Storage, role: Role): void {
  storage.setItem(ROLE_KEY, role);
}

export interface MyPosition {
  lat: number;
  lon: number;
  accuracyM: number;
  /** Para onde a pessoa anda (graus, 0 = norte); null parado ou sem bússola. */
  headingDeg: number | null;
  role: Role;
  time: number;
}

export function toMyPosition(p: GeolocationPosition, role: Role): MyPosition {
  const { latitude, longitude, accuracy, heading, speed } = p.coords;
  const moving = heading !== null && Number.isFinite(heading) && (speed ?? 0) > 0.5;
  return { lat: latitude, lon: longitude, accuracyM: accuracy, headingDeg: moving ? heading : null, role, time: p.timestamp };
}

/** Ícone no mapa (L.divIcon): quadrado escuro com bandeira para o comando; ponto azul com seta para a equipe. */
export function meMarkerHtml(role: Role, headingDeg: number | null): string {
  if (role === 'command')
    return `<div class="hm-me hm-me--command" title="${ROLE_LABEL.command}">${iconSvg('flag', 16)}<span>Comando</span></div>`;
  const arrow = headingDeg === null ? '' : `<i class="hm-me__dir" style="transform:rotate(${Math.round(headingDeg)}deg)"></i>`;
  return `<div class="hm-me hm-me--field" title="${ROLE_LABEL.field}">${arrow}<b></b><span>Você</span></div>`;
}
