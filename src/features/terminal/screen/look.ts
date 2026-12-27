import type { ITerminalOptions, ITheme } from '@xterm/xterm';

import {
  TERMINAL_TEXT_SIZES,
  terminalCursor,
  terminalCursorBlinks,
  terminalFont,
  terminalLineSpacing,
  terminalScrollback,
  terminalTextSize,
  terminalTheme,
  type CursorShape,
  type LineSpacing,
  type TerminalFont,
} from '@/shared/lib/preferences/terminal-preferences';

import { familyOf, terminalFontsReady, terminalFontStack } from './fonts';
import { letterOf, lineHeightOf, rowHeightOf, wholeLetterSize } from './row-height';
import { themeNamed, type TerminalTheme } from './themes';

/** Everything a person may change about how a terminal looks. */
export type TerminalLook = {
  readonly theme: TerminalTheme;
  /** A CSS list for the Latin letters. Scripts that stand on two cells and icons have their own faces after it. */
  readonly fontFamily: string;
  /** In pixels. Command with plus and minus change one terminal's size from here. */
  readonly fontSize: number;
  readonly lineSpacing: LineSpacing;
  /** Until the program asks for a cursor of its own. */
  readonly cursor: CursorShape;
  readonly cursorBlinks: boolean;
  /** Lines kept above the screen. */
  readonly scrollback: number;
};

/** Where a terminal gets its look, and hears of each change. The same look is the same object. */
export type LookSource = { readonly read: () => TerminalLook; readonly subscribe: (listener: () => void) => () => void };

const LOOK_PREFERENCES = [terminalTheme, terminalFont, terminalTextSize, terminalLineSpacing, terminalCursor, terminalCursorBlinks, terminalScrollback] as const;
let kept: { of: string; look: TerminalLook } | null = null;

/** The look the person keeps for every terminal of this computer. */
export const keptLook: LookSource = {
  read() {
    const of = LOOK_PREFERENCES.map((preference) => preference.read()).join(' ');
    if (kept?.of !== of) {
      const look = {
        theme: themeNamed(terminalTheme.read()),
        fontFamily: familyOf(terminalFont.read()),
        fontSize: terminalTextSize.read(),
        lineSpacing: terminalLineSpacing.read(),
        cursor: terminalCursor.read(),
        cursorBlinks: terminalCursorBlinks.read(),
        scrollback: terminalScrollback.read(),
      };
      kept = { of, look };
    }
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

/** Whether tight lines of this font stand as close as its normal ones, because its letters fill both. */
export async function isTightAsNormal(font: TerminalFont, fontSize: number): Promise<boolean> {
  const family = familyOf(font);
  await terminalFontsReady(family);
  const letterHeight = letterOf(`${fontSize}px ${terminalFontStack(family)}`).height;
  const [tight, normal] = (['tight', 'normal'] as const).map((spacing) => rowHeightOf(letterHeight, fontSize, window.devicePixelRatio, spacing));
  return tight === normal;
}

/** To be asked again when the font has arrived or the window's pixel ratio changes, because the row depends on both. */
export function libraryOptions(look: TerminalLook, fontSize: number, isFinding: boolean): ITerminalOptions {
  const fontFamily = terminalFontStack(look.fontFamily);
  const ratio = window.devicePixelRatio;
  const letterAt = (size: number) => letterOf(`${size}px ${fontFamily}`);
  const size = wholeLetterSize(fontSize, ratio, (it) => letterAt(it).width);
  return {
    fontFamily,
    fontSize: size,
    lineHeight: lineHeightOf(letterAt(size).height, fontSize, ratio, look.lineSpacing),
    cursorStyle: look.cursor,
    cursorBlink: look.cursorBlinks,
    theme: libraryTheme(look.theme, isFinding),
  };
}
