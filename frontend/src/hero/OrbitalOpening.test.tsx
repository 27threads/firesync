import { fireEvent, render, screen } from '@testing-library/react';
import { OrbitalOpening } from './OrbitalOpening';

// O WebGL não existe no jsdom; a cena 3D tem a própria checagem no navegador.
vi.mock('./OrbitalScene', () => ({ default: () => <div data-testid="scene" /> }));

describe('OrbitalOpening (Sobre)', () => {
  it('diz para quem é e o que o firesync responde, com o crédito dos dados da NASA', () => {
    render(<OrbitalOpening />);
    expect(screen.getByText(/para quem combate o fogo: comandantes e brigadas/i)).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 2, name: /onde está o fogo/i })).toBeInTheDocument();
    expect(screen.getByText(/NASA FIRMS · MODIS C6\.1 \(Aqua\) · VIIRS C2/)).toBeInTheDocument();
  });

  it('não pergunta mais se o fogo é normal: a página abre no mapa, não na comparação com o usual', () => {
    render(<OrbitalOpening />);
    expect(screen.queryByText(/esse fogo é normal/i)).toBeNull();
    // O h1 da página fica no mapa, a primeira tela.
    expect(screen.queryByRole('heading', { level: 1 })).toBeNull();
  });

  it('o botão principal volta ao mapa', () => {
    document.body.innerHTML = '<div id="top"></div>';
    const top = document.getElementById('top')!;
    top.scrollIntoView = vi.fn();
    render(<OrbitalOpening />);
    fireEvent.click(screen.getByRole('button', { name: 'Voltar ao mapa' }));
    expect(top.scrollIntoView).toHaveBeenCalled();
  });

  it('has no pause button or chapter dots: the globe tells its story by scrolling', () => {
    render(<OrbitalOpening />);
    expect(screen.queryByRole('button', { name: /pause the globe|play the globe|chapter/i })).toBeNull();
  });

  it('não carrega o mapa: ele é a primeira tela da página, fora do Sobre', () => {
    const { container } = render(<OrbitalOpening />);
    expect(container.querySelector('.hm')).toBeNull();
  });

  it('carrega o globo 3D (sem IntersectionObserver no jsdom, de imediato)', async () => {
    render(<OrbitalOpening />);
    expect(await screen.findByTestId('scene')).toBeInTheDocument();
  });
});
