import type { CalendarResponse } from '../api/types';
import { MONTH_NAMES } from '../calendar/calendarModel';
import { formatCount, formatDayRange, formatWindowValue } from '../format';
import { compareToTypical, completeSeasonality } from '../summary/summaryModel';

// Perguntas e respostas da descoberta guiada. Todo texto sai dos campos da resposta:
// nada de nome de evento, ano famoso ou número escrito à mão.

export interface StoryStep {
  id: 'recent' | 'season' | 'ranking';
  question: string;
  answer: string;
  monthIndex?: number;
  year?: number;
}

const STATUS_PHRASES = {
  above: 'Acima da faixa típica',
  within: 'Dentro da faixa típica',
  below: 'Abaixo da faixa típica',
} as const;

function recentStep(data: CalendarResponse): StoryStep {
  const w = data.recent.last_7_days;
  const status = compareToTypical(w);
  return {
    id: 'recent',
    question: 'Os últimos 7 dias estão fora do comum para esta época?',
    answer:
      `${STATUS_PHRASES[status]}: ${formatCount(w.detections)} detecções de ${formatDayRange(w.start, w.end)}, ` +
      `contra uma faixa típica de ${formatWindowValue(w.typical_p25)}–${formatWindowValue(w.typical_p75)} ` +
      `nas mesmas datas (P25–P75 de ${formatCount(w.n_windows)} janelas em ${w.n_years} anos).`,
  };
}

function seasonStep(data: CalendarResponse): StoryStep | null {
  const season = completeSeasonality(data.seasonality);
  if (!season) return null;
  const peak = season.reduce((best, m) => (m.median > best.median ? m : best));
  const name = MONTH_NAMES[peak.month_of_year - 1];
  return {
    id: 'season',
    question: 'Em que mês o fogo costuma chegar ao pico aqui?',
    answer:
      `${name} tem a maior mediana: ${formatCount(peak.median)} detecções, ` +
      `entre ${formatCount(peak.min)} e ${formatCount(peak.max)} em ${peak.n_years} anos completos.`,
    monthIndex: peak.month_of_year - 1,
  };
}

function rankingStep(data: CalendarResponse): StoryStep | null {
  const top = data.years.find((y) => y.complete && y.rank === 1);
  if (!top) return null;
  const origin =
    top.source === 'observed_viirs'
      ? 'observado pelo VIIRS'
      : top.source === 'mixed'
        ? 'parte estimado a partir do MODIS, parte observado pelo VIIRS'
        : 'estimado a partir do MODIS';
  const band =
    top.band_low !== null && top.band_high !== null
      ? `, faixa ${formatCount(top.band_low)}–${formatCount(top.band_high)}`
      : '';
  return {
    id: 'ranking',
    question: 'Qual ano teve mais detecções?',
    answer: `${top.year} é o primeiro entre os anos completos: ${formatCount(top.detections)} detecções, ${origin}${band}.`,
    year: top.year,
  };
}

export function buildExampleStory(data: CalendarResponse): StoryStep[] {
  const steps = [recentStep(data), seasonStep(data), rankingStep(data)];
  return steps.filter((s): s is StoryStep => s !== null);
}
