import { stripLocalePrefix } from './nav-destination';

/**
 * The last address the app's own shell drew, as text without the language, so the guide and the
 * changelog, which stand outside that shell, can send the reader back to it. Memory only: a fresh
 * window has no earlier screen.
 */
let last: string | null = null;

export function rememberAppScreen(pathname: string, searchString: string): void {
  last = `${stripLocalePrefix(pathname)}${searchString}`;
}

/** The address to go back to from `pathname`, or the app's first screen when there is no earlier one. */
export function lastAppScreen(pathname: string): string {
  if (last === null || last.split('?')[0] === stripLocalePrefix(pathname)) return '/';
  return last;
}
