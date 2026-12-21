import { clipTransformAt, type TextOverlay, type TimelineClip, type TransitionStyle } from './model';

/**
 * Transition state of a visual clip at a timeline time. Offsets are fractions of the frame,
 * blur is a fraction of the frame width, and `reveal` is the visible fraction for wipes (1 = whole frame).
 * Preview (CSS) and export (Canvas 2D) both derive their drawing from this one function.
 */
export type ClipMotion = { opacity: number; offsetX: number; offsetY: number; scale: number; blur: number; reveal: number };

const identity: ClipMotion = { opacity: 1, offsetX: 0, offsetY: 0, scale: 1, blur: 0, reveal: 1 };
const easeOutCubic = (t: number) => 1 - (1 - t) ** 3;
const clamp01 = (value: number) => Math.min(1, Math.max(0, value));

function applyStyle(motion: ClipMotion, style: TransitionStyle, hidden: number, entering: boolean): ClipMotion {
  // `hidden` is 1 when the clip is fully out of view and 0 when fully in.
  if (hidden <= 0) return motion;
  const direction = entering ? 1 : -1;
  switch (style) {
    case 'fade': return { ...motion, opacity: motion.opacity * (1 - hidden) };
    case 'slide-left': return { ...motion, offsetX: motion.offsetX + hidden * direction };
    case 'slide-right': return { ...motion, offsetX: motion.offsetX - hidden * direction };
    case 'slide-up': return { ...motion, offsetY: motion.offsetY + hidden * direction };
    case 'slide-down': return { ...motion, offsetY: motion.offsetY - hidden * direction };
    case 'zoom-in': return { ...motion, scale: motion.scale * (1 - hidden * 0.6), opacity: motion.opacity * (1 - hidden) };
    case 'zoom-out': return { ...motion, scale: motion.scale * (1 + hidden * 0.6), opacity: motion.opacity * (1 - hidden) };
    case 'blur': return { ...motion, blur: Math.max(motion.blur, hidden * 0.03), opacity: motion.opacity * (1 - hidden * 0.85) };
    case 'wipe': return { ...motion, reveal: Math.min(motion.reveal, 1 - hidden) };
  }
}

export function clipMotionAt(clip: TimelineClip, time: number): ClipMotion {
  let motion = { ...identity };
  const fadeIn = clip.transitionIn ?? 0;
  const fadeOut = clip.transitionOut ?? 0;
  if (fadeIn > 0) {
    const progress = clamp01((time - clip.start) / fadeIn);
    const style = clip.transitionInStyle ?? 'fade';
    motion = applyStyle(motion, style, 1 - (style === 'fade' ? progress : easeOutCubic(progress)), true);
  }
  if (fadeOut > 0) {
    const progress = clamp01((clip.start + clip.duration - time) / fadeOut);
    const style = clip.transitionOutStyle ?? 'fade';
    motion = applyStyle(motion, style, 1 - (style === 'fade' ? progress : easeOutCubic(progress)), false);
  }
  motion.opacity *= clipTransformAt(clip, time - clip.start).opacity;
  return motion;
}

/** CSS for a preview layer that fills the frame. */
export function clipMotionStyle(motion: ClipMotion, frameWidth: number): { opacity: number; transform?: string; filterSuffix: string; clipPath?: string } {
  const transform = motion.offsetX || motion.offsetY || motion.scale !== 1
    ? `translate(${motion.offsetX * 100}%, ${motion.offsetY * 100}%) scale(${motion.scale})`
    : undefined;
  return {
    opacity: motion.opacity,
    transform,
    filterSuffix: motion.blur > 0 ? ` blur(${motion.blur * frameWidth}px)` : '',
    clipPath: motion.reveal < 1 ? `inset(0 ${(1 - motion.reveal) * 100}% 0 0)` : undefined,
  };
}

export type EntranceMotion = { opacity: number; offsetY: number; scale: number };

function animationState(animation: string, progress: number): EntranceMotion {
  const eased = easeOutCubic(progress);
  switch (animation) {
    case 'fade': return { opacity: progress, offsetY: 0, scale: 1 };
    case 'pop': {
      const overshoot = progress < 1 ? 0.6 + 0.5 * Math.sin(progress * Math.PI * 0.85) : 1;
      return { opacity: clamp01(progress * 2), offsetY: 0, scale: Math.min(1.1, overshoot) };
    }
    case 'slide-up': return { opacity: eased, offsetY: (1 - eased) * 0.06, scale: 1 };
    default: return { opacity: 1, offsetY: 0, scale: 1 };
  }
}

/**
 * In/out animation for timed graphics (titles, captions, elements). Each phase lasts up to 0.5 s.
 * offsetY is a fraction of the frame height; exits mirror the entrance (slide-up leaves upward).
 */
export function entranceAt(item: { start: number; duration: number; animation?: string; animationOut?: string }, time: number): EntranceMotion {
  const length = Math.min(0.5, item.duration / 2);
  const progressIn = length > 0 ? clamp01((time - item.start) / length) : 1;
  const progressOut = length > 0 ? clamp01((item.start + item.duration - time) / length) : 1;
  const enter = animationState(item.animation === 'typewriter' ? 'none' : item.animation ?? 'none', progressIn);
  const exit = animationState(item.animationOut ?? 'none', progressOut);
  return { opacity: enter.opacity * exit.opacity, offsetY: enter.offsetY - exit.offsetY, scale: enter.scale * exit.scale };
}

export type TextMotion = EntranceMotion & { visibleText: string };

/** Titles and captions: shared in/out animation, plus typewriter reveal (up to 60% of the overlay). */
export function textMotionAt(overlay: TextOverlay, time: number): TextMotion {
  const motion = entranceAt(overlay, time);
  if (overlay.animation !== 'typewriter') return { ...motion, visibleText: overlay.text };
  const elapsed = Math.max(0, time - overlay.start);
  const typeLength = Math.max(0.01, Math.min(overlay.duration * 0.6, overlay.text.length * 0.05));
  const count = Math.ceil(clamp01(elapsed / typeLength) * overlay.text.length);
  return { ...motion, visibleText: overlay.text.slice(0, count) };
}
