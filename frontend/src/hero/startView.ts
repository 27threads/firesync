// Como o mapa abre: na primeira visita, o globo com a pergunta da localização (Welcome); depois, direto no mapa, onde a
// pessoa parou. Um link de área (?at=) sempre abre no lugar do link.
import type { PlaceEntry } from './placeSearch';

export const WELCOME_KEY = 'firesync.boasvindas';
export const VIEW_KEY = 'firesync.vista';

/** O que a pessoa escolheu na abertura. */
export type StartChoice = { kind: 'me' } | { kind: 'place'; place: PlaceEntry } | { kind: 'brazil' };

export interface SavedView {
  lat: number;
  lon: number;
  zoom: number;
}

/** O armazenamento do navegador, ou null quando ele está bloqueado. */
export function browserStorage(): Storage | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

/** A sessão do navegador (some ao fechar a aba), ou null quando ela está bloqueada. */
export function browserSession(): Storage | null {
  try {
    return window.sessionStorage;
  } catch {
    return null;
  }
}

const safe = <T,>(job: () => T, fallback: T): T => {
  try {
    return job();
  } catch {
    return fallback;
  }
};

export function shouldWelcome(storage: Storage | null, search: string): boolean {
  if (new URLSearchParams(search).has('at')) return false;
  return safe(() => storage?.getItem(WELCOME_KEY) !== '1', true);
}

export function markWelcomed(storage: Storage | null): void {
  safe(() => storage?.setItem(WELCOME_KEY, '1'), undefined);
}

export function saveView(storage: Storage | null, view: SavedView): void {
  const round = (n: number, digits: number) => Number(n.toFixed(digits));
  const text = `${round(view.lat, 4)},${round(view.lon, 4)},${round(view.zoom, 1)}`;
  safe(() => storage?.setItem(VIEW_KEY, text), undefined);
}

export function loadView(storage: Storage | null): SavedView | null {
  const text = safe(() => storage?.getItem(VIEW_KEY) ?? null, null);
  const parts = text?.split(',').map(Number);
  if (!parts || parts.length !== 3 || parts.some((n) => !Number.isFinite(n))) return null;
  const [lat, lon, zoom] = parts as [number, number, number];
  if (Math.abs(lat) > 90 || Math.abs(lon) > 180 || zoom < 0 || zoom > 22) return null;
  return { lat, lon, zoom };
}
