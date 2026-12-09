import { BASEMAP, basemapUrlAt, SENTINEL2_FROM_ZOOM, SENTINEL2_TILES } from './basemap';

// O mapa tem uma imagem de fundo só, a vista limpa: o botão "Imagem mais recente" saiu em 09/12/2026.
describe('imagem de fundo do mapa (vista limpa)', () => {
  it('de longe, o Blue Marble, a mesma imagem em que o globo pousa', () => {
    expect(BASEMAP.url).toContain('BlueMarble_ShadedRelief_Bathymetry');
    expect(basemapUrlAt(BASEMAP, SENTINEL2_FROM_ZOOM - 1)).toBe(BASEMAP.url);
  });

  it('de perto, o mosaico Sentinel-2 de 10 m, onde o Blue Marble só esticaria pixels de 600 m', () => {
    expect(SENTINEL2_FROM_ZOOM).toBe(BASEMAP.maxNativeZoom + 1);
    expect(basemapUrlAt(BASEMAP, SENTINEL2_FROM_ZOOM)).toBe(SENTINEL2_TILES);
    expect(basemapUrlAt(BASEMAP, 14)).toBe(SENTINEL2_TILES);
    expect(BASEMAP.attribution).toContain('Contains modified Copernicus Sentinel data 2024');
  });
});
