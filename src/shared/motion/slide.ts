import { MOTION_EASE } from './tokens';

const EASING = `cubic-bezier(${MOTION_EASE.join(', ')})`;
const slides = new WeakMap<Element, Animation>();

/** How far right of its place the element is drawn now. */
export const slidBy = (element: Element): number => new DOMMatrixReadOnly(getComputedStyle(element).transform).m41;

/** The movement `slideX` last gave the element, under way or over. */
export const slideOf = (element: Element): Animation | undefined => slides.get(element);

/** Another movement of the element, which its next slide ends. */
export const keepSlide = (element: Element, animation: Animation): void => {
  slides.set(element, animation);
};

/**
 * Moves `element` along by `transform` alone, from and to so many pixels right of its place. `shows`
 * draws it though its style hides it: the whole way, or until it has gone, where it then stays.
 */
export function slideX(element: HTMLElement, { from, to, durationMs, shows }: { from: number; to: number; durationMs: number; shows?: 'throughout' | 'untilItsEnd' }): void {
  slides.get(element)?.cancel();
  const shown = shows ? { opacity: 1, visibility: 'visible' } : {};
  const goes = shows === 'untilItsEnd';
  slides.set(element, element.animate(
    [{ transform: `translateX(${from}px)`, ...shown }, { transform: `translateX(${to}px)`, ...shown, ...(goes ? { visibility: 'hidden' } : {}) }],
    { duration: durationMs, easing: EASING, fill: goes ? 'forwards' : 'none' },
  ));
}
