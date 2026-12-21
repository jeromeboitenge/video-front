import type { AppliedEffect, ColorAdjustment } from './effects';

export type ToolId = 'media' | 'image' | 'audio' | 'text' | 'captions' | 'elements' | 'effects' | 'transitions' | 'ai';
export type Track = { id: string; name: string; kind: 'video' | 'audio' | 'text'; color: string; muted: boolean; hidden: boolean; locked: boolean };
export type MediaAsset = { id: string; name: string; kind: 'video' | 'image' | 'audio'; mimeType: string; size: number; cloudId?: string };
export type VisualTransform = { x: number; y: number; scale: number; rotation: number; opacity: number };
export type ClipKeyframe = VisualTransform & { time: number };
export const TRANSITION_STYLES = ['fade', 'slide-left', 'slide-right', 'slide-up', 'slide-down', 'zoom-in', 'zoom-out', 'blur', 'wipe'] as const;
export type TransitionStyle = typeof TRANSITION_STYLES[number];
export const TEXT_ANIMATIONS = ['none', 'fade', 'pop', 'slide-up', 'typewriter'] as const;
export type TextAnimation = typeof TEXT_ANIMATIONS[number];
export const FONT_FAMILIES = ['Manrope', 'Arial', 'Georgia', 'Impact', 'Verdana', 'Trebuchet MS', 'Times New Roman', 'Courier New', 'Comic Sans MS'] as const;
export type FontFamily = typeof FONT_FAMILIES[number];
export const SHAPE_KINDS = ['rectangle', 'rounded-rectangle', 'ellipse', 'triangle', 'star', 'polygon', 'heart', 'arrow', 'bubble'] as const;
export type ShapeKind = typeof SHAPE_KINDS[number];
export const ELEMENT_ANIMATIONS = ['none', 'fade', 'pop', 'slide-up'] as const;
export type ElementAnimation = typeof ELEMENT_ANIMATIONS[number];
/** Vector shape; width, height and strokeWidth are canvas pixels, drawn centred on its anchor. */
export type ShapeSpec = { kind: ShapeKind; width: number; height: number; fill: string; stroke: string; strokeWidth: number };
/** Point text; fontSize and strokeWidth are canvas pixels. Lines are split on newlines. */
export type TextSpec = { content: string; fontFamily: FontFamily; fontSize: number; fontWeight: 'normal' | 'bold'; italic: boolean; color: string; align: 'left' | 'center' | 'right'; strokeColor: string; strokeWidth: number };
/** A timed graphic on the video timeline. x/y are the centre as fractions of the frame. */
export type TimelineElement = { id: string; start: number; duration: number; x: number; y: number; rotation: number; opacity: number; animation?: ElementAnimation; animationOut?: ElementAnimation; shape?: ShapeSpec; sticker?: { emoji: string; size: number } };
/** Per-layer adjustments (Image › Adjustments). Percent values are -100..100, hue is degrees, blur is canvas pixels. */
export type LayerAdjust = { brightness: number; contrast: number; saturation: number; hue: number; blur: number };
/** Photoshop-style layer effects; sizes and distances are canvas pixels. */
export type LayerStyle = {
  dropShadow?: { enabled: boolean; color: string; opacity: number; angle: number; distance: number; blur: number };
  stroke?: { enabled: boolean; color: string; size: number };
  outerGlow?: { enabled: boolean; color: string; opacity: number; size: number };
};
export const BLEND_MODES = ['normal', 'multiply', 'screen', 'overlay', 'darken', 'lighten', 'color-dodge', 'color-burn', 'hard-light', 'soft-light', 'difference', 'exclusion', 'hue', 'saturation', 'color', 'luminosity'] as const;
export type BlendMode = typeof BLEND_MODES[number];
export type TimelineClip = { id: string; assetId: string; trackId: string; start: number; duration: number; sourceOffset: number; speed?: number; volume?: number; x?: number; y?: number; scale?: number; rotation?: number; opacity?: number; keyframes?: ClipKeyframe[]; transitionIn?: number; transitionOut?: number; transitionInStyle?: TransitionStyle; transitionOutStyle?: TransitionStyle };
export type TextOverlay = { id: string; kind: 'title' | 'caption'; text: string; start: number; duration: number; position: 'top' | 'center' | 'bottom'; fontSize: number; color: string; fontFamily?: FontFamily; fontWeight?: 'normal' | 'bold'; italic?: boolean; align?: 'left' | 'center' | 'right'; outlineColor?: string; outlineWidth?: number; animation?: TextAnimation; animationOut?: ElementAnimation };
export type ImageLayer = { id: string; assetId: string; name: string; visible: boolean; locked: boolean; opacity: number; blendMode: BlendMode; mask?: 'none' | 'ellipse'; flipX?: boolean; flipY?: boolean; paint?: boolean; shape?: ShapeSpec; text?: TextSpec; adjust?: LayerAdjust; style?: LayerStyle; x: number; y: number; scale: number; rotation: number; cropLeft: number; cropTop: number; cropRight: number; cropBottom: number };
export type ProjectDocument = { version: 1; project: { id: string; name: string }; canvas: { width: number; height: number; fps: number; background: string }; tracks: Track[]; clips: TimelineClip[]; assets: MediaAsset[]; imageLayers: ImageLayer[]; effects: AppliedEffect[]; colorAdjustments: Record<string, ColorAdjustment>; textOverlays: TextOverlay[]; elements: TimelineElement[]; settings: Record<string, unknown> };

const isRecord = (value: unknown): value is Record<string, unknown> => !!value && typeof value === 'object' && !Array.isArray(value);
const finiteIn = (value: unknown, min: number, max: number) => typeof value === 'number' && Number.isFinite(value) && value >= min && value <= max;

export function isShapeSpec(value: unknown): value is ShapeSpec {
  return isRecord(value) && (SHAPE_KINDS as readonly string[]).includes(String(value.kind)) && finiteIn(value.width, 1, 20000) && finiteIn(value.height, 1, 20000)
    && typeof value.fill === 'string' && typeof value.stroke === 'string' && finiteIn(value.strokeWidth, 0, 200);
}

export function isTextSpec(value: unknown): value is TextSpec {
  return isRecord(value) && typeof value.content === 'string' && value.content.length <= 2000 && (FONT_FAMILIES as readonly string[]).includes(String(value.fontFamily))
    && finiteIn(value.fontSize, 4, 1000) && ['normal', 'bold'].includes(String(value.fontWeight)) && typeof value.italic === 'boolean' && typeof value.color === 'string'
    && ['left', 'center', 'right'].includes(String(value.align)) && typeof value.strokeColor === 'string' && finiteIn(value.strokeWidth, 0, 100);
}

export function isLayerAdjust(value: unknown): value is LayerAdjust {
  return isRecord(value) && finiteIn(value.brightness, -100, 100) && finiteIn(value.contrast, -100, 100) && finiteIn(value.saturation, -100, 100)
    && finiteIn(value.hue, -180, 180) && finiteIn(value.blur, 0, 200);
}

export function isLayerStyle(value: unknown): value is LayerStyle {
  if (!isRecord(value)) return false;
  const { dropShadow, stroke, outerGlow } = value;
  const enabled = (item: Record<string, unknown>) => typeof item.enabled === 'boolean' && typeof item.color === 'string';
  return (dropShadow === undefined || (isRecord(dropShadow) && enabled(dropShadow) && finiteIn(dropShadow.opacity, 0, 1) && finiteIn(dropShadow.angle, -360, 360) && finiteIn(dropShadow.distance, 0, 1000) && finiteIn(dropShadow.blur, 0, 500)))
    && (stroke === undefined || (isRecord(stroke) && enabled(stroke) && finiteIn(stroke.size, 0, 100)))
    && (outerGlow === undefined || (isRecord(outerGlow) && enabled(outerGlow) && finiteIn(outerGlow.opacity, 0, 1) && finiteIn(outerGlow.size, 0, 500)));
}

function isTimelineElement(value: unknown): value is TimelineElement {
  if (!isRecord(value) || typeof value.id !== 'string' || !finiteIn(value.start, 0, 1e6) || !finiteIn(value.duration, 0.01, 1e6)
    || !finiteIn(value.x, -10, 10) || !finiteIn(value.y, -10, 10) || !finiteIn(value.rotation, -3600, 3600) || !finiteIn(value.opacity, 0, 1)) return false;
  if (value.animation !== undefined && !(ELEMENT_ANIMATIONS as readonly string[]).includes(String(value.animation))) return false;
  if (value.animationOut !== undefined && !(ELEMENT_ANIMATIONS as readonly string[]).includes(String(value.animationOut))) return false;
  const sticker = value.sticker;
  const validSticker = isRecord(sticker) && typeof sticker.emoji === 'string' && sticker.emoji.length > 0 && sticker.emoji.length <= 16 && finiteIn(sticker.size, 8, 4000);
  return value.shape !== undefined ? isShapeSpec(value.shape) && sticker === undefined : validSticker;
}
const colorAdjustmentFields: (keyof ColorAdjustment)[] = ['exposure', 'contrast', 'saturation', 'temperature', 'tint'];
export const MIN_CLIP_SPEED = 0.25;
export const MAX_CLIP_SPEED = 4;
export const CANVAS_PRESETS = [
  { id: 'portrait', label: 'Portrait 9:16', width: 1080, height: 1920 },
  { id: 'landscape', label: 'Landscape 16:9', width: 1920, height: 1080 },
  { id: 'square', label: 'Square 1:1', width: 1080, height: 1080 },
  { id: 'portrait-4-5', label: 'Portrait 4:5', width: 1080, height: 1350 },
  { id: 'classic-4-3', label: 'Classic 4:3', width: 1440, height: 1080 },
  { id: 'photo-3-2', label: 'Photo 3:2', width: 1620, height: 1080 },
] as const;
export const FRAME_RATE_PRESETS = [24, 25, 30, 50, 60] as const;
export const MAX_CANVAS_DIMENSION = 8192;
export const MAX_CANVAS_PIXELS = 33_177_600;

export function clipSourceTimeAt(clip: TimelineClip, timelineTime: number): number {
  return clip.sourceOffset + Math.max(0, timelineTime - clip.start) * (clip.speed ?? 1);
}

export function clipDurationAtSpeed(clip: TimelineClip, speed: number): number {
  return clip.duration * (clip.speed ?? 1) / speed;
}

function validKeyframes(value: unknown, duration: number): value is ClipKeyframe[] {
  if (!Array.isArray(value)) return false;
  return value.every((frame, index) => {
    if (!isRecord(frame) || !Number.isFinite(frame.time) || Number(frame.time) < 0 || Number(frame.time) > duration ||
      !Number.isFinite(frame.x) || Math.abs(Number(frame.x)) > 100000 ||
      !Number.isFinite(frame.y) || Math.abs(Number(frame.y)) > 100000 ||
      !Number.isFinite(frame.scale) || Number(frame.scale) < 0.1 || Number(frame.scale) > 5 ||
      !Number.isFinite(frame.rotation) || Math.abs(Number(frame.rotation)) > 3600 ||
      !Number.isFinite(frame.opacity) || Number(frame.opacity) < 0 || Number(frame.opacity) > 1) return false;
    return index === 0 || Number(frame.time) > Number((value[index - 1] as Record<string, unknown>).time);
  });
}

export function parseProjectDocument(value: unknown): ProjectDocument {
  if (!isRecord(value)) throw new Error('Project document is missing or invalid.');
  const document = value as Partial<ProjectDocument>;
  const assets = Array.isArray(document.assets) ? document.assets : [];
  if (
    document.version !== 1 ||
    !document.project ||
    typeof document.project.id !== 'string' ||
    typeof document.project.name !== 'string' ||
    !document.canvas ||
    !Number.isInteger(document.canvas.width) || document.canvas.width < 1 || document.canvas.width > MAX_CANVAS_DIMENSION ||
    !Number.isInteger(document.canvas.height) || document.canvas.height < 1 || document.canvas.height > MAX_CANVAS_DIMENSION ||
    document.canvas.width * document.canvas.height > MAX_CANVAS_PIXELS ||
    !Number.isFinite(document.canvas.fps) || document.canvas.fps < 1 || document.canvas.fps > 120 ||
    typeof document.canvas.background !== 'string' ||
    !Array.isArray(document.tracks) ||
    !document.tracks.every((track) => isRecord(track) && typeof track.id === 'string' && typeof track.name === 'string' && ['video', 'audio', 'text'].includes(String(track.kind)) && typeof track.color === 'string' && typeof track.muted === 'boolean' && typeof track.hidden === 'boolean' && typeof track.locked === 'boolean') ||
    !Array.isArray(document.clips) ||
    !document.clips.every((clip) => isRecord(clip) && typeof clip.id === 'string' && typeof clip.assetId === 'string' && typeof clip.trackId === 'string' && Number.isFinite(clip.start) && Number.isFinite(clip.duration) && Number.isFinite(clip.sourceOffset) && (clip.speed === undefined || (Number.isFinite(clip.speed) && Number(clip.speed) >= MIN_CLIP_SPEED && Number(clip.speed) <= MAX_CLIP_SPEED)) && (clip.volume === undefined || (Number.isFinite(clip.volume) && Number(clip.volume) >= 0 && Number(clip.volume) <= 1)) && (clip.x === undefined || (Number.isFinite(clip.x) && Math.abs(Number(clip.x)) <= 100000)) && (clip.y === undefined || (Number.isFinite(clip.y) && Math.abs(Number(clip.y)) <= 100000)) && (clip.scale === undefined || (Number.isFinite(clip.scale) && Number(clip.scale) >= 0.1 && Number(clip.scale) <= 5)) && (clip.rotation === undefined || (Number.isFinite(clip.rotation) && Math.abs(Number(clip.rotation)) <= 3600)) && (clip.opacity === undefined || (Number.isFinite(clip.opacity) && Number(clip.opacity) >= 0 && Number(clip.opacity) <= 1)) && (clip.keyframes === undefined || validKeyframes(clip.keyframes, Number(clip.duration))) && (clip.transitionIn === undefined || (Number.isFinite(clip.transitionIn) && Number(clip.transitionIn) >= 0 && Number(clip.transitionIn) <= Number(clip.duration) / 2)) && (clip.transitionOut === undefined || (Number.isFinite(clip.transitionOut) && Number(clip.transitionOut) >= 0 && Number(clip.transitionOut) <= Number(clip.duration) / 2)) && (clip.transitionInStyle === undefined || (TRANSITION_STYLES as readonly string[]).includes(String(clip.transitionInStyle))) && (clip.transitionOutStyle === undefined || (TRANSITION_STYLES as readonly string[]).includes(String(clip.transitionOutStyle)))) ||
    !Array.isArray(document.assets) ||
    !document.assets.every((asset) => isRecord(asset) && typeof asset.id === 'string' && typeof asset.name === 'string' && ['video', 'image', 'audio'].includes(String(asset.kind)) && typeof asset.mimeType === 'string' && Number.isFinite(asset.size) && (asset.cloudId === undefined || typeof asset.cloudId === 'string')) ||
    (document.effects !== undefined && (!Array.isArray(document.effects) || !document.effects.every((effect) => isRecord(effect) && typeof effect.id === 'string' && typeof effect.assetId === 'string' && assets.some((asset) => isRecord(asset) && asset.id === effect.assetId) && ['vivid', 'monochrome', 'vintage', 'soft-focus', 'warm-glow', 'cool-tone', 'vignette'].includes(String(effect.type)) && typeof effect.strength === 'number' && Number.isFinite(effect.strength) && effect.strength >= 0 && effect.strength <= 100 && typeof effect.enabled === 'boolean'))) ||
    (document.textOverlays !== undefined && (!Array.isArray(document.textOverlays) || !document.textOverlays.every((overlay) => isRecord(overlay) && typeof overlay.id === 'string' && ['title', 'caption'].includes(String(overlay.kind)) && typeof overlay.text === 'string' && overlay.text.trim().length > 0 && Number.isFinite(overlay.start) && Number(overlay.start) >= 0 && Number.isFinite(overlay.duration) && Number(overlay.duration) > 0 && ['top', 'center', 'bottom'].includes(String(overlay.position)) && Number.isFinite(overlay.fontSize) && Number(overlay.fontSize) >= 14 && Number(overlay.fontSize) <= 160 && typeof overlay.color === 'string' && (overlay.fontFamily === undefined || (FONT_FAMILIES as readonly string[]).includes(String(overlay.fontFamily))) && (overlay.fontWeight === undefined || ['normal', 'bold'].includes(String(overlay.fontWeight))) && (overlay.italic === undefined || typeof overlay.italic === 'boolean') && (overlay.align === undefined || ['left', 'center', 'right'].includes(String(overlay.align))) && (overlay.outlineColor === undefined || typeof overlay.outlineColor === 'string') && (overlay.outlineWidth === undefined || (Number.isFinite(overlay.outlineWidth) && Number(overlay.outlineWidth) >= 0 && Number(overlay.outlineWidth) <= 12)) && (overlay.animation === undefined || (TEXT_ANIMATIONS as readonly string[]).includes(String(overlay.animation))) && (overlay.animationOut === undefined || (ELEMENT_ANIMATIONS as readonly string[]).includes(String(overlay.animationOut)))))) ||
    (document.elements !== undefined && (!Array.isArray(document.elements) || !document.elements.every(isTimelineElement))) ||
    (document.colorAdjustments !== undefined && (!isRecord(document.colorAdjustments) || Object.entries(document.colorAdjustments).some(([assetId, adjustment]) => !assets.some((asset) => isRecord(asset) && asset.id === assetId) || !isRecord(adjustment) || colorAdjustmentFields.some((field) => !Number.isFinite(adjustment[field]) || Number(adjustment[field]) < -100 || Number(adjustment[field]) > 100)))) ||
    (document.imageLayers !== undefined && (!Array.isArray(document.imageLayers) || !document.imageLayers.every((layer) => {
      if (!isRecord(layer)) return false;
      const crop = layer as Record<string, unknown>;
      const vector = layer.shape !== undefined || layer.text !== undefined;
      const source = vector
        ? (layer.shape === undefined || isShapeSpec(layer.shape)) && (layer.text === undefined || isTextSpec(layer.text)) && !(layer.shape && layer.text)
        : assets.some((asset) => isRecord(asset) && asset.id === layer.assetId && asset.kind === 'image');
      return typeof layer.id === 'string' && typeof layer.assetId === 'string' && source && (layer.adjust === undefined || isLayerAdjust(layer.adjust)) && (layer.style === undefined || isLayerStyle(layer.style)) && typeof layer.name === 'string' && typeof layer.visible === 'boolean' && typeof layer.locked === 'boolean' && Number.isFinite(layer.opacity) && Number(layer.opacity) >= 0 && Number(layer.opacity) <= 1 && (BLEND_MODES as readonly string[]).includes(String(layer.blendMode)) && (layer.mask === undefined || ['none', 'ellipse'].includes(String(layer.mask))) && (layer.flipX === undefined || typeof layer.flipX === 'boolean') && (layer.flipY === undefined || typeof layer.flipY === 'boolean') && (layer.paint === undefined || typeof layer.paint === 'boolean') && Number.isFinite(layer.x) && Number.isFinite(layer.y) && Number.isFinite(layer.scale) && Number(layer.scale) >= 0.1 && Number(layer.scale) <= 5 && Number.isFinite(layer.rotation) && ['cropLeft', 'cropTop', 'cropRight', 'cropBottom'].every((field) => { const value = crop[field]; return value === undefined || (typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= 0.9); }) && Number(crop.cropLeft ?? 0) + Number(crop.cropRight ?? 0) < 1 && Number(crop.cropTop ?? 0) + Number(crop.cropBottom ?? 0) < 1;
    }))) ||
    !document.settings ||
    !isRecord(document.settings)
  ) {
    throw new Error('This project document is not a supported Frameforge version.');
  }
  return { ...document, imageLayers: (document.imageLayers ?? []).map((layer) => Object.assign({ cropLeft: 0, cropTop: 0, cropRight: 0, cropBottom: 0, mask: 'none' }, layer)), effects: document.effects ?? [], colorAdjustments: document.colorAdjustments ?? {}, textOverlays: document.textOverlays ?? [], elements: document.elements ?? [] } as ProjectDocument;
}

export const makeProject = (): ProjectDocument => ({
  version: 1,
  project: { id: crypto.randomUUID(), name: 'Untitled story' },
  canvas: { width: 1080, height: 1920, fps: 30, background: '#151619' },
  tracks: [
    { id: 'video-1', name: 'Video 1', kind: 'video', color: '#ad7dff', muted: false, hidden: false, locked: false },
    { id: 'text-1', name: 'Text & graphics', kind: 'text', color: '#49bca6', muted: false, hidden: false, locked: false },
    { id: 'audio-1', name: 'Audio 1', kind: 'audio', color: '#eaa65c', muted: false, hidden: false, locked: false },
  ],
  clips: [], assets: [], imageLayers: [], effects: [], colorAdjustments: {}, textOverlays: [], elements: [], settings: {},
});

export const formatTime = (seconds: number) => `${Math.floor(seconds / 60).toString().padStart(2, '0')}:${Math.floor(seconds % 60).toString().padStart(2, '0')}.${Math.floor((seconds % 1) * 10)}`;

export function clipOpacityAt(clip: TimelineClip, time: number): number {
  const fadeIn = clip.transitionIn ?? 0;
  const fadeOut = clip.transitionOut ?? 0;
  const fadeInOpacity = fadeIn > 0 ? Math.min(1, Math.max(0, (time - clip.start) / fadeIn)) : 1;
  const fadeOutOpacity = fadeOut > 0 ? Math.min(1, Math.max(0, (clip.start + clip.duration - time) / fadeOut)) : 1;
  return Math.min(fadeInOpacity, fadeOutOpacity);
}

export function clipVisualOpacityAt(clip: TimelineClip, time: number): number {
  return clipOpacityAt(clip, time) * clipTransformAt(clip, time - clip.start).opacity;
}

export function clipTransformAt(clip: TimelineClip, time: number): VisualTransform {
  const base: VisualTransform = {
    x: clip.x ?? 0,
    y: clip.y ?? 0,
    scale: clip.scale ?? 1,
    rotation: clip.rotation ?? 0,
    opacity: clip.opacity ?? 1,
  };
  const keyframes = clip.keyframes ?? [];
  if (!keyframes.length) return base;
  if (time <= keyframes[0].time) return keyframes[0];
  const last = keyframes[keyframes.length - 1];
  if (time >= last.time) return last;
  const nextIndex = keyframes.findIndex((keyframe) => keyframe.time >= time);
  const from = keyframes[nextIndex - 1];
  const to = keyframes[nextIndex];
  const ratio = (time - from.time) / (to.time - from.time);
  return {
    x: from.x + (to.x - from.x) * ratio,
    y: from.y + (to.y - from.y) * ratio,
    scale: from.scale + (to.scale - from.scale) * ratio,
    rotation: from.rotation + (to.rotation - from.rotation) * ratio,
    opacity: from.opacity + (to.opacity - from.opacity) * ratio,
  };
}

/**
 * CSS transform for the scaled-down preview. Offsets are stored in canvas pixels, so they are
 * expressed as a percentage of the frame to match the full-resolution export exactly.
 */
export function clipTransformStyle(clip: TimelineClip, time: number, canvasWidth = 1080, canvasHeight = 1920): string {
  const transform = clipTransformAt(clip, time);
  return `translate(${transform.x / canvasWidth * 100}%, ${transform.y / canvasHeight * 100}%) rotate(${transform.rotation}deg) scale(${transform.scale})`;
}
