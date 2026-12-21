import { describe, expect, it } from 'vitest';
import { defaultStyle, hasLayerFx, layerFilter } from './layerStyle';
import { isLayerAdjust, isLayerStyle } from './model';

describe('layer styles and adjustments', () => {
  it('builds nothing for a plain layer', () => {
    expect(hasLayerFx({})).toBe(false);
    expect(layerFilter({})).toBe('');
    expect(hasLayerFx({ adjust: { brightness: 0, contrast: 0, saturation: 0, hue: 0, blur: 0 }, style: defaultStyle })).toBe(false);
  });

  it('compiles adjustments into CSS filter functions', () => {
    const layer = { adjust: { brightness: 20, contrast: -50, saturation: 100, hue: 90, blur: 4 } };
    expect(hasLayerFx(layer)).toBe(true);
    expect(layerFilter(layer)).toBe('brightness(1.2) contrast(0.5) saturate(2) hue-rotate(90deg) blur(4px)');
    expect(layerFilter(layer, 0.5)).toContain('blur(2px)');
  });

  it('places a Photoshop-angled drop shadow, a four-way stroke and a glow', () => {
    const filter = layerFilter({ style: {
      stroke: { enabled: true, color: '#ffffff', size: 3 },
      outerGlow: { enabled: true, color: '#ff0000', opacity: 0.5, size: 10 },
      dropShadow: { enabled: true, color: '#000000', opacity: 1, angle: 90, distance: 10, blur: 0 },
    } });
    expect(filter.match(/drop-shadow\(-?3px 0 0 #ffffff\)|drop-shadow\(0 -?3px 0 #ffffff\)/g)).toHaveLength(4);
    expect(filter).toContain('drop-shadow(0 0 10px rgba(255,0,0,0.5))');
    // Light from 90° (above) casts the shadow straight down.
    expect(filter).toMatch(/drop-shadow\(0px 10px 0px rgba\(0,0,0,1\)\)$/);
  });

  it('validates adjust and style values stored in projects', () => {
    expect(isLayerAdjust({ brightness: 10, contrast: 0, saturation: 0, hue: 0, blur: 0 })).toBe(true);
    expect(isLayerAdjust({ brightness: 'x', contrast: 0, saturation: 0, hue: 0, blur: 0 })).toBe(false);
    expect(isLayerAdjust({ brightness: 500, contrast: 0, saturation: 0, hue: 0, blur: 0 })).toBe(false);
    expect(isLayerStyle({ stroke: { enabled: true, color: '#ffffff', size: 2 } })).toBe(true);
    expect(isLayerStyle({ stroke: { enabled: 'yes', color: '#ffffff', size: 2 } })).toBe(false);
    expect(isLayerStyle({ dropShadow: { enabled: true, color: '#000000', opacity: 2, angle: 0, distance: 0, blur: 0 } })).toBe(false);
  });
});
