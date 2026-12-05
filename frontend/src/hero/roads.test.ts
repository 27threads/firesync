import { labelAnchor, roadDash, roadWidth, sourceTile, toPixel, zoomFactor } from './roads';

describe('estradas em amarelo por cima da imagem', () => {
  it('rodovia mais grossa, estrada de terra fina e tracejada; trilha não entra', () => {
    expect(roadWidth('motorway')).toBeGreaterThan(roadWidth('primary')!);
    expect(roadWidth('primary')).toBeGreaterThan(roadWidth('track')!);
    expect(roadWidth('path')).toBeNull();
    expect(roadDash('track')).toEqual([6, 4]);
    expect(roadDash('primary')).toEqual([]);
  });

  it('até o zoom 14 usa o próprio tile', () => {
    expect(sourceTile(12, 1496, 2064)).toEqual({ z: 12, x: 1496, y: 2064, scale: 1, dx: 0, dy: 0 });
  });

  it('mais perto, usa o tile 14 que contém o da tela e desenha só o pedaço dele', () => {
    expect(sourceTile(16, 23941, 33030)).toEqual({ z: 14, x: 5985, y: 8257, scale: 4, dx: 1, dy: 2 });
  });

  it('leva o ponto do tile de dados para o pixel do tile da tela', () => {
    expect(toPixel({ x: 2048, y: 4096 }, 4096, { scale: 1, dx: 0, dy: 0 })).toEqual([128, 256]);
    // Ampliado 4×, o pedaço (1, 2) começa no pixel 256 em x e 512 em y do tile ampliado.
    expect(toPixel({ x: 1024, y: 2048 }, 4096, { scale: 4, dx: 1, dy: 2 })).toEqual([0, 0]);
  });

  it('afina as linhas de longe, para a cidade não virar uma mancha', () => {
    expect(zoomFactor(11)).toBeLessThan(zoomFactor(13));
    expect(zoomFactor(14)).toBeLessThanOrEqual(1);
  });

  it('o nome fica no meio da estrada e nunca de ponta-cabeça', () => {
    expect(labelAnchor([[0, 0], [100, 0]])).toEqual({ x: 50, y: 0, angle: 0 });
    expect(labelAnchor([[100, 0], [0, 0]])!.angle).toBeCloseTo(0);
    expect(labelAnchor([[0, 0], [0, 0]])).toBeNull();
  });
});
