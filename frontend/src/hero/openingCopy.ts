export interface OpeningChapter {
  label: string;
  title: readonly [string, string];
  copy: string;
}

export const OPENING_AUDIENCE = 'NASA Space Apps 2026 · para brigadas, defesa civil e gestores de território';

export const OPENING_CHAPTERS: readonly OpeningChapter[] = [
  {
    label: 'Nosso planeta',
    title: ['Esse fogo é normal?', 'Aqui, nesta época.'],
    copy: 'O NASA FIRMS mostra onde há fogo. O firesync diz se isso é normal.',
  },
  {
    label: 'O histórico',
    title: ['Dois satélites.', 'Uma história do fogo.'],
    copy: 'MODIS e VIIRS unidos numa só série mensal desde 2003, com a faixa de incerteza à vista.',
  },
  {
    label: 'O seu lugar',
    title: ['O presente.', 'Com contexto.'],
    copy: 'Compare os últimos 7 dias com o que é típico para a mesma área e época.',
  },
];

export const OPENING_DATA_CREDIT = 'Dados: NASA FIRMS · MODIS C6.1 (Aqua) · VIIRS C2 (S-NPP, NOAA-20, NOAA-21)';

// A série usa o MODIS só do Aqua e um VIIRS por vez: S-NPP até 2 nov 2026, NOAA-20 depois.
export const SPACECRAFT_LABELS = [
  { sensor: 'MODIS', spacecraft: 'Aqua' },
  { sensor: 'VIIRS', spacecraft: 'S-NPP → NOAA-20' },
] as const;
