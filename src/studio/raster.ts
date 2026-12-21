import type { ImageLayer } from './model';
import { containRect, type Point } from './paint';

/**
 * Pixel tools for Image Studio: selections, flood fill, gradients and layer pixel operations.
 *
 * Coordinate spaces:
 * - frame space: project canvas pixels (0..canvas.width, 0..canvas.height); selections live here.
 * - image space: a layer's own source pixels; pixel edits happen here.
 * `layerImageToFrame` maps between them using the same transform the preview and export apply.
 */

/** 2D affine matrix in canvas order: x' = a·x + c·y + e, y' = b·x + d·y + f. */
export type Affine = [number, number, number, number, number, number];
export const identity: Affine = [1, 0, 0, 1, 0, 0];

/** Returns m1·m2 (apply m2 first, then m1). */
export function multiply(m1: Affine, m2: Affine): Affine {
  const [a1, b1, c1, d1, e1, f1] = m1;
  const [a2, b2, c2, d2, e2, f2] = m2;
  return [a1 * a2 + c1 * b2, b1 * a2 + d1 * b2, a1 * c2 + c1 * d2, b1 * c2 + d1 * d2, a1 * e2 + c1 * f2 + e1, b1 * e2 + d1 * f2 + f1];
}

export function invert(m: Affine): Affine {
  const [a, b, c, d, e, f] = m;
  const det = a * d - b * c;
  if (!det) throw new Error('This layer transform cannot be inverted.');
  return [d / det, -b / det, -c / det, a / det, (c * f - d * e) / det, (b * e - a * f) / det];
}

export function apply(m: Affine, point: Point): Point {
  return { x: m[0] * point.x + m[2] * point.y + m[4], y: m[1] * point.x + m[3] * point.y + m[5] };
}

const translate = (x: number, y: number): Affine => [1, 0, 0, 1, x, y];
const scale = (x: number, y: number): Affine => [x, 0, 0, y, 0, 0];
const rotate = (degrees: number): Affine => {
  const r = degrees * Math.PI / 180;
  return [Math.cos(r), Math.sin(r), -Math.sin(r), Math.cos(r), 0, 0];
};

/** Image pixel → frame pixel for a layer drawn with object-fit: contain and `translate(x%,y%) rotate() scale()` about the frame centre. */
export function layerImageToFrame(layer: Pick<ImageLayer, 'x' | 'y' | 'scale' | 'rotation' | 'flipX' | 'flipY'>, imageWidth: number, imageHeight: number, frameWidth: number, frameHeight: number): Affine {
  const fit = containRect(imageWidth, imageHeight, frameWidth, frameHeight);
  const cx = frameWidth / 2;
  const cy = frameHeight / 2;
  return [
    translate(cx + layer.x / 100 * frameWidth, cy + layer.y / 100 * frameHeight),
    rotate(layer.rotation),
    scale(layer.scale * (layer.flipX ? -1 : 1), layer.scale * (layer.flipY ? -1 : 1)),
    translate(-cx, -cy),
    translate(fit.left, fit.top),
    scale(fit.ratio, fit.ratio),
  ].reduce(multiply, identity);
}

/**
 * Pixels connected to (x, y) — or, when not contiguous, anywhere — whose RGBA differs from the
 * seed colour by at most `tolerance` (0–255) on every channel. Returns 1 for selected pixels.
 */
export function floodRegion(data: Uint8ClampedArray, width: number, height: number, x: number, y: number, tolerance: number, contiguous = true): Uint8Array {
  const region = new Uint8Array(width * height);
  const sx = Math.floor(x);
  const sy = Math.floor(y);
  if (sx < 0 || sy < 0 || sx >= width || sy >= height) return region;
  const seed = (sy * width + sx) * 4;
  const [r, g, b, a] = [data[seed], data[seed + 1], data[seed + 2], data[seed + 3]];
  const matches = (index: number) => {
    const offset = index * 4;
    return Math.abs(data[offset] - r) <= tolerance && Math.abs(data[offset + 1] - g) <= tolerance
      && Math.abs(data[offset + 2] - b) <= tolerance && Math.abs(data[offset + 3] - a) <= tolerance;
  };
  if (!contiguous) {
    for (let index = 0; index < region.length; index++) if (matches(index)) region[index] = 1;
    return region;
  }
  const stack = [sy * width + sx];
  region[stack[0]] = 1;
  while (stack.length) {
    const index = stack.pop()!;
    const px = index % width;
    const neighbours = [px > 0 ? index - 1 : -1, px < width - 1 ? index + 1 : -1, index - width, index + width];
    for (const next of neighbours) {
      if (next < 0 || next >= region.length || region[next] || !matches(next)) continue;
      region[next] = 1;
      stack.push(next);
    }
  }
  return region;
}

/** Selected pixels (alpha ≥ 128) that touch an unselected pixel or the image edge. */
export function maskEdges(alpha: (index: number) => number, width: number, height: number): Uint8Array {
  const edges = new Uint8Array(width * height);
  const inside = (x: number, y: number) => x >= 0 && y >= 0 && x < width && y < height && alpha(y * width + x) >= 128;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (inside(x, y) && (!inside(x - 1, y) || !inside(x + 1, y) || !inside(x, y - 1) || !inside(x, y + 1))) edges[y * width + x] = 1;
    }
  }
  return edges;
}

export function createCanvas(width: number, height: number): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(width));
  canvas.height = Math.max(1, Math.round(height));
  return canvas;
}

const context2d = (canvas: HTMLCanvasElement) => {
  const context = canvas.getContext('2d', { willReadFrequently: true });
  if (!context) throw new Error('Canvas 2D is not available in this browser.');
  return context;
};

export function loadCanvas(url: string): Promise<HTMLCanvasElement> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => {
      const canvas = createCanvas(image.naturalWidth, image.naturalHeight);
      context2d(canvas).drawImage(image, 0, 0);
      resolve(canvas);
    };
    image.onerror = () => reject(new Error('Could not decode the layer image.'));
    image.src = url;
  });
}

export type SelectionShape =
  | { type: 'rect' | 'ellipse'; x: number; y: number; width: number; height: number }
  | { type: 'polygon'; points: Point[] };
export type SelectionMode = 'replace' | 'add' | 'subtract' | 'intersect';

/** Frame-space mask canvas (opaque white = selected) for a marquee or lasso shape. */
export function maskFromShape(width: number, height: number, shape: SelectionShape): HTMLCanvasElement {
  const canvas = createCanvas(width, height);
  const context = context2d(canvas);
  context.fillStyle = '#fff';
  context.beginPath();
  if (shape.type === 'polygon') {
    shape.points.forEach((point, index) => index ? context.lineTo(point.x, point.y) : context.moveTo(point.x, point.y));
    context.closePath();
  } else if (shape.type === 'ellipse') {
    context.ellipse(shape.x + shape.width / 2, shape.y + shape.height / 2, Math.abs(shape.width / 2), Math.abs(shape.height / 2), 0, 0, Math.PI * 2);
  } else {
    context.rect(shape.x, shape.y, shape.width, shape.height);
  }
  context.fill();
  return canvas;
}

/** Combines a new mask into the current selection (Shift = add, Alt = subtract, Shift+Alt = intersect). */
export function combineMasks(current: HTMLCanvasElement | null, next: HTMLCanvasElement, mode: SelectionMode): HTMLCanvasElement {
  if (!current || mode === 'replace') return next;
  const result = createCanvas(current.width, current.height);
  const context = context2d(result);
  context.drawImage(current, 0, 0);
  context.globalCompositeOperation = mode === 'add' ? 'source-over' : mode === 'subtract' ? 'destination-out' : 'destination-in';
  context.drawImage(next, 0, 0);
  return result;
}

export function fullMask(width: number, height: number): HTMLCanvasElement {
  return maskFromShape(width, height, { type: 'rect', x: 0, y: 0, width, height });
}

export function invertMask(mask: HTMLCanvasElement): HTMLCanvasElement {
  const result = fullMask(mask.width, mask.height);
  const context = context2d(result);
  context.globalCompositeOperation = 'destination-out';
  context.drawImage(mask, 0, 0);
  return result;
}

/** Bounding box of selected pixels, or null when nothing is selected. */
export function maskBounds(mask: HTMLCanvasElement): { x: number; y: number; width: number; height: number } | null {
  const { data, width, height } = context2d(mask).getImageData(0, 0, mask.width, mask.height);
  let minX = width, minY = height, maxX = -1, maxY = -1;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (data[(y * width + x) * 4 + 3] < 128) continue;
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
    }
  }
  return maxX < 0 ? null : { x: minX, y: minY, width: maxX - minX + 1, height: maxY - minY + 1 };
}

/** "Marching ants": edge pixels of the mask in alternating black and white dashes. */
export function selectionOutline(mask: HTMLCanvasElement, phase = 0): HTMLCanvasElement {
  const source = context2d(mask).getImageData(0, 0, mask.width, mask.height).data;
  const edges = maskEdges((index) => source[index * 4 + 3], mask.width, mask.height);
  const outline = createCanvas(mask.width, mask.height);
  const context = context2d(outline);
  const image = context.createImageData(mask.width, mask.height);
  for (let index = 0; index < edges.length; index++) {
    if (!edges[index]) continue;
    const x = index % mask.width;
    const y = Math.floor(index / mask.width);
    const light = Math.floor((x + y + phase) / 4) % 2 === 0;
    image.data.set(light ? [255, 255, 255, 255] : [0, 0, 0, 255], index * 4);
  }
  context.putImageData(image, 0, 0);
  return outline;
}

/** Projects a frame-space selection into a layer's image space. */
export function maskToImageSpace(frameMask: HTMLCanvasElement, toFrame: Affine, imageWidth: number, imageHeight: number): HTMLCanvasElement {
  const result = createCanvas(imageWidth, imageHeight);
  const context = context2d(result);
  context.setTransform(...invert(toFrame));
  context.drawImage(frameMask, 0, 0);
  return result;
}

/** Projects an image-space region (1 = selected) into a frame-space mask canvas. */
export function regionToFrameMask(region: Uint8Array, imageWidth: number, imageHeight: number, toFrame: Affine, frameWidth: number, frameHeight: number): HTMLCanvasElement {
  const imageMask = createCanvas(imageWidth, imageHeight);
  const imageContext = context2d(imageMask);
  const data = imageContext.createImageData(imageWidth, imageHeight);
  for (let index = 0; index < region.length; index++) if (region[index]) data.data.set([255, 255, 255, 255], index * 4);
  imageContext.putImageData(data, 0, 0);
  const frame = createCanvas(frameWidth, frameHeight);
  const context = context2d(frame);
  context.imageSmoothingEnabled = false;
  context.setTransform(...toFrame);
  context.drawImage(imageMask, 0, 0);
  return frame;
}

/** Draws `paint` onto `target`, limited to `selection` when one is active. */
function compositeWithin(target: HTMLCanvasElement, paint: HTMLCanvasElement, selection: HTMLCanvasElement | null, opacity = 1) {
  if (selection) {
    const paintContext = context2d(paint);
    paintContext.globalCompositeOperation = 'destination-in';
    paintContext.drawImage(selection, 0, 0);
  }
  const context = context2d(target);
  context.save();
  context.globalAlpha = opacity;
  context.drawImage(paint, 0, 0);
  context.restore();
}

/** Delete: clears selected pixels (or the whole layer when nothing is selected). */
export function clearPixels(layer: HTMLCanvasElement, selection: HTMLCanvasElement | null): void {
  const context = context2d(layer);
  if (!selection) { context.clearRect(0, 0, layer.width, layer.height); return; }
  context.save();
  context.globalCompositeOperation = 'destination-out';
  context.drawImage(selection, 0, 0);
  context.restore();
}

/** Edit › Fill: paints selected pixels (or the whole layer) with a colour. */
export function fillPixels(layer: HTMLCanvasElement, color: string, selection: HTMLCanvasElement | null, opacity = 1): void {
  const paint = createCanvas(layer.width, layer.height);
  const context = context2d(paint);
  context.fillStyle = color;
  context.fillRect(0, 0, paint.width, paint.height);
  compositeWithin(layer, paint, selection, opacity);
}

/** Layer via Copy: the selected pixels of a layer on an otherwise transparent canvas. */
export function copyPixels(layer: HTMLCanvasElement, selection: HTMLCanvasElement | null): HTMLCanvasElement {
  const copy = createCanvas(layer.width, layer.height);
  const context = context2d(copy);
  context.drawImage(layer, 0, 0);
  if (selection) {
    context.globalCompositeOperation = 'destination-in';
    context.drawImage(selection, 0, 0);
  }
  return copy;
}

export function drawGradient(layer: HTMLCanvasElement, from: Point, to: Point, startColor: string, endColor: string, kind: 'linear' | 'radial', selection: HTMLCanvasElement | null, opacity = 1): void {
  const paint = createCanvas(layer.width, layer.height);
  const context = context2d(paint);
  const gradient = kind === 'radial'
    ? context.createRadialGradient(from.x, from.y, 0, from.x, from.y, Math.max(1, Math.hypot(to.x - from.x, to.y - from.y)))
    : context.createLinearGradient(from.x, from.y, to.x, to.y);
  gradient.addColorStop(0, startColor);
  gradient.addColorStop(1, endColor);
  context.fillStyle = gradient;
  context.fillRect(0, 0, paint.width, paint.height);
  compositeWithin(layer, paint, selection, opacity);
}

/** Paint bucket: fills the colour region around a pixel, limited to the selection. Returns false when the point is off the layer. */
export function bucketFill(layer: HTMLCanvasElement, point: Point, color: string, tolerance: number, contiguous: boolean, selection: HTMLCanvasElement | null, opacity = 1): boolean {
  if (point.x < 0 || point.y < 0 || point.x >= layer.width || point.y >= layer.height) return false;
  const source = context2d(layer).getImageData(0, 0, layer.width, layer.height);
  const region = floodRegion(source.data, layer.width, layer.height, point.x, point.y, tolerance, contiguous);
  const paint = createCanvas(layer.width, layer.height);
  const context = context2d(paint);
  const image = context.createImageData(layer.width, layer.height);
  const [r, g, b] = hexToRgb(color);
  for (let index = 0; index < region.length; index++) if (region[index]) image.data.set([r, g, b, 255], index * 4);
  context.putImageData(image, 0, 0);
  compositeWithin(layer, paint, selection, opacity);
  return true;
}

export function hexToRgb(color: string): [number, number, number] {
  const match = /^#?([0-9a-f]{6})$/i.exec(color);
  const value = match ? parseInt(match[1], 16) : 0;
  return [value >> 16 & 255, value >> 8 & 255, value & 255];
}

export const rgbToHex = (r: number, g: number, b: number) => `#${[r, g, b].map((value) => value.toString(16).padStart(2, '0')).join('')}`;

export function canvasBlob(canvas: HTMLCanvasElement): Promise<Blob> {
  return new Promise((resolve, reject) => canvas.toBlob((blob) => blob ? resolve(blob) : reject(new Error('The browser could not encode the layer.')), 'image/png'));
}
