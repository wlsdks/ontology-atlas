/** Where a mouse press lands on the terminal, reduced to what decides whether a program hears it. */
export type TerminalPress = {
  /** The terminal had keyboard focus in a focused window when the button went down. */
  readonly terminalFocused: boolean;
  /** The program asked for mouse reports. */
  readonly mouseTracking: boolean;
  /** The press forces a text selection (Option on macOS), so the library reports nothing for it anyway. */
  readonly forcesSelection: boolean;
};

/**
 * The press that only gives the terminal focus reaches no program: it and its release send no mouse
 * report, the way a click into another window's field types nothing. Later presses report as usual.
 */
export function isFocusOnlyPress(press: TerminalPress): boolean {
  return !press.terminalFocused && press.mouseTracking && !press.forcesSelection;
}
