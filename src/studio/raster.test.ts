import { describe, expect, it } from 'vitest';
import { apply, floodRegion, hexToRgb, invert, layerImageToFrame, maskEdges, multiply, rgbToHex, type Affine } from './raster';

const close = (actual: { x: number; y: number }, expected: { x: number; y: number }) => {
  expect(actual.x).toBeCloseTo(expected.x, 6);
  expect(actual.y).toBeCloseTo(expected.y, 6);
};
const base = { x: 0, y: 0, scale: 1, rotation: 0, flipX: false, flipY: false };

describe('raster affine helpers', () => {
  it('multiplies, inverts and applies 2D affine transforms', () => {
    const m: Affine = [2, 0, 0, 3, 10, 20];
    close(apply(m, { x: 1, y: 1 }), { x: 12, y: 23 });
    close(apply(invert(m), { x: 12, y: 23 }), { x: 1, y: 1 });
    close(apply(multiply(m, invert(m)), { x: 5, y: -7 }), { x: 5, y: -7 });
  });

  it('maps a contained image into the frame like object-fit: contain', () => {
    // 100×50 image in a 200×200 frame → scaled ×2 and letterboxed vertically.
    const toFrame = layerImageToFrame(base, 100, 50, 200, 200);
    close(apply(toFrame, { x: 0, y: 0 }), { x: 0, y: 50 });
    close(apply(toFrame, { x: 100, y: 50 }), { x: 200, y: 150 });
  });

  it('follows the layer move, scale, rotation and flips and round-trips through invert', () => {
    const layer = { x: 10, y: -20, scale: 0.5, rotation: 90, flipX: true, flipY: false };
    const toFrame = layerImageToFrame(layer, 400, 300, 400, 300);
    // Image centre lands on the frame centre shifted by the % offsets.
    close(apply(toFrame, { x: 200, y: 150 }), { x: 240, y: 90 });
    const back = apply(invert(toFrame), apply(toFrame, { x: 37, y: 81 }));
    close(back, { x: 37, y: 81 });
  });
});

describe('floodRegion (magic wand / paint bucket)', () => {
  // 4×2 image: left half red, right half blue, one red pixel cut off on the right.
  const red = [255, 0, 0, 255], blue = [0, 0, 255, 255];
  const data = new Uint8ClampedArray([...red, ...red, ...blue, ...red, ...red, ...red, ...blue, ...blue]);

  it('selects connected similar pixels when contiguous', () => {
    expect(Array.from(floodRegion(data, 4, 2, 0, 0, 10, true))).toEqual([1, 1, 0, 0, 1, 1, 0, 0]);
  });
  it('selects every similar pixel when not contiguous', () => {
    expect(Array.from(floodRegion(data, 4, 2, 0, 0, 10, false))).toEqual([1, 1, 0, 1, 1, 1, 0, 0]);
  });
  it('widens the match with tolerance and ignores points outside the image', () => {
    expect(Array.from(floodRegion(data, 4, 2, 0, 0, 255, true)).every(Boolean)).toBe(true);
    expect(Array.from(floodRegion(data, 4, 2, -1, 0, 10, true)).some(Boolean)).toBe(false);
  });
});

describe('maskEdges and colors', () => {
  it('marks only the boundary pixels of a selection', () => {
    const alpha = [0, 0, 0, 0, 0, 255, 255, 255, 0, 255, 255, 255, 0, 255, 255, 255];
    const edges = maskEdges((index) => alpha[index], 4, 4);
    expect(edges[5]).toBe(1);
    expect(edges[10]).toBe(0);
    expect(edges[0]).toBe(0);
  });
  it('converts between hex and rgb', () => {
    expect(hexToRgb('#ff8000')).toEqual([255, 128, 0]);
    expect(rgbToHex(255, 128, 0)).toBe('#ff8000');
  });
});
