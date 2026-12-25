import type { TerminalTheme } from './themes';

/** No light theme ships yet; this one keeps the contrast rule and a live change of theme true for one. */
export const LIGHT: TerminalTheme = {
  name: 'test light',
  colours: {
    ground: '#f7f5f0',
    foreground: '#33322e',
    cursor: '#33322e',
    cursorAccent: '#f7f5f0',
    selectionBackground: '#c4d6ee',
    selectionInactiveBackground: '#dcdad4',
    find: '#f3e2ae',
    findCurrent: '#8a5a00',
    findCurrentInk: '#f7f5f0',
    black: '#33322e',
    red: '#a8322a',
    green: '#2f6b34',
    yellow: '#7a5600',
    blue: '#2a5a9e',
    magenta: '#7d3f9c',
    cyan: '#176a6a',
    white: '#d8d5cc',
    brightBlack: '#66645d',
    brightRed: '#93261f',
    brightGreen: '#245a2a',
    brightYellow: '#684900',
    brightBlue: '#1f4b89',
    brightMagenta: '#6b3088',
    brightCyan: '#0e5757',
    brightWhite: '#ebe8e0',
  },
};
