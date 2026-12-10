/** O pedaço de navigator.serviceWorker que o registro usa (para testar sem navegador). */
interface Container {
  register: (url: string) => Promise<unknown>;
  ready: Promise<{ active: { postMessage: (message: unknown) => void } | null }>;
}

/**
 * Registra o service worker (public/sw.js), que deixa o mapa abrir sem sinal (RFC 0005, passo 9), e manda guardar o
 * que a página já carregou do próprio site antes de ele assumir. Sem suporte ou com erro, o site segue normal.
 */
export async function registerServiceWorker(container: Container | undefined, page: string, origin: string, resources: string[]): Promise<void> {
  if (!container) return;
  try {
    await container.register('/sw.js');
    const registration = await container.ready;
    registration.active?.postMessage({ type: 'guardar', urls: [page, ...resources.filter((url) => url.startsWith(`${origin}/`))] });
  } catch {
    // Navegação privada, http sem TLS ou outro bloqueio: o site funciona, só não abre sem sinal.
  }
}
