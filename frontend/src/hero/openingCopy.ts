export interface OpeningChapter {
  label: string;
  title: readonly [string, string];
  copy: string;
}

export const OPENING_AUDIENCE = 'NASA Space Apps 2026 · para quem combate o fogo: comandantes e brigadas';

export const OPENING_CHAPTERS: readonly OpeningChapter[] = [
  {
    label: 'Sobre o firesync',
    title: ['Onde está o fogo,', 'para onde vai e como chegar.'],
    copy: 'Dados da NASA para quem combate o fogo: o que o satélite viu agora, o risco dos próximos 14 dias e a temporada de cada lugar.',
  },
  {
    label: 'O histórico',
    title: ['Dois satélites.', 'Uma história do fogo.'],
    copy: 'MODIS e VIIRS unidos numa só série mensal desde 2003, com a faixa de incerteza à vista.',
  },
  {
    label: 'A decisão',
    title: ['Da mais forte', 'para a mais fraca.'],
    copy: 'A fila de triagem ordena as ocorrências na vista pela potência, com o lugar e as áreas protegidas de cada uma.',
  },
];

export const OPENING_DATA_CREDIT = 'Dados: NASA FIRMS · MODIS C6.1 (Aqua) · VIIRS C2 (S-NPP, NOAA-20, NOAA-21)';

// A série usa o MODIS só do Aqua e um VIIRS por vez: S-NPP até 2 nov 2026, NOAA-20 depois.
export const SPACECRAFT_LABELS = [
  { sensor: 'MODIS', spacecraft: 'Aqua' },
  { sensor: 'VIIRS', spacecraft: 'S-NPP → NOAA-20' },
] as const;
