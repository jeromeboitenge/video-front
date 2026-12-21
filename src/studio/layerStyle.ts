import { hexToRgb } from './raster';
import type { ImageLayer, LayerAdjust, LayerStyle } from './model';

export const defaultAdjust: LayerAdjust = { brightness: 0, contrast: 0, saturation: 0, hue: 0, blur: 0 };
export const defaultStyle: Required<LayerStyle> = {
  dropShadow: { enabled: false, color: '#000000', opacity: 0.6, angle: 135, distance: 12, blur: 18 },
  stroke: { enabled: false, color: '#ffffff', size: 6 },
  outerGlow: { enabled: false, color: '#ffe680', opacity: 0.8, size: 24 },
};

const rgba = (color: string, opacity: number) => {
  const [r, g, b] = hexToRgb(color);
  return `rgba(${r},${g},${b},${Math.round(opacity * 1000) / 1000})`;
};
const px = (value: number) => `${Math.round(value * 1000) / 1000}px`;

/** True when the layer needs the styled rendering path (its own compositing group). */
export function hasLayerFx(layer: Pick<ImageLayer, 'adjust' | 'style'>): boolean {
  const adjust = layer.adjust;
  const style = layer.style;
  return !!adjust && (adjust.brightness !== 0 || adjust.contrast !== 0 || adjust.saturation !== 0 || adjust.hue !== 0 || adjust.blur > 0)
    || !!(style?.dropShadow?.enabled || style?.stroke?.enabled && style.stroke.size > 0 || style?.outerGlow?.enabled && style.outerGlow.size > 0);
}

/**
 * CSS filter for a layer's adjustments and effects, applied to the layer after its transform. The same string drives
 * the preview (`filter`) and the export (`CanvasRenderingContext2D.filter`); `scale` converts canvas pixels to
 * on-screen pixels for the scaled-down preview (1 for export).
 *
 * Effects order: adjustments → stroke (outside, built by dilating with four hard shadows) → outer glow → drop shadow.
 */
export function layerFilter(layer: Pick<ImageLayer, 'adjust' | 'style'>, scale = 1): string {
  const parts: string[] = [];
  const adjust = layer.adjust;
  if (adjust) {
    if (adjust.brightness) parts.push(`brightness(${1 + adjust.brightness / 100})`);
    if (adjust.contrast) parts.push(`contrast(${1 + adjust.contrast / 100})`);
    if (adjust.saturation) parts.push(`saturate(${1 + adjust.saturation / 100})`);
    if (adjust.hue) parts.push(`hue-rotate(${adjust.hue}deg)`);
    if (adjust.blur > 0) parts.push(`blur(${px(adjust.blur * scale)})`);
  }
  const style = layer.style;
  if (style?.stroke?.enabled && style.stroke.size > 0) {
    const size = px(style.stroke.size * scale);
    const color = style.stroke.color;
    parts.push(`drop-shadow(${size} 0 0 ${color})`, `drop-shadow(-${size} 0 0 ${color})`, `drop-shadow(0 ${size} 0 ${color})`, `drop-shadow(0 -${size} 0 ${color})`);
  }
  if (style?.outerGlow?.enabled && style.outerGlow.size > 0) {
    parts.push(`drop-shadow(0 0 ${px(style.outerGlow.size * scale)} ${rgba(style.outerGlow.color, style.outerGlow.opacity)})`);
  }
  if (style?.dropShadow?.enabled) {
    const { angle, distance, blur, color, opacity } = style.dropShadow;
    // Photoshop angle: the light comes from `angle` degrees, so the shadow falls the opposite way.
    const radians = angle * Math.PI / 180;
    parts.push(`drop-shadow(${px(-Math.cos(radians) * distance * scale)} ${px(Math.sin(radians) * distance * scale)} ${px(blur * scale)} ${rgba(color, opacity)})`);
  }
  return parts.join(' ');
}
