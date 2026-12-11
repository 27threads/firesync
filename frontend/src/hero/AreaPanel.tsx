// Painel "Esta área" (RFC 0007, passo 1): a temporada e o agora do lugar que está na tela, dentro do mapa. Pede à
// API só o período do VIIRS (2012 em diante) e espera o mapa parar antes de pedir de novo.
import { useEffect, useState } from 'react';
import { buildCalendarRequest, fetchCalendar } from '../api/client';
import type { AreaInput, CalendarResponse } from '../api/types';
import { Icon } from '../ui/Icon';
import { recentText, seasonText, type PanelArea } from './areaContext';

/** Primeiro mês do VIIRS: a temporada e o normal saem só de anos observados, sem a conversão do MODIS. */
const SINCE = '2012-01';
/** Espera o mapa parar de se mexer antes de pedir a área de novo (ms). */
const SETTLE_MS = 600;

type State = { kind: 'idle' | 'loading' } | { kind: 'ready'; data: CalendarResponse } | { kind: 'none'; message: string } | { kind: 'error' };

interface Props {
  target: PanelArea;
  onClose: () => void;
  onAllYears: (area: AreaInput, label: string) => void;
}

export function AreaPanel({ target, onClose, onAllYears }: Props) {
  const [state, setState] = useState<State>({ kind: 'idle' });
  const area = 'area' in target ? target.area : null;
  const key = area ? JSON.stringify(area) : '';

  useEffect(() => {
    if (!area) {
      setState({ kind: 'idle' });
      return;
    }
    setState({ kind: 'loading' });
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      fetchCalendar(buildCalendarRequest(area, { start: SINCE }), controller.signal).then(
        (result) => {
          if (result.coverage?.status === 'none' || !('months' in result)) setState({ kind: 'none', message: result.coverage?.message ?? 'Esta área fica fora do Brasil.' });
          else setState({ kind: 'ready', data: result });
        },
        () => !controller.signal.aborted && setState({ kind: 'error' }),
      );
    }, SETTLE_MS);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
    // A área muda de objeto a cada movimento do mapa; a chave só muda quando a área muda de verdade.
  }, [key]);

  const data = state.kind === 'ready' ? state.data : null;
  const years = data?.seasonality[0]?.n_years ?? 0;
  const lastYear = data ? Number(data.meta.last_month.slice(0, 4)) : 0;

  return (
    <section className="hm-area" aria-label="Esta área" aria-live="polite">
      <button type="button" className="hm-panel__close" onClick={onClose} aria-label="Fechar o painel da área">
        <Icon name="x" size={20} />
      </button>
      <h2>Esta área</h2>
      {'need' in target ? (
        <p className="hm-sub">Aproxime o mapa ou busque um lugar para ver o histórico da área.</p>
      ) : (
        <>
          <p className="hm-area__where">{target.label}</p>
          {state.kind === 'loading' && <p className="hm-sub">Carregando o histórico…</p>}
          {state.kind === 'error' && <p className="hm-sub">O histórico não carregou agora. Mexa no mapa para tentar de novo.</p>}
          {state.kind === 'none' && <p className="hm-sub">{state.message}</p>}
          {data && (
            <>
              <p className="hm-area__line">{seasonText(data.seasonality)}</p>
              <p className="hm-area__line">{recentText(data.recent.last_7_days, 'week')}</p>
              <p className="hm-area__line">{recentText(data.recent.month_to_date, 'month')}</p>
              <p className="hm-area__source">
                {years > 0 ? `Temporada: mediana de ${years} anos completos (2012–${lastYear - 1}).` : 'Sem anos completos para a temporada.'} <span>Focos do VIIRS, NASA FIRMS.</span>
              </p>
              <button type="button" className="hm-area__more" onClick={() => area && 'name' in target && onAllYears(area, target.name)}>
                Ver todos os anos desta área
              </button>
            </>
          )}
        </>
      )}
    </section>
  );
}
