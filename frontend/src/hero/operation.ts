// Operação compartilhada (RFC 0005): o comandante cria, cada equipe entra com o código dela (pelo link, pelo QR do
// link ou digitando) e os pontos e atualizações vão para o servidor e voltam para os outros celulares da operação.
// Aqui ficam a sessão no aparelho, o link de entrada, a fila de envio e a junção do que chega do servidor.
import { opsFile, opsRequest } from '../api/client';
import { compactReportId } from './compact';
import { cleanFields, type ReportFields } from './reportFields';
import type { Pin, PinKind, PinStatus, PinUpdate } from './pins';

export type OpRole = 'command' | 'crew';

export interface OpTeam {
  id: string;
  name: string;
  role: OpRole;
}

export interface OpSession {
  operation: { id: string; name: string };
  team: OpTeam;
  token: string;
  /** Quando o comando encerrou (ISO): o mapa para de consultar e só o relatório continua, por 90 dias. */
  closed?: string;
  /** Se o servidor manda o relatório por e-mail (guardado ao encerrar, quando não há mais consulta). */
  reportEmail?: boolean;
}

export const SESSION_KEY = 'firesync.operacao';
export const OUTBOX_KEY = 'firesync.operacao.fila';

const isText = (value: unknown): value is string => typeof value === 'string' && value !== '';

export function loadSession(storage: Storage): OpSession | null {
  try {
    const s = JSON.parse(storage.getItem(SESSION_KEY) ?? 'null') as OpSession | null;
    const ok = isText(s?.token) && isText(s?.operation?.id) && isText(s?.operation?.name) && isText(s?.team?.id);
    return ok && isText(s!.team.name) && (s!.team.role === 'command' || s!.team.role === 'crew') ? s : null;
  } catch {
    return null;
  }
}

export function saveSession(storage: Storage, session: OpSession | null): void {
  if (session) storage.setItem(SESSION_KEY, JSON.stringify(session));
  else storage.removeItem(SESSION_KEY);
}

/** O código do link de entrada. Ele vai depois do #, que o navegador não manda ao servidor nem guarda nos logs. */
export function codeFromHash(hash: string): string | null {
  const match = /^#entrar=([A-Za-z0-9 -]{8,12})$/.exec(hash);
  return match ? match[1] : null;
}

export const joinLink = (origin: string, path: string, code: string) => `${origin}${path}#entrar=${code.replace(/\s/g, '')}`;

export const inviteText = (operation: string, team: string, code: string, link: string) =>
  `firesync · operação ${operation}\nEntre como ${team}: toque no link ou digite o código ${code}.\n${link}`;

export const whatsappUrl = (text: string) => `https://wa.me/?text=${encodeURIComponent(text)}`;

// ---- Fila de envio: o que mudou neste celular e ainda não chegou ao servidor. ----

export interface OpPoint {
  id: string;
  type: PinKind;
  name?: string;
  lat: number;
  lon: number;
  at: string;
}

export type OpReport = {
  id: string;
  point_id: string;
  at: string;
  status?: PinStatus;
  text?: string;
} & ReportFields;

export interface Outbox {
  points: Record<string, OpPoint>;
  reports: Record<string, OpReport>;
  /** Informes de outras equipes lidos no QR (ou colados), na linha F1 (compact.ts), pelo id do informe. */
  compact: Record<string, string>;
}

export const emptyOutbox: Outbox = { points: {}, reports: {}, compact: {} };

/** Quantos itens esperam para subir. */
export const waitingCount = (outbox: Outbox) =>
  Object.keys(outbox.points).length + Object.keys(outbox.reports).length + Object.keys(outbox.compact).length;

/** O ponto na fila com a posição, o nome e a hora mais novos; mandar de novo o mesmo id não duplica no servidor. */
export function queuePoint(outbox: Outbox, pin: Pin, at: string): Outbox {
  const point: OpPoint = { id: pin.id, type: pin.kind, lat: pin.lat, lon: pin.lon, at };
  if (pin.name?.trim()) point.name = pin.name.trim();
  return { ...outbox, points: { ...outbox.points, [pin.id]: point } };
}

export function queueReport(outbox: Outbox, pointId: string, update: PinUpdate & { id: string }): Outbox {
  const report: OpReport = { id: update.id, point_id: pointId, at: update.at };
  if (update.status) report.status = update.status;
  if (update.text.trim()) report.text = update.text.trim();
  Object.assign(report, update.fields);
  return { ...outbox, reports: { ...outbox.reports, [update.id]: report } };
}

/** As linhas F1 lidas de outro celular; a mesma linha lida duas vezes entra uma vez. */
export function queueRelay(outbox: Outbox, lines: string[]): Outbox {
  return { ...outbox, compact: { ...outbox.compact, ...Object.fromEntries(lines.map((line) => [compactReportId(line), line])) } };
}

/** O próximo lote (os pontos antes, porque o informe precisa do ponto no servidor), ou null com a fila vazia. */
export function batchOf(outbox: Outbox, max = 200): { points: OpPoint[]; reports: OpReport[]; compact: string[] } | null {
  const points = Object.values(outbox.points).slice(0, max);
  const reports = Object.values(outbox.reports).slice(0, max - points.length);
  const compact = Object.values(outbox.compact).slice(0, max - points.length - reports.length);
  return points.length + reports.length + compact.length ? { points, reports, compact } : null;
}

export interface SyncResult {
  server_time: string;
  accepted: string[];
  rejected: { id: string | null; reason: string }[];
}

/**
 * Tira da fila o que o servidor respondeu: o aceito entrou, e o recusado não adianta mandar de novo. Se o item mudou
 * enquanto o lote ia (`sent` é a fila do envio), a mudança nova fica para o próximo lote.
 */
export function afterSync(outbox: Outbox, result: SyncResult, sent: Outbox = outbox): Outbox {
  const done = new Set([...result.accepted, ...result.rejected.map((item) => item.id ?? '')]);
  const keep = <T>(items: Record<string, T>, before: Record<string, T>) =>
    Object.fromEntries(Object.entries(items).filter(([id, item]) => !done.has(id) || before[id] !== item));
  return { points: keep(outbox.points, sent.points), reports: keep(outbox.reports, sent.reports), compact: keep(outbox.compact, sent.compact) };
}

export function loadOutbox(storage: Storage): Outbox {
  try {
    const saved = JSON.parse(storage.getItem(OUTBOX_KEY) ?? 'null') as Outbox | null;
    return saved && typeof saved.points === 'object' && typeof saved.reports === 'object' && !Array.isArray(saved)
      ? { points: saved.points ?? {}, reports: saved.reports ?? {}, compact: saved.compact ?? {} }
      : emptyOutbox;
  } catch {
    return emptyOutbox;
  }
}

export function saveOutbox(storage: Storage, outbox: Outbox): void {
  storage.setItem(OUTBOX_KEY, JSON.stringify(outbox));
}

// ---- O que chega do servidor ----

export interface OpState {
  server_time: string;
  teams: OpTeam[];
  points: { id: string; team_id: string; type: PinKind; name: string | null; lat: number; lon: number; at: string; received_at: string }[];
  reports: ({ id: string; point_id: string; team_id: string; at: string; received_at: string; status?: PinStatus; text?: string } & ReportFields)[];
  /** O servidor tem e-mail ligado (RESEND_API_KEY); sem ele, o relatório é só para baixar. */
  report_email?: boolean;
}

/**
 * Junta o estado do servidor aos pontos do aparelho. O ponto que mudou aqui e ainda está na fila fica como está aqui;
 * as atualizações entram pelo id, sem repetir, com os campos do informe.
 */
export function mergeState(pins: Pin[], state: OpState, operationId: string, outbox: Outbox): Pin[] {
  const teams = new Map(state.teams.map((team) => [team.id, team.name]));
  const byId = new Map(pins.map((pin) => [pin.id, pin]));
  const added: Pin[] = [];
  for (const point of state.points) {
    const current = byId.get(point.id);
    if (current && outbox.points[point.id]) continue;
    const next: Pin = {
      id: point.id,
      lat: point.lat,
      lon: point.lon,
      kind: point.type,
      op: { id: operationId, teamId: point.team_id, team: teams.get(point.team_id) ?? '' },
      updates: current?.updates ?? [],
    };
    if (point.name) next.name = point.name;
    if (!current) added.push(next);
    byId.set(point.id, next);
  }
  for (const report of state.reports) {
    const pin = byId.get(report.point_id);
    if (!pin || pin.updates?.some((update) => update.id === report.id)) continue;
    const update: PinUpdate = { id: report.id, at: report.at, status: report.status ?? null, text: report.text ?? '', team: teams.get(report.team_id) ?? '' };
    const fields = cleanFields(report);
    if (fields) update.fields = fields;
    byId.set(pin.id, { ...pin, updates: [...(pin.updates ?? []), update].sort((a, b) => Date.parse(a.at) - Date.parse(b.at)) });
  }
  return [...pins.map((pin) => byId.get(pin.id)!), ...added.map((pin) => byId.get(pin.id)!)];
}

/** O ponto só deste aparelho, qualquer um muda; o da operação, a equipe que lançou e o comando (como no servidor). */
export function canEdit(pin: Pin, session: OpSession | null): boolean {
  if (!pin.op) return true;
  return session !== null && (session.team.role === 'command' || session.team.id === pin.op.teamId);
}

// ---- Rotas /api/v1/ops (docs/api.md) ----

export interface Joined {
  operation: { id: string; name: string };
  team: OpTeam;
  token: string;
  code?: string;
}

const op = (session: OpSession) => `/api/v1/ops/${encodeURIComponent(session.operation.id)}`;

export const operationApi = {
  create: (name: string) => opsRequest<Joined>('/api/v1/ops', { method: 'POST', body: { name } }),
  join: (code: string) => opsRequest<Joined>('/api/v1/ops/entrar', { method: 'POST', body: { code } }),
  teams: (s: OpSession) => opsRequest<{ teams: OpTeam[] }>(`${op(s)}/equipes`, { method: 'GET', token: s.token }),
  addTeam: (s: OpSession, name: string, role: OpRole) =>
    opsRequest<{ team: OpTeam; code: string }>(`${op(s)}/equipes`, { method: 'POST', token: s.token, body: { name, role } }),
  rotate: (s: OpSession, teamId: string) =>
    opsRequest<{ team: OpTeam; code: string }>(`${op(s)}/equipes/${encodeURIComponent(teamId)}/trocar`, { method: 'POST', token: s.token }),
  state: (s: OpSession, since: string | null) =>
    opsRequest<OpState>(`${op(s)}/estado${since ? `?desde=${encodeURIComponent(since)}` : ''}`, { method: 'GET', token: s.token }),
  send: (s: OpSession, batch: { points: OpPoint[]; reports: OpReport[]; compact: string[] }) =>
    opsRequest<SyncResult>(`${op(s)}/lote`, { method: 'POST', token: s.token, body: batch }),
  report: (s: OpSession, kind: 'pdf' | 'csv') => opsFile(`${op(s)}/relatorio.${kind}`, s.token),
  email: (s: OpSession, to: string[]) => opsRequest<{ sent: number }>(`${op(s)}/relatorio/email`, { method: 'POST', token: s.token, body: { to } }),
  close: (s: OpSession) => opsRequest<{ closed_at: string; delete_after: string }>(`${op(s)}/encerrar`, { method: 'POST', token: s.token }),
};

export type OperationApi = typeof operationApi;
