import { defaultAdjust, defaultStyle } from './layerStyle';
import type { LayerAdjust, LayerStyle } from './model';

function Slider({ label, value, min, max, step = 1, unit = '', disabled, onChange }: { label: string; value: number; min: number; max: number; step?: number; unit?: string; disabled?: boolean; onChange: (value: number) => void }) {
  return <label className="fx-slider">
    <span>{label}<output>{value > 0 && min < 0 ? '+' : ''}{Math.round(value * 100) / 100}{unit}</output></span>
    <input aria-label={label} type="range" min={min} max={max} step={step} value={value} disabled={disabled} onChange={(event) => onChange(Number(event.target.value))}/>
  </label>;
}

/** Image › Adjustments for one layer. */
export function LayerAdjustFields({ adjust, disabled, onChange }: { adjust?: LayerAdjust; disabled?: boolean; onChange: (adjust: LayerAdjust | undefined) => void }) {
  const value = adjust ?? defaultAdjust;
  const set = (patch: Partial<LayerAdjust>) => onChange({ ...value, ...patch });
  return <section className="layer-fx-section" aria-label="Layer adjustments">
    <header><span>ADJUSTMENTS</span>{adjust && <button type="button" className="effect-remove" disabled={disabled} onClick={() => onChange(undefined)}>Reset</button>}</header>
    <Slider label="Brightness" value={value.brightness} min={-100} max={100} disabled={disabled} onChange={(brightness) => set({ brightness })}/>
    <Slider label="Contrast" value={value.contrast} min={-100} max={100} disabled={disabled} onChange={(contrast) => set({ contrast })}/>
    <Slider label="Saturation" value={value.saturation} min={-100} max={100} disabled={disabled} onChange={(saturation) => set({ saturation })}/>
    <Slider label="Hue" value={value.hue} min={-180} max={180} unit="°" disabled={disabled} onChange={(hue) => set({ hue })}/>
    <Slider label="Gaussian blur" value={value.blur} min={0} max={100} step={0.5} unit="px" disabled={disabled} onChange={(blur) => set({ blur })}/>
  </section>;
}

/** Layer › Layer Style: drop shadow, stroke and outer glow. */
export function LayerStyleFields({ style, disabled, onChange }: { style?: LayerStyle; disabled?: boolean; onChange: (style: LayerStyle) => void }) {
  const shadow = style?.dropShadow ?? defaultStyle.dropShadow;
  const stroke = style?.stroke ?? defaultStyle.stroke;
  const glow = style?.outerGlow ?? defaultStyle.outerGlow;
  const update = (patch: LayerStyle) => onChange({ ...style, ...patch });
  return <section className="layer-fx-section" aria-label="Layer style">
    <header><span>LAYER STYLE</span></header>
    <div className="fx-block">
      <label className="fx-toggle"><input type="checkbox" aria-label="Drop shadow" checked={shadow.enabled} disabled={disabled} onChange={(event) => update({ dropShadow: { ...shadow, enabled: event.target.checked } })}/>Drop shadow<input aria-label="Drop shadow color" type="color" value={shadow.color} disabled={disabled} onChange={(event) => update({ dropShadow: { ...shadow, color: event.target.value, enabled: true } })}/></label>
      {shadow.enabled && <>
        <Slider label="Shadow opacity" value={Math.round(shadow.opacity * 100)} min={0} max={100} unit="%" disabled={disabled} onChange={(opacity) => update({ dropShadow: { ...shadow, opacity: opacity / 100 } })}/>
        <Slider label="Shadow angle" value={shadow.angle} min={-180} max={180} unit="°" disabled={disabled} onChange={(angle) => update({ dropShadow: { ...shadow, angle } })}/>
        <Slider label="Shadow distance" value={shadow.distance} min={0} max={200} unit="px" disabled={disabled} onChange={(distance) => update({ dropShadow: { ...shadow, distance } })}/>
        <Slider label="Shadow size" value={shadow.blur} min={0} max={200} unit="px" disabled={disabled} onChange={(blur) => update({ dropShadow: { ...shadow, blur } })}/>
      </>}
    </div>
    <div className="fx-block">
      <label className="fx-toggle"><input type="checkbox" aria-label="Stroke" checked={stroke.enabled} disabled={disabled} onChange={(event) => update({ stroke: { ...stroke, enabled: event.target.checked } })}/>Stroke<input aria-label="Stroke color" type="color" value={stroke.color} disabled={disabled} onChange={(event) => update({ stroke: { ...stroke, color: event.target.value, enabled: true } })}/></label>
      {stroke.enabled && <Slider label="Stroke size" value={stroke.size} min={1} max={60} unit="px" disabled={disabled} onChange={(size) => update({ stroke: { ...stroke, size } })}/>}
    </div>
    <div className="fx-block">
      <label className="fx-toggle"><input type="checkbox" aria-label="Outer glow" checked={glow.enabled} disabled={disabled} onChange={(event) => update({ outerGlow: { ...glow, enabled: event.target.checked } })}/>Outer glow<input aria-label="Outer glow color" type="color" value={glow.color} disabled={disabled} onChange={(event) => update({ outerGlow: { ...glow, color: event.target.value, enabled: true } })}/></label>
      {glow.enabled && <>
        <Slider label="Glow opacity" value={Math.round(glow.opacity * 100)} min={0} max={100} unit="%" disabled={disabled} onChange={(opacity) => update({ outerGlow: { ...glow, opacity: opacity / 100 } })}/>
        <Slider label="Glow size" value={glow.size} min={1} max={200} unit="px" disabled={disabled} onChange={(size) => update({ outerGlow: { ...glow, size } })}/>
      </>}
    </div>
  </section>;
}
