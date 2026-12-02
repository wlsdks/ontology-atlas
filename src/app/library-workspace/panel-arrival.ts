export type LibraryTab = 'sources' | 'wiki';

type FadeToken = '--motion-base' | '--motion-fast';

export function tokenMs(raw: string): number {
  const value = raw.trim();
  const amount = Number.parseFloat(value) || 0;
  return value.endsWith('ms') ? amount : amount * 1000;
}

export function tabSwitchFade(from: LibraryTab, to: LibraryTab, reduced: boolean): FadeToken | null {
  if (from === to) return null;
  return reduced ? '--motion-fast' : '--motion-base';
}

export function prefersReducedMotion(): boolean {
  return typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

export function fadeIn(element: HTMLElement, token: FadeToken): void {
  if (typeof element.animate !== 'function') return;
  const style = getComputedStyle(element);
  const duration = tokenMs(style.getPropertyValue(token));
  if (duration <= 0) return;
  const easing = style.getPropertyValue('--motion-ease').trim() || undefined;
  element.animate([{ opacity: 0 }, { opacity: 1 }], { duration, easing });
}
