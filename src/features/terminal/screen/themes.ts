import type { TerminalThemeName } from '@/shared/lib/preferences/terminal-preferences';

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
function graphiteTheme(): TerminalTheme {
  const page = getComputedStyle(document.documentElement);
  const token = (name: string) => page.getPropertyValue(`--terminal-${name.replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`)}`).trim();
  return { name: 'graphite', colours: Object.fromEntries(THEME_COLOURS.map((name) => [name, token(name)])) as TerminalTheme['colours'] };
}

type Hues = { ground: string; foreground: string; selection: string; selectionInactive: string; find: string; ansi: string };

/** A shipped theme: the cursor takes the text's colour, the found word its yellow, and what stands on either the ground's. */
function shipped(name: string, { ground, foreground, selection, selectionInactive, find, ansi }: Hues): TerminalTheme {
  const sixteen = ansi.split(' ');
  const colours = Object.fromEntries(ANSI_COLOURS.map((colour, at) => [colour, sixteen[at]!])) as Record<(typeof ANSI_COLOURS)[number], string>;
  return {
    name,
    colours: { ground, foreground, cursor: foreground, cursorAccent: ground, selectionBackground: selection, selectionInactiveBackground: selectionInactive, find, findCurrent: colours.yellow, findCurrentInk: ground, ...colours },
  };
}

/** In the order of `ANSI_COLOURS`: the eight, then their bright forms. */
const SHIPPED: Readonly<Record<Exclude<TerminalThemeName, 'graphite'>, TerminalTheme>> = {
  fog: shipped('fog', {
    ground: '#24272b', foreground: '#dee2e7', selection: '#36506b', selectionInactive: '#2e3e4e', find: '#5c4b29',
    ansi: '#383a3e #dd9c99 #8cbe96 #c7ac76 #8ab4e0 #bda3d6 #70bec7 #c6cbd0 #a4a8ad #eeaca9 #9ccea5 #d7bc85 #99c4f0 #cdb2e7 #80ced7 #e9edf2',
  }),
  nightsea: shipped('nightsea', {
    ground: '#141d2d', foreground: '#d4dcea', selection: '#2a455f', selectionInactive: '#203349', find: '#533f1f',
    ansi: '#293140 #e49899 #74c2a1 #d0a86b #80b5e7 #b6a3e3 #62bfd1 #c3cbd9 #979fad #f5a7a9 #84d3b1 #e0b87a #8fc5f8 #c6b3f3 #73cfe2 #e5edfc',
  }),
  pine: shipped('pine', {
    ground: '#131f1c', foreground: '#d1ddda', selection: '#20475a', selectionInactive: '#1a353e', find: '#4c411d',
    ansi: '#283330 #e09c8e #95bd88 #c3ae70 #77b9dc #ce9cc9 #6ec1b3 #c2ceca #94a09d #f0ac9e #a5cd98 #d3be80 #86c9ec #dfacd9 #7ed1c3 #e4f0ed',
  }),
  plum: shipped('plum', {
    ground: '#261820', foreground: '#e4d6dd', selection: '#364261', selectionInactive: '#2f2f44', find: '#563e20',
    ansi: '#3a2d34 #e198a1 #87c092 #d4a671 #97aee8 #ce9ccc #65c0ca #d4c6cd #a6999f #f2a8b0 #96d0a1 #e4b680 #a7bef9 #dfabdc #75d0da #f7e8f0',
  }),
};

export const themeNamed = (name: TerminalThemeName): TerminalTheme => (name === 'graphite' ? graphiteTheme() : SHIPPED[name]);
