// Pontos que a pessoa marca no mapa: arrasta o pino até o lugar (ou digita a latitude e a longitude) e diz o que ele
// é, uma equipe de combate em campo ou o centro de comando. Cada ponto tem um nome ou número e recebe atualizações
// (hora, status, ação ou comentário). Fora de uma operação, tudo fica só neste aparelho; numa operação (operation.ts),
// os pontos e as atualizações vão para o servidor e chegam às outras equipes.
import { iconSvg } from '../ui/icons';
import { cleanFields, type ReportFields } from './reportFields';

/** A frente prevista é onde o comando espera que o fogo chegue (RFC 0005); só o comando marca. */
export type PinKind = 'team' | 'command' | 'planned_front';

export const PIN_LABEL: Record<PinKind, string> = { team: 'Equipe de combate', command: 'Centro de comando', planned_front: 'Frente prevista' };

/** Situação do combate no ponto, na atualização. */
export type PinStatus = 'a_caminho' | 'em_combate' | 'controlado' | 'extinto' | 'falso_alarme';

export const STATUS_LABEL: Record<PinStatus, string> = {
  a_caminho: 'A caminho',
  em_combate: 'Em combate',
  controlado: 'Controlado',
  extinto: 'Extinto',
  falso_alarme: 'Falso alarme',
};

/** Uma atualização do ponto: a hora (ISO, UTC), o status (se mudou) e a ação ou comentário da equipe. */
export interface PinUpdate {
  at: string;
  status: PinStatus | null;
  text: string;
  /** Na operação: o id do informe (o mesmo no servidor) e a equipe que mandou. */
  id?: string;
  team?: string;
  /** Os campos de um toque do informe (comportamento do fogo, tamanho, o que está ameaçado…). */
  fields?: ReportFields;
}

export interface Pin {
  id: string;
  lat: number;
  lon: number;
  kind: PinKind;
  /** Nome ou número da equipe ou do posto ("Equipe 3", "Brigada Alfa"). */
  name?: string;
  updates?: PinUpdate[];
  /** Ponto de uma operação compartilhada: a operação e a equipe que lançou. Sem isso, o ponto é só deste aparelho. */
  op?: { id: string; teamId: string; team: string };
}

/** Até onde vão o nome (cabe na etiqueta do mapa) e o texto de uma atualização. */
export const NAME_MAX = 40;
export const UPDATE_MAX = 280;

function toUpdate(value: unknown): PinUpdate | null {
  const u = value as { at?: unknown; status?: unknown; text?: unknown; id?: unknown; team?: unknown; fields?: unknown } | null;
  if (typeof u?.at !== 'string' || !Number.isFinite(Date.parse(u.at)) || typeof u.text !== 'string') return null;
  if (u.status !== null && !(typeof u.status === 'string' && u.status in STATUS_LABEL)) return null;
  const update: PinUpdate = { at: u.at, status: u.status as PinStatus | null, text: u.text.slice(0, UPDATE_MAX) };
  if (typeof u.id === 'string') update.id = u.id;
  if (typeof u.team === 'string') update.team = u.team;
  const fields = cleanFields(u.fields);
  if (fields) update.fields = fields;
  return update;
}

export const PINS_KEY = 'firesync.pinos';

/** Um ponto salvo; o tipo "frente de combate" da primeira versão volta como equipe de combate. */
function toPin(value: unknown): Pin | null {
  const p = value as { id?: unknown; lat?: unknown; lon?: unknown; kind?: unknown; name?: unknown; updates?: unknown; op?: unknown } | null;
  if (typeof p?.id !== 'string' || typeof p.lat !== 'number' || Math.abs(p.lat) > 90) return null;
  if (typeof p.lon !== 'number' || Math.abs(p.lon) > 180) return null;
  const kind = p.kind === 'front' ? 'team' : p.kind;
  if (kind !== 'team' && kind !== 'command' && kind !== 'planned_front') return null;
  const pin: Pin = { id: p.id, lat: p.lat, lon: p.lon, kind };
  if (typeof p.name === 'string' && p.name.trim()) pin.name = p.name.trim().slice(0, NAME_MAX);
  if (Array.isArray(p.updates)) pin.updates = p.updates.map(toUpdate).filter((u): u is PinUpdate => u !== null);
  const op = p.op as { id?: unknown; teamId?: unknown; team?: unknown } | undefined;
  if (typeof op?.id === 'string' && typeof op.teamId === 'string' && typeof op.team === 'string') pin.op = { id: op.id, teamId: op.teamId, team: op.team };
  return pin;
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

/** Uma atualização nova no fim da lista, com a hora em que foi registrada. Não muda o ponto recebido. */
export function addUpdate(pin: Pin, update: { status: PinStatus | null; text: string; fields?: ReportFields }, at: string): Pin {
  const next: PinUpdate = { at, status: update.status, text: update.text.trim().slice(0, UPDATE_MAX) };
  if (update.fields) next.fields = update.fields;
  return { ...pin, updates: [...(pin.updates ?? []), next] };
}

/** O último status registrado no ponto (a atualização mais nova que trouxe um), ou null. */
export function pinStatus(pin: Pick<Pin, 'updates'>): PinStatus | null {
  return [...(pin.updates ?? [])].reverse().find((u) => u.status !== null)?.status ?? null;
}

/** O nome que o mapa mostra: o dado pela pessoa ou, sem ele, o tipo em uma palavra. */
export function pinName(pin: Pick<Pin, 'kind' | 'name'>): string {
  return pin.name?.trim() || { team: 'Equipe', command: 'Comando', planned_front: 'Frente' }[pin.kind];
}

const escape = (text: string) => text.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

/** Gota do pino, como a do Maps (32 x 42, a ponta embaixo no meio). */
export const PIN_DROP_SIZE: [number, number] = [32, 42];
const DROP =
  '<svg class="hm-pin__drop" viewBox="0 0 32 42" width="32" height="42" aria-hidden="true"><path d="M16 1.5C8 1.5 1.5 7.8 1.5 15.6 1.5 26 16 40.5 16 40.5S30.5 26 30.5 15.6C30.5 7.8 24 1.5 16 1.5z"/></svg>';

/** Ícone no mapa (L.divIcon): a gota com o capacete (equipe) ou a bandeira (comando), e embaixo o nome e o último
 * status; sem tipo ainda, a gota azul do pino novo. */
export function pinMarkerHtml(pin: Pick<Pin, 'kind' | 'name' | 'updates'> | null): string {
  if (pin === null) return `<div class="hm-pin hm-pin--draft">${DROP}<span class="hm-pin__dot"></span></div>`;
  const icon = iconSvg(({ team: 'hard-hat', command: 'flag', planned_front: 'flame' } as const)[pin.kind], 16);
  const status = pinStatus(pin);
  const label = escape(pinName(pin) + (status ? ` · ${STATUS_LABEL[status]}` : ''));
  return `<div class="hm-pin hm-pin--${pin.kind}" title="${PIN_LABEL[pin.kind]}">${DROP}<span class="hm-pin__icon">${icon}</span><span class="hm-pin__label">${label}</span></div>`;
}
