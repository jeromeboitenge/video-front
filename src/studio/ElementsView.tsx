import { useRef, useState, type CSSProperties, type PointerEvent as ReactPointerEvent } from 'react';
import { Copy, Trash2 } from 'lucide-react';
import { EMOJI_FONT, elementExtent, scaleElement, shapeLabels, shapePath, STICKERS, textLineHeight } from './elements';
import { entranceAt } from './motion';
import { ELEMENT_ANIMATIONS, SHAPE_KINDS, type ElementAnimation, type ImageLayer, type ShapeKind, type ShapeSpec, type TextSpec, type TimelineElement } from './model';

export const animationLabels: Record<ElementAnimation, string> = { none: 'None', fade: 'Fade', pop: 'Pop', 'slide-up': 'Slide up' };

function ShapePathSvg({ shape }: { shape: ShapeSpec }) {
  return <path d={shapePath(shape.kind, shape.width, shape.height)} fill={shape.fill} stroke={shape.strokeWidth > 0 ? shape.stroke : 'none'} strokeWidth={shape.strokeWidth} strokeLinejoin="round"/>;
}

function TextSvg({ text }: { text: TextSpec }) {
  const lines = text.content.split('\n');
  const lineHeight = textLineHeight(text);
  return <text fontFamily={`"${text.fontFamily}", sans-serif`} fontSize={text.fontSize} fontWeight={text.fontWeight} fontStyle={text.italic ? 'italic' : 'normal'} fill={text.color}
    textAnchor={text.align === 'left' ? 'start' : text.align === 'right' ? 'end' : 'middle'} dominantBaseline="central"
    stroke={text.strokeWidth > 0 ? text.strokeColor : 'none'} strokeWidth={text.strokeWidth * 2} strokeLinejoin="round" paintOrder="stroke" style={{ whiteSpace: 'pre' }}>
    {lines.map((line, index) => <tspan key={index} x={0} y={(index - (lines.length - 1) / 2) * lineHeight}>{line || ' '}</tspan>)}
  </text>;
}

/** Shape or text image layer, drawn in a frame-sized SVG so the layer's CSS transform matches bitmap layers. */
export function VectorLayerSvg({ layer, width, height, style, onPointerDown, onPointerMove, onPointerUp }: {
  layer: ImageLayer; width: number; height: number; style: CSSProperties;
  onPointerDown: (event: ReactPointerEvent<SVGSVGElement>) => void;
  onPointerMove: (event: ReactPointerEvent<SVGSVGElement>) => void;
  onPointerUp: () => void;
}) {
  const hitPointer = layer.locked ? 'none' : 'all';
  return <svg className="vector-layer" role="img" aria-label={layer.name} viewBox={`0 0 ${width} ${height}`} style={{ ...style, pointerEvents: 'none' }}
    onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={onPointerUp} onPointerCancel={onPointerUp}>
    <g transform={`translate(${width / 2} ${height / 2})`} style={{ pointerEvents: hitPointer, cursor: layer.locked ? 'default' : 'grab' }}>
      {layer.shape && <ShapePathSvg shape={layer.shape}/>}
      {layer.text && <TextSvg text={layer.text}/>}
    </g>
  </svg>;
}

type Drag = { id: string; mode: 'move' | 'resize'; startX: number; startY: number; scaleX: number; scaleY: number; element: TimelineElement; startDistance: number; centerX: number; centerY: number };

/** Interactive overlay for timeline elements in the video preview: click to select, drag to move, corner handle to resize. */
export function ElementsLayer({ elements, time, width, height, selectedId, playing = false, onSelect, onLiveStart, onLiveChange, onLiveEnd }: {
  elements: TimelineElement[]; time: number; width: number; height: number; selectedId: string | null;
  /** While paused, the selected element is shown at rest (without its in/out animation) so it can be edited. */
  playing?: boolean;
  onSelect: (id: string) => void;
  onLiveStart: () => void;
  onLiveChange: (id: string, patch: Partial<TimelineElement>) => void;
  onLiveEnd: () => void;
}) {
  const drag = useRef<Drag | null>(null);
  const svgRef = useRef<SVGSVGElement>(null);
  const visible = elements.filter((element) => time >= element.start && time < element.start + element.duration);

  function begin(event: ReactPointerEvent<SVGElement>, element: TimelineElement, mode: Drag['mode']) {
    if (event.button > 0) return;
    const bounds = svgRef.current?.getBoundingClientRect();
    if (!bounds?.width || !bounds.height) return;
    event.preventDefault();
    event.stopPropagation();
    event.currentTarget.setPointerCapture?.(event.pointerId);
    onSelect(element.id);
    const centerX = bounds.left + element.x * bounds.width;
    const centerY = bounds.top + element.y * bounds.height;
    drag.current = {
      id: element.id, mode, startX: event.clientX, startY: event.clientY, scaleX: width / bounds.width, scaleY: height / bounds.height, element,
      centerX, centerY, startDistance: Math.max(1, Math.hypot(event.clientX - centerX, event.clientY - centerY)),
    };
    onLiveStart();
  }
  function move(event: ReactPointerEvent<SVGElement>) {
    const current = drag.current;
    if (!current) return;
    event.preventDefault();
    if (current.mode === 'move') {
      onLiveChange(current.id, {
        x: current.element.x + (event.clientX - current.startX) * current.scaleX / width,
        y: current.element.y + (event.clientY - current.startY) * current.scaleY / height,
      });
    } else {
      const factor = Math.hypot(event.clientX - current.centerX, event.clientY - current.centerY) / current.startDistance;
      onLiveChange(current.id, scaleElement(current.element, factor));
    }
  }
  function end() {
    if (!drag.current) return;
    drag.current = null;
    onLiveEnd();
  }

  return <svg ref={svgRef} className="elements-layer" viewBox={`0 0 ${width} ${height}`} aria-label="Timeline elements">
    {visible.map((element) => {
      const motion = !playing && element.id === selectedId ? { opacity: 1, offsetY: 0, scale: 1 } : entranceAt(element, time);
      const extent = elementExtent(element);
      const selected = element.id === selectedId;
      const handle = Math.max(width, height) * 0.012;
      return <g key={element.id} data-element-id={element.id} opacity={element.opacity * motion.opacity}
        transform={`translate(${element.x * width} ${(element.y + motion.offsetY) * height}) rotate(${element.rotation}) scale(${motion.scale})`}
        style={{ pointerEvents: 'all', cursor: 'move' }} role="button" aria-label={element.sticker ? `Sticker ${element.sticker.emoji}` : `${shapeLabels[element.shape!.kind]} element`}
        onPointerDown={(event) => begin(event, element, 'move')} onPointerMove={move} onPointerUp={end} onPointerCancel={end} onClick={(event) => event.stopPropagation()}>
        <rect x={-extent.w} y={-extent.h} width={extent.w * 2} height={extent.h * 2} fill="transparent"/>
        {element.shape && <ShapePathSvg shape={element.shape}/>}
        {element.sticker && <text fontSize={element.sticker.size} fontFamily={EMOJI_FONT} textAnchor="middle" dominantBaseline="central">{element.sticker.emoji}</text>}
        {selected && <>
          <rect className="element-outline" x={-extent.w} y={-extent.h} width={extent.w * 2} height={extent.h * 2} fill="none" strokeWidth={handle * 0.25}/>
          <rect className="element-handle" role="button" aria-label="Resize element" x={extent.w - handle} y={extent.h - handle} width={handle * 2} height={handle * 2}
            onPointerDown={(event) => begin(event, element, 'resize')} onPointerMove={move} onPointerUp={end} onPointerCancel={end}/>
        </>}
      </g>;
    })}
  </svg>;
}

/** Grid of the shape catalogue; each tile previews the real geometry. */
export function ShapePicker({ onPick, label }: { onPick: (kind: ShapeKind) => void; label: (kind: ShapeKind) => string }) {
  return <div className="shape-grid">{SHAPE_KINDS.map((kind) => <button key={kind} className="shape-tile" title={shapeLabels[kind]} aria-label={label(kind)} onClick={() => onPick(kind)}>
    <svg viewBox="-60 -60 120 120" aria-hidden="true"><path d={shapePath(kind, kind === 'arrow' ? 100 : 90, kind === 'arrow' ? 50 : kind === 'bubble' ? 70 : 90)}/></svg>
  </button>)}</div>;
}

export function ShapeStyleFields({ shape, onChange, disabled }: { shape: ShapeSpec; onChange: (shape: ShapeSpec) => void; disabled?: boolean }) {
  return <div className="element-fields">
    <label>Shape<select aria-label="Shape kind" value={shape.kind} disabled={disabled} onChange={(event) => onChange({ ...shape, kind: event.target.value as ShapeKind })}>{SHAPE_KINDS.map((kind) => <option key={kind} value={kind}>{shapeLabels[kind]}</option>)}</select></label>
    <label>Width (px)<input aria-label="Shape width" type="number" min="1" max="20000" value={shape.width} disabled={disabled} onChange={(event) => { const value = event.currentTarget.valueAsNumber; if (value >= 1 && value <= 20000) onChange({ ...shape, width: Math.round(value) }); }}/></label>
    <label>Height (px)<input aria-label="Shape height" type="number" min="1" max="20000" value={shape.height} disabled={disabled} onChange={(event) => { const value = event.currentTarget.valueAsNumber; if (value >= 1 && value <= 20000) onChange({ ...shape, height: Math.round(value) }); }}/></label>
    <label>Fill<input aria-label="Shape fill" type="color" value={shape.fill} disabled={disabled} onChange={(event) => onChange({ ...shape, fill: event.target.value })}/></label>
    <label>Stroke<input aria-label="Shape stroke color" type="color" value={shape.stroke} disabled={disabled} onChange={(event) => onChange({ ...shape, stroke: event.target.value })}/></label>
    <label>Stroke width<input aria-label="Shape stroke width" type="number" min="0" max="200" value={shape.strokeWidth} disabled={disabled} onChange={(event) => { const value = event.currentTarget.valueAsNumber; if (value >= 0 && value <= 200) onChange({ ...shape, strokeWidth: value }); }}/></label>
  </div>;
}

/** The Elements workspace: shape and sticker library for the video timeline plus properties of the selected element. */
export function ElementsPanel({ elements, selected, playhead, onAddShape, onAddSticker, onSelect, onUpdate, onDuplicate, onRemove }: {
  elements: TimelineElement[]; selected?: TimelineElement; playhead: number;
  onAddShape: (kind: ShapeKind) => void; onAddSticker: (emoji: string) => void; onSelect: (id: string) => void;
  onUpdate: (element: TimelineElement) => void; onDuplicate: (id: string) => void; onRemove: (id: string) => void;
}) {
  const [tab, setTab] = useState<'shapes' | 'stickers'>('shapes');
  const number = (value: number, min: number, max: number, apply: (value: number) => void) => { if (Number.isFinite(value) && value >= min && value <= max) apply(value); };
  return <div className="creative-panel elements-panel">
    <div className="creative-intro"><span className="eyebrow">ELEMENTS</span><p>Add shapes and stickers to the video at the playhead ({playhead.toFixed(1)} s). Drag them on the preview to move, use the corner handle to resize, and drag their blocks on the Text & graphics track to retime. For image compositions, use Shape and Text in Image Studio.</p></div>
    <div className="media-tabs"><button className={`tab ${tab === 'shapes' ? 'active' : ''}`} onClick={() => setTab('shapes')}>Shapes</button><button className={`tab ${tab === 'stickers' ? 'active' : ''}`} onClick={() => setTab('stickers')}>Stickers</button></div>
    {tab === 'shapes'
      ? <ShapePicker onPick={onAddShape} label={(kind) => `Add ${shapeLabels[kind]}`}/>
      : <div className="sticker-grid">{STICKERS.map((emoji) => <button key={emoji} className="sticker-tile" aria-label={`Add sticker ${emoji}`} onClick={() => onAddSticker(emoji)}>{emoji}</button>)}</div>}
    {selected && <section className="element-properties" aria-label="Selected element">
      <header><span>SELECTED ELEMENT</span><span><button className="effect-remove" aria-label="Duplicate element" title="Duplicate · Ctrl D" onClick={() => onDuplicate(selected.id)}><Copy size={13}/></button><button className="effect-remove" aria-label="Delete element" title="Delete" onClick={() => onRemove(selected.id)}><Trash2 size={13}/></button></span></header>
      {selected.shape && <ShapeStyleFields shape={selected.shape} onChange={(shape) => onUpdate({ ...selected, shape })}/>}
      {selected.sticker && <div className="element-fields"><label>Size (px)<input aria-label="Sticker size" type="number" min="8" max="4000" value={selected.sticker.size} onChange={(event) => number(event.currentTarget.valueAsNumber, 8, 4000, (size) => onUpdate({ ...selected, sticker: { ...selected.sticker!, size: Math.round(size) } }))}/></label></div>}
      <div className="element-fields">
        <label>Start (s)<input aria-label="Element start" type="number" min="0" step="0.1" value={Number(selected.start.toFixed(2))} onChange={(event) => number(event.currentTarget.valueAsNumber, 0, 1e6, (start) => onUpdate({ ...selected, start }))}/></label>
        <label>Duration (s)<input aria-label="Element duration" type="number" min="0.1" step="0.1" value={Number(selected.duration.toFixed(2))} onChange={(event) => number(event.currentTarget.valueAsNumber, 0.1, 1e6, (duration) => onUpdate({ ...selected, duration }))}/></label>
        <label>X (%)<input aria-label="Element X" type="number" step="1" value={Math.round(selected.x * 100)} onChange={(event) => number(event.currentTarget.valueAsNumber, -1000, 1000, (x) => onUpdate({ ...selected, x: x / 100 }))}/></label>
        <label>Y (%)<input aria-label="Element Y" type="number" step="1" value={Math.round(selected.y * 100)} onChange={(event) => number(event.currentTarget.valueAsNumber, -1000, 1000, (y) => onUpdate({ ...selected, y: y / 100 }))}/></label>
        <label>Rotation<input aria-label="Element rotation" type="number" step="1" value={selected.rotation} onChange={(event) => number(event.currentTarget.valueAsNumber, -3600, 3600, (rotation) => onUpdate({ ...selected, rotation }))}/></label>
        <label>Opacity (%)<input aria-label="Element opacity" type="number" min="0" max="100" value={Math.round(selected.opacity * 100)} onChange={(event) => number(event.currentTarget.valueAsNumber, 0, 100, (opacity) => onUpdate({ ...selected, opacity: opacity / 100 }))}/></label>
        <label>Animation in<select aria-label="Element animation in" value={selected.animation ?? 'none'} onChange={(event) => onUpdate({ ...selected, animation: event.target.value as ElementAnimation })}>{ELEMENT_ANIMATIONS.map((item) => <option key={item} value={item}>{animationLabels[item]}</option>)}</select></label>
        <label>Animation out<select aria-label="Element animation out" value={selected.animationOut ?? 'none'} onChange={(event) => onUpdate({ ...selected, animationOut: event.target.value as ElementAnimation })}>{ELEMENT_ANIMATIONS.map((item) => <option key={item} value={item}>{animationLabels[item]}</option>)}</select></label>
      </div>
    </section>}
    <div className="creative-list-heading">IN THIS VIDEO · {elements.length}</div>
    {elements.length ? <div className="element-list">{elements.map((element) => <button key={element.id} className={`element-row ${element.id === selected?.id ? 'selected' : ''}`} onClick={() => onSelect(element.id)}>
      <span className="element-row-icon">{element.sticker ? element.sticker.emoji : <svg viewBox="-60 -60 120 120" aria-hidden="true"><path d={shapePath(element.shape!.kind, 90, element.shape!.kind === 'arrow' ? 45 : 90)} fill={element.shape!.fill}/></svg>}</span>
      <span>{element.sticker ? 'Sticker' : shapeLabels[element.shape!.kind]}</span><small>{element.start.toFixed(1)}s · {element.duration.toFixed(1)}s</small>
    </button>)}</div> : <div className="creative-empty">No elements yet. Pick a shape or sticker above.</div>}
  </div>;
}

/** Image Studio properties for a text layer. */
export function TextSpecFields({ text, fonts, onChange, disabled }: { text: TextSpec; fonts: readonly string[]; onChange: (text: TextSpec) => void; disabled?: boolean }) {
  return <div className="element-fields">
    <label className="element-field-wide">Text<textarea aria-label="Layer text" value={text.content} disabled={disabled} maxLength={2000} onChange={(event) => onChange({ ...text, content: event.target.value })}/></label>
    <label>Font<select aria-label="Layer font" value={text.fontFamily} disabled={disabled} onChange={(event) => onChange({ ...text, fontFamily: event.target.value as TextSpec['fontFamily'] })}>{fonts.map((font) => <option key={font} value={font}>{font}</option>)}</select></label>
    <label>Size (px)<input aria-label="Layer font size" type="number" min="4" max="1000" value={text.fontSize} disabled={disabled} onChange={(event) => { const value = event.currentTarget.valueAsNumber; if (value >= 4 && value <= 1000) onChange({ ...text, fontSize: value }); }}/></label>
    <label>Weight<select aria-label="Layer font weight" value={text.fontWeight} disabled={disabled} onChange={(event) => onChange({ ...text, fontWeight: event.target.value as TextSpec['fontWeight'] })}><option value="normal">Regular</option><option value="bold">Bold</option></select></label>
    <label>Align<select aria-label="Layer text alignment" value={text.align} disabled={disabled} onChange={(event) => onChange({ ...text, align: event.target.value as TextSpec['align'] })}><option value="left">Left</option><option value="center">Center</option><option value="right">Right</option></select></label>
    <label>Color<input aria-label="Layer text color" type="color" value={text.color} disabled={disabled} onChange={(event) => onChange({ ...text, color: event.target.value })}/></label>
    <label>Outline<input aria-label="Layer text outline color" type="color" value={text.strokeColor} disabled={disabled} onChange={(event) => onChange({ ...text, strokeColor: event.target.value })}/></label>
    <label>Outline width<input aria-label="Layer text outline width" type="number" min="0" max="100" value={text.strokeWidth} disabled={disabled} onChange={(event) => { const value = event.currentTarget.valueAsNumber; if (value >= 0 && value <= 100) onChange({ ...text, strokeWidth: value }); }}/></label>
    <label className="creative-check"><input aria-label="Layer italic" type="checkbox" checked={text.italic} disabled={disabled} onChange={(event) => onChange({ ...text, italic: event.target.checked })}/> Italic</label>
  </div>;
}
