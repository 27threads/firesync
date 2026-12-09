// Pontos que a pessoa marca no mapa, como no Google Maps: toca no lugar, cai um pino e ela diz o que ele é, uma frente
// de combate ou o centro de comando. Os pontos ficam só neste aparelho.
import { iconSvg } from '../ui/icons';

export type PinKind = 'front' | 'command';

export const PIN_LABEL: Record<PinKind, string> = { front: 'Frente de combate', command: 'Centro de comando' };

export interface Pin {
  id: string;
  lat: number;
  lon: number;
  kind: PinKind;
}

export const PINS_KEY = 'firesync.pinos';

function isPin(value: unknown): value is Pin {
  const p = value as Partial<Pin> | null;
  return (
    typeof p?.id === 'string' &&
    typeof p.lat === 'number' &&
    Math.abs(p.lat) <= 90 &&
    typeof p.lon === 'number' &&
    Math.abs(p.lon) <= 180 &&
    (p.kind === 'front' || p.kind === 'command')
  );
}

export function loadPins(storage: Storage): Pin[] {
  try {
    const saved: unknown = JSON.parse(storage.getItem(PINS_KEY) ?? '[]');
    return Array.isArray(saved) ? saved.filter(isPin) : [];
  } catch {
    return [];
  }
}

export function savePins(storage: Storage, pins: Pin[]): void {
  storage.setItem(PINS_KEY, JSON.stringify(pins));
}

/** Coordenada com vírgula decimal, como se lê no rádio: "-3,10123, -60,02519". */
export function coordText(lat: number, lon: number): string {
  const f = (v: number) => v.toFixed(5).replace('.', ',');
  return `${f(lat)}, ${f(lon)}`;
}

/** Ícone no mapa (L.divIcon): o pino ainda sem tipo, a frente com o fogo ou o comando com a bandeira. */
export function pinMarkerHtml(kind: PinKind | null): string {
  if (kind === null) return `<div class="hm-pin hm-pin--draft">${iconSvg('map-pin', 24)}</div>`;
  const icon = kind === 'front' ? iconSvg('flame', 16) : iconSvg('flag', 16);
  const label = kind === 'front' ? 'Frente' : 'Comando';
  return `<div class="hm-pin hm-pin--${kind}" title="${PIN_LABEL[kind]}">${icon}<span>${label}</span></div>`;
}
