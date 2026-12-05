import type { RecentWindow } from '../api/types';
import { formatCount, formatWindowValue } from '../format';
import { compareToTypical, type TypicalStatus } from './summaryModel';

export interface Verdict {
  status: TypicalStatus;
  headline: string;
  sentence: string;
}

const HEADLINES: Record<TypicalStatus, string> = {
  above: 'Mais fogo que o usual',
  within: 'Fogo dentro do usual',
  below: 'Menos fogo que o usual',
};

// Modo simples: a mesma régua do cartão dos 7 dias (faixa P25–P75), dita sem termo técnico.
export function buildVerdict(window: RecentWindow): Verdict {
  const status = compareToTypical(window);
  const spots = window.detections === 1 ? 'foco de calor' : 'focos de calor';
  // Arredonda para dentro: um número inteiro está na frase se e só se o veredito dele for "within".
  const low = Math.ceil(window.typical_p25);
  const high = Math.floor(window.typical_p75);
  const usual = low <= high ? `de ${formatCount(low)} a ${formatCount(high)}` : `cerca de ${formatWindowValue(window.typical_median)}`;
  return {
    status,
    headline: HEADLINES[status],
    sentence: `Nos últimos 7 dias, os satélites viram ${formatCount(window.detections)} ${spots} aqui. Uma semana comum nesta época tem ${usual}.`,
  };
}
