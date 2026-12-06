// Página em inglês sem mexer no código: no build da página /en/ (modo "en"), troca os textos em português de cada
// arquivo pelos do dicionário src/i18n.en.json. As chaves são o trecho exato do código; as que começam com ">" são
// texto de JSX e só trocam entre tags. Um teste (src/i18n.dictionary.test.ts) avisa quando uma chave sumiu do código.
import type { Plugin } from 'vite';
import { readFileSync } from 'node:fs';
import { relative, resolve } from 'node:path';

export type Dictionary = Record<string, Record<string, string>>;

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Texto de JSX entre tags: ">" e espaços antes, espaços e "<" ou "{" depois. */
export const jsxPattern = (text: string, flags = ''): RegExp => new RegExp(`(>\\s*)${escape(text)}(\\s*[<{])`, flags);

/** Aplica as trocas de um arquivo, das chaves mais longas para as mais curtas. */
export function translateSource(code: string, entries: Record<string, string>): string {
  // As chaves usam LF; o arquivo pode vir com CRLF do Windows.
  let out = code.replace(/\r\n/g, '\n');
  for (const [key, value] of Object.entries(entries).sort((a, b) => b[0].length - a[0].length)) {
    if (key.startsWith('>')) {
      const text = key.slice(1);
      out = out.replace(jsxPattern(text, 'g'), (_m, a: string, b: string) => `${a}${value}${b}`);
    } else {
      out = out.split(key).join(value);
    }
  }
  return out;
}

export function i18nPlugin(root: string): Plugin {
  const dictionary = JSON.parse(readFileSync(resolve(root, 'src/i18n.en.json'), 'utf-8')) as Dictionary;
  return {
    name: 'firesync-i18n-en',
    enforce: 'pre',
    transform(code, id) {
      const file = relative(root, id.split('?')[0]!).replace(/\\/g, '/');
      const entries = dictionary[file];
      return entries ? { code: translateSource(code, entries), map: null } : null;
    },
  };
}
