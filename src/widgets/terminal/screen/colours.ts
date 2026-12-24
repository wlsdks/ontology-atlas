import type { ITheme } from '@xterm/xterm';

const THEME_COLOURS = [
  'background',
  'foreground',
  'cursor',
  'cursorAccent',
  'selectionBackground',
  'selectionInactiveBackground',
  'scrollbarSliderBackground',
  'scrollbarSliderHoverBackground',
  'scrollbarSliderActiveBackground',
  'overviewRulerBorder',
  'black',
  'red',
  'green',
  'yellow',
  'blue',
  'magenta',
  'cyan',
  'white',
  'brightBlack',
  'brightRed',
  'brightGreen',
  'brightYellow',
  'brightBlue',
  'brightMagenta',
  'brightCyan',
  'brightWhite',
] as const;

export function terminalToken(name: string): string {
  return getComputedStyle(document.documentElement).getPropertyValue(`--terminal-${name}`).trim();
}

/** The page's `--terminal-*` colours as values, because the library reads no CSS variable. */
export function terminalTheme(): ITheme {
  const named = THEME_COLOURS.map((name) => [name, terminalToken(name.replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`))]);
  return Object.fromEntries(named.filter(([, value]) => value));
}
