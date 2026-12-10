// Informe comprimido (formato F1, docs/api.md): uma linha de até 160 caracteres com o informe e a posição do ponto,
// para passar de um celular a outro por QR sem sinal nenhum, e depois por SMS ou rádio. Quem lê manda a linha com a
// própria sessão; ela conta para a equipe que escreveu. O servidor ignora o informe que já recebeu por outro caminho.
import type { OpReport, Outbox } from './operation';
import type { Pin, PinKind, PinStatus } from './pins';
import { cleanFields, compactFields } from './reportFields';

const VERSION = 'F1';
const MAX = 160;
/** A ordem das opções é a da migration 008: a linha leva a posição, então opção nova só entra no fim. */
const STATUS_ORDER: PinStatus[] = ['a_caminho', 'em_combate', 'controlado', 'extinto', 'falso_alarme'];
const KIND_TOKEN: Record<PinKind, string> = { team: '', command: 'k1', planned_front: 'k2' };
const LINE = /^F1\|[0-9a-f]{6}\|[A-Za-z0-9_-]{22}\|[A-Za-z0-9_-]{22}\|/;

const hexOf = (uuid: string) => uuid.replace(/-/g, '').toLowerCase();

function idToText(uuid: string): string {
  const bytes = hexOf(uuid).match(/../g)!.map((pair) => parseInt(pair, 16));
  return btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function textToId(text: string): string {
  const binary = atob(text.replace(/-/g, '+').replace(/_/g, '/') + '==');
  const hex = [...binary].map((char) => char.charCodeAt(0).toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

/** Graus com até 5 casas, sem zeros sobrando (o servidor aceita -?ddd.ddddd). */
const degrees = (value: number) => String(Number(value.toFixed(5)) || 0);

/** A linha F1 de um informe deste celular (status e campos), com a posição e o tipo do ponto. */
export function compactLine(report: OpReport, point: { lat: number; lon: number; type: PinKind }, teamId: string): string {
  const status = report.status ? [`s${STATUS_ORDER.indexOf(report.status)}`] : [];
  const fields = [...status, ...compactFields(cleanFields(report) ?? {}), KIND_TOKEN[point.type]].filter(Boolean).join('.');
  const seconds = Math.floor(Date.parse(report.at) / 1000).toString(36);
  const head = [VERSION, hexOf(teamId).slice(0, 6), idToText(report.point_id), idToText(report.id), seconds, degrees(point.lat), degrees(point.lon), fields].join('|');
  const text = (report.text ?? '').replace(/\s+/g, ' ').trim();
  return `${head}|${text}`.slice(0, MAX);
}

/** O id do informe de uma linha F1 (o que o servidor devolve em `accepted`). */
export const compactReportId = (line: string) => textToId(line.split('|')[3]);

/** As linhas F1 do que foi lido no QR ou colado (SMS, rádio), e quantas linhas não eram um informe. */
export function readCompact(text: string): { lines: string[]; other: number } {
  const rows = text.split(/\r?\n/).map((row) => row.trim()).filter(Boolean);
  const lines = rows.filter((row) => row.length <= MAX && LINE.test(row));
  return { lines, other: rows.length - lines.length };
}

/** Os informes que esperam sinal, como linhas F1: os deste celular e os que ele recebeu de outros para repassar. */
export function pendingLines(outbox: Outbox, pins: Pin[], teamId: string): string[] {
  const mine = Object.values(outbox.reports).flatMap((report) => {
    const queued = outbox.points[report.point_id];
    const pin = pins.find((item) => item.id === report.point_id);
    const point = queued ?? (pin && { lat: pin.lat, lon: pin.lon, type: pin.kind });
    return point ? [compactLine(report, point, teamId)] : [];
  });
  return [...mine, ...Object.values(outbox.compact)];
}

/** Duas linhas por QR: até ~330 caracteres, um QR que a câmera do celular lê fácil. */
export function qrPages(lines: string[], perPage = 2): string[] {
  const pages: string[] = [];
  for (let start = 0; start < lines.length; start += perPage) pages.push(lines.slice(start, start + perPage).join('\n'));
  return pages;
}
