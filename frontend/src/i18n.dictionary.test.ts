import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import dictionary from './i18n.en.json';
import { jsxPattern, translateSource } from '../i18nPlugin';

const root = resolve(__dirname, '..');

describe('dicionário da página em inglês', () => {
  it('cada texto do dicionário ainda existe no código (mudou o português? atualize o inglês)', () => {
    const missing: string[] = [];
    for (const [file, entries] of Object.entries(dictionary as Record<string, Record<string, string>>)) {
      const code = readFileSync(resolve(root, file), 'utf-8').replace(/\r\n/g, '\n');
      for (const key of Object.keys(entries)) {
        const found = key.startsWith('>') ? jsxPattern(key.slice(1)).test(code) : code.includes(key);
        if (!found) missing.push(`${file}: ${key.slice(0, 80)}`);
      }
    }
    expect(missing).toEqual([]);
  });

  it('troca string e texto de JSX, sem mexer no mesmo texto em outro lugar', () => {
    const code = "const a = 'Área';\n<dt>Área</dt>\n// Área";
    expect(translateSource(code, { '>Área': 'Area' })).toBe("const a = 'Área';\n<dt>Area</dt>\n// Área");
    expect(translateSource(code, { "'Área'": "'Area'" })).toBe("const a = 'Area';\n<dt>Área</dt>\n// Área");
  });

  it('a chave mais longa vale antes da mais curta', () => {
    expect(translateSource("x = { high: 'forte' }; y = 'forte'", { "'forte'": "'steep'", "{ high: 'forte' }": "{ high: 'strong' }" })).toBe(
      "x = { high: 'strong' }; y = 'steep'",
    );
  });
});
