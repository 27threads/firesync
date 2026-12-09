import { useEffect, useRef, useState } from 'react';
import { MONTH_NAMES } from './calendar/calendarModel';
import type { AreaInput } from './api/types';
import { HERO_AREA_EVENT } from './hero/heroMapModel';
import { HistoryPanel } from './history/HistoryPanel';
import { IndicatorRow } from './summary/IndicatorRow';
import { useExplorer } from './state/useExplorer';
import { ResultNotice, Summary } from './summary/Summary';
import { Verdict } from './summary/Verdict';

function monthLabel(key: string): string {
  const [y, m] = key.split('-').map(Number);
  return `${MONTH_NAMES[m - 1]} ${y}`;
}

// Abaixo do mapa, o contexto da área escolhida nele: a temporada do fogo e, mais escondida, a comparação com o usual da época.
export function App() {
  const ex = useExplorer();
  const [selectedKey, setSelectedKey] = useState<string | null>(null);

  const months = ex.shown?.data.months ?? [];
  const periodLabel = months.length ? `${monthLabel(months[0].month)} – ${monthLabel(months[months.length - 1].month)}` : `${ex.period.start} – ${ex.period.end}`;
  const showingDemoForOtherArea = ex.result.kind === 'api_unavailable' && !ex.selection.isExample;
  const areaLabel = ex.shown?.isDemo ? 'Área de exemplo, bioma Amazônia (dados de demonstração)' : ex.selection.label;

  const selectArea: typeof ex.selectArea = (area, period) => {
    setSelectedKey(null);
    ex.selectArea(area, period);
  };

  // An area chosen on the hero map (region, drawing or coordinates) becomes the explorer's area too.
  const selectAreaRef = useRef(selectArea);
  selectAreaRef.current = selectArea;
  useEffect(() => {
    const onHeroArea = (event: Event) => selectAreaRef.current((event as CustomEvent<AreaInput>).detail);
    window.addEventListener(HERO_AREA_EVENT, onHeroArea);
    return () => window.removeEventListener(HERO_AREA_EVENT, onHeroArea);
  }, []);

  // Mesma condição do resumo: sem erro e sem área fora da cobertura.
  const hasAnswer = ['ready', 'demo', 'api_unavailable', 'loading'].includes(ex.result.kind);

  let statusChip = <span className="chip chip--live">Dados do NASA FIRMS</span>;
  if (ex.result.kind === 'loading') statusChip = <span className="chip chip--muted">Carregando…</span>;
  else if (showingDemoForOtherArea) statusChip = <span className="chip chip--demo">Dados de demonstração, não desta área</span>;
  else if (ex.shown?.isDemo) statusChip = <span className="chip chip--demo">Dados de demonstração</span>;
  else if (ex.result.kind === 'no_coverage') statusChip = <span className="chip chip--muted">Fora da cobertura</span>;
  else if (ex.result.kind === 'error' || ex.result.kind === 'rate_limited') statusChip = <span className="chip chip--muted">Não carregado</span>;

  return (
    <div className="workspace">
      <div className="selection-bar">
        <h2 id="explore-title" className="selection-bar__title">
          A área no mapa
        </h2>
        <dl className="selection-bar__fields">
          <div>
            <dt>Área</dt>
            <dd>{ex.selection.label}</dd>
          </div>
          <div>
            <dt>Período</dt>
            <dd>{periodLabel}</dd>
          </div>
        </dl>
        <div className="selection-bar__status">{statusChip}</div>
      </div>
      <p className="selection-bar__hint">Para mudar a área, escolha uma região, desenhe ou digite coordenadas no mapa.</p>

      {showingDemoForOtherArea && (
        <p className="dark-notice" role="status">
          <strong>API indisponível.</strong> A sua área está marcada no mapa do topo, mas os números abaixo são do exemplo de demonstração.
        </p>
      )}

      <ResultNotice shown={ex.shown} result={ex.result} stale={ex.stale} periodIgnoredInDemo={ex.periodIgnoredInDemo} onRetry={ex.retry} />

      <HistoryPanel
        shown={ex.shown}
        result={ex.result}
        selectedKey={selectedKey}
        onSelectKey={setSelectedKey}
        areaLabel={areaLabel}
        periodLabel={periodLabel}
        request={ex.request}
      />

      {ex.shown && hasAnswer && (
        <details className="usual">
          <summary>Comparado ao usual da época</summary>
          <p className="usual__note">Quanto fogo houve nos últimos dias, ao lado do que costuma haver nestas datas. É contexto da área, não um alerta.</p>
          <Verdict window={ex.shown.data.recent.last_7_days} areaLabel={areaLabel} />
          <IndicatorRow indicators={ex.shown.data.indicators} isDemo={ex.shown.isDemo} />
          <Summary shown={ex.shown} result={ex.result} />
        </details>
      )}
    </div>
  );
}
