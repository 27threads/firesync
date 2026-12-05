import type { Indicators } from '../api/types';
import { formatCount, formatSignedPct } from '../format';

export interface IndicatorTile {
  id: 'total' | 'year' | 'recent';
  label: string;
  value: string;
  detail: string;
}

// Indicadores em destaque (RD06): os números vêm prontos da API; o front só formata.
export function buildIndicators(indicators: Indicators): IndicatorTile[] {
  const tiles: IndicatorTile[] = [
    { id: 'total', label: 'Detecções no período', value: formatCount(indicators.total_detections), detail: 'Na escala do VIIRS' },
  ];
  const year = indicators.latest_complete_year;
  if (year) {
    const reference = year.reference_median === null ? 'sem anos de referência' : `ano típico ${formatCount(year.reference_median)}`;
    tiles.push({
      id: 'year',
      label: `${year.year} comparado a um ano típico`,
      value: formatSignedPct(year.anomaly_pct),
      detail: `${formatCount(year.detections)} detecções; ${reference}`,
    });
  }
  tiles.push({
    id: 'recent',
    label: 'Últimos 7 dias comparados ao típico',
    value: formatSignedPct(indicators.last_7_days_vs_typical_pct),
    detail: 'Mesmas datas, outros anos',
  });
  return tiles;
}
