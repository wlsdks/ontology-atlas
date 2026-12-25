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

/** The default theme, from the page's `--terminal-*` tokens. */
export function graphiteTheme(): TerminalTheme {
  const page = getComputedStyle(document.documentElement);
  const token = (name: string) => page.getPropertyValue(`--terminal-${name.replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`)}`).trim();
  return { name: 'graphite', colours: Object.fromEntries(THEME_COLOURS.map((name) => [name, token(name)])) as TerminalTheme['colours'] };
}
