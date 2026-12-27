import { definePreference } from './preference-storage/define-preference';
import { onOffPreference } from './preference-storage/on-off-preference';

/** How every terminal looks on this computer, and what selecting in one does. */
export const TERMINAL_THEMES = ['graphite', 'fog', 'nightsea', 'pine', 'plum'] as const;
export type TerminalThemeName = (typeof TERMINAL_THEMES)[number];

export const TERMINAL_FONTS = ['d2coding', 'jetbrains-mono', 'menlo'] as const;
export type TerminalFont = (typeof TERMINAL_FONTS)[number];
/** Their own names, the same in every language. */
export const FONT_NAMES: Readonly<Record<TerminalFont, string>> = { d2coding: 'D2Coding', 'jetbrains-mono': 'JetBrains Mono', menlo: 'Menlo' };

export const LINE_SPACINGS = ['tight', 'normal', 'wide'] as const;
export type LineSpacing = (typeof LINE_SPACINGS)[number];

export const CURSOR_SHAPES = ['block', 'bar', 'underline'] as const;
export type CursorShape = (typeof CURSOR_SHAPES)[number];

/** Lines a terminal keeps above its screen. A full one of 200 columns holds about 2.4 KB a line. */
export const SCROLLBACK_LINES = [1000, 5000, 20_000] as const;

/** In pixels. */
export const TERMINAL_TEXT_SIZES = { smallest: 9, usual: 14, largest: 28 } as const;

export const terminalTheme = definePreference<TerminalThemeName>({ key: 'ontology-atlas:terminal-theme:v1', values: TERMINAL_THEMES, fallback: 'graphite' });
export const terminalFont = definePreference<TerminalFont>({ key: 'ontology-atlas:terminal-font:v1', values: TERMINAL_FONTS, fallback: 'd2coding' });

export const terminalLineSpacing = definePreference<LineSpacing>({ key: 'ontology-atlas:terminal-line-spacing:v1', values: LINE_SPACINGS, fallback: 'normal' });
export const terminalCursor = definePreference<CursorShape>({ key: 'ontology-atlas:terminal-cursor:v1', values: CURSOR_SHAPES, fallback: 'block' });
export const terminalCursorBlinks = onOffPreference('ontology-atlas:terminal-cursor-blinks:v1', false);

function numberPreference(key: string, values: readonly number[], fallback: number) {
  const stored = definePreference<string>({ key, values: values.map(String), fallback: String(fallback) });
  return {
    fallback,
    read: (): number => Number(stored.read()),
    write: (value: number): void => stored.write(String(value)),
    subscribe: stored.subscribe,
    use: (): number => Number(stored.use()),
  };
}

const { smallest, usual, largest } = TERMINAL_TEXT_SIZES;
const sizes = Array.from({ length: largest - smallest + 1 }, (_, step) => smallest + step);
export const terminalTextSize = numberPreference('ontology-atlas:terminal-text-size:v1', sizes, usual);
export const terminalScrollback = numberPreference('ontology-atlas:terminal-scrollback:v1', SCROLLBACK_LINES, 5000);

/** Off, selecting leaves the clipboard as it was. */
export const terminalCopyOnSelect = onOffPreference('ontology-atlas:terminal-copy-on-select:v1', false);

/** Whether the value was kept; where storage refuses it, what was kept before still holds. */
export function keepTerminalChoice<V>(preference: { read(): V; write(value: V): void }, value: V): boolean {
  preference.write(value);
  return Object.is(preference.read(), value);
}
