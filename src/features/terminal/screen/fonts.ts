import type { TerminalFont } from '@/shared/lib/preferences/terminal-preferences';

/** The faces of `ui/terminal.css`, each with letters only it holds: the scripts on two cells, and installed icons. */
const FACES = { 'Terminal Hangul': '한', 'Terminal Separate Hangul': '\u1112', 'Terminal Japanese': 'あ', 'Terminal Chinese': '简', 'Terminal Icons': '\uf015' };

/** The person's letters, then the faces that fill what theirs lack. */
export function terminalFontStack(family: string): string {
  const faces = Object.keys(FACES).map((face) => `"${face}"`);
  return [family, ...faces, 'ui-monospace', 'Menlo', 'monospace'].join(', ');
}

/**
 * Both weights of every face are read before the first letter is drawn, because letters are measured and
 * kept once. Each is asked for alone: a face the computer lacks ends a request for several at once.
 */
export async function terminalFontsReady(family: string): Promise<void> {
  const faces = [[family, 'M'], ...Object.entries(FACES).map(([face, letter]) => [`"${face}"`, letter])];
  await Promise.allSettled(faces.flatMap(([face, letter]) => ['400', '700'].map((weight) => document.fonts.load(`${weight} 13px ${face}`, letter))));
}

/** The Latin letters of each choice. Atlas ships the first two; the last comes with macOS. */
export const FONT_FAMILIES: Readonly<Record<TerminalFont, { family: string; isShipped: boolean }>> = {
  d2coding: { family: '"Terminal D2Coding"', isShipped: true },
  'jetbrains-mono': { family: '"JetBrains Mono Variable"', isShipped: true },
  menlo: { family: 'Menlo', isShipped: false },
};

const PROBE = 'mmmmmiiiiiWW00';
const found = new Map<TerminalFont, boolean>();

/** Whether the computer has the font: one that is missing leaves the letters of whatever stands after it. */
export function hasFont(font: TerminalFont): boolean {
  const { family, isShipped } = FONT_FAMILIES[font];
  if (isShipped) return true;
  const known = found.get(font);
  if (known !== undefined) return known;
  const paper = document.createElement('canvas').getContext('2d')!;
  const width = (list: string) => {
    paper.font = `72px ${list}`;
    return paper.measureText(PROBE).width;
  };
  const has = ['serif', 'sans-serif', 'monospace'].some((other) => width(`${family}, ${other}`) !== width(other));
  found.set(font, has);
  return has;
}

/** What the terminal draws its letters with: D2Coding where the chosen font is not on this computer. */
export const familyOf = (font: TerminalFont): string => FONT_FAMILIES[hasFont(font) ? font : 'd2coding'].family;
