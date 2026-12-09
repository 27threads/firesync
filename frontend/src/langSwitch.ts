// Idioma: a escolha fica salva no navegador; o botão PT/EN leva à mesma página e à mesma vista no outro idioma.
// Vale para a página principal e para a do Método.
import { LANG, LANG_KEY, otherLangPath, preferredRedirect } from './i18n';

export function setupLanguage(): void {
  const savedLang = (() => {
    try {
      return localStorage.getItem(LANG_KEY);
    } catch {
      return null;
    }
  })();
  const redirect = preferredRedirect(LANG, savedLang, location.pathname, location.search, location.hash);
  if (redirect) location.replace(redirect);
  document.querySelector<HTMLAnchorElement>('.lang-switch')?.addEventListener('click', (event) => {
    event.preventDefault();
    const next = LANG === 'en' ? 'pt' : 'en';
    try {
      localStorage.setItem(LANG_KEY, next);
    } catch {
      // Sem armazenamento, troca só desta vez.
    }
    location.assign(otherLangPath(LANG, location.pathname, location.search, location.hash));
  });
}
