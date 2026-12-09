import { lazy, StrictMode, Suspense } from 'react';
import { createRoot } from 'react-dom/client';
import '@fontsource-variable/archivo/wdth.css';
import { App } from './App';
import { LANG, LANG_KEY, otherLangPath, preferredRedirect } from './i18n';
import { prefersReducedMotion } from './hero/heroIntro';
import { OrbitalOpening } from './hero/OrbitalOpening';
import './styles.css';

// Idioma: a escolha fica salva no navegador; o botão PT/EN leva à mesma vista no outro idioma.
const savedLang = (() => {
  try {
    return localStorage.getItem(LANG_KEY);
  } catch {
    return null;
  }
})();
const redirect = preferredRedirect(LANG, savedLang, location.search, location.hash);
if (redirect) location.replace(redirect);
document.querySelector<HTMLAnchorElement>('.lang-switch')?.addEventListener('click', (event) => {
  event.preventDefault();
  const next = LANG === 'en' ? 'pt' : 'en';
  try {
    localStorage.setItem(LANG_KEY, next);
  } catch {
    // Sem armazenamento, troca só desta vez.
  }
  location.assign(otherLangPath(LANG, location.search, location.hash));
});

// O cabeçalho quebra em mais linhas nas telas estreitas: a altura medida é a que o mapa desconta para caber na janela.
const masthead = document.querySelector<HTMLElement>('.masthead');
if (masthead && typeof ResizeObserver !== 'undefined') {
  new ResizeObserver(() => document.documentElement.style.setProperty('--masthead-h', `${Math.ceil(masthead.offsetHeight)}px`)).observe(masthead);
}

// O mapa do fogo é a primeira tela (fase 1, 09/12/2026): o comandante abre o site e já vê onde está o fogo.
const HeroMap = lazy(() => import('./hero/HeroMap'));
const goToArea = () => document.getElementById('explore')?.scrollIntoView({ behavior: prefersReducedMotion() ? 'auto' : 'smooth', block: 'start' });
const mapRoot = document.getElementById('map-root');
if (mapRoot) {
  createRoot(mapRoot).render(
    <StrictMode>
      <Suspense fallback={null}>
        <HeroMap active onNext={goToArea} />
      </Suspense>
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

// O "Sobre" com o globo substitui o texto fixo do #opening-root, que fica para quem abre sem JS.
const openingRoot = document.getElementById('opening-root');
if (openingRoot) {
  createRoot(openingRoot).render(
    <StrictMode>
      <OrbitalOpening />
    </StrictMode>,
  );
}
