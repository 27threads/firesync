import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '@fontsource-variable/archivo/wdth.css';
import { setupLanguage } from './langSwitch';
import { MapStart } from './hero/MapStart';
import './styles.css';

setupLanguage();

// O cabeçalho quebra em mais linhas nas telas estreitas: a altura medida é a que o mapa desconta para caber na janela.
const masthead = document.querySelector<HTMLElement>('.masthead');
if (masthead && typeof ResizeObserver !== 'undefined') {
  new ResizeObserver(() => document.documentElement.style.setProperty('--masthead-h', `${Math.ceil(masthead.offsetHeight)}px`)).observe(masthead);
}

// O mapa do fogo é a primeira tela; na primeira visita, a abertura com o globo pergunta onde a pessoa quer começar.
// O histórico completo da área fica na página de Dados (dataPage.tsx).
const mapRoot = document.getElementById('map-root');
if (mapRoot) {
  createRoot(mapRoot).render(
    <StrictMode>
      <MapStart />
    </StrictMode>,
  );
}

