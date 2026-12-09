// Fila de triagem do comandante (fase 1, decisão de 09/12/2026): as ocorrências na vista, da mais forte para a mais
// fraca. "Ocorrência" é o que o satélite vê; "frente" fica para o que a equipe confirma no campo.
// Por enquanto a ordem é pela potência (MW). Crescimento e velocidade de avanço entram quando houver dado para isso.
import type { IntensityClass, Place, PriorityCell, RecentHexagonFeature } from '../api/types';
import { INTENSITIES, shownMw } from './heroMapModel';

export interface TriageItem {
  id: string;
  /** [lon, lat], como o GeoJSON. */
  center: [number, number];
  /** Potência somada (MW) das forças marcadas no filtro. */
  mw: number;
  /** Pixels do VIIRS das forças marcadas. */
  pixels: number;
  /** Pixels fortes (o fogo mais intenso). */
  strong: number;
  /** Nome do lugar e áreas protegidas, quando a API conhece a célula. */
  place: Place | null;
  /** O GOES-19 vê fogo no lugar agora (só nas ocorrências de perto, com os pixels). */
  goesActive?: boolean;
  /** Comprimento da ocorrência (km), de perto. */
  lengthKm?: number;
}

const COUNT_BY_CLASS = { low: 'n_low', medium: 'n_medium', high: 'n_high' } as const;

const byStrength = (a: TriageItem, b: TriageItem) => b.mw - a.mw || b.strong - a.strong || b.pixels - a.pixels;

/** Mapa de longe: os hexágonos da mesma célula (resolução 4, a unidade do nome do lugar) viram uma ocorrência. */
export function triageFromHexagons(
  features: RecentHexagonFeature[],
  priority: PriorityCell[],
  intensities: readonly IntensityClass[] = INTENSITIES,
): TriageItem[] {
  const places = new Map(priority.map((c) => [c.h3, c.place ?? null]));
  const groups = new Map<string, { mw: number; pixels: number; strong: number; lon: number; lat: number; weight: number }>();
  for (const f of features) {
    const p = f.properties;
    const pixels = intensities.reduce((sum, c) => sum + (p[COUNT_BY_CLASS[c]] ?? 0), 0);
    if (pixels === 0) continue;
    const ring = f.geometry.coordinates[0] ?? [];
    if (ring.length === 0) continue;
    const lon = ring.reduce((s, c) => s + (c[0] ?? 0), 0) / ring.length;
    const lat = ring.reduce((s, c) => s + (c[1] ?? 0), 0) / ring.length;
    const key = p.alert_cell ?? p.h3;
    const g = groups.get(key) ?? { mw: 0, pixels: 0, strong: 0, lon: 0, lat: 0, weight: 0 };
    g.mw += shownMw(p, intensities) ?? 0;
    g.pixels += pixels;
    g.strong += intensities.includes('high') ? p.n_high : 0;
    // O centro pende para onde há mais pixels: é para lá que o mapa vai ao tocar no item.
    g.lon += lon * pixels;
    g.lat += lat * pixels;
    g.weight += pixels;
    groups.set(key, g);
  }
  return [...groups.entries()]
    .map(([id, g]) => ({
      id,
      center: [g.lon / g.weight, g.lat / g.weight] as [number, number],
      mw: Math.round(g.mw * 10) / 10,
      pixels: g.pixels,
      strong: g.strong,
      place: places.get(id) ?? null,
    }))
    .sort(byStrength);
}

export interface FrontInput {
  id: string;
  lat: number;
  lon: number;
  mw: number;
  pixels: number;
  strong: number;
  lengthKm: number;
  goesActive: boolean;
}

/** Mapa de perto: cada grupo de pixels vizinhos (menos de 600 m) é uma ocorrência. */
export function triageFromFronts(fronts: FrontInput[]): TriageItem[] {
  return fronts
    .map((f) => ({
      id: f.id,
      center: [f.lon, f.lat] as [number, number],
      mw: Math.round(f.mw * 10) / 10,
      pixels: f.pixels,
      strong: f.strong,
      place: null,
      goesActive: f.goesActive,
      lengthKm: f.lengthKm,
    }))
    .sort(byStrength);
}

export function triageSummary(items: Pick<TriageItem, 'strong'>[]): { total: number; strong: number } {
  return { total: items.length, strong: items.filter((i) => i.strong > 0).length };
}
