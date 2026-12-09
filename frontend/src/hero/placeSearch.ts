// Busca de local por nome (fase 1): município, unidade de conservação ou terra indígena. O índice é um arquivo
// estático (public/places-index.json), gerado pelo `data-pipeline/lugares.py --busca` das mesmas camadas oficiais que
// dão nome às células. Funções puras: a tela só carrega o índice, mostra a lista e move o mapa.

export type PlaceKind = 'municipality' | 'conservation_unit' | 'indigenous_land';

export interface PlaceEntry {
  name: string;
  kind: PlaceKind;
  /** Sigla da UF; vazia quando a camada não traz. */
  state: string;
  /** [[sul, oeste], [norte, leste]], o formato do fitBounds do Leaflet. */
  bounds: [[number, number], [number, number]];
  /** Nome sem acento e em minúsculas, para comparar. */
  key: string;
}

const KINDS: Record<string, PlaceKind> = { m: 'municipality', u: 'conservation_unit', t: 'indigenous_land' };
const KIND_ORDER: Record<PlaceKind, number> = { municipality: 0, conservation_unit: 1, indigenous_land: 2 };
const UFS = new Set('AC AL AM AP BA CE DF ES GO MA MG MS MT PA PB PE PI PR RJ RN RO RR RS SC SE SP TO'.split(' '));

export function normalize(text: string): string {
  return text
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

/** Lê o índice: cada linha é [nome, tipo (m, u ou t), UF, oeste, sul, leste, norte]. Linha mal formada fica de fora. */
export function parseIndex(raw: unknown): PlaceEntry[] {
  const rows = (raw as { places?: unknown } | null)?.places;
  if (!Array.isArray(rows)) return [];
  const out: PlaceEntry[] = [];
  for (const row of rows) {
    if (!Array.isArray(row) || row.length !== 7) continue;
    const [name, kind, state, west, south, east, north] = row as unknown[];
    const coords = [west, south, east, north];
    if (typeof name !== 'string' || typeof kind !== 'string' || !KINDS[kind] || typeof state !== 'string') continue;
    if (!coords.every((c) => typeof c === 'number' && Number.isFinite(c))) continue;
    out.push({
      name,
      kind: KINDS[kind]!,
      state,
      bounds: [
        [south as number, west as number],
        [north as number, east as number],
      ],
      key: normalize(name),
    });
  }
  return out;
}

/**
 * Os lugares cujo nome bate com o texto digitado. Primeiro os que começam com o texto, depois os que têm uma palavra
 * que começa com ele, depois os que só o contêm; em cada grupo, municípios antes de áreas protegidas e nomes curtos
 * antes. Uma sigla de UF no fim ("santa ines ba") filtra pelo estado.
 */
export function searchPlaces(index: PlaceEntry[], query: string, limit = 8): PlaceEntry[] {
  let words = normalize(query).split(' ').filter(Boolean);
  let state: string | null = null;
  const last = words.at(-1);
  if (words.length > 1 && last && last.length === 2 && UFS.has(last.toUpperCase())) {
    state = last.toUpperCase();
    words = words.slice(0, -1);
  }
  const text = words.join(' ');
  if (text.length < 2) return [];
  const ranked: { place: PlaceEntry; rank: number }[] = [];
  for (const place of index) {
    if (state && place.state !== state) continue;
    const rank = place.key.startsWith(text) ? 0 : ` ${place.key}`.includes(` ${text}`) ? 1 : place.key.includes(text) ? 2 : -1;
    if (rank >= 0) ranked.push({ place, rank });
  }
  ranked.sort((a, b) => a.rank - b.rank || KIND_ORDER[a.place.kind] - KIND_ORDER[b.place.kind] || a.place.key.length - b.place.key.length || a.place.key.localeCompare(b.place.key));
  return ranked.slice(0, limit).map((r) => r.place);
}

export function placeLabel(place: PlaceEntry): string {
  if (place.kind === 'municipality') return place.state ? `${place.name}, ${place.state}` : place.name;
  const kind = place.kind === 'conservation_unit' ? 'Unidade de conservação' : 'Terra indígena';
  return `${kind} · ${place.name}${place.state ? ` (${place.state})` : ''}`;
}
