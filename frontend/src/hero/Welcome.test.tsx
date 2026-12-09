import { act, fireEvent, render, screen } from '@testing-library/react';
import { Welcome } from './Welcome';

// O WebGL não existe no jsdom; a cena 3D tem a própria checagem no navegador.
vi.mock('./OrbitalScene', () => ({ default: () => <div data-testid="scene" /> }));

describe('Welcome: o mundo, a proposta de valor e a pergunta da localização', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('mostra a proposta para quem combate o fogo e pergunta se quer ver o fogo perto de você', () => {
    render(<Welcome onDone={() => undefined} />);
    expect(screen.getByRole('dialog', { name: /quer ver o fogo perto de você/i })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: /cada hora conta/i })).toBeInTheDocument();
    expect(screen.getByText(/para quem combate o fogo/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Usar minha localização' })).toHaveFocus();
    expect(screen.getByRole('combobox', { name: /buscar local/i })).toBeInTheDocument();
  });

  it('usar a localização: o globo desce e o mapa vai até a pessoa', () => {
    const onDone = vi.fn();
    render(<Welcome onDone={onDone} />);
    fireEvent.click(screen.getByRole('button', { name: 'Usar minha localização' }));
    expect(onDone).not.toHaveBeenCalled();
    act(() => vi.advanceTimersByTime(2000));
    expect(onDone).toHaveBeenCalledWith({ kind: 'me' });
  });

  it('ver o Brasil inteiro, ou fechar com Esc, abre o mapa sem pedir a localização', () => {
    const onDone = vi.fn();
    render(<Welcome onDone={onDone} />);
    fireEvent.click(screen.getByRole('button', { name: 'Ver o Brasil inteiro' }));
    act(() => vi.advanceTimersByTime(2000));
    expect(onDone).toHaveBeenCalledWith({ kind: 'brazil' });
    const onEsc = vi.fn();
    render(<Welcome onDone={onEsc} />);
    fireEvent.keyDown(document, { key: 'Escape' });
    act(() => vi.advanceTimersByTime(2000));
    expect(onEsc).toHaveBeenCalledWith({ kind: 'brazil' });
  });

  it('ao afastar o mapa, o globo sobe do Brasil e só então a pergunta aparece', () => {
    render(<Welcome rising onDone={() => undefined} />);
    const dialog = screen.getByRole('dialog', { name: /quer ver o fogo perto de você/i });
    expect(dialog).toHaveAttribute('data-rising', 'true');
    act(() => vi.advanceTimersByTime(2000));
    expect(dialog).toHaveAttribute('data-rising', 'false');
  });

  it('quem prefere o zoom entra no mapa sem escolher: rolar para aproximar desce o globo até o Brasil', () => {
    const onDone = vi.fn();
    render(<Welcome onDone={onDone} />);
    const dialog = screen.getByRole('dialog', { name: /quer ver o fogo perto de você/i });
    // Rolar para cima afasta, como no mapa: não entra.
    fireEvent.wheel(dialog, { deltaY: -300 });
    act(() => vi.advanceTimersByTime(2000));
    expect(onDone).not.toHaveBeenCalled();
    fireEvent.wheel(dialog, { deltaY: 300 });
    expect(dialog).toHaveAttribute('data-leaving', 'true');
    act(() => vi.advanceTimersByTime(2000));
    expect(onDone).toHaveBeenCalledWith({ kind: 'brazil' });
  });

  it('a pinça do trackpad (Ctrl + roda) e a dos dedos na tela também entram', () => {
    const onPinch = vi.fn();
    const { unmount } = render(<Welcome onDone={onPinch} />);
    fireEvent.wheel(screen.getByRole('dialog'), { deltaY: -40, ctrlKey: true });
    act(() => vi.advanceTimersByTime(2000));
    expect(onPinch).toHaveBeenCalledWith({ kind: 'brazil' });
    unmount();

    const onTouch = vi.fn();
    render(<Welcome onDone={onTouch} />);
    const dialog = screen.getByRole('dialog');
    fireEvent.touchStart(dialog, { touches: [{ clientX: 100, clientY: 300 }, { clientX: 200, clientY: 300 }] });
    fireEvent.touchMove(dialog, { touches: [{ clientX: 60, clientY: 300 }, { clientX: 240, clientY: 300 }] });
    act(() => vi.advanceTimersByTime(2000));
    expect(onTouch).toHaveBeenCalledWith({ kind: 'brazil' });
  });

  it('voltando do mapa, o resto do giro que afastou não desce de novo', () => {
    const onDone = vi.fn();
    render(<Welcome rising onDone={onDone} />);
    fireEvent.wheel(screen.getByRole('dialog'), { deltaY: 300 });
    act(() => vi.advanceTimersByTime(2000));
    expect(onDone).not.toHaveBeenCalled();
  });
});
