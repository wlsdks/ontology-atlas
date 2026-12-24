import type { ITerminalOptions, ITheme } from '@xterm/xterm';

import { terminalFontStack } from './fonts';
import { letterHeightOf, lineHeightOf } from './row-height';
import { graphiteTheme, type TerminalTheme } from './themes';

/** Everything a person may change about how a terminal looks. */
export type TerminalLook = {
  readonly theme: TerminalTheme;
  /** A CSS list for the Latin letters. Scripts that stand on two cells and icons have their own faces after it. */
  readonly fontFamily: string;
  /** In pixels. Command with plus and minus change one terminal's size from here. */
  readonly fontSize: number;
};

export const TEXT_SIZES = { smallest: 9, largest: 28 };

export function defaultLook(): TerminalLook {
  return { theme: graphiteTheme(), fontFamily: '"JetBrains Mono Variable"', fontSize: 13 };
}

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
