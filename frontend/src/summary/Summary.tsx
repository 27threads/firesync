import { useEffect, useState, type ReactNode } from 'react';
import type { CalendarResponse, RecentWindow } from '../api/types';
import { MONTH_NAMES } from '../calendar/calendarModel';
import { formatCount, formatDayRange, formatShare, formatSignedPct, formatUpdatedAt, formatWindowValue } from '../format';
import type { ResultState } from '../state/explorerModel';
import { RangeStrip } from './RangeStrip';
import { compareToTypical } from './summaryModel';

interface SummaryProps {
  shown: { data: CalendarResponse; isDemo: boolean } | null;
  result: ResultState;
}

interface ResultNoticeProps {
  shown: { data: CalendarResponse; isDemo: boolean } | null;
  result: ResultState;
  stale: boolean;
  periodIgnoredInDemo: boolean;
  onRetry: () => void;
}

const VERDICT = {
  above: 'Acima da faixa típica',
  within: 'Dentro da faixa típica',
  below: 'Abaixo da faixa típica',
} as const;

function dayLabel(iso: string): string {
  const [y, m, d] = iso.split('-').map(Number);
  return `${d} ${MONTH_NAMES[m - 1]} ${y}`;
}

function WindowCard({ title, window, secondary = false }: { title: string; window: RecentWindow; secondary?: boolean }) {
  return (
    <section className={`window-card${secondary ? ' window-card--secondary' : ''}`} aria-label={title}>
      <p className="window-card__label">
        {title} · {formatDayRange(window.start, window.end)}
      </p>
      <div className="window-card__figures">
        <span>
          <span className="window-card__value">{formatCount(window.detections)}</span>{' '}
          <span className="window-card__unit">detecções</span>
        </span>
        <span className="window-card__diff">
          {window.difference_pct === null ? 'Sem mediana típica para comparar' : `${formatSignedPct(window.difference_pct)} em relação ao típico`}
        </span>
      </div>
      <RangeStrip window={window} compact={secondary} />
      <p className="window-card__note">
        Típico para estas datas: {formatWindowValue(window.typical_p25)}–{formatWindowValue(window.typical_p75)}, mediana{' '}
        {formatWindowValue(window.typical_median)} (P25–P75 de {formatCount(window.n_windows)} janelas em ±15 dias, {window.n_years} anos).
        {!secondary && window.high_share !== null && (
          <>
            {' '}
            {formatCount(window.n_high)} detecções fortes ({formatShare(window.high_share)}).
          </>
        )}
      </p>
    </section>
  );
}

function RetryButton({ onRetry, waitSeconds }: { onRetry: () => void; waitSeconds: number | null }) {
  const [remaining, setRemaining] = useState(waitSeconds ?? 0);
  useEffect(() => {
    if (!waitSeconds) return;
    setRemaining(waitSeconds);
    const timer = window.setInterval(() => setRemaining((s) => Math.max(0, s - 1)), 1000);
    return () => window.clearInterval(timer);
  }, [waitSeconds]);
  return (
    <div className="notice__actions">
      <button type="button" className="btn btn--quiet" onClick={onRetry} disabled={remaining > 0}>
        {remaining > 0 ? `Tentar de novo em ${remaining} s` : 'Tentar de novo'}
      </button>
    </div>
  );
}

/** Erro, área fora da cobertura, demonstração ou dado velho: fica à vista, acima do calendário. */
export function ResultNotice({ shown, result, stale, periodIgnoredInDemo, onRetry }: ResultNoticeProps) {
  let notice: ReactNode = null;
  if (result.kind === 'error') {
    notice = (
      <div className="notice notice--alert" role="alert">
        {result.message}
        <RetryButton onRetry={onRetry} waitSeconds={null} />
      </div>
    );
  } else if (result.kind === 'rate_limited') {
    notice = (
      <div className="notice notice--alert" role="alert">
        {result.message}
        <RetryButton onRetry={onRetry} waitSeconds={result.retryAfter} />
      </div>
    );
  } else if (result.kind === 'no_coverage') {
    notice = (
      <p className="notice" role="status">
        {result.message} Fora da cobertura não há registro para comparar, o que é diferente de zero detecções.
      </p>
    );
  } else if (result.kind === 'api_unavailable') {
    notice = (
      <div className="notice notice--demo" role="status">
        A API está indisponível, então os números abaixo são dados de demonstração da área de exemplo, e não da sua seleção.
        <RetryButton onRetry={onRetry} waitSeconds={null} />
      </div>
    );
  } else if (shown?.isDemo && result.kind !== 'loading') {
    notice = (
      <p className="notice notice--demo" role="note">
        Dados de demonstração: valores ilustrativos do exemplo do contrato da API, para explorar a ferramenta sem a API.
        {periodIgnoredInDemo && ' A demonstração mostra sempre o período inteiro; mudar o período precisa da API.'}
      </p>
    );
  } else if (stale) {
    notice = (
      <p className="notice notice--alert" role="alert">
        Os dados podem estar desatualizados (mais de 6 horas).
      </p>
    );
  }
  return notice;
}

/** A comparação com o usual da época: contexto da área, não alerta (decisão de 09/12/2026). */
export function Summary({ shown, result }: SummaryProps) {
  const hasData = shown !== null && (result.kind === 'ready' || result.kind === 'demo' || result.kind === 'api_unavailable' || result.kind === 'loading');
  const data = shown?.data;
  const last = data?.months[data.months.length - 1];
  const status = data ? compareToTypical(data.recent.last_7_days) : null;

  return (
    <aside className={`summary${result.kind === 'loading' ? ' is-loading' : ''}`} aria-label="Os últimos dias comparados ao usual da época" aria-busy={result.kind === 'loading'}>
      {shown?.isDemo && hasData && (
        <div className="summary__head">
          <span className="chip chip--demo">Dados de demonstração</span>
        </div>
      )}

      {result.kind === 'loading' && (
        <p className="visually-hidden" role="status">
          Carregando o histórico desta área…
        </p>
      )}

      {hasData && data && status && (
        <>
          <p className="summary__verdict">
            <strong>{VERDICT[status]}</strong> para estas datas, com dados até {dayLabel(data.recent.data_through)}.
          </p>
          <WindowCard title="Últimos 7 dias" window={data.recent.last_7_days} />
          <WindowCard title="Mês até agora" window={data.recent.month_to_date} secondary />
          <div className="summary__meta">
            <p>Atualizado em {formatUpdatedAt(data.meta.updated_at)}</p>
            {last?.provisional && <p>Os dias recentes vêm de dados em tempo quase real e são provisórios.</p>}
            {last?.incomplete && <p>O mês atual ainda está incompleto.</p>}
            {data.coverage?.status === 'partial' && (
              <p>
                Cobertura parcial: {formatShare(data.coverage.covered_fraction)} desta área tem cobertura; os números usam só essa parte.
                {data.coverage.message ? ` ${data.coverage.message}` : ''}
              </p>
            )}
            {data.area && (
              <p>
                {formatCount(data.area.area_km2)} km² · {data.area.biomes.map((b) => `${b.name} ${formatShare(b.fraction)}`).join(', ')}
              </p>
            )}
          </div>
        </>
      )}
    </aside>
  );
}
