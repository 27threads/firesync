import { fireEvent, render, screen } from '@testing-library/react';
import { PinCard } from './PinCard';
import type { PinUpdate } from './pins';

const at = { lat: -3.10123, lon: -60.02519 };

function renderCard(kind: 'team' | 'command' | null, extra: { name?: string; updates?: PinUpdate[] } = {}) {
  const props = {
    at,
    kind,
    ...extra,
    now: Date.parse('2026-12-09T15:00:00Z'),
    onMove: vi.fn(),
    onChoose: vi.fn(),
    onSwitch: vi.fn(),
    onRemove: vi.fn(),
    onClose: vi.fn(),
    onRename: vi.fn(),
    onAddUpdate: vi.fn(),
  };
  render(<PinCard {...props} />);
  return props;
}

describe('cartão do pino marcado no mapa', () => {
  it('pino novo: mostra a coordenada com vírgula e pergunta se é equipe de combate ou centro de comando', () => {
    const props = renderCard(null);
    const card = screen.getByRole('region', { name: 'Marcar este ponto' });
    expect(card).toBeInTheDocument();
    expect(screen.getByLabelText('Latitude')).toHaveValue('-3,10123');
    expect(screen.getByLabelText('Longitude')).toHaveValue('-60,02519');
    fireEvent.click(screen.getByRole('button', { name: 'Equipe de combate' }));
    expect(props.onChoose).toHaveBeenCalledWith('team');
    fireEvent.click(screen.getByRole('button', { name: 'Centro de comando' }));
    expect(props.onChoose).toHaveBeenCalledWith('command');
  });

  it('digitar a latitude ou a longitude move o pino; o que não for coordenada fica marcado e não move', () => {
    const props = renderCard(null);
    fireEvent.change(screen.getByLabelText('Latitude'), { target: { value: '-10,5' } });
    expect(props.onMove).toHaveBeenLastCalledWith(-10.5, at.lon);
    fireEvent.change(screen.getByLabelText('Longitude'), { target: { value: '-48.25' } });
    expect(props.onMove).toHaveBeenLastCalledWith(at.lat, -48.25);
    props.onMove.mockClear();
    const lat = screen.getByLabelText('Latitude');
    fireEvent.change(lat, { target: { value: '200' } });
    expect(props.onMove).not.toHaveBeenCalled();
    expect(lat).toHaveAttribute('aria-invalid', 'true');
  });

  it('ponto já marcado: troca o tipo, remove ou fecha', () => {
    const props = renderCard('team');
    expect(screen.getByRole('region', { name: 'Equipe de combate' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /trocar para centro de comando/i }));
    expect(props.onSwitch).toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: /remover ponto/i }));
    expect(props.onRemove).toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Fechar' }));
    expect(props.onClose).toHaveBeenCalled();
  });

  it('ponto marcado: o nome só é salvo no botão de salvar (ou Enter), e vira o título do cartão', () => {
    const props = renderCard('team', { name: 'Equipe 3' });
    expect(screen.getByRole('region', { name: 'Equipe 3' })).toBeInTheDocument();
    const nome = screen.getByLabelText('Nome ou número');
    expect(nome).toHaveValue('Equipe 3');
    expect(screen.queryByRole('button', { name: 'Salvar nome' })).toBeNull(); // nada mudou: nada a salvar
    fireEvent.change(nome, { target: { value: 'Brigada Alfa' } });
    expect(props.onRename).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Salvar nome' }));
    expect(props.onRename).toHaveBeenCalledWith('Brigada Alfa');
    expect(screen.getByRole('status')).toHaveTextContent('Salvo neste aparelho');
  });

  it('Enter no nome também salva', () => {
    const props = renderCard('command');
    const nome = screen.getByLabelText('Nome ou número');
    fireEvent.change(nome, { target: { value: '  Base Norte ' } });
    fireEvent.keyDown(nome, { key: 'Enter' });
    expect(props.onRename).toHaveBeenCalledWith('Base Norte');
  });

  it('fechar com o nome digitado e não salvo salva antes de fechar', () => {
    const props = renderCard('team');
    fireEvent.change(screen.getByLabelText('Nome ou número'), { target: { value: 'Equipe 7' } });
    fireEvent.click(screen.getByRole('button', { name: 'Fechar' }));
    expect(props.onRename).toHaveBeenCalledWith('Equipe 7');
    expect(props.onClose).toHaveBeenCalled();
  });

  it('marcar o tipo do ponto (ou trocar) mostra que ficou salvo', () => {
    const props = { at, now: 0, onMove: vi.fn(), onChoose: vi.fn(), onSwitch: vi.fn(), onRemove: vi.fn(), onClose: vi.fn(), onRename: vi.fn(), onAddUpdate: vi.fn() };
    const { rerender } = render(<PinCard {...props} kind={null} />);
    expect(screen.queryByRole('status')).toBeNull();
    rerender(<PinCard {...props} kind="command" />);
    expect(screen.getByRole('status')).toHaveTextContent('Salvo neste aparelho');
  });

  it('registra uma atualização com o status e a ação ou comentário, e mostra as anteriores da mais nova para a mais antiga', () => {
    const updates: PinUpdate[] = [
      { at: '2026-12-09T13:00:00Z', status: 'a_caminho', text: 'Saindo da base' },
      { at: '2026-12-09T14:30:00Z', status: null, text: 'Aceiro de 200 m pronto na face norte' },
    ];
    const props = renderCard('team', { updates });
    const itens = screen.getAllByRole('listitem');
    expect(itens[0]).toHaveTextContent('Aceiro de 200 m pronto na face norte');
    expect(itens[0]).toHaveTextContent('há 30 min');
    expect(itens[1]).toHaveTextContent('A caminho');
    expect(itens[1]).toHaveTextContent('Saindo da base');
    expect(itens[0]).not.toHaveTextContent('agora');

    const registrar = screen.getByRole('button', { name: 'Registrar atualização' });
    expect(registrar).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: 'Em combate' }));
    expect(screen.getByRole('button', { name: 'Em combate' })).toHaveAttribute('aria-pressed', 'true');
    fireEvent.change(screen.getByLabelText('Ação ou comentário'), { target: { value: 'Linha de água na cabeça do fogo' } });
    fireEvent.click(registrar);
    expect(props.onAddUpdate).toHaveBeenCalledWith({ status: 'em_combate', text: 'Linha de água na cabeça do fogo' });
    expect(screen.getByLabelText('Ação ou comentário')).toHaveValue('');
  });

  it('a atualização do último minuto aparece como "agora", não "há 0 min"', () => {
    renderCard('command', { updates: [{ at: '2026-12-09T14:59:30Z', status: null, text: 'Posto montado' }] });
    expect(screen.getByRole('listitem')).toHaveTextContent('agora');
    expect(screen.getByRole('listitem')).not.toHaveTextContent('há 0 min');
  });
});

describe('cartão do pino numa operação', () => {
  const base = { at, now: Date.parse('2026-12-10T15:00:00Z'), onMove: vi.fn(), onChoose: vi.fn(), onSwitch: vi.fn(), onRemove: vi.fn(), onClose: vi.fn(), onRename: vi.fn(), onAddUpdate: vi.fn() };

  it('pino novo numa operação: vai para a operação, e a equipe só marca equipe de combate', () => {
    render(<PinCard {...base} kind={null} operation="Serra do Rio Preto" kinds={['team']} />);
    expect(screen.getByText(/vai para a operação Serra do Rio Preto/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /equipe de combate/i })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /centro de comando/i })).toBeNull();
  });

  it('ponto de outra equipe: mostra quem lançou e quem mandou cada atualização; não muda nome, lugar nem tipo', () => {
    const updates = [{ id: 'r-1', at: '2026-12-10T14:50:00Z', status: 'em_combate' as const, text: '', team: 'Equipe 4' }];
    render(<PinCard {...base} kind="team" name="Equipe 4" updates={updates} operation="Serra do Rio Preto" author="Equipe 4" canEdit={false} />);
    expect(screen.getByText('Lançado por Equipe 4')).toBeInTheDocument();
    expect(screen.getByRole('listitem')).toHaveTextContent('Equipe 4');
    expect(screen.queryByLabelText('Nome ou número')).toBeNull();
    expect(screen.getByLabelText('Latitude')).toBeDisabled();
    expect(screen.queryByRole('button', { name: /trocar para/i })).toBeNull();
    expect(screen.queryByRole('button', { name: /remover ponto/i })).toBeNull();
    expect(screen.getByText('Dividido com a operação Serra do Rio Preto.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Registrar atualização' })).toBeInTheDocument(); // qualquer um informa
  });

  it('ponto da própria equipe na operação: muda nome e lugar, mas não troca o tipo nem apaga', () => {
    render(<PinCard {...base} kind="team" operation="Serra do Rio Preto" author="Equipe 3" canEdit />);
    expect(screen.getByLabelText('Nome ou número')).toBeInTheDocument();
    expect(screen.getByLabelText('Latitude')).not.toBeDisabled();
    expect(screen.queryByRole('button', { name: /trocar para/i })).toBeNull();
    expect(screen.queryByRole('button', { name: /remover ponto/i })).toBeNull();
  });
});

describe('campos do informe no cartão', () => {
  it('em combate, mostra primeiro o que se vê ao chegar; os toques vão junto com a atualização', () => {
    const props = renderCard('team');
    expect(screen.queryByRole('group', { name: 'Comportamento do fogo' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Em combate' }));
    const groups = screen.getAllByRole('heading', { level: 5 }).map((heading) => heading.textContent);
    expect(groups).toEqual(['Ao chegar', 'Agora']);
    fireEvent.click(screen.getByRole('group', { name: 'Comportamento do fogo' }).querySelector('button[aria-pressed]')!);
    const threatened = screen.getByRole('group', { name: 'O que está ameaçado' });
    fireEvent.click(threatened.querySelectorAll('button')[0]);
    fireEvent.click(threatened.querySelectorAll('button')[1]);
    fireEvent.change(screen.getByLabelText('Pessoas no combate'), { target: { value: '12' } });
    fireEvent.click(screen.getByRole('button', { name: 'Registrar atualização' }));
    expect(props.onAddUpdate).toHaveBeenCalledWith({ status: 'em_combate', text: '', fields: { behavior: 'fumaca', threatened: ['casas', 'estrada'], people: 12 } });
  });

  it('extinto: o que se pede no fim vem primeiro; um campo só já registra a atualização', () => {
    const props = renderCard('team');
    fireEvent.click(screen.getByRole('button', { name: 'Extinto' }));
    expect(screen.getAllByRole('heading', { level: 5 }).map((heading) => heading.textContent)).toEqual(['No fim', 'Agora']);
    fireEvent.click(screen.getByRole('button', { name: 'Extinto' }));
    expect(screen.getByRole('button', { name: 'Registrar atualização' })).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: 'Mais de 1.000 ha' }));
    fireEvent.click(screen.getByRole('button', { name: 'Registrar atualização' }));
    expect(props.onAddUpdate).toHaveBeenCalledWith({ status: null, text: '', fields: { size: 'gt1000' } });
  });

  it('a lista de atualizações mostra os campos numa linha', () => {
    renderCard('team', { updates: [{ at: '2026-12-09T14:00:00Z', status: 'em_combate', text: '', fields: { behavior: 'rapido', people: 8 } }] });
    expect(screen.getByRole('listitem')).toHaveTextContent('Avançando rápido · 8 pessoas');
  });
});

describe('frente prevista', () => {
  const base = { at, onMove: vi.fn(), onChoose: vi.fn(), onSwitch: vi.fn(), onRemove: vi.fn(), onClose: vi.fn(), onRename: vi.fn(), onAddUpdate: vi.fn() };

  it('o comando marca onde o fogo deve chegar; o ponto não troca de tipo', () => {
    const view = render(<PinCard {...base} kind={null} kinds={['team', 'command', 'planned_front']} />);
    fireEvent.click(screen.getByRole('button', { name: 'Frente prevista' }));
    expect(base.onChoose).toHaveBeenCalledWith('planned_front');
    view.rerender(<PinCard {...base} kind="planned_front" kinds={['team', 'command', 'planned_front']} />);
    expect(screen.getByRole('heading', { level: 3 })).toHaveTextContent('Frente prevista');
    expect(screen.queryByRole('button', { name: /trocar para/i })).toBeNull();
    expect(screen.getByRole('button', { name: /remover ponto/i })).toBeInTheDocument();
  });
});
