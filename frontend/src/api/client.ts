import { buildCalendarRequest } from '../controls/areaPeriodModel';
import { defaultAuditFilenameUtc, parseContentDispositionFilename } from '../export/exportModel';
import type {
  CalendarApiResult,
  CalendarRequest,
  HealthResponse,
  RecentDetectionsParams,
  RecentDetectionsResponse,
  RegionOption,
} from './types';

export { buildCalendarRequest };

export interface AuditPackageDownload {
  blob: Blob;
  filename: string;
}

/** Typed API error carrying contract code, HTTP status, and Retry-After seconds when present. */
export class ApiClientError extends Error {
  readonly status: number;
  readonly code: string;
  readonly retryAfter: number | null;

  constructor(status: number, code: string, retryAfter: number | null, message: string) {
    super(message);
    this.name = 'ApiClientError';
    this.status = status;
    this.code = code;
    this.retryAfter = retryAfter;
  }
}

interface ContractErrorPayload {
  error?: {
    code?: string;
    message?: string;
  };
}

/** Resolves the API base URL from VITE_API_URL (empty = same origin). */
export function getApiBaseUrl(): string {
  const raw = import.meta.env.VITE_API_URL ?? '';
  return raw.trim().replace(/\/+$/, '');
}

function parseRetryAfter(headerValue: string | null): number | null {
  if (!headerValue) return null;
  const parsed = Number.parseInt(headerValue.trim(), 10);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : null;
}

async function parseErrorResponse(response: Response): Promise<ApiClientError> {
  const retryAfter = parseRetryAfter(response.headers.get('retry-after'));
  let code = 'http_error';
  let message = `O pedido falhou com o status ${response.status}.`;

  try {
    const body = (await response.json()) as ContractErrorPayload;
    if (body?.error?.code) code = body.error.code;
    if (body?.error?.message) message = body.error.message;
  } catch {
    // Non-JSON error bodies (e.g. proxy 502/503) fall back to generic HTTP status handling.
  }

  if (response.status === 429) {
    code = code === 'http_error' ? 'rate_limited' : code;
    // A API responde em inglês; a interface fala português, então o aviso de limite é escrito aqui.
    if (code === 'rate_limited') {
      message =
        retryAfter !== null ? `Muitos pedidos seguidos. Tente de novo em ${retryAfter} segundos.` : 'Muitos pedidos seguidos. Tente de novo em instantes.';
    } else if (retryAfter !== null && !message.includes(String(retryAfter))) {
      message = `${message.replace(/\.$/, '')}. Tente de novo em ${retryAfter} segundos.`;
    }
  }

  return new ApiClientError(response.status, code, retryAfter, message);
}

// Past this, a stuck API counts as unavailable (retry button) instead of an endless Loading.
const REQUEST_TIMEOUT_MS = 20_000;

// No AbortSignal.any: Safari before 17.4 (older iPhones) lacks it, and every request would fail there.
function withTimeout(signal?: AbortSignal | null, ms = REQUEST_TIMEOUT_MS): AbortSignal {
  const controller = new AbortController();
  window.setTimeout(() => controller.abort(new DOMException('A API não respondeu a tempo.', 'TimeoutError')), ms);
  if (signal?.aborted) controller.abort(signal.reason);
  signal?.addEventListener('abort', () => controller.abort(signal.reason), { once: true });
  return controller.signal;
}

async function requestJson<T>(path: string, init: RequestInit, timeoutMs = REQUEST_TIMEOUT_MS): Promise<T> {
  const response = await fetch(`${getApiBaseUrl()}${path}`, { ...init, signal: withTimeout(init.signal, timeoutMs) });
  if (!response.ok) {
    throw await parseErrorResponse(response);
  }
  return (await response.json()) as T;
}

/** Pedido às rotas /api/v1/ops do informe de campo: JSON, com a sessão da equipe no cabeçalho Authorization. */
export function opsRequest<T>(path: string, options: { method: 'GET' | 'POST'; body?: unknown; token?: string; signal?: AbortSignal }): Promise<T> {
  const headers: Record<string, string> = {};
  if (options.body !== undefined) headers['Content-Type'] = 'application/json';
  if (options.token) headers.Authorization = `Bearer ${options.token}`;
  return requestJson<T>(path, {
    method: options.method,
    headers,
    body: options.body === undefined ? undefined : JSON.stringify(options.body),
    signal: options.signal,
    cache: 'no-store',
  });
}

/** Arquivo das rotas /api/v1/ops (o relatório da operação): o conteúdo e o nome que a API deu. */
export async function opsFile(path: string, token: string): Promise<AuditPackageDownload> {
  const response = await fetch(`${getApiBaseUrl()}${path}`, {
    method: 'GET',
    headers: { Authorization: `Bearer ${token}` },
    cache: 'no-store',
    signal: withTimeout(null),
  });
  if (!response.ok) throw await parseErrorResponse(response);
  const filename = parseContentDispositionFilename(response.headers.get('content-disposition')) ?? 'firesync-relatorio';
  return { blob: await response.blob(), filename };
}

/** Fetches API health metadata including last_month and updated_at. */
export function fetchHealth(signal?: AbortSignal): Promise<HealthResponse> {
  return requestJson<HealthResponse>('/api/v1/health', { method: 'GET', signal });
}

/** Fetches ready-made selectable regions (biomes) from the API. */
export function fetchRegions(signal?: AbortSignal): Promise<RegionOption[]> {
  return requestJson<RegionOption[]>('/api/v1/regions', { method: 'GET', signal });
}

/** Fetches the harmonized fire calendar (or no-coverage status) for a requested area and period. */
export function fetchCalendar(request: CalendarRequest, signal?: AbortSignal): Promise<CalendarApiResult> {
  return requestJson<CalendarApiResult>('/api/v1/calendar', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(request),
    signal,
  });
}

/** Fetches the audit package ZIP (POST /api/v1/export) for a requested area and period. */
export async function fetchAuditPackage(
  request: CalendarRequest,
  signal?: AbortSignal,
): Promise<AuditPackageDownload> {
  const response = await fetch(`${getApiBaseUrl()}/api/v1/export`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(request),
    signal: withTimeout(signal),
  });
  if (!response.ok) {
    throw await parseErrorResponse(response);
  }
  const filename =
    parseContentDispositionFilename(response.headers.get('content-disposition')) ?? defaultAuditFilenameUtc();
  const blob = await response.blob();
  return { blob, filename };
}

/** Fetches recent fire detections (hexagons or points) for the visible map bounding box. */
export function fetchRecentDetections(
  params: RecentDetectionsParams,
  signal?: AbortSignal,
): Promise<RecentDetectionsResponse> {
  const [west, south, east, north] = params.bbox;
  const hours = params.hours ?? 24;
  const zoom = Math.round(params.zoom);
  const modeParam = params.mode ? `&mode=${encodeURIComponent(params.mode)}` : '';
  const query = `bbox=${west},${south},${east},${north}&hours=${hours}&zoom=${zoom}${modeParam}`;
  return requestJson<RecentDetectionsResponse>(`/api/v1/detections/recent?${query}`, {
    method: 'GET',
    signal,
  });
}
