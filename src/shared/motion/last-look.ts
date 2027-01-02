import { MOTION, MOTION_EASE } from './tokens';

const LEAVES: KeyframeAnimationOptions = { duration: MOTION.fast.duration * 1000, easing: `cubic-bezier(${MOTION_EASE.join(', ')})`, fill: 'forwards' };
const NAMES = ['id', 'role', 'data-testid', 'data-glide', 'aria-selected'];

/**
 * Draws `gone`, an element the page has let go of, once more in `place` at `topPx`, where it fades.
 * It answers to no press, no reader and no selector. `place` is positioned.
 */
export function fadeAway(gone: HTMLElement, place: HTMLElement, topPx: number): void {
  for (const element of [gone, ...gone.querySelectorAll<HTMLElement>('*')]) for (const name of NAMES) element.removeAttribute(name);
  gone.setAttribute('aria-hidden', 'true');
  gone.inert = true;
  Object.assign(gone.style, { position: 'absolute', insetInline: '0', margin: '0', top: `${topPx}px`, pointerEvents: 'none' });
  place.append(gone);
  const fade = gone.animate([{ opacity: 1 }, { opacity: 0 }], LEAVES);
  fade.onfinish = fade.oncancel = () => gone.remove();
}
