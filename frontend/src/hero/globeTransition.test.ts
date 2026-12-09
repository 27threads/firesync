import { litDiffuseGain, mercatorLatitude, openingLayout, smoothPhase, SPACECRAFT_LIGHT, tilePosition } from './globeTransition';

describe('globe opening geometry', () => {
  it('stacks the copy over the globe below the tablet width and puts it beside the globe above', () => {
    expect(openingLayout(375)).toBe('stacked');
    expect(openingLayout(768)).toBe('stacked');
    expect(openingLayout(959)).toBe('stacked');
    expect(openingLayout(960)).toBe('side');
    expect(openingLayout(1280)).toBe('side');
  });

  it('eases between two points of the scroll and stays flat outside them', () => {
    expect(smoothPhase(0.1, 0.2, 0.6)).toBe(0);
    expect(smoothPhase(0.4, 0.2, 0.6)).toBeCloseTo(0.5);
    expect(smoothPhase(0.9, 0.2, 0.6)).toBe(1);
  });

  it('puts the equator and the prime meridian at the middle of the tile grid', () => {
    expect(mercatorLatitude(0)).toBeCloseTo(0);
    expect(tilePosition(0, 0, 4)).toEqual({ x: 8, y: 8 });
  });
});

describe('spacecraft lighting', () => {
  // Bug: ambient 2.2 + sun 3 lit the NASA textures at 1.65x their colour, so gold and silver foil clipped to white.
  it('keeps the sunlit face at or below the texture colour so the foil does not wash out to white', () => {
    expect(litDiffuseGain(SPACECRAFT_LIGHT)).toBeLessThanOrEqual(1);
  });

  it('still lights the shadowed side enough to read the model against the page', () => {
    expect(litDiffuseGain({ ambient: SPACECRAFT_LIGHT.ambient, sun: 0 })).toBeGreaterThanOrEqual(0.2);
  });
});
