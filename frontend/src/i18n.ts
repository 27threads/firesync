// Idioma da interface: português em /, inglês em /en/. A página diz qual é (<html lang>), e o código lê uma vez ao
// carregar. Trocar de idioma troca de página, então o mapa, os cards e o assistente mudam juntos.
export type Lang = 'pt' | 'en';

export const LANG: Lang = typeof document !== 'undefined' && document.documentElement.lang.toLowerCase().startsWith('en') ? 'en' : 'pt';

/** Locale para números e datas. */
export const LOCALE = LANG === 'en' ? 'en-US' : 'pt-BR';

/** O texto no idioma da página. */
export const tr = (pt: string, en: string): string => (LANG === 'en' ? en : pt);

export const LANG_KEY = 'firesync.lang';

/**
 * Caminho da mesma página no outro idioma, mantendo a busca e a âncora (o link de área continua valendo).
 * As páginas têm o mesmo caminho nos dois idiomas, com /en na frente: / e /en/, /metodo/ e /en/metodo/.
 */
export function otherLangPath(lang: Lang, path: string, search: string, hash: string): string {
  const page = (lang === 'en' ? path.replace(/^\/en(?=\/|$)/, '') : path).replace(/index\.html$/, '') || '/';
  return `${lang === 'en' ? '' : '/en'}${page}${search}${hash}`;
}

/**
 * Se a pessoa já escolheu o outro idioma, vai para ele ao abrir a página. Devolve o destino ou null.
 * Sem escolha salva, fica na página aberta: quem recebe um link em inglês vê em inglês.
 */
export function preferredRedirect(lang: Lang, saved: string | null, path: string, search: string, hash: string): string | null {
  if ((saved === 'en' || saved === 'pt') && saved !== lang) return otherLangPath(lang, path, search, hash);
  return null;
}
