import { BASEMAPS, basemapUrlAt, DEFAULT_BASEMAP, latestImageDate, latestImageLabel, SENTINEL2_FROM_ZOOM, SENTINEL2_TILES, viirsTrueColorTiles } from './basemap';

describe('latest satellite image (NASA GIBS, VIIRS true color)', () => {
  it('uses the day before in UTC: today is still being filled as the satellite passes', () => {
    expect(latestImageDate(new Date('2026-11-23T18:00:00Z'))).toBe('2026-11-22');
    expect(latestImageDate(new Date('2026-11-23T00:30:00Z'))).toBe('2026-11-22');
    expect(latestImageDate(new Date('2026-03-01T12:00:00Z'))).toBe('2026-02-28');
  });

  it('asks GIBS for that day, in the web map tiles up to zoom 9', () => {
    expect(viirsTrueColorTiles('2026-11-22')).toBe(
      'https://gibs.earthdata.nasa.gov/wmts/epsg3857/best/VIIRS_NOAA20_CorrectedReflectance_TrueColor/default/2026-11-22/GoogleMapsCompatible_Level9/{z}/{y}/{x}.jpg',
    );
    expect(BASEMAPS.latest.maxNativeZoom).toBe(9);
  });

  it('says on screen which day the image shows and where it comes from', () => {
    expect(latestImageLabel('2026-11-22')).toBe('Imagem de satélite de 22 de nov. de 2026 (NASA VIIRS, NOAA-20)');
  });

  it('keeps the clear Blue Marble view from afar, the same image the globe lands on', () => {
    expect(BASEMAPS.clear.url).toContain('BlueMarble_ShadedRelief_Bathymetry');
    expect(basemapUrlAt(BASEMAPS.clear, SENTINEL2_FROM_ZOOM - 1)).toBe(BASEMAPS.clear.url);
  });

  it('switches to the 10 m Sentinel-2 mosaic up close, where Blue Marble would only stretch 600 m pixels', () => {
    expect(SENTINEL2_FROM_ZOOM).toBe(BASEMAPS.clear.maxNativeZoom + 1);
    expect(basemapUrlAt(BASEMAPS.clear, SENTINEL2_FROM_ZOOM)).toBe(SENTINEL2_TILES);
    expect(basemapUrlAt(BASEMAPS.clear, 14)).toBe(SENTINEL2_TILES);
    expect(BASEMAPS.clear.attribution).toContain('Contains modified Copernicus Sentinel data 2024');
    expect(basemapUrlAt(BASEMAPS.latest, 12)).toBe(BASEMAPS.latest.url);
  });
});

it('opens the map on the clear view; the real image of the day is one click away', () => {
  expect(DEFAULT_BASEMAP).toBe('clear');
});
