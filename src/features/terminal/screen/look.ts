import type { ITerminalOptions, ITheme } from '@xterm/xterm';

import { TERMINAL_TEXT_SIZES, terminalFont, terminalTextSize, terminalTheme } from '@/shared/lib/preferences/terminal-preferences';

import { familyOf, terminalFontStack } from './fonts';
import { letterHeightOf, lineHeightOf } from './row-height';
import { themeNamed, type TerminalTheme } from './themes';

/** Everything a person may change about how a terminal looks. */
export type TerminalLook = {
  readonly theme: TerminalTheme;
  /** A CSS list for the Latin letters. Scripts that stand on two cells and icons have their own faces after it. */
  readonly fontFamily: string;
  /** In pixels. Command with plus and minus change one terminal's size from here. */
  readonly fontSize: number;
};

/** Where a terminal gets its look, and hears of each change. The same look is the same object. */
export type LookSource = { readonly read: () => TerminalLook; readonly subscribe: (listener: () => void) => () => void };

const LOOK_PREFERENCES = [terminalTheme, terminalFont, terminalTextSize];
let kept: { of: string; look: TerminalLook } | null = null;

/** The look the person keeps for every terminal of this computer. */
export const keptLook: LookSource = {
  read() {
    const [theme, font, fontSize] = [terminalTheme.read(), terminalFont.read(), terminalTextSize.read()];
    const of = `${theme} ${font} ${fontSize}`;
    if (kept?.of !== of) kept = { of, look: { theme: themeNamed(theme), fontFamily: familyOf(font), fontSize } };
    return kept.look;
  },
  subscribe(listener) {
    const stops = LOOK_PREFERENCES.map((preference) => preference.subscribe(listener));
    return () => stops.forEach((stop) => stop());
  },
};

/** How wide a letter stands at the usual size: D2Coding is drawn half as wide as its size. */
export const USUAL_CELL_WIDTH = TERMINAL_TEXT_SIZES.usual / 2;

/** White over a dark ground, which every theme that ships has. */
const SCROLLBAR = { scrollbarSliderBackground: '#ffffff29', scrollbarSliderHoverBackground: '#ffffff47', scrollbarSliderActiveBackground: '#ffffff5c' };

/** While finding, the current match is the selection, so the selection takes the match's colour. */
function libraryTheme({ colours }: TerminalTheme, isFinding: boolean): ITheme {
  const { ground, find: _find, findCurrent, findCurrentInk, ...own } = colours;
  const theme: ITheme = { ...own, ...SCROLLBAR, background: ground, overviewRulerBorder: ground };
  if (!isFinding) return theme;
  return { ...theme, selectionBackground: findCurrent, selectionInactiveBackground: findCurrent, selectionForeground: findCurrentInk };
}

/** To be asked again when the font has arrived or the window's pixel ratio changes, because the row depends on both. */
export function libraryOptions(look: TerminalLook, fontSize: number, isFinding: boolean): ITerminalOptions {
  const fontFamily = terminalFontStack(look.fontFamily);
  return {
    fontFamily,
    fontSize,
    lineHeight: lineHeightOf(letterHeightOf(`${fontSize}px ${fontFamily}`), fontSize, window.devicePixelRatio),
    theme: libraryTheme(look.theme, isFinding),
  };
}
