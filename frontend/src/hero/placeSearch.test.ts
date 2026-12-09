import { normalize, parseIndex, placeLabel, searchPlaces, type PlaceEntry } from './placeSearch';

const index: PlaceEntry[] = parseIndex({
  places: [
    ['Altamira', 'm', 'PA', -55.0, -9.0, -51.5, -3.0],
    ['Altamira do Maranhão', 'm', 'MA', -45.6, -4.3, -45.3, -4.0],
    ['Floresta Nacional de Altamira', 'u', 'PA', -55.8, -7.6, -55.0, -6.5],
    ['Kayapó', 't', 'PA', -53.5, -9.5, -51.0, -6.5],
    ['São Félix do Xingu', 'm', 'PA', -54.0, -8.5, -51.0, -5.5],
    ['Santa Inês', 'm', 'MA', -45.5, -3.8, -45.2, -3.5],
    ['Santa Inês', 'm', 'BA', -39.9, -13.4, -39.7, -13.2],
  ],
});

describe('busca de local por nome', () => {
  it('ignora acento, maiúscula e espaço sobrando', () => {
    expect(normalize('  São FÉLIX   do Xingu ')).toBe('sao felix do xingu');
    expect(searchPlaces(index, 'sao felix').map((p) => p.name)).toEqual(['São Félix do Xingu']);
  });

  it('quem começa com o texto vem antes de quem só o contém, e município antes de área protegida', () => {
    expect(searchPlaces(index, 'altamira').map((p) => p.name)).toEqual(['Altamira', 'Altamira do Maranhão', 'Floresta Nacional de Altamira']);
  });

  it('acha pelo começo de qualquer palavra do nome', () => {
    expect(searchPlaces(index, 'xing').map((p) => p.name)).toEqual(['São Félix do Xingu']);
    expect(searchPlaces(index, 'kaya').map((p) => p.kind)).toEqual(['indigenous_land']);
  });

  it('a sigla do estado no fim separa municípios de mesmo nome', () => {
    expect(searchPlaces(index, 'santa ines ba').map((p) => p.state)).toEqual(['BA']);
    expect(searchPlaces(index, 'santa inês, MA').map((p) => p.state)).toEqual(['MA']);
    expect(searchPlaces(index, 'santa ines')).toHaveLength(2);
  });

  it('com menos de 2 letras não busca, e respeita o limite', () => {
    expect(searchPlaces(index, 'a')).toEqual([]);
    expect(searchPlaces(index, 'a', 1)).toEqual([]);
    expect(searchPlaces(index, 'al', 2)).toHaveLength(2);
  });

  it('o rótulo diz o tipo do lugar e a caixa vira [sul-oeste, norte-leste]', () => {
    const [mun, uc, ti] = [searchPlaces(index, 'altamira')[0]!, searchPlaces(index, 'floresta')[0]!, searchPlaces(index, 'kayapo')[0]!];
    expect(placeLabel(mun)).toBe('Altamira, PA');
    expect(placeLabel(uc)).toBe('Unidade de conservação · Floresta Nacional de Altamira (PA)');
    expect(placeLabel(ti)).toBe('Terra indígena · Kayapó (PA)');
    expect(mun.bounds).toEqual([[-9.0, -55.0], [-3.0, -51.5]]);
  });

  it('descarta linha mal formada do índice', () => {
    expect(parseIndex({ places: [['X', 'z', '', 0, 0, 1, 1], ['Y', 'm', 'PA', 0, 0], 'lixo'] as unknown as never })).toEqual([]);
    expect(parseIndex(null)).toEqual([]);
  });
});
