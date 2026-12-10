import { FIELDS, cleanFields, compactFields, fieldsSummary, groupsFor, shownFields, toggleField } from './reportFields';

describe('campos do informe (RFC 0005)', () => {
  it('as opções seguem a ordem da migration 008: o informe comprimido manda a posição', () => {
    const options = Object.fromEntries(FIELDS.map((field) => [field.key, field.options.map(([value]) => value)]));
    expect(options).toEqual({
      behavior: ['fumaca', 'rasteiro', 'rapido', 'copa', 'fagulhas'],
      spread: ['baixa', 'moderada', 'alta', 'extrema'],
      size: ['lt1', '1_10', '10_100', '100_1000', 'gt1000'],
      vegetation: ['campo', 'cerrado', 'mata', 'pasto', 'lavoura', 'outra'],
      threatened: ['casas', 'estrada', 'rede_eletrica', 'lavoura_criacao', 'area_protegida', 'nada'],
      threatened_distance: ['lt500', '500_2000', 'gt2000'],
      reinforcement: ['pessoas', 'agua', 'aviao', 'maquina', 'nao'],
      extinguished_by: ['direto', 'aceiro', 'chuva', 'sozinho'],
      cause: ['raio', 'queima_agricola', 'criminosa', 'nao_sabe'],
      structures: ['nenhuma', 'casa', 'cerca', 'rede_eletrica', 'outra'],
    });
  });

  it('mostra primeiro o que a equipe vê ao chegar, nas atualizações ou no fim, conforme o status', () => {
    expect(groupsFor('em_combate')).toEqual(['arrival', 'update']);
    expect(groupsFor('controlado')).toEqual(['update', 'end']);
    expect(groupsFor('extinto')).toEqual(['end', 'update']);
    expect(groupsFor(null)).toEqual(['update', 'arrival']);
    expect(groupsFor('a_caminho')).toEqual([]);
    expect(groupsFor('falso_alarme')).toEqual([]);
  });

  it('guarda só os campos e as opções conhecidos (do aparelho ou do servidor)', () => {
    expect(cleanFields({ behavior: 'rapido', threatened: ['casas', 'xx'], people: 12, size: 'enorme', text: 'oi', reinforcement: [] })).toEqual({
      behavior: 'rapido',
      threatened: ['casas'],
      people: 12,
    });
    expect(cleanFields({ people: -1 })).toBeUndefined();
    expect(cleanFields({ people: 5001 })).toBeUndefined();
    expect(cleanFields(null)).toBeUndefined();
  });

  it('resume os campos numa linha, para a lista de atualizações', () => {
    expect(
      fieldsSummary({ behavior: 'rapido', spread: 'alta', size: '10_100', threatened: ['casas', 'estrada'], threatened_distance: 'lt500', reinforcement: ['agua'], people: 12 }),
    ).toBe('Avançando rápido · velocidade alta · 10 a 100 ha · ameaça casas, estrada (menos de 500 m) · reforço: água · 12 pessoas');
    expect(fieldsSummary({ threatened: ['nada'], reinforcement: ['nao'], structures: ['nenhuma'], people: 1 })).toBe(
      'Nada ameaçado · sem reforço · nenhuma estrutura atingida · 1 pessoa',
    );
    expect(fieldsSummary({ threatened_distance: 'gt2000' })).toBe('Algo ameaçado a mais de 2 km');
    expect(fieldsSummary({ extinguished_by: 'aceiro', cause: 'raio', vegetation: 'cerrado', structures: ['cerca'] })).toBe(
      'Cerrado · como apagou: aceiro e queima de alargamento · causa: raio · atingida: cerca',
    );
  });

  it('vira o pedaço de campos do informe comprimido: uma letra e a posição da opção', () => {
    expect(compactFields({ behavior: 'rapido', threatened: ['casas', 'area_protegida'], people: 12, cause: 'nao_sabe' })).toEqual(['b2', 'a04', 'c3', 'p12']);
  });

  it('um toque marca, outro desmarca; "nada" não vai junto com as outras opções', () => {
    const threatened = FIELDS.find((field) => field.key === 'threatened')!;
    const behavior = FIELDS.find((field) => field.key === 'behavior')!;
    let fields = toggleField({}, behavior, 'copa');
    expect(fields).toEqual({ behavior: 'copa' });
    expect(toggleField(fields, behavior, 'copa')).toEqual({});
    fields = toggleField(toggleField(fields, threatened, 'casas'), threatened, 'estrada');
    expect(fields.threatened).toEqual(['casas', 'estrada']);
    expect(toggleField(fields, threatened, 'nada').threatened).toEqual(['nada']);
    expect(toggleField({ threatened: ['nada'] }, threatened, 'casas').threatened).toEqual(['casas']);
    expect(toggleField({ threatened: ['casas'] }, threatened, 'casas')).toEqual({});
  });

  it('só vai o que está nos grupos da tela', () => {
    expect(shownFields({ behavior: 'copa', size: 'lt1', cause: 'raio' }, ['update', 'end'])).toEqual({ size: 'lt1', cause: 'raio' });
    expect(shownFields({ behavior: 'copa' }, [])).toBeUndefined();
  });
});
