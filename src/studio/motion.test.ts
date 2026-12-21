import { describe, expect, it } from 'vitest';
import { clipMotionAt, clipMotionStyle, textMotionAt } from './motion';
import { makeProject, parseProjectDocument, type TextOverlay, type TimelineClip } from './model';
import { containRect, frameToLayerPoint, layerToImagePoint, strokeStamps } from './paint';

const clip = (patch: Partial<TimelineClip> = {}): TimelineClip => ({ id: 'c', assetId: 'a', trackId: 't', start: 2, duration: 4, sourceOffset: 0, ...patch });

describe('clip transitions', () => {
  it('keeps legacy fades as opacity ramps', () => {
    const fading = clip({ transitionIn: 1, transitionOut: 1 });
    expect(clipMotionAt(fading, 2).opacity).toBe(0);
    expect(clipMotionAt(fading, 2.5).opacity).toBeCloseTo(0.5);
    expect(clipMotionAt(fading, 4).opacity).toBe(1);
    expect(clipMotionAt(fading, 5.5).opacity).toBeCloseTo(0.5);
  });

  it('slides clips in from the right and out to the left without fading', () => {
    const sliding = clip({ transitionIn: 1, transitionInStyle: 'slide-left', transitionOut: 1, transitionOutStyle: 'slide-left' });
    expect(clipMotionAt(sliding, 2)).toMatchObject({ offsetX: 1, opacity: 1 });
    expect(clipMotionAt(sliding, 3).offsetX).toBe(0);
    expect(clipMotionAt(sliding, 5.999).offsetX).toBeLessThan(-0.99);
  });

  it('wipes, zooms and blurs', () => {
    expect(clipMotionAt(clip({ transitionIn: 2, transitionInStyle: 'wipe' }), 2).reveal).toBe(0);
    expect(clipMotionAt(clip({ transitionIn: 2, transitionInStyle: 'zoom-in' }), 2).scale).toBeCloseTo(0.4);
    expect(clipMotionAt(clip({ transitionIn: 2, transitionInStyle: 'blur' }), 2).blur).toBeGreaterThan(0);
  });

  it('maps motion to CSS for the preview', () => {
    const style = clipMotionStyle({ opacity: 0.5, offsetX: 0.25, offsetY: 0, scale: 1, blur: 0.01, reveal: 0.5 }, 300);
    expect(style).toEqual({ opacity: 0.5, transform: 'translate(25%, 0%) scale(1)', filterSuffix: ' blur(3px)', clipPath: 'inset(0 50% 0 0)' });
  });
});

describe('text animations', () => {
  const overlay: TextOverlay = { id: 'o', kind: 'title', text: 'Hello world', start: 1, duration: 4, position: 'center', fontSize: 64, color: '#fff' };
  it('types text progressively', () => {
    expect(textMotionAt({ ...overlay, animation: 'typewriter' }, 1).visibleText).toBe('');
    expect(textMotionAt({ ...overlay, animation: 'typewriter' }, 1.25).visibleText).toBe('Hello');
    expect(textMotionAt({ ...overlay, animation: 'typewriter' }, 4).visibleText).toBe('Hello world');
  });
  it('fades and slides in, then settles', () => {
    expect(textMotionAt({ ...overlay, animation: 'fade' }, 1.25).opacity).toBeCloseTo(0.5);
    expect(textMotionAt({ ...overlay, animation: 'slide-up' }, 1).offsetY).toBeGreaterThan(0);
    expect(textMotionAt({ ...overlay, animation: 'pop' }, 3)).toMatchObject({ opacity: 1, scale: 1 });
    expect(textMotionAt(overlay, 1)).toMatchObject({ opacity: 1, visibleText: 'Hello world' });
  });
});

describe('brush coordinate mapping', () => {
  it('inverts layer translate, rotation, scale and flip', () => {
    const layer = { x: 10, y: 0, scale: 2, rotation: 90, flipX: false, flipY: false };
    // Layer-local (640, 960) → scaled ×2 about the centre (640 → 740 → 200 px right), rotated 90° (now 200 px down), translated 10% (108 px) right.
    const local = frameToLayerPoint(layer, 1080, 1920, { x: 540 + 108, y: 960 + 200 });
    expect(local.x).toBeCloseTo(640);
    expect(local.y).toBeCloseTo(960);
    const flipped = frameToLayerPoint({ x: 0, y: 0, scale: 1, rotation: 0, flipX: true }, 1080, 1920, { x: 1000, y: 100 });
    expect(flipped).toEqual({ x: 80, y: 100 });
  });

  it('maps object-fit: contain boxes to image pixels', () => {
    expect(containRect(2000, 1000, 1080, 1920)).toEqual({ ratio: 0.54, left: 0, top: 690 });
    const pixel = layerToImagePoint({ x: 540, y: 960 }, 2000, 1000, 1080, 1920);
    expect(pixel.x).toBeCloseTo(1000);
    expect(pixel.y).toBeCloseTo(500);
  });

  it('spaces stamps along a stroke', () => {
    const stamps = strokeStamps({ x: 0, y: 0 }, { x: 100, y: 0 }, 50);
    expect(stamps.at(-1)).toEqual({ x: 100, y: 0 });
    expect(stamps.length).toBe(17);
  });
});

describe('project document validation for new fields', () => {
  it('accepts transition styles, text animations, extended blend modes and flips', () => {
    const project = makeProject();
    project.assets = [{ id: 'img', name: 'a.png', kind: 'image', mimeType: 'image/png', size: 1 }];
    project.clips = [clip({ assetId: 'img', trackId: 'video-1', transitionIn: 1, transitionInStyle: 'zoom-in' })];
    project.imageLayers = [{ id: 'l', assetId: 'img', name: 'L', visible: true, locked: false, opacity: 1, blendMode: 'color-dodge', x: 0, y: 0, scale: 1, rotation: 0, cropLeft: 0, cropTop: 0, cropRight: 0, cropBottom: 0, flipX: true, paint: true }];
    project.textOverlays = [{ id: 'o', kind: 'title', text: 'Hi', start: 0, duration: 1, position: 'top', fontSize: 40, color: '#fff', animation: 'pop' }];
    expect(parseProjectDocument(JSON.parse(JSON.stringify(project))).imageLayers[0]).toMatchObject({ blendMode: 'color-dodge', flipX: true });
  });

  it('rejects unknown styles', () => {
    const project = makeProject();
    project.assets = [{ id: 'img', name: 'a.png', kind: 'image', mimeType: 'image/png', size: 1 }];
    project.clips = [{ ...clip({ assetId: 'img', trackId: 'video-1' }), transitionInStyle: 'spin' as never }];
    expect(() => parseProjectDocument(project)).toThrow();
  });
});
