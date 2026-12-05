import type { CalendarMonth } from '../api/types';
import { formatCount, formatSignedPct } from '../format';
import { MONTH_NAMES } from './calendarModel';

export interface MonthDescription {
  title: string;
  value: string;
  source: string;
  range: string | null;
  rawCount: string;
  anomaly: string | null;
  flags: string[];
}

function daysInMonth(year: number, monthIndex: number): number {
  return new Date(Date.UTC(year, monthIndex + 1, 0)).getUTCDate();
}

function signedCount(value: number): string {
  const rounded = Math.round(value);
  if (rounded === 0) return '0';
  return `${rounded > 0 ? '+' : '−'}${formatCount(Math.abs(rounded))}`;
}

export function describeMonth(m: CalendarMonth): MonthDescription {
  const [year, monthNumber] = m.month.split('-').map(Number);
  const name = MONTH_NAMES[monthNumber - 1];
  const estimated = m.source === 'estimated_modis';
  const noData = m.missing_days >= daysInMonth(year, monthNumber - 1);

  const flags: string[] = [];
  if (m.missing_days > 0 && !noData) {
    flags.push(`${m.missing_days} ${m.missing_days === 1 ? 'dia' : 'dias'} sem dados de satélite`);
  }
  if (m.incomplete) flags.push('Mês incompleto');
  if (m.provisional) flags.push('Provisório (dados em tempo quase real)');

  let anomaly: string | null = null;
  if (m.anomaly !== null) {
    const pct = m.anomaly_pct !== null ? ` (${formatSignedPct(m.anomaly_pct)})` : '';
    anomaly = `${signedCount(m.anomaly)}${pct} em relação à mediana de ${name}`;
  }

  return {
    title: `${name} ${year}`,
    value: noData ? 'Sem dados de satélite' : `${formatCount(m.detections)} detecções`,
    source: estimated ? 'Estimado a partir do MODIS Aqua, na escala do VIIRS' : 'Observado pelo VIIRS',
    range:
      estimated && m.band_low !== null && m.band_high !== null
        ? `Faixa de incerteza ${formatCount(m.band_low)}–${formatCount(m.band_high)} (P5–P95)`
        : null,
    rawCount: `${formatCount(m.raw_count)} detecções brutas do ${estimated ? 'MODIS Aqua' : 'VIIRS'}${estimated ? ' antes da conversão' : ''}`,
    anomaly,
    flags,
  };
}
