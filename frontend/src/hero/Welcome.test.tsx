import { act, fireEvent, render, screen } from '@testing-library/react';
import { Welcome } from './Welcome';
import { HINT_MS, wheelGate } from './wheelGesture';

// O WebGL não existe no jsdom; a cena 3D tem a própria checagem no navegador.
vi.mock('./OrbitalScene', () => ({ default: () => <div data-testid="scene" /> }));

describe('Welcome: o mundo, a proposta de valor e a pergunta da localização', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('mostra a proposta (agilidade no combate, focos e equipes em campo) e pergunta se quer ver o fogo perto de você', () => {
    render(<Welcome onDone={() => undefined} />);
    expect(screen.getByRole('dialog', { name: /quer ver o fogo perto de você/i })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: /cada minuto conta.*agilidade no combate.*menos espaço para o fogo/i })).toBeInTheDocument();
    expect(screen.getByText(/atualizações das equipes em campo/i)).toBeInTheDocument();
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

  // A roda é um gesto só para o globo e o mapa: cada teste começa depois de uma pausa, como um giro novo.
  const pause = () => act(() => vi.advanceTimersByTime(2000));

  it('no computador só rolar para cima aproxima: rolar para cima desce o globo até o Brasil; para baixo não, e o aviso volta', () => {
    const onDone = vi.fn();
    render(<Welcome onDone={onDone} />);
    const dialog = screen.getByRole('dialog', { name: /quer ver o fogo perto de você/i });
    const hint = screen.getByText('Role para cima para ver o mapa');
    act(() => vi.advanceTimersByTime(HINT_MS));
    expect(hint).toHaveAttribute('data-on', 'false');
    fireEvent.wheel(dialog, { deltaY: 300 });
    expect(hint).toHaveAttribute('data-on', 'true');
    pause();
    expect(onDone).not.toHaveBeenCalled();
    fireEvent.wheel(dialog, { deltaY: -300 });
    expect(dialog).toHaveAttribute('data-leaving', 'true');
    pause();
    expect(onDone).toHaveBeenCalledWith({ kind: 'brazil' });
  });

  it('no celular, deslizar para rolar a página para baixo também desce o globo até o Brasil', () => {
    const onDone = vi.fn();
    render(<Welcome onDone={onDone} />);
    const dialog = screen.getByRole('dialog');
    fireEvent.touchStart(dialog, { touches: [{ clientX: 200, clientY: 600 }] });
    fireEvent.touchMove(dialog, { touches: [{ clientX: 200, clientY: 540 }] });
    pause();
    expect(onDone).toHaveBeenCalledWith({ kind: 'brazil' });
  });

  it('a pinça do trackpad (Ctrl + roda) e a dos dedos na tela também entram', () => {
    const onPinch = vi.fn();
    const { unmount } = render(<Welcome onDone={onPinch} />);
    pause();
    fireEvent.wheel(screen.getByRole('dialog'), { deltaY: -40, ctrlKey: true });
    pause();
    expect(onPinch).toHaveBeenCalledWith({ kind: 'brazil' });
    unmount();

    const onTouch = vi.fn();
    render(<Welcome onDone={onTouch} />);
    const dialog = screen.getByRole('dialog');
    fireEvent.touchStart(dialog, { touches: [{ clientX: 100, clientY: 300 }, { clientX: 200, clientY: 300 }] });
    fireEvent.touchMove(dialog, { touches: [{ clientX: 60, clientY: 300 }, { clientX: 240, clientY: 300 }] });
    pause();
    expect(onTouch).toHaveBeenCalledWith({ kind: 'brazil' });
  });

  it('girar sobre a busca não desce o globo', () => {
    const onDone = vi.fn();
    render(<Welcome onDone={onDone} />);
    pause();
    fireEvent.wheel(screen.getByRole('combobox', { name: /buscar local/i }), { deltaY: 300 });
    pause();
    expect(onDone).not.toHaveBeenCalled();
  });

  it('voltando do mapa (afastou além do Brasil), continuar afastando não desce de novo; aproximar (rolar para cima) desce', () => {
    const onDone = vi.fn();
    render(<Welcome rising onDone={onDone} />);
    const dialog = screen.getByRole('dialog');
    pause();
    fireEvent.wheel(dialog, { deltaY: 300 });
    pause();
    expect(onDone).not.toHaveBeenCalled();
    fireEvent.wheel(dialog, { deltaY: -300 });
    pause();
    expect(onDone).toHaveBeenCalledWith({ kind: 'brazil' });
  });

  it('o resto de um giro que acabou de passar entre globo e mapa (inércia do trackpad) não faz a passagem de volta', () => {
    const onDone = vi.fn();
    render(<Welcome rising onDone={onDone} />);
    const dialog = screen.getByRole('dialog');
    pause();
    // O giro que afastou o mapa até o globo ainda corre quando a passagem acontece.
    fireEvent.wheel(dialog, { deltaY: 0 });
    wheelGate.hold();
    for (let i = 0; i < 60; i += 1) {
      fireEvent.wheel(dialog, { deltaY: -100 });
      act(() => vi.advanceTimersByTime(30));
    }
    pause();
    expect(onDone).not.toHaveBeenCalled();
  });

  it('diz como chegar ao mapa pela roda: rolar para cima, na primeira visita e ao voltar do mapa', () => {
    const { unmount } = render(<Welcome onDone={vi.fn()} />);
    const hint = screen.getByText('Role para cima para ver o mapa');
    expect(hint).toHaveAttribute('data-on', 'true');
    // Some sozinho em poucos segundos, para não poluir a tela.
    act(() => vi.advanceTimersByTime(HINT_MS));
    expect(hint).toHaveAttribute('data-on', 'false');
    unmount();
    render(<Welcome rising onDone={vi.fn()} />);
    expect(screen.getByText('Role para cima para voltar ao mapa')).toBeInTheDocument();
  });
});
