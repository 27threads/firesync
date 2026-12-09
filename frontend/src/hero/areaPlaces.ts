// Regiões, estados e biomas na busca unificada, no lugar do seletor de "Região" (pedido do Weberson em 09/12/2026).
// Escolhido, o lugar também vira a área do painel "Temporada nesta área": estado e região mandam o contorno
// (public/brazil-states.geojson e brazil-regions.geojson, do `data-pipeline/lugares.py`), o bioma manda o id da API.
import type { GeoJsonMultiPolygon, GeoJsonPolygon, RegionOption } from '../api/types';
import { normalize, type PlaceArea, type PlaceEntry } from './placeSearch';
import { STATES_URL } from './stateBorders';

export const REGIONS_URL = `${import.meta.env.BASE_URL}brazil-regions.geojson`;

type Box = [number, number, number, number]; // oeste, sul, leste, norte

const REGIONS: Record<string, Box> = {
  Norte: [-73.99, -13.69, -45.7, 5.27],
  Nordeste: [-48.76, -18.35, -32.39, -1.05],
  'Centro-Oeste': [-61.63, -24.07, -45.91, -7.35],
  Sudeste: [-53.11, -25.31, -39.67, -14.23],
  Sul: [-57.65, -33.74, -48.02, -22.52],
};

const STATES: Record<string, [string, Box]> = {
  AC: ['Acre', [-73.98, -11.15, -66.62, -7.11]],
  AL: ['Alagoas', [-38.24, -10.5, -35.16, -8.81]],
  AM: ['Amazonas', [-73.8, -9.82, -56.09, 2.23]],
  AP: ['Amapá', [-54.88, -1.24, -49.88, 4.5]],
  BA: ['Bahia', [-46.58, -18.35, -37.34, -8.53]],
  CE: ['Ceará', [-41.42, -7.86, -37.25, -2.79]],
  DF: ['Distrito Federal', [-48.28, -16.05, -47.31, -15.5]],
  ES: ['Espírito Santo', [-41.88, -21.3, -39.67, -17.89]],
  GO: ['Goiás', [-53.24, -19.5, -45.91, -12.39]],
  MA: ['Maranhão', [-48.76, -10.26, -41.8, -1.05]],
  MG: ['Minas Gerais', [-51.05, -22.92, -39.86, -14.23]],
  MS: ['Mato Grosso do Sul', [-58.17, -24.07, -50.92, -17.17]],
  MT: ['Mato Grosso', [-61.63, -18.04, -50.23, -7.35]],
  PA: ['Pará', [-58.9, -9.84, -46.06, 2.63]],
  PB: ['Paraíba', [-38.77, -8.3, -34.79, -6.03]],
  PE: ['Pernambuco', [-41.36, -9.48, -32.39, -3.83]],
  PI: ['Piauí', [-46.03, -10.93, -40.37, -2.75]],
  PR: ['Paraná', [-54.62, -26.72, -48.02, -22.52]],
  RJ: ['Rio de Janeiro', [-44.89, -23.37, -40.96, -20.76]],
  RN: ['Rio Grande do Norte', [-38.58, -6.98, -34.97, -4.83]],
  RO: ['Rondônia', [-66.81, -13.69, -59.77, -7.98]],
  RR: ['Roraima', [-64.83, -1.58, -58.89, 5.27]],
  RS: ['Rio Grande do Sul', [-57.65, -33.74, -49.69, -27.08]],
  SC: ['Santa Catarina', [-53.84, -29.36, -48.36, -25.96]],
  SE: ['Sergipe', [-38.24, -11.57, -36.4, -9.52]],
  SP: ['São Paulo', [-53.11, -25.31, -44.16, -19.78]],
  TO: ['Tocantins', [-50.74, -13.47, -45.7, -5.17]],
};

const bounds = ([west, south, east, north]: Box): PlaceEntry['bounds'] => [
  [south, west],
  [north, east],
];

/** As 5 regiões, os 27 estados e os biomas que a API conhece (GET /regions), prontos para a busca. */
export function areaPlaces(biomes: RegionOption[]): PlaceEntry[] {
  return [
    ...Object.entries(REGIONS).map(([name, box]): PlaceEntry => ({
      name,
      kind: 'region',
      state: '',
      bounds: bounds(box),
      key: normalize(name),
      area: { type: 'outline', file: 'regions', key: name },
    })),
    ...Object.entries(STATES).map(([uf, [name, box]]): PlaceEntry => ({
      name,
      kind: 'state',
      state: uf,
      bounds: bounds(box),
      key: normalize(name),
      area: { type: 'outline', file: 'states', key: uf },
    })),
    ...biomes.map((b): PlaceEntry => ({
      name: b.name,
      kind: 'biome',
      state: '',
      bounds: bounds(b.bbox),
      key: normalize(b.name),
      area: { type: 'region', region_id: b.region_id },
    })),
  ];
}

interface OutlineCollection {
  features: { properties: Record<string, unknown>; geometry: GeoJsonPolygon | GeoJsonMultiPolygon }[];
}

/** O arquivo com o contorno de um estado ou de uma região. */
export const outlineUrl = (area: Extract<PlaceArea, { type: 'outline' }>) => (area.file === 'states' ? STATES_URL : REGIONS_URL);

/** O contorno do estado (`state`, a sigla) ou da região (`region`, o nome) dentro do arquivo; null se não houver. */
export function outlineOf(collection: OutlineCollection, area: Extract<PlaceArea, { type: 'outline' }>): GeoJsonPolygon | GeoJsonMultiPolygon | null {
  const property = area.file === 'states' ? 'state' : 'region';
  return collection.features.find((f) => f.properties[property] === area.key)?.geometry ?? null;
}
