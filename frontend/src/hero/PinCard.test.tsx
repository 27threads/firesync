import { fireEvent, render, screen } from '@testing-library/react';
import { PinCard } from './PinCard';

const at = { lat: -3.10123, lon: -60.02519 };

function renderCard(kind: 'team' | 'command' | null) {
  const props = { at, kind, onMove: vi.fn(), onChoose: vi.fn(), onSwitch: vi.fn(), onRemove: vi.fn(), onClose: vi.fn() };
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
});
