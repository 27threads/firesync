import { act, fireEvent, render, screen } from '@testing-library/react';
import { MapStart } from './MapStart';
import { WELCOME_KEY } from './startView';

vi.mock('./OrbitalScene', () => ({ default: () => <div data-testid="scene" /> }));
// O mapa de verdade precisa do Leaflet e da rede; aqui basta o botão que afasta além do Brasil.
vi.mock('./HeroMap', () => ({
  default: ({ onLeaveToGlobe }: { onLeaveToGlobe?: () => void }) => (
    <button type="button" onClick={onLeaveToGlobe}>
      Afastar além do Brasil
    </button>
  ),
}));

describe('MapStart: o mapa e o globo', () => {
  beforeEach(() => localStorage.setItem(WELCOME_KEY, '1'));
  afterEach(() => localStorage.clear());

  it('quem já passou pela abertura vê o mapa; afastar além do Brasil volta ao globo visto de longe', async () => {
    render(<MapStart onNext={() => undefined} />);
    const afastar = await screen.findByRole('button', { name: 'Afastar além do Brasil' });
    expect(screen.queryByRole('dialog')).toBeNull();
    fireEvent.click(afastar);
    const globo = screen.getByRole('dialog', { name: /quer ver o fogo perto de você/i });
    expect(globo).toHaveAttribute('data-rising', 'true');
    vi.useFakeTimers();
    fireEvent.click(screen.getByRole('button', { name: 'Ver o Brasil inteiro' }));
    act(() => vi.advanceTimersByTime(3000));
    vi.useRealTimers();
    expect(screen.queryByRole('dialog')).toBeNull();
  });
});
