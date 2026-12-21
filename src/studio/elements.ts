import { entranceAt } from './motion';
import type { ImageLayer, ShapeKind, ShapeSpec, TextSpec, TimelineElement } from './model';

export const shapeLabels: Record<ShapeKind, string> = {
  rectangle: 'Rectangle', 'rounded-rectangle': 'Rounded rectangle', ellipse: 'Ellipse', triangle: 'Triangle', star: 'Star',
  polygon: 'Hexagon', heart: 'Heart', arrow: 'Arrow', bubble: 'Speech bubble',
};

export const STICKERS = ['😀', '😂', '😍', '🥳', '😎', '🤯', '😭', '👍', '👏', '🙌', '🔥', '✨', '💯', '❤️', '💥', '⭐', '🎉', '🎵', '📍', '👀', '✅', '❌', '⚡', '🌈', '☀️', '🌙', '🍕', '🎬', '📸', '💡', '🚀', '🏆'];

const n = (value: number) => Number(value.toFixed(2));

/** SVG path data for a shape of the given size, centred on the origin. Used by SVG previews and Canvas Path2D export. */
export function shapePath(kind: ShapeKind, width: number, height: number): string {
  const w = width / 2;
  const h = height / 2;
  switch (kind) {
    case 'rectangle': return `M${n(-w)} ${n(-h)}H${n(w)}V${n(h)}H${n(-w)}Z`;
    case 'rounded-rectangle': {
      const r = n(Math.min(width, height) * 0.18);
      return `M${n(-w + r)} ${n(-h)}H${n(w - r)}A${r} ${r} 0 0 1 ${n(w)} ${n(-h + r)}V${n(h - r)}A${r} ${r} 0 0 1 ${n(w - r)} ${n(h)}H${n(-w + r)}A${r} ${r} 0 0 1 ${n(-w)} ${n(h - r)}V${n(-h + r)}A${r} ${r} 0 0 1 ${n(-w + r)} ${n(-h)}Z`;
    }
    case 'ellipse': return `M${n(-w)} 0A${n(w)} ${n(h)} 0 1 0 ${n(w)} 0A${n(w)} ${n(h)} 0 1 0 ${n(-w)} 0Z`;
    case 'triangle': return `M0 ${n(-h)}L${n(w)} ${n(h)}L${n(-w)} ${n(h)}Z`;
    case 'star': return polygonPath(10, (index) => index % 2 ? 0.45 : 1, w, h);
    case 'polygon': return polygonPath(6, () => 1, w, h, Math.PI / 6);
    case 'heart': return `M0 ${n(h * 0.9)}C${n(-w * 0.5)} ${n(h * 0.5)} ${n(-w)} ${n(h * 0.05)} ${n(-w)} ${n(-h * 0.4)}C${n(-w)} ${n(-h * 0.85)} ${n(-w * 0.55)} ${n(-h)} ${n(-w * 0.3)} ${n(-h)}C${n(-w * 0.12)} ${n(-h)} 0 ${n(-h * 0.8)} 0 ${n(-h * 0.6)}C0 ${n(-h * 0.8)} ${n(w * 0.12)} ${n(-h)} ${n(w * 0.3)} ${n(-h)}C${n(w * 0.55)} ${n(-h)} ${n(w)} ${n(-h * 0.85)} ${n(w)} ${n(-h * 0.4)}C${n(w)} ${n(h * 0.05)} ${n(w * 0.5)} ${n(h * 0.5)} 0 ${n(h * 0.9)}Z`;
    case 'arrow': {
      const head = Math.min(width * 0.45, height * 1.2);
      return `M${n(-w)} ${n(-h * 0.4)}H${n(w - head)}V${n(-h)}L${n(w)} 0L${n(w - head)} ${n(h)}V${n(h * 0.4)}H${n(-w)}Z`;
    }
    case 'bubble': {
      const r = n(Math.min(width, height) * 0.2);
      const bottom = h * 0.55;
      return `M${n(-w + r)} ${n(-h)}H${n(w - r)}A${r} ${r} 0 0 1 ${n(w)} ${n(-h + r)}V${n(bottom - r)}A${r} ${r} 0 0 1 ${n(w - r)} ${n(bottom)}H${n(-w * 0.1)}L${n(-w * 0.45)} ${n(h)}L${n(-w * 0.4)} ${n(bottom)}H${n(-w + r)}A${r} ${r} 0 0 1 ${n(-w)} ${n(bottom - r)}V${n(-h + r)}A${r} ${r} 0 0 1 ${n(-w + r)} ${n(-h)}Z`;
    }
  }
}

function polygonPath(points: number, radius: (index: number) => number, w: number, h: number, offset = 0): string {
  return `${Array.from({ length: points }, (_, index) => {
    const angle = -Math.PI / 2 + offset + index * Math.PI * 2 / points;
    return `${index ? 'L' : 'M'}${n(Math.cos(angle) * w * radius(index))} ${n(Math.sin(angle) * h * radius(index))}`;
  }).join('')}Z`;
}

export const defaultShape = (kind: ShapeKind, canvasWidth: number): ShapeSpec => {
  const size = Math.round(canvasWidth * 0.4);
  const height = kind === 'arrow' ? Math.round(size * 0.45) : kind === 'bubble' ? Math.round(size * 0.75) : size;
  return { kind, width: size, height, fill: '#a886ff', stroke: '#ffffff', strokeWidth: 0 };
};

export const defaultText = (canvasWidth: number): TextSpec => ({
  content: 'Your text', fontFamily: 'Manrope', fontSize: Math.round(canvasWidth * 0.09), fontWeight: 'bold', italic: false,
  color: '#ffffff', align: 'center', strokeColor: '#111111', strokeWidth: 0,
});

export const textFont = (spec: TextSpec) => `${spec.italic ? 'italic ' : ''}${spec.fontWeight} ${spec.fontSize}px "${spec.fontFamily}", sans-serif`;
export const textLineHeight = (spec: TextSpec) => spec.fontSize * 1.2;
export const EMOJI_FONT = '"Segoe UI Emoji", "Apple Color Emoji", "Noto Color Emoji", sans-serif';

export function drawShape(context: CanvasRenderingContext2D, shape: ShapeSpec): void {
  if (typeof Path2D === 'undefined') return;
  const path = new Path2D(shapePath(shape.kind, shape.width, shape.height));
  context.fillStyle = shape.fill;
  context.fill(path);
  if (shape.strokeWidth > 0) {
    context.strokeStyle = shape.stroke;
    context.lineWidth = shape.strokeWidth;
    context.lineJoin = 'round';
    context.stroke(path);
  }
}

/** Draws point text anchored at the origin: the anchor is the line start, centre or end depending on alignment. */
export function drawTextSpec(context: CanvasRenderingContext2D, text: TextSpec): void {
  const lines = text.content.split('\n');
  const lineHeight = textLineHeight(text);
  context.font = textFont(text);
  context.textAlign = text.align === 'left' ? 'left' : text.align === 'right' ? 'right' : 'center';
  context.textBaseline = 'middle';
  lines.forEach((line, index) => {
    const y = (index - (lines.length - 1) / 2) * lineHeight;
    if (text.strokeWidth > 0) {
      context.strokeStyle = text.strokeColor;
      context.lineWidth = text.strokeWidth * 2;
      context.lineJoin = 'round';
      context.strokeText(line, 0, y);
    }
    context.fillStyle = text.color;
    context.fillText(line, 0, y);
  });
}

/** Draws a vector image layer's content with the origin at the frame centre (layer transforms already applied). */
export function drawVectorLayer(context: CanvasRenderingContext2D, layer: Pick<ImageLayer, 'shape' | 'text'>): void {
  if (layer.shape) drawShape(context, layer.shape);
  else if (layer.text) drawTextSpec(context, layer.text);
}

/** Draws a timeline element at `time` onto a frame of the given size. */
export function drawTimelineElement(context: CanvasRenderingContext2D, element: TimelineElement, time: number, width: number, height: number): void {
  if (time < element.start || time >= element.start + element.duration) return;
  const motion = entranceAt(element, time);
  if (motion.opacity <= 0) return;
  context.save();
  context.globalAlpha = element.opacity * motion.opacity;
  context.translate(element.x * width, (element.y + motion.offsetY) * height);
  context.rotate(element.rotation * Math.PI / 180);
  context.scale(motion.scale, motion.scale);
  if (element.shape) drawShape(context, element.shape);
  else if (element.sticker) {
    context.font = `${element.sticker.size}px ${EMOJI_FONT}`;
    context.textAlign = 'center';
    context.textBaseline = 'middle';
    context.fillText(element.sticker.emoji, 0, 0);
  }
  context.restore();
}

/** Half-extents of an element's selection box, in canvas pixels. */
export function elementExtent(element: Pick<TimelineElement, 'shape' | 'sticker'>): { w: number; h: number } {
  if (element.shape) return { w: element.shape.width / 2, h: element.shape.height / 2 };
  const size = element.sticker?.size ?? 100;
  return { w: size * 0.6, h: size * 0.6 };
}

/** Scales an element's size, keeping it within sane bounds. */
export function scaleElement<T extends Pick<TimelineElement, 'shape' | 'sticker'>>(element: T, factor: number): Pick<TimelineElement, 'shape' | 'sticker'> {
  if (element.shape) {
    const scale = Math.max(4 / Math.min(element.shape.width, element.shape.height), Math.min(factor, 20000 / Math.max(element.shape.width, element.shape.height)));
    return { shape: { ...element.shape, width: Math.round(element.shape.width * scale), height: Math.round(element.shape.height * scale) } };
  }
  if (element.sticker) return { sticker: { ...element.sticker, size: Math.round(Math.max(8, Math.min(4000, element.sticker.size * factor))) } };
  return {};
}
