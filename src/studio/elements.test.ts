import { describe, expect, it, vi } from 'vitest';
import { defaultShape, drawTimelineElement, scaleElement, shapePath } from './elements';
import { entranceAt } from './motion';
import { makeProject, parseProjectDocument, SHAPE_KINDS, type TimelineElement } from './model';

const element = (patch: Partial<TimelineElement> = {}): TimelineElement => ({ id: 'e', start: 1, duration: 2, x: 0.25, y: 0.75, rotation: 0, opacity: 1, shape: defaultShape('star', 1080), ...patch });

describe('shape geometry', () => {
  it('produces a closed path within the requested box for every shape', () => {
    for (const kind of SHAPE_KINDS) {
      const path = shapePath(kind, 200, 100);
      expect(path.startsWith('M')).toBe(true);
      expect(path.endsWith('Z')).toBe(true);
      // Coordinates (ignoring arc flags/radii, which are small positive numbers) stay inside ±half-size.
      const numbers = path.replace(/A[^A-Z]*?(?=[A-Z])/g, '').match(/-?\d+(\.\d+)?/g)!.map(Number);
      expect(Math.max(...numbers.map(Math.abs))).toBeLessThanOrEqual(100);
    }
  });

  it('scales shapes and stickers within bounds', () => {
    expect(scaleElement(element(), 2).shape).toMatchObject({ width: 864, height: 864 });
    expect(scaleElement({ sticker: { emoji: '🔥', size: 100 } }, 0.01).sticker?.size).toBe(8);
  });
});

describe('timeline element rendering', () => {
  const context = () => ({ save: vi.fn(), restore: vi.fn(), translate: vi.fn(), rotate: vi.fn(), scale: vi.fn(), fill: vi.fn(), stroke: vi.fn(), fillText: vi.fn(), globalAlpha: 1 } as unknown as CanvasRenderingContext2D);

  it('draws stickers at their frame position only while active', () => {
    vi.stubGlobal('Path2D', class {});
    const ctx = context();
    const sticker = element({ shape: undefined, sticker: { emoji: '🔥', size: 120 } });
    drawTimelineElement(ctx, sticker, 0.5, 1080, 1920);
    expect(ctx.fillText).not.toHaveBeenCalled();
    drawTimelineElement(ctx, sticker, 2, 1080, 1920);
    expect(ctx.translate).toHaveBeenCalledWith(270, 1440);
    expect(ctx.fillText).toHaveBeenCalledWith('🔥', 0, 0);
    vi.unstubAllGlobals();
  });

  it('applies in and out animations', () => {
    expect(entranceAt(element({ animation: 'fade' }), 1).opacity).toBe(0);
    expect(entranceAt(element({ animationOut: 'fade' }), 2.75).opacity).toBeCloseTo(0.5);
    expect(entranceAt(element({ animationOut: 'slide-up' }), 2.999).offsetY).toBeLessThan(0);
  });
});

describe('project validation for elements and vector layers', () => {
  it('accepts elements and shape/text layers without media assets', () => {
    const project = makeProject();
    project.elements = [element(), element({ id: 'sticker', shape: undefined, sticker: { emoji: '✨', size: 200 } })];
    project.imageLayers = [
      { id: 'shape', assetId: '', name: 'Star', visible: true, locked: false, opacity: 1, blendMode: 'normal', x: 0, y: 0, scale: 1, rotation: 0, cropLeft: 0, cropTop: 0, cropRight: 0, cropBottom: 0, shape: defaultShape('heart', 1080) },
      { id: 'text', assetId: '', name: 'Title', visible: true, locked: false, opacity: 1, blendMode: 'normal', x: 0, y: 0, scale: 1, rotation: 0, cropLeft: 0, cropTop: 0, cropRight: 0, cropBottom: 0, text: { content: 'Hi', fontFamily: 'Impact', fontSize: 90, fontWeight: 'bold', italic: false, color: '#fff', align: 'center', strokeColor: '#000', strokeWidth: 2 } },
    ];
    const parsed = parseProjectDocument(JSON.parse(JSON.stringify(project)));
    expect(parsed.elements).toHaveLength(2);
    expect(parsed.imageLayers.map((layer) => layer.id)).toEqual(['shape', 'text']);
  });

  it('rejects ambiguous or invalid elements and asset-less bitmap layers', () => {
    const both = makeProject();
    both.elements = [element({ sticker: { emoji: '✨', size: 200 } })];
    expect(() => parseProjectDocument(both)).toThrow();
    const bitmap = makeProject();
    bitmap.imageLayers = [{ id: 'l', assetId: '', name: 'L', visible: true, locked: false, opacity: 1, blendMode: 'normal', x: 0, y: 0, scale: 1, rotation: 0, cropLeft: 0, cropTop: 0, cropRight: 0, cropBottom: 0 }];
    expect(() => parseProjectDocument(bitmap)).toThrow();
    const oldDocument = { ...makeProject(), elements: undefined };
    expect(parseProjectDocument(oldDocument).elements).toEqual([]);
  });
});
