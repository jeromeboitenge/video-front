import { useEffect, useRef, type CSSProperties, type PointerEvent as ReactPointerEvent } from 'react';
import type { ImageLayer } from './model';
import { layerImageToFrame, maskToImageSpace } from './raster';
import { canvasToBlob, containRect, frameToLayerPoint, layerToImagePoint, stampBrush, strokeStamps, type BrushSettings, type Point } from './paint';

/**
 * Live raster editing for one image layer. The layer is drawn on a <canvas> in place of its <img>
 * (same CSS, so blend/mask/transform still apply) and a transparent surface over the frame captures
 * the pointer. Each finished stroke is encoded to PNG and handed to `onCommit`.
 */
export function PaintLayerCanvas({ layer, url, frameWidth, frameHeight, tool, brush, layerStyle, selection = null, onCommit, onError }: {
  /** Frame-space selection mask; strokes only affect selected pixels, as in Photoshop. */
  selection?: HTMLCanvasElement | null;
  layer: ImageLayer;
  url: string;
  frameWidth: number;
  frameHeight: number;
  tool: 'brush' | 'eraser';
  brush: BrushSettings;
  layerStyle: CSSProperties;
  onCommit: (blob: Blob) => void;
  onError: (message: string) => void;
}) {
  const displayRef = useRef<HTMLCanvasElement>(null);
  const baseRef = useRef<HTMLCanvasElement | null>(null);
  const strokeRef = useRef<HTMLCanvasElement | null>(null);
  const lastPoint = useRef<Point | null>(null);
  const strokeMask = useRef<HTMLCanvasElement | null>(null);
  const maskedStroke = useRef<HTMLCanvasElement | null>(null);
  const settings = useRef({ tool, brush });
  settings.current = { tool, brush };

  useEffect(() => {
    let active = true;
    const image = new Image();
    image.onload = () => {
      if (!active || !displayRef.current) return;
      const width = image.naturalWidth || frameWidth;
      const height = image.naturalHeight || frameHeight;
      const base = document.createElement('canvas');
      base.width = width; base.height = height;
      base.getContext('2d')?.drawImage(image, 0, 0);
      const stroke = document.createElement('canvas');
      stroke.width = width; stroke.height = height;
      baseRef.current = base;
      strokeRef.current = stroke;
      displayRef.current.width = width;
      displayRef.current.height = height;
      redraw();
    };
    image.onerror = () => { if (active) onError(`Could not load “${layer.name}” for painting.`); };
    image.src = url;
    return () => { active = false; };
    // Reload only when the pixels behind the layer change.
  }, [url]);

  function redraw() {
    const display = displayRef.current?.getContext('2d');
    const base = baseRef.current;
    const stroke = strokeRef.current;
    if (!display || !base || !stroke) return;
    display.save();
    display.globalCompositeOperation = 'copy';
    display.drawImage(base, 0, 0);
    display.globalCompositeOperation = settings.current.tool === 'eraser' ? 'destination-out' : 'source-over';
    display.globalAlpha = settings.current.brush.opacity;
    let paint: HTMLCanvasElement = stroke;
    if (strokeMask.current) {
      maskedStroke.current ??= document.createElement('canvas');
      const masked = maskedStroke.current;
      if (masked.width !== stroke.width || masked.height !== stroke.height) { masked.width = stroke.width; masked.height = stroke.height; }
      const context = masked.getContext('2d');
      if (context) {
        context.globalCompositeOperation = 'copy';
        context.drawImage(stroke, 0, 0);
        context.globalCompositeOperation = 'destination-in';
        context.drawImage(strokeMask.current, 0, 0);
        paint = masked;
      }
    }
    display.drawImage(paint, 0, 0);
    display.restore();
  }

  function imagePoint(event: ReactPointerEvent<HTMLDivElement>): { point: Point; radius: number } | null {
    const base = baseRef.current;
    if (!base) return null;
    const bounds = event.currentTarget.getBoundingClientRect();
    if (!bounds.width || !bounds.height) return null;
    const framePoint = { x: (event.clientX - bounds.left) / bounds.width * frameWidth, y: (event.clientY - bounds.top) / bounds.height * frameHeight };
    const local = frameToLayerPoint(layer, frameWidth, frameHeight, framePoint);
    const point = layerToImagePoint(local, base.width, base.height, frameWidth, frameHeight);
    const { ratio } = containRect(base.width, base.height, frameWidth, frameHeight);
    return { point, radius: settings.current.brush.size / 2 / (ratio * layer.scale) };
  }

  function stamp(points: Point[], radius: number) {
    const context = strokeRef.current?.getContext('2d');
    if (!context) return;
    for (const point of points) stampBrush(context, point, radius, settings.current.brush.color, settings.current.brush.hardness);
    redraw();
  }

  function start(event: ReactPointerEvent<HTMLDivElement>) {
    if (event.button > 0) return;
    const hit = imagePoint(event);
    if (!hit) return;
    event.preventDefault();
    event.currentTarget.setPointerCapture?.(event.pointerId);
    strokeRef.current?.getContext('2d')?.clearRect(0, 0, strokeRef.current.width, strokeRef.current.height);
    const base = baseRef.current!;
    try {
      strokeMask.current = selection ? maskToImageSpace(selection, layerImageToFrame(layer, base.width, base.height, frameWidth, frameHeight), base.width, base.height) : null;
    } catch { strokeMask.current = null; }
    lastPoint.current = hit.point;
    stamp([hit.point], hit.radius);
  }

  function move(event: ReactPointerEvent<HTMLDivElement>) {
    if (!lastPoint.current) return;
    const hit = imagePoint(event);
    if (!hit) return;
    stamp(strokeStamps(lastPoint.current, hit.point, hit.radius * 2), hit.radius);
    lastPoint.current = hit.point;
  }

  async function finish() {
    if (!lastPoint.current) return;
    lastPoint.current = null;
    const display = displayRef.current;
    const base = baseRef.current;
    const stroke = strokeRef.current;
    if (!display || !base || !stroke) return;
    // Bake the stroke so the next one starts from the painted pixels even before the new URL arrives.
    const context = base.getContext('2d');
    context?.save();
    if (context) { context.globalCompositeOperation = 'copy'; context.drawImage(display, 0, 0); }
    context?.restore();
    stroke.getContext('2d')?.clearRect(0, 0, stroke.width, stroke.height);
    try { onCommit(await canvasToBlob(base)); }
    catch (error) { onError((error as Error).message); }
  }

  return <>
    <canvas ref={displayRef} className="paint-layer-canvas" aria-label={`${layer.name} (painting)`} style={layerStyle}/>
    <div className={`paint-surface ${tool}`} role="application" aria-label={`${tool === 'brush' ? 'Paint on' : 'Erase from'} ${layer.name}`}
      onPointerDown={start} onPointerMove={move} onPointerUp={() => void finish()} onPointerCancel={() => void finish()}/>
  </>;
}
