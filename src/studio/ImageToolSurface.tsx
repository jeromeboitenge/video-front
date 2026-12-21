import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import type { Point } from './paint';
import { maskEdges, type SelectionMode, type SelectionShape } from './raster';

export type SurfaceTool = 'marquee' | 'ellipse' | 'lasso' | 'wand' | 'bucket' | 'gradient' | 'eyedropper' | 'hand';

/** Photoshop modifiers: Shift adds, Alt subtracts, Shift+Alt intersects. */
export const selectionModeFor = (event: { shiftKey: boolean; altKey: boolean }): SelectionMode =>
  event.shiftKey && event.altKey ? 'intersect' : event.shiftKey ? 'add' : event.altKey ? 'subtract' : 'replace';

/**
 * Transparent pointer surface over the Image Studio frame. It reports results in frame (canvas) pixels;
 * the editor decides what they mean for the selected layer.
 */
export function ImageToolSurface({ tool, frameWidth, frameHeight, onSelect, onPoint, onGradient, onPan }: {
  tool: SurfaceTool; frameWidth: number; frameHeight: number;
  onSelect: (shape: SelectionShape, mode: SelectionMode) => void;
  onPoint: (tool: 'wand' | 'bucket' | 'eyedropper', point: Point, mode: SelectionMode) => void;
  onGradient: (from: Point, to: Point) => void;
  onPan: (dx: number, dy: number) => void;
}) {
  const [draft, setDraft] = useState<{ start: Point; current: Point; points: Point[]; mode: SelectionMode } | null>(null);
  const last = useRef<{ x: number; y: number } | null>(null);

  function framePoint(event: ReactPointerEvent<HTMLDivElement>): Point {
    const bounds = event.currentTarget.getBoundingClientRect();
    return { x: (event.clientX - bounds.left) / (bounds.width || 1) * frameWidth, y: (event.clientY - bounds.top) / (bounds.height || 1) * frameHeight };
  }
  function down(event: ReactPointerEvent<HTMLDivElement>) {
    if (event.button > 0) return;
    event.preventDefault();
    event.currentTarget.setPointerCapture?.(event.pointerId);
    const point = framePoint(event);
    if (tool === 'wand' || tool === 'bucket' || tool === 'eyedropper') { onPoint(tool, point, selectionModeFor(event)); return; }
    if (tool === 'hand') { last.current = { x: event.clientX, y: event.clientY }; return; }
    setDraft({ start: point, current: point, points: [point], mode: selectionModeFor(event) });
  }
  function move(event: ReactPointerEvent<HTMLDivElement>) {
    if (tool === 'hand') {
      if (!last.current) return;
      onPan(event.clientX - last.current.x, event.clientY - last.current.y);
      last.current = { x: event.clientX, y: event.clientY };
      return;
    }
    if (!draft) return;
    let point = framePoint(event);
    if (event.shiftKey && draft.mode !== 'add' && draft.mode !== 'intersect' && (tool === 'marquee' || tool === 'ellipse')) {
      const size = Math.max(Math.abs(point.x - draft.start.x), Math.abs(point.y - draft.start.y));
      point = { x: draft.start.x + Math.sign(point.x - draft.start.x) * size, y: draft.start.y + Math.sign(point.y - draft.start.y) * size };
    }
    setDraft({ ...draft, current: point, points: tool === 'lasso' ? [...draft.points, point] : draft.points });
  }
  function up() {
    last.current = null;
    if (!draft) return;
    const { start, current, points, mode } = draft;
    setDraft(null);
    if (tool === 'gradient') { if (Math.hypot(current.x - start.x, current.y - start.y) > 1) onGradient(start, current); return; }
    if (tool === 'lasso') { onSelect({ type: 'polygon', points: points.length > 2 ? points : [] }, mode); return; }
    onSelect({ type: tool === 'ellipse' ? 'ellipse' : 'rect', x: Math.min(start.x, current.x), y: Math.min(start.y, current.y), width: Math.abs(current.x - start.x), height: Math.abs(current.y - start.y) }, mode);
  }

  const stroke = Math.max(frameWidth, frameHeight) / 400;
  return <div className={`image-tool-surface tool-${tool}`} role="application" aria-label={`${tool} tool surface`} onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={() => { setDraft(null); last.current = null; }}>
    {draft && <svg viewBox={`0 0 ${frameWidth} ${frameHeight}`} aria-hidden="true">
      {(tool === 'marquee' || tool === 'ellipse') && (() => {
        const x = Math.min(draft.start.x, draft.current.x), y = Math.min(draft.start.y, draft.current.y);
        const width = Math.abs(draft.current.x - draft.start.x), height = Math.abs(draft.current.y - draft.start.y);
        return tool === 'ellipse'
          ? <ellipse cx={x + width / 2} cy={y + height / 2} rx={width / 2} ry={height / 2} strokeWidth={stroke}/>
          : <rect x={x} y={y} width={width} height={height} strokeWidth={stroke}/>;
      })()}
      {tool === 'lasso' && <polyline points={draft.points.map((point) => `${point.x},${point.y}`).join(' ')} strokeWidth={stroke}/>}
      {tool === 'gradient' && <line x1={draft.start.x} y1={draft.start.y} x2={draft.current.x} y2={draft.current.y} strokeWidth={stroke}/>}
    </svg>}
  </div>;
}

/** Animated "marching ants" around the selection, drawn at screen resolution so thin edges stay visible. */
export function SelectionOutline({ mask }: { mask: HTMLCanvasElement }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current;
    const context = canvas?.getContext('2d');
    if (!canvas || !context) return;
    const ratio = window.devicePixelRatio || 1;
    const width = Math.max(1, Math.round((canvas.clientWidth || 320) * ratio));
    const height = Math.max(1, Math.round((canvas.clientHeight || 320 * mask.height / mask.width) * ratio));
    canvas.width = width;
    canvas.height = height;
    const scaled = document.createElement('canvas');
    scaled.width = width;
    scaled.height = height;
    const scaledContext = scaled.getContext('2d');
    if (!scaledContext) return;
    scaledContext.drawImage(mask, 0, 0, width, height);
    let alpha: Uint8ClampedArray;
    try { alpha = scaledContext.getImageData(0, 0, width, height).data; } catch { return; }
    const edges = maskEdges((index) => alpha[index * 4 + 3], width, height);
    const indices: number[] = [];
    edges.forEach((edge, index) => { if (edge) indices.push(index); });
    let phase = 0;
    const draw = () => {
      const image = context.createImageData(width, height);
      for (const index of indices) {
        const x = index % width;
        const y = (index - x) / width;
        image.data.set(Math.floor((x + y + phase) / 4) % 2 ? [0, 0, 0, 255] : [255, 255, 255, 255], index * 4);
      }
      context.putImageData(image, 0, 0);
      phase += 1;
    };
    draw();
    const timer = window.setInterval(draw, 120);
    return () => window.clearInterval(timer);
  }, [mask]);
  return <canvas ref={ref} className="selection-outline" aria-label="Active selection"/>;
}
