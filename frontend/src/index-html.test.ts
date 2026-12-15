import { readFileSync } from 'node:fs';
import { join } from 'node:path';

// O index.html carrega o texto fixo (intro, Method, Data & credits) para a página ficar completa sem JS.
function loadIndexHtml(file = 'index.html'): Document {
  const html = readFileSync(join(__dirname, '..', file), 'utf-8');
  return new DOMParser().parseFromString(html, 'text/html');
}

describe('index.html (static page shell)', () => {
  const doc = loadIndexHtml();
  // O Método está na página própria (metodo/index.html) desde a fase 1; os créditos e o histórico completo, na de Dados (RFC 0007).
  const methodDoc = loadIndexHtml('metodo/index.html');
  const dataDoc = loadIndexHtml('dados/index.html');

  it('está em português, com título e meta description', () => {
    expect(doc.documentElement.lang).toBe('pt-BR');
    expect(doc.title).toMatch(/firesync/i);
    const description = doc.querySelector('meta[name="description"]')?.getAttribute('content') ?? '';
    expect(description).toMatch(/MODIS/);
    expect(description).toMatch(/VIIRS/);
  });

  it('credits NASA FIRMS in the header, linked to the FIRMS site', () => {
    const credit = doc.querySelector('header a[href^="https://firms.modaps.eosdis.nasa.gov"]');
    expect(credit?.textContent).toMatch(/NASA FIRMS/);
  });

  it('o Método e os Dados têm páginas próprias, ligadas pelo menu; a página do mapa não tem mais o histórico embaixo', () => {
    expect(doc.getElementById('method')).toBeNull();
    expect(doc.getElementById('explore')).toBeNull();
    expect(doc.getElementById('credits')).toBeNull();
    expect(doc.querySelector('.masthead__nav a[href="metodo/"]')?.textContent).toBe('Método');
    expect(doc.querySelector('.masthead__nav a[href="dados/"]')?.textContent).toBe('Dados');
    const dataHeadings = Array.from(dataDoc.querySelectorAll('h2')).map((h) => h.textContent);
    expect(dataHeadings).toContain('Dados e créditos');
  });

  it('lists every data source and mapping library in Data & credits', () => {
    const credits = dataDoc.getElementById('credits')?.textContent ?? '';
    for (const source of [
      'NASA FIRMS',
      'MODIS C6.1',
      'VIIRS C2',
      'IBGE',
      'INPE',
      'Decreto 080/2020',
      'NASA EOSDIS GIBS',
      'OpenStreetMap',
      'Leaflet',
      'Leaflet-Geoman',
      'three.js',
      'NASA 3D Resources',
      'BlueMarble_ShadedRelief_Bathymetry',
      'Open-Meteo',
      'SRTM',
      'Rothermel',
    ]) {
      expect(credits).toContain(source);
    }
  });

  it('declares every AI tool listed in the README, not only one', () => {
    const credits = dataDoc.getElementById('credits')?.textContent ?? '';
    for (const tool of ['Claude Code', 'OpenAI Codex', 'Antigravity', 'Lovable']) {
      expect(credits).toContain(tool);
    }
  });

  it('counts detections, never fires', () => {
    const text = dataDoc.body.textContent ?? '';
    expect(text).not.toMatch(/\bnúmero de incêndios\b/i);
    expect(text).toMatch(/detecções/i);
  });

  // Resultados da frente B (docs/decisoes-harmonizacao.md, seções 4 e 5, e docs/rfcs/0003-modelo-risco.md).
  it('reports the comparison with INPE, including the biomes that do not fit', () => {
    const method = methodDoc.getElementById('method')?.textContent ?? '';
    expect(method).toMatch(/INPE/);
    expect(method).toContain('−0,6%');
    expect(method).toMatch(/Mata Atlântica/);
    expect(method).toMatch(/Pampa/);
  });

  it('shows the detection curve with alt text and its limits', () => {
    const img = methodDoc.querySelector('#method img[src$="curva_deteccao_2024.png"]');
    expect(img?.getAttribute('alt') ?? '').toMatch(/MODIS/);
    const caption = img?.closest('figure')?.querySelector('figcaption')?.textContent ?? '';
    expect(caption).toMatch(/não é usada para calcular o calendário/);
    expect(caption).toMatch(/2024/);
  });

  it('explains why a trained model was not adopted for the alert', () => {
    const method = methodDoc.getElementById('method')?.textContent ?? '';
    expect(method).toMatch(/aprendizado de máquina/);
    expect(method).toMatch(/0,9 ponto percentual/);
    expect(method).toMatch(/regra v1/);
  });

  // Rodada final da v1 no banco (issue #84) e intervalo de 95% (PR #85).
  it('reports the measured result of rule v1, its interval and its weak spot', () => {
    const method = (methodDoc.getElementById('method')?.textContent ?? '').replace(/\s+/g, ' ');
    expect(method).toContain('26,6%');
    expect(method).toMatch(/6,0 pontos a mais que uma regra simples de persistência/);
    expect(method).toMatch(/4,1 a 8,0/);
    expect(method).toMatch(/percentil 95/);
    expect(method).not.toMatch(/validad[oa]s?\b|acurácia|\bvalidated\b|\baccuracy\b/i);
  });

  it('shows how often each level was followed by high detections, and what the levels miss', () => {
    const method = methodDoc.getElementById('method')?.textContent ?? '';
    expect(method).toContain('2,6%');
    expect(method).toContain('10,7%');
    expect(method).toMatch(/52%/);
  });

  it('gives biome frequencies and the Pantanal 2020 lead time instead of pending notes', () => {
    const method = methodDoc.getElementById('method')?.textContent ?? '';
    expect(method).toMatch(/Pantanal, 13,8%/);
    expect(method).toMatch(/40 dias antes/);
    expect(method).not.toMatch(/\bpendente\b/i);
  });

  // Validação do mapa de risco com a área queimada da NASA (docs/validacao-area-queimada.md, issue #107).
  it('reports the 14-day risk map checked against NASA MCD64A1 burned area', () => {
    const method = (methodDoc.getElementById('method')?.textContent ?? '').replace(/\s+/g, ' ');
    expect(method).toMatch(/MCD64A1/);
    expect(method).toContain('0,898');
    expect(method).toContain('75,5%');
    expect(method).toMatch(/69%/);
    expect(method).toMatch(/é um piso/);
    expect(method).not.toMatch(/MCD64A1 burned-area data remains a next step/);
  });

  it('credits NASA MCD64A1 in Data & credits', () => {
    const credits = dataDoc.getElementById('credits')?.textContent ?? '';
    expect(credits).toContain('MCD64A1');
  });

  it('a página de Dados tem o ponto de montagem do histórico, o h1 próprio e só o script dela', () => {
    expect(dataDoc.getElementById('tool-root')).not.toBeNull();
    expect(doc.getElementById('tool-root')).toBeNull();
    expect(dataDoc.querySelector('h1')?.textContent).toBe('Dados por área');
    expect(dataDoc.querySelectorAll('h1')).toHaveLength(1);
    const scripts = Array.from(dataDoc.querySelectorAll('script[type="module"]')).map((s) => s.getAttribute('src'));
    expect(scripts).toEqual(['/src/dataPage.tsx']);
    expect(dataDoc.querySelector('.masthead__nav a[aria-current="page"]')?.getAttribute('href')).toBe('./');
    expect(dataDoc.querySelector('.lang-switch')?.getAttribute('href')).toBe('/en/dados/');
  });

  it('abre no mapa do fogo: o mapa é a primeira seção, com o h1 da página, e o Sobre é só texto (o globo é a abertura)', () => {
    const sections = Array.from(doc.querySelectorAll('main > *')).map((el) => el.id);
    expect(sections.slice(0, 2)).toEqual(['top', 'about']);
    expect(doc.querySelector('#top #map-root')).not.toBeNull();
    expect(doc.querySelectorAll('h1')).toHaveLength(1);
    expect(doc.querySelector('#top h1')).not.toBeNull();
    expect(doc.querySelector('#about #opening-root')).not.toBeNull();
    const nav = Array.from(doc.querySelectorAll('.masthead__nav a')).map((a) => a.getAttribute('href'));
    expect(nav).toEqual(['#top', '#about', 'metodo/', 'dados/']);
  });

  it('fala com quem combate o fogo, não pergunta se o fogo é normal', () => {
    expect(doc.title).toMatch(/onde está o fogo/i);
    expect(doc.body.textContent).not.toMatch(/esse fogo é normal/i);
  });
});
