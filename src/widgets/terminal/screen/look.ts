import type { ITerminalOptions, ITheme } from '@xterm/xterm';

import { terminalFontStack } from './fonts';

const ANSI_COLOURS = [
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

export const THEME_COLOURS = [
  'ground',
  'foreground',
  'cursor',
  'cursorAccent',
  'selectionBackground',
  'selectionInactiveBackground',
  'find',
  'findCurrent',
  'findCurrentInk',
  ...ANSI_COLOURS,
] as const;

/** A named set of colours, dark or light. Each value is `#rrggbb`, which is all the library's parts read alike. */
export type TerminalTheme = { readonly name: string; readonly colours: Readonly<Record<(typeof THEME_COLOURS)[number], string>> };

/** Everything a person may change about how a terminal looks. */
export type TerminalLook = {
  readonly theme: TerminalTheme;
  /** A CSS list for the Latin letters. Scripts that stand on two cells and icons have their own faces after it. */
  readonly fontFamily: string;
  /** In pixels. Command with plus and minus change one terminal's size from here. */
  readonly fontSize: number;
  /** Times the height of the letters. */
  readonly lineHeight: number;
  readonly cursor: { readonly shape: 'block' | 'bar' | 'underline'; readonly blinks: boolean };
  /** In pixels, between the pane's edge and the text. */
  readonly padding: { readonly x: number; readonly y: number };
};

export const TEXT_SIZES = { smallest: 9, largest: 28 };

/** Atlas's own colours, from the page's `--terminal-*` tokens. */
function atlasTheme(): TerminalTheme {
  const page = getComputedStyle(document.documentElement);
  const token = (name: string) => page.getPropertyValue(`--terminal-${name.replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`)}`).trim();
  return { name: 'atlas', colours: Object.fromEntries(THEME_COLOURS.map((name) => [name, token(name)])) as TerminalTheme['colours'] };
}

export function defaultLook(): TerminalLook {
  return {
    theme: atlasTheme(),
    fontFamily: '"JetBrains Mono Variable"',
    fontSize: 13,
    lineHeight: 1.1,
    cursor: { shape: 'block', blinks: true },
    padding: { x: 16, y: 12 },
  };
}

/** While finding, the current match is the selection, so the selection takes the match's colour. */
function libraryTheme({ colours }: TerminalTheme, isFinding: boolean): ITheme {
  const { ground, find: _find, findCurrent, findCurrentInk, ...own } = colours;
  const theme: ITheme = { ...own, background: ground, overviewRulerBorder: ground };
  if (!isFinding) return theme;
  return { ...theme, selectionBackground: findCurrent, selectionInactiveBackground: findCurrent, selectionForeground: findCurrentInk };
}

export function libraryOptions(look: TerminalLook, fontSize: number, isFinding: boolean): ITerminalOptions {
  return {
    fontFamily: terminalFontStack(look.fontFamily),
    fontSize,
    lineHeight: look.lineHeight,
    cursorStyle: look.cursor.shape,
    cursorBlink: look.cursor.blinks,
    theme: libraryTheme(look.theme, isFinding),
  };
}
