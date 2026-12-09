import { alertMarkSvg, iconSvg, strokeFor } from './icons';

describe('ícones do site (Lucide)', () => {
  it('o traço visível é o mesmo nos três tamanhos: 1,75 px', () => {
    for (const size of [16, 20, 24] as const) expect((strokeFor(size) * size) / 24).toBeCloseTo(1.75, 1);
  });

  it('o ícone em texto (card do foco) sai no tamanho pedido, com a cor do texto e escondido do leitor de tela', () => {
    const svg = iconSvg('wind', 20, 'hm-fc-ico');
    expect(svg).toContain('class="hm-fc-ico"');
    expect(svg).toContain('width="20" height="20"');
    expect(svg).toContain('stroke="currentColor"');
    expect(svg).toContain('aria-hidden="true"');
  });

  it('os alertas do mapa mantêm forma e cor: círculo vermelho e triângulo âmbar', () => {
    expect(alertMarkSvg('critical')).toContain('<circle');
    expect(alertMarkSvg('critical')).toContain('#d62728');
    expect(alertMarkSvg('attention')).toContain('#f2b134');
    expect(alertMarkSvg('attention')).not.toContain('<circle');
  });
});
