import { readFileSync } from 'node:fs';
import { join } from 'node:path';

// O Método tem página própria (fase 1 do plano do produto): /metodo/ em português e /en/metodo/ em inglês.
const load = (file: string) => new DOMParser().parseFromString(readFileSync(join(__dirname, '..', file), 'utf-8'), 'text/html');

describe('página do Método', () => {
  const pt = load('metodo/index.html');
  const en = load('en/metodo/index.html');

  it('tem título próprio, o Método como h1 e o mesmo conteúdo que saiu da página principal', () => {
    expect(pt.documentElement.lang).toBe('pt-BR');
    expect(pt.title).toBe('Método · firesync');
    expect(pt.querySelector('h1')?.textContent).toBe('Método');
    expect(pt.querySelectorAll('h1')).toHaveLength(1);
    expect(pt.querySelector('#method .method__diagram')).not.toBeNull();
    expect(pt.querySelector('#method img[src$="curva_deteccao_2024.png"]')).not.toBeNull();
    expect(en.documentElement.lang).toBe('en');
    expect(en.title).toBe('Method · firesync');
    expect(en.querySelector('h1')?.textContent).toBe('Method');
    expect(en.querySelector('#method .method__diagram')).not.toBeNull();
  });

  it('o menu volta às seções da página principal, e o botão de idioma leva ao Método no outro idioma', () => {
    const nav = (doc: Document) => Array.from(doc.querySelectorAll('.masthead__nav a')).map((a) => a.getAttribute('href'));
    expect(nav(pt)).toEqual(['../#top', '../#explore', '../#about', './', '../#credits']);
    expect(nav(en)).toEqual(['../#top', '../#explore', '../#about', './', '../#credits']);
    expect(pt.querySelector('.masthead__nav a[href="./"]')?.getAttribute('aria-current')).toBe('page');
    expect(pt.querySelector('.lang-switch')?.getAttribute('href')).toBe('/en/metodo/');
    expect(en.querySelector('.lang-switch')?.getAttribute('href')).toBe('/metodo/');
    expect(pt.querySelector('.brand')?.getAttribute('href')).toBe('../');
  });

  it('carrega só o estilo e a troca de idioma, sem o mapa', () => {
    const scripts = (doc: Document) => Array.from(doc.querySelectorAll('script[type="module"]')).map((s) => s.getAttribute('src'));
    expect(scripts(pt)).toEqual(['/src/methodPage.ts']);
    expect(scripts(en)).toEqual(['/src/methodPage.ts']);
    expect(pt.getElementById('map-root')).toBeNull();
  });
});
