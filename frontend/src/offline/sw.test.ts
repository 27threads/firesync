import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

// O service worker (public/sw.js) roda num contexto próprio; aqui ele roda com um "self", um cache e uma rede de
// mentira, para conferir o que vai para o cache, o que volta sem sinal e o que nunca é guardado.
const SOURCE = readFileSync(resolve(__dirname, '../../public/sw.js'), 'utf-8');
const ORIGIN = 'https://firesync.test';

type Req = { url: string; method?: string; mode?: string };
type Listener = (event: Record<string, unknown>) => void;

function load(network: (url: string, init?: RequestInit) => Promise<Response>) {
  const stores = new Map<string, Map<string, Response>>();
  const key = (request: Req | string) => (typeof request === 'string' ? new URL(request, ORIGIN).href : request.url);
  const caches = {
    open: async (name: string) => {
      if (!stores.has(name)) stores.set(name, new Map());
      const store = stores.get(name)!;
      return {
        match: async (request: Req | string) => store.get(key(request))?.clone(),
        put: async (request: Req | string, response: Response) => void store.set(key(request), response),
        add: async (url: string) => void store.set(key(url), await network(key(url))),
        keys: async () => [...store.keys()].map((url) => ({ url })),
        delete: async (request: Req | string) => store.delete(key(request)),
      };
    },
    keys: async () => [...stores.keys()],
    delete: async (name: string) => stores.delete(name),
  };
  const listeners = new Map<string, Listener>();
  const self = {
    location: { origin: ORIGIN },
    addEventListener: (type: string, listener: Listener) => listeners.set(type, listener),
    skipWaiting: vi.fn(),
    clients: { claim: vi.fn(async () => undefined) },
  };
  const fetcher = vi.fn((input: Req | string, init?: RequestInit) => network(key(input), init));
  new Function('self', 'caches', 'fetch', SOURCE)(self, caches, fetcher);
  const dispatch = async (type: string, fields: Record<string, unknown>) => {
    const pending: Promise<unknown>[] = [];
    let answer: Promise<Response> | undefined;
    listeners.get(type)!({ ...fields, waitUntil: (p: Promise<unknown>) => pending.push(p), respondWith: (p: Promise<Response>) => (answer = p) });
    const response = answer ? await answer : undefined;
    await Promise.all(pending);
    return response;
  };
  const request = (path: string, extra: Partial<Req> = {}) => dispatch('fetch', { request: { url: new URL(path, ORIGIN).href, method: 'GET', mode: 'cors', ...extra } });
  return { stores, fetcher, self, dispatch, request };
}

const ok = (body: string, headers: Record<string, string> = {}) => Promise.resolve(new Response(body, { headers }));
const offline = () => Promise.reject(new TypeError('Failed to fetch'));

describe('service worker: o mapa abre sem sinal', () => {
  it('a página vem da rede e fica guardada; sem sinal, abre a guardada', async () => {
    let online = true;
    const sw = load((url) => (online ? ok(`página ${url}`) : offline()));
    expect(await (await sw.request('/', { mode: 'navigate' }))!.text()).toBe(`página ${ORIGIN}/`);
    online = false;
    expect(await (await sw.request('/', { mode: 'navigate' }))!.text()).toBe(`página ${ORIGIN}/`);
    // Um endereço do site nunca aberto, sem sinal: abre a página do mapa guardada.
    expect(await (await sw.request('/?zoom=8', { mode: 'navigate' }))!.text()).toBe(`página ${ORIGIN}/`);
  });

  it('os arquivos do site com nome versionado vêm do cache sem perguntar à rede', async () => {
    const sw = load((url) => ok(`arquivo ${url}`));
    await sw.request('/assets/HeroMap-abc.js');
    expect(sw.fetcher).toHaveBeenCalledTimes(1);
    expect(await (await sw.request('/assets/HeroMap-abc.js'))!.text()).toBe(`arquivo ${ORIGIN}/assets/HeroMap-abc.js`);
    expect(sw.fetcher).toHaveBeenCalledTimes(1);
  });

  it('os últimos dados de fogo voltam sem sinal; a sessão e os dados da operação nunca vão para o cache', async () => {
    let online = true;
    const sw = load((url) => (online ? ok(`dados ${url}`, url.includes('no-store') ? { 'Cache-Control': 'no-store' } : {}) : offline()));
    const api = 'https://api.firesync.test/api/v1/detections/recent?bbox=1';
    await sw.request(api);
    expect(await sw.request('https://api.firesync.test/api/v1/ops/op-1/estado')).toBeUndefined(); // passa direto
    await sw.request('https://api.firesync.test/api/v1/health?no-store');
    online = false;
    expect(await (await sw.request(api))!.text()).toBe(`dados ${api}`);
    const saved = [...sw.stores.values()].flatMap((store) => [...store.keys()]);
    expect(saved.some((url) => url.includes('/ops/'))).toBe(false);
    expect(saved.some((url) => url.includes('no-store'))).toBe(false);
    await expect(sw.request('https://api.firesync.test/api/v1/health?no-store')).rejects.toThrow('Failed to fetch');
  });

  it('pedidos que mudam algo e endereços de fora passam direto', async () => {
    const sw = load((url) => ok(url));
    expect(await sw.request('https://api.firesync.test/api/v1/calendar', { method: 'POST' })).toBeUndefined();
    expect(await sw.request('https://outro.site/x.js')).toBeUndefined();
  });

  it('os pedaços do mapa de fundo já vistos ficam guardados, até um limite', async () => {
    const sw = load((url, init) => ok(`${init?.mode} ${url}`));
    const tile = (n: number) => `https://tile.openstreetmap.org/8/${n}/1.png`;
    expect(await (await sw.request(tile(0), { mode: 'no-cors' }))!.text()).toBe(`cors ${tile(0)}`);
    for (let n = 1; n <= 600; n += 1) await sw.request(tile(n), { mode: 'no-cors' });
    const tiles = [...sw.stores.entries()].find(([name]) => name.includes('mapa'))![1];
    expect(tiles.size).toBe(600);
    expect(tiles.has(tile(0))).toBe(false); // o mais antigo sai primeiro
  });

  it('o pedaço de mapa de um servidor sem CORS passa direto, sem ir para o cache', async () => {
    const sw = load((url, init) => (init?.mode === 'cors' ? offline() : ok(`opaco ${url}`)));
    const tile = 'https://gibs.earthdata.nasa.gov/wmts/1/2/3.jpg';
    expect(await (await sw.request(tile, { mode: 'no-cors' }))!.text()).toBe(`opaco ${tile}`);
    expect([...sw.stores.values()].every((store) => store.size === 0)).toBe(true);
  });

  it('guarda o que a página já carregou antes de o service worker assumir (a primeira visita)', async () => {
    const sw = load((url) => ok(url));
    await sw.dispatch('message', { data: { type: 'guardar', urls: [`${ORIGIN}/`, `${ORIGIN}/assets/a.js`, 'https://outro.site/b.js'] } });
    const saved = [...sw.stores.values()].flatMap((store) => [...store.keys()]);
    expect(saved).toEqual([`${ORIGIN}/`, `${ORIGIN}/assets/a.js`]);
  });

  it('uma versão nova apaga os caches das versões velhas e assume as páginas abertas', async () => {
    const sw = load((url) => ok(url));
    sw.stores.set('firesync-site-v0', new Map());
    sw.stores.set('outro-cache', new Map());
    await sw.dispatch('activate', {});
    expect([...sw.stores.keys()]).toEqual(['outro-cache']);
    expect(sw.self.clients.claim).toHaveBeenCalled();
  });
});

