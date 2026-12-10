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
