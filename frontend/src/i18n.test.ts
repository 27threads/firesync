import { LANG, otherLangPath, preferredRedirect, tr } from './i18n';

describe('idioma da página', () => {
  it('nos testes a página é a portuguesa', () => {
    expect(LANG).toBe('pt');
    expect(tr('Fogo agora', 'Fire now')).toBe('Fogo agora');
  });

  it('troca de página mantendo o link da área', () => {
    expect(otherLangPath('pt', '/', '?at=-1.4,-48.5', '#explore')).toBe('/en/?at=-1.4,-48.5#explore');
    expect(otherLangPath('en', '/en/', '', '')).toBe('/');
  });

  it('a página do Método troca para o Método no outro idioma', () => {
    expect(otherLangPath('pt', '/metodo/', '', '#limites')).toBe('/en/metodo/#limites');
    expect(otherLangPath('en', '/en/metodo/', '', '')).toBe('/metodo/');
    expect(otherLangPath('pt', '/metodo/index.html', '', '')).toBe('/en/metodo/');
  });

  it('segue a escolha salva; sem escolha, fica na página aberta', () => {
    expect(preferredRedirect('pt', 'en', '/', '', '')).toBe('/en/');
    expect(preferredRedirect('en', 'pt', '/en/', '?x=1', '')).toBe('/?x=1');
    expect(preferredRedirect('pt', 'en', '/metodo/', '', '')).toBe('/en/metodo/');
    expect(preferredRedirect('pt', 'pt', '/', '', '')).toBeNull();
    expect(preferredRedirect('en', null, '/en/', '', '')).toBeNull();
  });
});
