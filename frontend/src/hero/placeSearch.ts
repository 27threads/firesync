// Busca unificada (fase 1): região, estado, bioma, município, unidade de conservação ou terra indígena. Os lugares
// pequenos vêm de um arquivo estático (public/places-index.json), gerado pelo `data-pipeline/lugares.py --busca` das
// mesmas camadas oficiais que dão nome às células; regiões, estados e biomas vêm de areaPlaces.ts. Funções puras: a
// tela só carrega o índice, mostra a lista e move o mapa.

export type PlaceKind = 'region' | 'state' | 'biome' | 'municipality' | 'conservation_unit' | 'indigenous_land';

/** O que a área escolhida manda ao painel da temporada: o contorno (estado ou região) ou o bioma da API. */
export type PlaceArea = { type: 'outline'; file: 'states' | 'regions'; key: string } | { type: 'region'; region_id: number };

export interface PlaceEntry {
  name: string;
  kind: PlaceKind;
  /** Sigla da UF; vazia quando a camada não traz. */
  state: string;
  /** [[sul, oeste], [norte, leste]], o formato do fitBounds do Leaflet. */
  bounds: [[number, number], [number, number]];
  /** Nome sem acento e em minúsculas, para comparar. */
  key: string;
  /** Região, estado ou bioma: também vira a área do painel da temporada. */
  area?: PlaceArea;
}

const KINDS: Record<string, PlaceKind> = { m: 'municipality', u: 'conservation_unit', t: 'indigenous_land' };
const KIND_ORDER: Record<PlaceKind, number> = { region: 0, state: 1, biome: 2, municipality: 3, conservation_unit: 4, indigenous_land: 5 };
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
    // A sigla do estado ("pa", "sp") acha o estado antes de tudo.
    const rank = place.kind === 'state' && place.state.toLowerCase() === text ? -1 : place.key.startsWith(text) ? 0 : ` ${place.key}`.includes(` ${text}`) ? 1 : place.key.includes(text) ? 2 : null;
    if (rank !== null) ranked.push({ place, rank });
  }
  ranked.sort((a, b) => a.rank - b.rank || KIND_ORDER[a.place.kind] - KIND_ORDER[b.place.kind] || a.place.key.length - b.place.key.length || a.place.key.localeCompare(b.place.key));
  return ranked.slice(0, limit).map((r) => r.place);
}

const AREA_KIND: Partial<Record<PlaceKind, string>> = { region: 'Região', state: 'Estado', biome: 'Bioma' };

export function placeLabel(place: PlaceEntry): string {
  const area = AREA_KIND[place.kind];
  if (area) return place.kind === 'state' ? `${area} · ${place.name} (${place.state})` : `${area} · ${place.name}`;
  if (place.kind === 'municipality') return place.state ? `${place.name}, ${place.state}` : place.name;
  const kind = place.kind === 'conservation_unit' ? 'Unidade de conservação' : 'Terra indígena';
  return `${kind} · ${place.name}${place.state ? ` (${place.state})` : ''}`;
}
