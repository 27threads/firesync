// Página de Dados por área (/dados/ e /en/dados/, RFC 0007): o histórico completo da área que o mapa passou, com os
// números, os downloads e as fontes de dados. Sem área passada, abre na primeira região, como exemplo.
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '@fontsource-variable/archivo/wdth.css';
import { App } from './App';
import { handedArea } from './hero/heroMapModel';
import { browserSession } from './hero/startView';
import { setupLanguage } from './langSwitch';
import './styles.css';

setupLanguage();

const toolRoot = document.getElementById('tool-root');
if (!toolRoot) {
  throw new Error('dados/index.html is missing the #tool-root element');
}

createRoot(toolRoot).render(
  <StrictMode>
    <App initial={handedArea(browserSession())} />
  </StrictMode>,
);
