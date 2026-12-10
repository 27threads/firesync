import { compactLine, compactReportId, pendingLines, qrPages, readCompact } from './compact';
import { emptyOutbox, queuePoint, queueReport } from './operation';
import type { Pin } from './pins';

const TEAM = 'a1b2c3d4-0000-4000-8000-000000000003';
const POINT = '3f2a7c1e-9d4b-4e2a-8c1f-0a1b2c3d4e5f';
const REPORT = '7b1c2d3e-4f50-4617-8899-aabbccddeeff';
const AT = '2026-12-10T14:10:05Z';

describe('informe comprimido (F1, docs/api.md)', () => {
  it('monta a linha com a equipe, os ids em base64url, a hora em base 36, a posição, o status e o texto', () => {
    const line = compactLine({ id: REPORT, point_id: POINT, at: AT, status: 'controlado', text: 'Aceiro pronto' }, { lat: -15.791234, lon: -47.88, type: 'team' }, TEAM);
    const seconds = (Date.parse(AT) / 1000).toString(36);
    expect(line).toBe(`F1|a1b2c3|Pyp8Hp1LTiqMHwobLD1OXw|exwtPk9QRheImaq7zN3u_w|${seconds}|-15.79123|-47.88|s2|Aceiro pronto`);
  });

  it('marca o posto de comando com k1 e deixa os campos vazios quando o informe não tem status', () => {
    const line = compactLine({ id: REPORT, point_id: POINT, at: AT }, { lat: 0, lon: 0.000001, type: 'command' }, TEAM);
    expect(line.split('|').slice(5)).toEqual(['0', '0', 'k1', '']);
  });

  it('corta o texto para tudo caber em 160 caracteres e troca quebra de linha por espaço', () => {
    const line = compactLine({ id: REPORT, point_id: POINT, at: AT, text: 'linha 1\nlinha 2 ' + 'x'.repeat(300) }, { lat: -10, lon: -55, type: 'team' }, TEAM);
    expect(line).toHaveLength(160);
    expect(line).toContain('|linha 1 linha 2 x');
    expect(line).not.toContain('\n');
  });

  it('lê de volta o id do informe, para tirar da fila o que o servidor aceitou', () => {
    const line = compactLine({ id: REPORT, point_id: POINT, at: AT }, { lat: 1, lon: 2, type: 'team' }, TEAM);
    expect(compactReportId(line)).toBe(REPORT);
  });

  it('separa as linhas válidas do que foi lido ou colado e conta o resto', () => {
    const line = compactLine({ id: REPORT, point_id: POINT, at: AT, status: 'extinto' }, { lat: 1, lon: 2, type: 'team' }, TEAM);
    expect(readCompact(`  ${line}  \r\nolá\n\nF1|zz|x`)).toEqual({ lines: [line], other: 2 });
    expect(readCompact(`${line}${'y'.repeat(200)}`)).toEqual({ lines: [], other: 1 });
  });
});

describe('o que dá para passar por QR', () => {
  const pin: Pin = { id: POINT, lat: -10.5, lon: -55.25, kind: 'team', op: { id: 'op', teamId: TEAM, team: 'Equipe 3' } };

  it('os informes da fila, com a posição do ponto (a da fila, se ele também espera), e os repassados por outros', () => {
    let box = queueReport(emptyOutbox, POINT, { id: REPORT, at: AT, status: 'em_combate', text: '' });
    expect(pendingLines(box, [pin], TEAM)).toEqual([compactLine({ id: REPORT, point_id: POINT, at: AT, status: 'em_combate' }, { lat: -10.5, lon: -55.25, type: 'team' }, TEAM)]);
    box = queuePoint(box, { ...pin, lat: -11 }, AT);
    box = { ...box, compact: { other: 'F1|ffffff|linha de outra equipe' } };
    const lines = pendingLines(box, [pin], TEAM);
    expect(lines[0].split('|')[5]).toBe('-11');
    expect(lines[1]).toBe('F1|ffffff|linha de outra equipe');
  });

  it('o informe de um ponto que este celular não conhece não vai (sem posição, o servidor recusaria)', () => {
    const box = queueReport(emptyOutbox, 'sumiu', { id: REPORT, at: AT, status: null, text: 'oi' });
    expect(pendingLines(box, [], TEAM)).toEqual([]);
  });

  it('duas linhas por QR, para a câmera ler fácil', () => {
    expect(qrPages(['a', 'b', 'c'])).toEqual(['a\nb', 'c']);
    expect(qrPages([])).toEqual([]);
  });
});

describe('campos e frente prevista no informe comprimido', () => {
  it('leva os campos depois do status, e k2 para a frente prevista', () => {
    const line = compactLine(
      { id: REPORT, point_id: POINT, at: AT, status: 'em_combate', behavior: 'copa', threatened: ['casas', 'nada'], people: 7 },
      { lat: 1, lon: 2, type: 'planned_front' },
      TEAM,
    );
    expect(line.split('|')[7]).toBe('s1.b3.a05.p7.k2');
  });
});
