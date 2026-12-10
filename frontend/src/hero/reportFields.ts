// Os campos do informe de campo (RFC 0005, "O que a equipe informa"): um toque cada, todos opcionais. Vêm do ROI da
// Resolução Comif nº 4/2025 e da avaliação inicial (size-up) do combate florestal nos EUA. As chaves e as opções são as
// da API (docs/api.md); a ordem das opções é a da migration 008, porque o informe comprimido manda a posição.
import type { PinStatus } from './pins';

export type FieldKey =
  | 'behavior'
  | 'spread'
  | 'size'
  | 'vegetation'
  | 'threatened'
  | 'threatened_distance'
  | 'reinforcement'
  | 'extinguished_by'
  | 'cause'
  | 'structures';

export interface FieldDef {
  key: FieldKey;
  label: string;
  /** [valor da API, rótulo]. */
  options: [string, string][];
  /** Lista (vários toques) em vez de uma opção só. */
  many?: boolean;
  /** A letra do campo no informe comprimido (F1). */
  letter: string;
  /** Na lista, a opção que quer dizer "nenhum" e não vai junto com as outras. */
  none?: string;
}

export const FIELDS: FieldDef[] = [
  {
    key: 'behavior',
    label: 'Comportamento do fogo',
    letter: 'b',
    options: [
      ['fumaca', 'Fumaça sem chama'],
      ['rasteiro', 'Rasteiro lento'],
      ['rapido', 'Avançando rápido'],
      ['copa', 'Fogo na copa'],
      ['fagulhas', 'Fagulhas abrindo focos novos'],
    ],
  },
  {
    key: 'spread',
    label: 'Velocidade de avanço',
    letter: 'v',
    options: [
      ['baixa', 'Baixa'],
      ['moderada', 'Moderada'],
      ['alta', 'Alta'],
      ['extrema', 'Extrema'],
    ],
  },
  {
    key: 'size',
    label: 'Tamanho estimado',
    letter: 't',
    options: [
      ['lt1', 'Menos de 1 ha'],
      ['1_10', '1 a 10 ha'],
      ['10_100', '10 a 100 ha'],
      ['100_1000', '100 a 1.000 ha'],
      ['gt1000', 'Mais de 1.000 ha'],
    ],
  },
  {
    key: 'vegetation',
    label: 'Vegetação',
    letter: 'g',
    options: [
      ['campo', 'Campo'],
      ['cerrado', 'Cerrado'],
      ['mata', 'Mata'],
      ['pasto', 'Pasto'],
      ['lavoura', 'Lavoura'],
      ['outra', 'Outra'],
    ],
  },
  {
    key: 'threatened',
    label: 'O que está ameaçado',
    letter: 'a',
    many: true,
    none: 'nada',
    options: [
      ['casas', 'Casas'],
      ['estrada', 'Estrada'],
      ['rede_eletrica', 'Rede elétrica'],
      ['lavoura_criacao', 'Lavoura ou criação'],
      ['area_protegida', 'Área protegida'],
      ['nada', 'Nada'],
    ],
  },
  {
    key: 'threatened_distance',
    label: 'A que distância',
    letter: 'd',
    options: [
      ['lt500', 'Menos de 500 m'],
      ['500_2000', '500 m a 2 km'],
      ['gt2000', 'Mais de 2 km'],
    ],
  },
  {
    key: 'reinforcement',
    label: 'Precisa de reforço',
    letter: 'r',
    many: true,
    none: 'nao',
    options: [
      ['pessoas', 'Pessoas'],
      ['agua', 'Água'],
      ['aviao', 'Avião'],
      ['maquina', 'Máquina'],
      ['nao', 'Não'],
    ],
  },
  {
    key: 'extinguished_by',
    label: 'Como apagou',
    letter: 'e',
    options: [
      ['direto', 'Combate direto'],
      ['aceiro', 'Aceiro e queima de alargamento'],
      ['chuva', 'Chuva'],
      ['sozinho', 'Apagou sozinho'],
    ],
  },
  {
    key: 'cause',
    label: 'Causa provável',
    letter: 'c',
    options: [
      ['raio', 'Raio'],
      ['queima_agricola', 'Queima agrícola ou de pasto'],
      ['criminosa', 'Criminosa'],
      ['nao_sabe', 'Não se sabe'],
    ],
  },
  {
    key: 'structures',
    label: 'Estrutura atingida',
    letter: 'x',
    many: true,
    none: 'nenhuma',
    options: [
      ['nenhuma', 'Nenhuma'],
      ['casa', 'Casa'],
      ['cerca', 'Cerca'],
      ['rede_eletrica', 'Rede elétrica'],
      ['outra', 'Outra'],
    ],
  },
];

export const PEOPLE_MAX = 5000;

/** Os campos preenchidos de um informe (as listas com ao menos uma opção). */
export type ReportFields = Partial<Record<Exclude<FieldKey, 'threatened' | 'reinforcement' | 'structures'>, string>> &
  Partial<Record<'threatened' | 'reinforcement' | 'structures', string[]>> & { people?: number };

export type FieldGroup = 'arrival' | 'update' | 'end';

/** Ao chegar, nas atualizações e no fim (a tabela da RFC); "people" fica nas atualizações. */
export const GROUP_FIELDS: Record<FieldGroup, (FieldKey | 'people')[]> = {
  arrival: ['behavior', 'spread', 'vegetation'],
  update: ['size', 'threatened', 'threatened_distance', 'reinforcement', 'people'],
  end: ['extinguished_by', 'cause', 'structures'],
};

export const GROUP_LABEL: Record<FieldGroup, string> = { arrival: 'Ao chegar', update: 'Agora', end: 'No fim' };

/** Os grupos de campos que fazem sentido com o status escolhido, o mais provável primeiro. */
export function groupsFor(status: PinStatus | null): FieldGroup[] {
  if (status === 'em_combate') return ['arrival', 'update'];
  if (status === 'controlado') return ['update', 'end'];
  if (status === 'extinto') return ['end', 'update'];
  if (status === null) return ['update', 'arrival'];
  return [];
}

const byKey = new Map(FIELDS.map((field) => [field.key, field]));

/** Só os campos e as opções conhecidos; undefined se não sobrar nada (o que vem do aparelho ou do servidor). */
export function cleanFields(raw: unknown): ReportFields | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const source = raw as Record<string, unknown>;
  const fields: Record<string, unknown> = {};
  for (const field of FIELDS) {
    const known = new Set(field.options.map(([value]) => value));
    const value = source[field.key];
    if (field.many && Array.isArray(value)) {
      const picked = value.filter((item): item is string => typeof item === 'string' && known.has(item));
      if (picked.length) fields[field.key] = picked;
    } else if (!field.many && typeof value === 'string' && known.has(value)) fields[field.key] = value;
  }
  const people = source.people;
  if (typeof people === 'number' && Number.isInteger(people) && people >= 0 && people <= PEOPLE_MAX) fields.people = people;
  return Object.keys(fields).length ? (fields as ReportFields) : undefined;
}

const labelOf = (key: FieldKey, value: string) => byKey.get(key)!.options.find(([option]) => option === value)![1];
const lower = (key: FieldKey, values: string[]) => values.map((value) => labelOf(key, value).toLowerCase()).join(', ');

/** Os campos numa linha, na ordem da tabela, para a lista de atualizações do ponto. */
export function fieldsSummary(fields: ReportFields): string {
  const parts: string[] = [];
  if (fields.behavior) parts.push(lower('behavior', [fields.behavior]));
  if (fields.spread) parts.push(`velocidade ${lower('spread', [fields.spread])}`);
  if (fields.size) parts.push(lower('size', [fields.size]));
  if (fields.vegetation) parts.push(lower('vegetation', [fields.vegetation]));
  const distance = fields.threatened_distance ? ` (${lower('threatened_distance', [fields.threatened_distance])})` : '';
  if (fields.threatened?.join() === 'nada') parts.push('nada ameaçado');
  else if (fields.threatened) parts.push(`ameaça ${lower('threatened', fields.threatened)}${distance}`);
  else if (fields.threatened_distance) parts.push(`algo ameaçado a ${lower('threatened_distance', [fields.threatened_distance])}`);
  if (fields.reinforcement?.join() === 'nao') parts.push('sem reforço');
  else if (fields.reinforcement) parts.push(`reforço: ${lower('reinforcement', fields.reinforcement)}`);
  if (fields.extinguished_by) parts.push(`como apagou: ${lower('extinguished_by', [fields.extinguished_by])}`);
  if (fields.cause) parts.push(`causa: ${lower('cause', [fields.cause])}`);
  if (fields.structures?.join() === 'nenhuma') parts.push('nenhuma estrutura atingida');
  else if (fields.structures) parts.push(`atingida: ${lower('structures', fields.structures)}`);
  if (fields.people !== undefined) parts.push(fields.people === 1 ? '1 pessoa' : `${fields.people} pessoas`);
  const line = parts.join(' · ');
  return line.charAt(0).toUpperCase() + line.slice(1);
}

/** O campo depois de um toque: na opção escolhida de novo, desmarca; na lista, "nenhum" sai quando entra outra opção. */
export function toggleField(fields: ReportFields, field: FieldDef, value: string): ReportFields {
  const next: Record<string, unknown> = { ...fields };
  const current = fields[field.key];
  if (!field.many) next[field.key] = current === value ? undefined : value;
  else {
    const list = (current as string[] | undefined) ?? [];
    const picked = list.includes(value) ? list.filter((item) => item !== value) : value === field.none ? [value] : [...list.filter((item) => item !== field.none), value];
    next[field.key] = picked.length ? picked : undefined;
  }
  if (next[field.key] === undefined) delete next[field.key];
  return next as ReportFields;
}

/** Só os campos dos grupos que estão na tela (o que ficou marcado num grupo escondido não vai). */
export function shownFields(fields: ReportFields, groups: FieldGroup[]): ReportFields | undefined {
  const keys = new Set(groups.flatMap((group) => GROUP_FIELDS[group]));
  const kept = Object.fromEntries(Object.entries(fields).filter(([key]) => keys.has(key as FieldKey)));
  return Object.keys(kept).length ? (kept as ReportFields) : undefined;
}

/** Os campos no informe comprimido (F1): a letra e a posição da opção (um dígito por opção nas listas); "p" e o número. */
export function compactFields(fields: ReportFields): string[] {
  const tokens = FIELDS.flatMap((field) => {
    const value = fields[field.key];
    if (value === undefined) return [];
    const values = Array.isArray(value) ? value : [value];
    return [field.letter + values.map((item) => field.options.findIndex(([option]) => option === item)).join('')];
  });
  return fields.people === undefined ? tokens : [...tokens, `p${fields.people}`];
}
