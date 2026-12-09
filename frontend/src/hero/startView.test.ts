import { loadView, markWelcomed, saveView, shouldWelcome, VIEW_KEY, WELCOME_KEY } from './startView';

function memoryStorage(): Storage {
  const data = new Map<string, string>();
  return {
    get length() {
      return data.size;
    },
    clear: () => data.clear(),
    getItem: (k) => data.get(k) ?? null,
    key: (i) => [...data.keys()][i] ?? null,
    removeItem: (k) => void data.delete(k),
    setItem: (k, v) => void data.set(k, String(v)),
  };
}

describe('abertura: só na primeira visita', () => {
  it('mostra o globo e a pergunta na primeira visita; depois, abre direto no mapa', () => {
    const storage = memoryStorage();
    expect(shouldWelcome(storage, '')).toBe(true);
    markWelcomed(storage);
    expect(storage.getItem(WELCOME_KEY)).toBe('1');
    expect(shouldWelcome(storage, '')).toBe(false);
  });

  it('um link de área abre direto no lugar, sem a abertura', () => {
    expect(shouldWelcome(memoryStorage(), '?at=-4.9,-42.1&view=fire')).toBe(false);
  });

  it('sem armazenamento (modo privado bloqueado), mostra a abertura e não quebra', () => {
    expect(shouldWelcome(null, '')).toBe(true);
    expect(() => markWelcomed(null)).not.toThrow();
    expect(loadView(null)).toBeNull();
  });
});

describe('o mapa lembra onde a pessoa parou', () => {
  it('guarda e devolve o centro e o zoom', () => {
    const storage = memoryStorage();
    saveView(storage, { lat: -4.91234, lon: -42.08766, zoom: 10.5 });
    expect(storage.getItem(VIEW_KEY)).toBe('-4.9123,-42.0877,10.5');
    expect(loadView(storage)).toEqual({ lat: -4.9123, lon: -42.0877, zoom: 10.5 });
  });

  it('ignora o que não for uma vista válida', () => {
    const storage = memoryStorage();
    expect(loadView(storage)).toBeNull();
    storage.setItem(VIEW_KEY, 'abc');
    expect(loadView(storage)).toBeNull();
    storage.setItem(VIEW_KEY, '-95,10,4');
    expect(loadView(storage)).toBeNull();
  });
});
