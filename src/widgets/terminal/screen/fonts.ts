/** Atlas's own letters, then the faces of `ui/terminal.css` for the scripts that stand on two cells. */
export const TERMINAL_FONT =
  '"Terminal Hangul", "JetBrains Mono Variable", "Terminal Separate Hangul", "Terminal Japanese", "Terminal Chinese", ui-monospace, Menlo, monospace';

/** Both weights of every face are read before the first letter is drawn, because letters are measured and kept once. */
export async function terminalFontsReady(): Promise<void> {
  await Promise.allSettled(['400', '700'].map((weight) => document.fonts.load(`${weight} 13px ${TERMINAL_FONT}`, 'M한\u1112あ简')));
}
