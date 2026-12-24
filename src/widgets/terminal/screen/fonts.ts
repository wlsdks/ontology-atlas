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
