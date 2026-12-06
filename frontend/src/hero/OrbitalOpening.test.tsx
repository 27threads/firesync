import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { OrbitalOpening } from './OrbitalOpening';

// O WebGL não existe no jsdom; a cena 3D tem a própria checagem no navegador.
vi.mock('./OrbitalScene', () => ({ default: () => <div data-testid="scene" /> }));

describe('OrbitalOpening', () => {
  it('opens with the question the tool answers, the NASA data credit and a way into the explorer', () => {
    render(<OrbitalOpening />);
    expect(screen.getByRole('heading', { level: 1, name: /firesync/i })).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 2, name: /esse fogo é normal/i })).toBeInTheDocument();
    expect(screen.getByText(/NASA FIRMS · MODIS C6\.1 \(Aqua\) · VIIRS C2/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Explore uma área' })).toBeInTheDocument();
  });

  it('scrolls to the explorer from the main button', () => {
    document.body.innerHTML = '<section id="explore"></section>';
    const explore = document.getElementById('explore')!;
    explore.scrollIntoView = vi.fn();
    render(<OrbitalOpening />);
    fireEvent.click(screen.getByRole('button', { name: 'Explore uma área' }));
    expect(explore.scrollIntoView).toHaveBeenCalled();
  });

  it('has no pause button or chapter dots: the globe tells its story by scrolling', () => {
    render(<OrbitalOpening />);
    expect(screen.queryByRole('button', { name: /pause the globe|play the globe|chapter/i })).toBeNull();
  });
});

describe('OrbitalOpening with a shared area link', () => {
  afterEach(() => window.history.replaceState(null, '', '/'));

  it('goes straight down to the map, so the link opens on the area', async () => {
    window.history.replaceState(null, '', '/?at=-3.1,-52.2&view=risk');
    const scrollTo = vi.spyOn(window, 'scrollTo').mockImplementation(() => undefined);
    render(<OrbitalOpening />);
    await waitFor(() => expect(scrollTo).toHaveBeenCalledWith(expect.objectContaining({ behavior: 'instant' })));
    scrollTo.mockRestore();
  });

  it('does not load the 3D globe for a link: it opens on the map, the globe only comes if the person scrolls back up', async () => {
    window.history.replaceState(null, '', '/?at=-3.1,-52.2&view=risk');
    // Sem movimento reduzido (o jsdom não tem matchMedia e conta como reduzido, que mostra sempre o globo).
    vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener: () => undefined, removeEventListener: () => undefined }));
    const scrollTo = vi.spyOn(window, 'scrollTo').mockImplementation(() => undefined);
    render(<OrbitalOpening />);
    // Antes do salto para o mapa (no jsdom a página não rola de verdade, então depois dele o globo volta).
    expect(screen.queryByTestId('scene')).toBeNull();
    await waitFor(() => expect(scrollTo).toHaveBeenCalled());
    scrollTo.mockRestore();
    vi.unstubAllGlobals();
  });

  it('loads the 3D globe right away without a link', async () => {
    render(<OrbitalOpening />);
    expect(await screen.findByTestId('scene')).toBeInTheDocument();
  });

  it('stays on the globe without a link', () => {
    const scrollTo = vi.spyOn(window, 'scrollTo').mockImplementation(() => undefined);
    render(<OrbitalOpening />);
    expect(scrollTo).not.toHaveBeenCalled();
    scrollTo.mockRestore();
  });
});
