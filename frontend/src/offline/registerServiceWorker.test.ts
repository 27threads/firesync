import { registerServiceWorker } from './registerServiceWorker';

describe('registro do service worker', () => {
  it('registra /sw.js e manda guardar o que a página já carregou do próprio site', async () => {
    const postMessage = vi.fn();
    const register = vi.fn(async () => ({}));
    const container = { register, ready: Promise.resolve({ active: { postMessage } }) };
    const resources = ['https://firesync.test/assets/a.js', 'https://tiles.maps.eox.at/1.jpg', 'https://firesync.test/brazil-states.geojson'];
    await registerServiceWorker(container, 'https://firesync.test/en/', 'https://firesync.test', resources);
    expect(register).toHaveBeenCalledWith('/sw.js');
    expect(postMessage).toHaveBeenCalledWith({
      type: 'guardar',
      urls: ['https://firesync.test/en/', 'https://firesync.test/assets/a.js', 'https://firesync.test/brazil-states.geojson'],
    });
  });

  it('sem suporte ou com erro no registro, o site segue normal', async () => {
    await expect(registerServiceWorker(undefined, 'https://firesync.test/', 'https://firesync.test', [])).resolves.toBeUndefined();
    const container = { register: vi.fn(async () => Promise.reject(new Error('SecurityError'))), ready: new Promise<never>(() => undefined) };
    await expect(registerServiceWorker(container, 'https://firesync.test/', 'https://firesync.test', [])).resolves.toBeUndefined();
  });
});
