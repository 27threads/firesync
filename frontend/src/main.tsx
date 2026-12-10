import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '@fontsource-variable/archivo/wdth.css';
import { App } from './App';
import { setupLanguage } from './langSwitch';
import { prefersReducedMotion } from './hero/heroIntro';
import { MapStart } from './hero/MapStart';
import './styles.css';
import { registerServiceWorker } from './offline/registerServiceWorker';

setupLanguage();

// Sem sinal, o mapa abre com o que já foi visto (RFC 0005, passo 9). Só no site publicado: no desenvolvimento, o
// cache atrapalharia ver as mudanças.
if (import.meta.env.PROD) {
  window.addEventListener('load', () => {
    const resources = performance.getEntriesByType('resource').map((entry) => entry.name);
    void registerServiceWorker('serviceWorker' in navigator ? navigator.serviceWorker : undefined, window.location.href, window.location.origin, resources);
  });
}

// O cabeçalho quebra em mais linhas nas telas estreitas: a altura medida é a que o mapa desconta para caber na janela.
const masthead = document.querySelector<HTMLElement>('.masthead');
if (masthead && typeof ResizeObserver !== 'undefined') {
  new ResizeObserver(() => document.documentElement.style.setProperty('--masthead-h', `${Math.ceil(masthead.offsetHeight)}px`)).observe(masthead);
}

// O mapa do fogo é a primeira tela; na primeira visita, a abertura com o globo pergunta onde a pessoa quer começar.
const goToArea = () => document.getElementById('explore')?.scrollIntoView({ behavior: prefersReducedMotion() ? 'auto' : 'smooth', block: 'start' });
const mapRoot = document.getElementById('map-root');
if (mapRoot) {
  createRoot(mapRoot).render(
    <StrictMode>
      <MapStart onNext={goToArea} />
    </StrictMode>,
  );
}

const toolRoot = document.getElementById('tool-root');
if (!toolRoot) {
  throw new Error('index.html is missing the #tool-root element');
}

createRoot(toolRoot).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
