import type * as LeafletNs from 'leaflet';

export type LeafletModule = typeof LeafletNs;

let loaderPromise: Promise<LeafletModule> | null = null;

/** Dynamically loads Leaflet, its CSS, and Leaflet-Geoman on demand (never on initial paint). */
export function loadLeafletWithGeoman(): Promise<LeafletModule> {
  if (!loaderPromise) {
    loaderPromise = (async () => {
      // O CSS (na ordem: Leaflet, depois Geoman) e o Leaflet vêm juntos; só o Geoman precisa esperar o Leaflet.
      const css = import('leaflet/dist/leaflet.css').then(() => import('@geoman-io/leaflet-geoman-free/dist/leaflet-geoman.css'));
      const [, mod] = await Promise.all([css, import('leaflet')]);
      const L = ((mod as { default?: LeafletModule }).default ?? mod) as LeafletModule;
      // Leaflet-Geoman attaches to global L when imported as a plugin.
      (globalThis as { L?: LeafletModule }).L = L;
      await import('@geoman-io/leaflet-geoman-free');
      return L;
    })();
  }
  return loaderPromise;
}
