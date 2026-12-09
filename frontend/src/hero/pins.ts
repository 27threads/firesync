// Pontos que a pessoa marca no mapa: arrasta o pino até o lugar (ou digita a latitude e a longitude) e diz o que ele
// é, uma equipe de combate em campo ou o centro de comando. Os pontos ficam só neste aparelho.
import { iconSvg } from '../ui/icons';

export type PinKind = 'team' | 'command';

export const PIN_LABEL: Record<PinKind, string> = { team: 'Equipe de combate', command: 'Centro de comando' };

export interface Pin {
  id: string;
  lat: number;
  lon: number;
  kind: PinKind;
}

export const PINS_KEY = 'firesync.pinos';

/** Um ponto salvo; o tipo "frente de combate" da primeira versão volta como equipe de combate. */
function toPin(value: unknown): Pin | null {
  const p = value as { id?: unknown; lat?: unknown; lon?: unknown; kind?: unknown } | null;
  if (typeof p?.id !== 'string' || typeof p.lat !== 'number' || Math.abs(p.lat) > 90) return null;
  if (typeof p.lon !== 'number' || Math.abs(p.lon) > 180) return null;
  const kind = p.kind === 'front' ? 'team' : p.kind;
  return kind === 'team' || kind === 'command' ? { id: p.id, lat: p.lat, lon: p.lon, kind } : null;
}

export function loadPins(storage: Storage): Pin[] {
  try {
    const saved: unknown = JSON.parse(storage.getItem(PINS_KEY) ?? '[]');
    return Array.isArray(saved) ? saved.map(toPin).filter((p): p is Pin => p !== null) : [];
  } catch {
    return [];
  }
}

export function savePins(storage: Storage, pins: Pin[]): void {
  storage.setItem(PINS_KEY, JSON.stringify(pins));
}

/** A latitude (max 90) ou a longitude (max 180) digitada, com vírgula ou ponto decimal; null se não servir. */
export function parseCoord(text: string, max: number): number | null {
  const value = Number(text.trim().replace(',', '.'));
  return text.trim() !== '' && Number.isFinite(value) && Math.abs(value) <= max ? value : null;
}

/** Ícone no mapa (L.divIcon): o pino ainda sem tipo, a equipe com o capacete ou o comando com a bandeira. */
export function pinMarkerHtml(kind: PinKind | null): string {
  if (kind === null) return `<div class="hm-pin hm-pin--draft">${iconSvg('map-pin', 24)}</div>`;
  const icon = kind === 'team' ? iconSvg('hard-hat', 16) : iconSvg('flag', 16);
  const label = kind === 'team' ? 'Equipe' : 'Comando';
  return `<div class="hm-pin hm-pin--${kind}" title="${PIN_LABEL[kind]}">${icon}<span>${label}</span></div>`;
}
