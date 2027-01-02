import { Component } from 'react';

import { EXIT_TRANSITION, MOTION } from './tokens';

/** How what leaves goes: it fades where it stood, slides out past its parent's right edge, or draws its lines back to where they start. */
export type LeavingWay = 'fading' | 'toTheRight' | 'drawingBack';

interface StandingCopy {
  copy: HTMLElement | SVGElement;
  parent: Element;
  scrolled: readonly { part: Element; left: number; top: number }[];
}

type Shown = HTMLElement | SVGElement;
const NAMES = ['id', 'data-testid', 'role', 'aria-live'];
const curve = (ease: readonly number[]) => `cubic-bezier(${ease.join(', ')})`;
/** `left` of the whole way is still to go, and takes as much of the time, as a transition turned round does. */
const over = ({ duration, ease }: { duration: number; ease: readonly number[] }, left: number): KeyframeAnimationOptions => ({ duration: duration * 1000 * Math.min(1, Math.max(0, left)), easing: curve(ease), fill: 'forwards' });

/** `element` as it is drawn now, on the way to a value or not, with no name a look-up would find. */
function copyStanding(element: Shown): StandingCopy | null {
  const parent = element.parentElement;
  if (!parent) return null;
  const copy = element.cloneNode(true) as Shown;
  const parts = [element, ...element.querySelectorAll<Shown>('*')];
  const copies = [copy, ...copy.querySelectorAll<Shown>('*')];
  for (const part of copies) for (const name of NAMES) part.removeAttribute(name);
  const scrolled = parts.flatMap((part, at) => (part.scrollTop > 0 || part.scrollLeft > 0 ? [{ part: copies[at], left: part.scrollLeft, top: part.scrollTop }] : []));
  // Put into the page anew, the copy would begin every entrance again.
  for (const part of copies) part.style.setProperty('transition', 'none', 'important');
  for (const animation of element.getAnimations?.({ subtree: true }) ?? []) {
    const at = parts.indexOf((animation.effect as KeyframeEffect | null)?.target as Shown);
    const property = (animation as CSSTransition).transitionProperty;
    if (at >= 0 && property) copies[at].style.setProperty(property, getComputedStyle(parts[at]).getPropertyValue(property));
  }
  copy.setAttribute('aria-hidden', 'true');
  copy.setAttribute('inert', '');
  copy.dataset.leaving = '';
  copy.style.pointerEvents = 'none';
  if (element instanceof HTMLElement) {
    Object.assign(copy.style, { position: 'absolute', margin: '0', right: 'auto', bottom: 'auto', left: `${element.offsetLeft}px`, top: `${element.offsetTop}px`, width: `${Math.ceil(element.getBoundingClientRect().width)}px`, height: `${element.offsetHeight}px` });
  }
  return { copy, parent, scrolled };
}

function letGo({ copy, parent, scrolled }: StandingCopy, way: LeavingWay): void {
  if (!parent.isConnected) return;
  parent.append(copy);
  for (const { part, left, top } of scrolled) part.scrollTo({ left, top, behavior: 'instant' });
  const moves = (() => {
    if (way === 'drawingBack') {
      return [...copy.querySelectorAll<SVGElement>('[pathLength]')].map((line) => {
        const from = parseFloat(getComputedStyle(line).strokeDashoffset) || 0;
        return line.animate({ strokeDashoffset: [from, 1] }, over(EXIT_TRANSITION, 1 - from));
      });
    }
    if (way === 'toTheRight' && copy instanceof HTMLElement) {
      const from = parseFloat(getComputedStyle(copy).translate) || 0;
      const to = parent.clientWidth - copy.offsetLeft;
      return [copy.animate({ translate: [`${from}px`, `${to}px`] }, over(MOTION.slow, (to - from) / to))];
    }
    const from = Number(getComputedStyle(copy).opacity);
    return [copy.animate({ opacity: [from, 0] }, over(EXIT_TRANSITION, from))];
  })();
  const remove = () => copy.remove();
  void Promise.all(moves.map((move) => move.finished)).then(remove, remove);
}

/**
 * Lets what React takes out of the page leave instead of vanishing. Put it beside `of`'s element and
 * name what that shows: when the name changes, a copy of the element as it was drawn goes its way, out of
 * every press and look-up, while the page already shows what is next. So nothing waits for an exit, and
 * one that is cut short starts from where it was. Reduced motion makes no copy.
 */
export class LeavingCopy extends Component<{ of: () => Shown | null; shows: string | null; way?: LeavingWay }> {
  /** The one moment the page still holds what the last render drew. */
  override getSnapshotBeforeUpdate(before: { shows: string | null }): StandingCopy | null {
    if (before.shows === null || before.shows === this.props.shows) return null;
    const element = this.props.of();
    return element === null || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ? null : copyStanding(element);
  }

  override componentDidUpdate(_before: unknown, _state: unknown, left: StandingCopy | null): void {
    if (left) letGo(left, this.props.way ?? 'fading');
  }

  override render() {
    return null;
  }
}
