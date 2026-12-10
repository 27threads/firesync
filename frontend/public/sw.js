/* firesync: service worker (RFC 0005, passo 9). Sem sinal, o mapa abre com a última versão do site, os últimos dados
   de fogo e os pedaços do mapa de fundo já vistos. Os pontos e a fila da operação já ficam no aparelho (localStorage);
   a sessão e os dados da operação (/ops) nunca entram no cache. */
const SITE = 'firesync-site-v1'; // páginas e arquivos do próprio site
const DATA = 'firesync-dados-v1'; // últimas respostas de leitura da API de fogo
const TILES = 'firesync-mapa-v1'; // pedaços do mapa de fundo já vistos
const MAX_TILES = 600; // algumas dezenas de MB: a área de uma operação em alguns níveis de zoom
const TILE_HOSTS = ['tiles.maps.eox.at', 'tile.openstreetmap.org', 'tiles.openfreemap.org', 'gibs.earthdata.nasa.gov'];

self.addEventListener('install', () => self.skipWaiting());

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((names) => Promise.all(names.filter((name) => name.startsWith('firesync-') && ![SITE, DATA, TILES].includes(name)).map((name) => caches.delete(name))))
      .then(() => self.clients.claim()),
  );
});

// Na primeira visita, a página carregou antes de o service worker assumir: ela manda o que já carregou para guardar.
self.addEventListener('message', (event) => {
  const urls = event.data && event.data.type === 'guardar' && Array.isArray(event.data.urls) ? event.data.urls : [];
  const own = urls.filter((url) => typeof url === 'string' && new URL(url).origin === self.location.origin);
  event.waitUntil(caches.open(SITE).then((cache) => Promise.all(own.map((url) => cache.add(url).catch(() => undefined)))));
});

const storable = (response) => response.ok && !/no-store/i.test(response.headers.get('cache-control') || '');

async function save(name, request, response) {
  if (storable(response)) await (await caches.open(name)).put(request, response.clone());
  return response;
}

// Rede primeiro; sem sinal, a última resposta guardada (e, para uma página do site, a página do mapa).
async function networkFirst(name, request, fallback) {
  try {
    return await save(name, request, await fetch(request));
  } catch (error) {
    const cache = await caches.open(name);
    const kept = (await cache.match(request)) || (fallback && (await cache.match(fallback)));
    if (kept) return kept;
    throw error;
  }
}

// Arquivo com nome versionado (/assets/): nunca muda, então o guardado basta.
async function cacheFirst(name, request) {
  return (await (await caches.open(name)).match(request)) || save(name, request, await fetch(request));
}

// Pedaço do mapa: o guardado, senão a rede com CORS (a resposta opaca de uma <img> pesaria demais no cache).
async function tile(request) {
  const cache = await caches.open(TILES);
  const kept = await cache.match(request);
  if (kept) return kept;
  let response;
  try {
    response = await fetch(request.url, { mode: 'cors', credentials: 'omit' });
  } catch {
    return fetch(request); // servidor sem CORS: passa direto, sem cache
  }
  if (!storable(response)) return response;
  await cache.put(request, response.clone());
  const keys = await cache.keys();
  await Promise.all(keys.slice(0, Math.max(0, keys.length - MAX_TILES)).map((key) => cache.delete(key)));
  return response;
}

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.pathname.includes('/api/v1/ops')) return; // sessão e dados da operação: sempre direto ao servidor
  const own = url.origin === self.location.origin;
  if (url.pathname.startsWith('/api/v1/')) event.respondWith(networkFirst(DATA, request));
  else if (own && request.mode === 'navigate') event.respondWith(networkFirst(SITE, request, url.pathname.startsWith('/en/') ? '/en/' : '/'));
  else if (own && url.pathname.startsWith('/assets/')) event.respondWith(cacheFirst(SITE, request));
  else if (own) event.respondWith(networkFirst(SITE, request));
  else if (TILE_HOSTS.includes(url.hostname)) event.respondWith(tile(request));
});
