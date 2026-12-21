import type { ImageLayer } from './model';

export type BrushSettings = { size: number; color: string; opacity: number; hardness: number };
export const defaultBrush: BrushSettings = { size: 24, color: '#ffffff', opacity: 1, hardness: 0.8 };
export type Point = { x: number; y: number };

/**
 * Maps a point in frame pixels (0..frameWidth, 0..frameHeight) into the layer's own box, undoing the
 * CSS transform `translate(x%, y%) rotate() scale()` applied around the frame centre (see App image layers).
 */
export function frameToLayerPoint(layer: Pick<ImageLayer, 'x' | 'y' | 'scale' | 'rotation' | 'flipX' | 'flipY'>, frameWidth: number, frameHeight: number, point: Point): Point {
  const cx = frameWidth / 2;
  const cy = frameHeight / 2;
  const dx = point.x - cx - layer.x / 100 * frameWidth;
  const dy = point.y - cy - layer.y / 100 * frameHeight;
  const angle = -layer.rotation * Math.PI / 180;
  const rx = dx * Math.cos(angle) - dy * Math.sin(angle);
  const ry = dx * Math.sin(angle) + dy * Math.cos(angle);
  const sx = layer.scale * (layer.flipX ? -1 : 1);
  const sy = layer.scale * (layer.flipY ? -1 : 1);
  return { x: cx + rx / sx, y: cy + ry / sy };
}

/** Geometry of an image drawn with `object-fit: contain` inside a frame-sized box. */
export function containRect(imageWidth: number, imageHeight: number, frameWidth: number, frameHeight: number) {
  const ratio = Math.min(frameWidth / imageWidth, frameHeight / imageHeight);
  return { ratio, left: (frameWidth - imageWidth * ratio) / 2, top: (frameHeight - imageHeight * ratio) / 2 };
}

/** Converts a layer-box point to source-image pixels. */
export function layerToImagePoint(point: Point, imageWidth: number, imageHeight: number, frameWidth: number, frameHeight: number): Point {
  const rect = containRect(imageWidth, imageHeight, frameWidth, frameHeight);
  return { x: (point.x - rect.left) / rect.ratio, y: (point.y - rect.top) / rect.ratio };
}

/** Points along a segment spaced for smooth stamping, excluding the start point. */
export function strokeStamps(from: Point, to: Point, size: number): Point[] {
  const spacing = Math.max(0.5, size * 0.12);
  const distance = Math.hypot(to.x - from.x, to.y - from.y);
  const steps = Math.max(1, Math.ceil(distance / spacing));
  return Array.from({ length: steps }, (_, index) => {
    const t = (index + 1) / steps;
    return { x: from.x + (to.x - from.x) * t, y: from.y + (to.y - from.y) * t };
  });
}

export function stampBrush(context: CanvasRenderingContext2D, point: Point, radius: number, color: string, hardness: number): void {
  if (radius <= 0) return;
  context.beginPath();
  context.arc(point.x, point.y, radius, 0, Math.PI * 2);
  if (hardness >= 0.99) {
    context.fillStyle = color;
  } else {
    const gradient = context.createRadialGradient(point.x, point.y, radius * Math.max(0, hardness), point.x, point.y, radius);
    gradient.addColorStop(0, color);
    gradient.addColorStop(1, hexToTransparent(color));
    context.fillStyle = gradient;
  }
  context.fill();
}

function hexToTransparent(color: string): string {
  const match = /^#([0-9a-f]{6})$/i.exec(color);
  if (!match) return 'rgba(0,0,0,0)';
  const value = parseInt(match[1], 16);
  return `rgba(${value >> 16 & 255},${value >> 8 & 255},${value & 255},0)`;
}

export function canvasToBlob(canvas: HTMLCanvasElement, type = 'image/png'): Promise<Blob> {
  return new Promise((resolve, reject) => canvas.toBlob((blob) => blob ? resolve(blob) : reject(new Error('The browser could not encode the painted layer.')), type));
}

/** A fully transparent PNG the size of the project canvas, used for new paint layers. */
export async function createBlankLayerBlob(width: number, height: number): Promise<Blob> {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  return canvasToBlob(canvas);
}
