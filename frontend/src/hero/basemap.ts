// Imagem de fundo do mapa do hero. A vista limpa, padrão: de longe o Blue Marble do NASA GIBS (a mesma imagem em que o
// globo pousa); de perto, a partir do zoom 9, onde o Blue Marble só amplia pixels de ~600 m, o mosaico sem nuvens do
// Sentinel-2 (EOX, 10 m). A outra opção é a imagem real do último dia completo (VIIRS cor verdadeira), com a fumaça e as
// nuvens daquele dia.
import { BLUE_MARBLE_TILES } from './globeTransition';

export type BasemapId = 'clear' | 'latest';

const GIBS = 'https://gibs.earthdata.nasa.gov/wmts/epsg3857/best';

/** Day before in UTC: GIBS fills today's image as the satellite passes, so today is still partly empty. */
export function latestImageDate(now: Date): string {
  return new Date(now.getTime() - 86_400_000).toISOString().slice(0, 10);
}

export const viirsTrueColorTiles = (date: string): string =>
  `${GIBS}/VIIRS_NOAA20_CorrectedReflectance_TrueColor/default/${date}/GoogleMapsCompatible_Level9/{z}/{y}/{x}.jpg`;

export function latestImageLabel(date: string): string {
  const day = new Date(`${date}T00:00:00Z`).toLocaleDateString('pt-BR', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
  return `Imagem de satélite de ${day} (NASA VIIRS, NOAA-20)`;
}

/** Mosaico Sentinel-2 sem nuvens de 2024 (EOX), ~10 m. Licença CC BY-NC-SA 4.0: uso não comercial, com crédito. */
export const SENTINEL2_TILES = 'https://tiles.maps.eox.at/wmts/1.0.0/s2cloudless-2024_3857/default/g/{z}/{y}/{x}.jpg';
/** Zoom em que a vista limpa passa do Blue Marble para o Sentinel-2: o Blue Marble só tem detalhe até o 8. */
export const SENTINEL2_FROM_ZOOM = 9;

const GIBS_CREDIT = '<a href="https://earthdata.nasa.gov/gibs" rel="noopener">NASA GIBS</a>';
const EOX_CREDIT =
  '<a href="https://s2maps.eu" rel="noopener">Sentinel-2 cloudless</a> by EOX IT Services GmbH (Contains modified Copernicus Sentinel data 2024)';

export interface Basemap {
  url: string;
  maxNativeZoom: number;
  /** Crédito em HTML, mostrado no canto do mapa. */
  attribution: string;
  /** Fonte mais detalhada que assume a partir de um zoom, na mesma camada (duas camadas deixariam a de longe esticada por cima). */
  near?: { url: string; fromZoom: number; maxNativeZoom: number };
}

export const BASEMAPS: Record<BasemapId, Basemap> = {
  clear: {
    url: BLUE_MARBLE_TILES,
    maxNativeZoom: 8,
    attribution: `Imagens: ${GIBS_CREDIT} · Blue Marble; de perto, ${EOX_CREDIT}`,
    near: { url: SENTINEL2_TILES, fromZoom: SENTINEL2_FROM_ZOOM, maxNativeZoom: 14 },
  },
  latest: { url: viirsTrueColorTiles('{date}'), maxNativeZoom: 9, attribution: `Imagens: ${GIBS_CREDIT} · VIIRS NOAA-20 cor verdadeira` },
};

/** Qual URL serve um tile no zoom z. */
export const basemapUrlAt = (b: Basemap, z: number): string => (b.near && z >= b.near.fromZoom ? b.near.url : b.url);

/** The map opens on the clear view, the image the globe lands on; "Latest image" shows the real last full day. */
export const DEFAULT_BASEMAP: BasemapId = 'clear';
