import { definePreference } from './preference-storage/define-preference';
import { onOffPreference } from './preference-storage/on-off-preference';

/** How every terminal looks on this computer, and what selecting in one does. */
export const TERMINAL_THEMES = ['graphite', 'fog', 'nightsea', 'pine', 'plum'] as const;
export type TerminalThemeName = (typeof TERMINAL_THEMES)[number];

export const TERMINAL_FONTS = ['d2coding', 'jetbrains-mono', 'menlo'] as const;
export type TerminalFont = (typeof TERMINAL_FONTS)[number];
/** Their own names, the same in every language. */
export const FONT_NAMES: Readonly<Record<TerminalFont, string>> = { d2coding: 'D2Coding', 'jetbrains-mono': 'JetBrains Mono', menlo: 'Menlo' };

/** In pixels. */
export const TERMINAL_TEXT_SIZES = { smallest: 9, usual: 14, largest: 28 } as const;

export const terminalTheme = definePreference<TerminalThemeName>({ key: 'ontology-atlas:terminal-theme:v1', values: TERMINAL_THEMES, fallback: 'graphite' });
export const terminalFont = definePreference<TerminalFont>({ key: 'ontology-atlas:terminal-font:v1', values: TERMINAL_FONTS, fallback: 'd2coding' });

const { smallest, usual, largest } = TERMINAL_TEXT_SIZES;
const storedSize = definePreference<string>({
  key: 'ontology-atlas:terminal-text-size:v1',
  values: Array.from({ length: largest - smallest + 1 }, (_, step) => String(smallest + step)),
  fallback: String(usual),
});

export const terminalTextSize = {
  fallback: usual as number,
  read: (): number => Number(storedSize.read()),
  write: (size: number): void => storedSize.write(String(size)),
  subscribe: storedSize.subscribe,
  use: (): number => Number(storedSize.use()),
};

/** Off, selecting leaves the clipboard as it was. */
export const terminalCopyOnSelect = onOffPreference('ontology-atlas:terminal-copy-on-select:v1', false);

/** Whether the value was kept; where storage refuses it, what was kept before still holds. */
export function keepTerminalChoice<V>(preference: { read(): V; write(value: V): void }, value: V): boolean {
  preference.write(value);
  return Object.is(preference.read(), value);
}
