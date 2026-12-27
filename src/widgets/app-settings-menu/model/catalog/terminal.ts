import { FONT_NAMES, terminalCopyOnSelect, terminalCursor, terminalCursorBlinks, terminalFont, terminalLineSpacing, terminalScrollback, terminalTextSize, terminalTheme, type TerminalFont } from '@/shared/lib/preferences/terminal-preferences';
import { definedSettingPreference, settingPreference, type SettingPreference } from '@/shared/lib/settings/setting-preference';
import type { SettingsCatalogEntry } from '@/shared/lib/settings/settings-entry';
import { choiceName, switchName } from '@/shared/lib/settings/value-names';
import { startsTasks } from '@/shared/lib/started-work/starts-tasks';

/** Where no terminal can open the pane is not listed, so nothing of it counts as changed. */
const whereShown = (preference: SettingPreference): SettingPreference => ({ ...preference, isChanged: () => startsTasks() && preference.isChanged() });

type OfTerminal = Required<Pick<SettingsCatalogEntry, 'preference' | 'valueName'>>;

const entry = (id: string, labelKey: string, keywordsKey: string, of: OfTerminal): SettingsCatalogEntry => ({
  id,
  section: 'terminal',
  labelKey,
  keywordsKey,
  preference: whereShown(of.preference),
  valueName: of.valueName,
  available: startsTasks,
});

const onOff = switchName('settingsGathered.on', 'settingsGathered.off');
const pixels = (size: unknown) => ({ text: `${String(size)} px` });
const lineCount = (lines: unknown) => (typeof lines === 'number' ? { key: 'settingsGathered.terminal.scrollbackLines', values: { lines } } : null);

export const TERMINAL_CATALOG: readonly SettingsCatalogEntry[] = [
  entry('terminal-theme', 'settingsGathered.terminal.look.color', 'settingsGathered.terminal.themeKeywords', { preference: definedSettingPreference(terminalTheme), valueName: choiceName('settingsGathered.terminal.look.theme') }),
  entry('terminal-font', 'settingsGathered.terminal.look.font', 'settingsGathered.terminal.fontKeywords', { preference: definedSettingPreference(terminalFont), valueName: (font) => ({ text: FONT_NAMES[font as TerminalFont] }) }),
  entry('terminal-text-size', 'settingsGathered.terminal.look.size', 'settingsGathered.terminal.sizeKeywords', { preference: definedSettingPreference(terminalTextSize), valueName: pixels }),
  entry('terminal-copy-on-select', 'settingsGathered.terminal.copyOnSelect', 'settingsGathered.terminal.copyKeywords', { preference: settingPreference(terminalCopyOnSelect), valueName: onOff }),
  entry('terminal-line-spacing', 'settingsGathered.terminal.lineSpacing', 'settingsGathered.terminal.spacingKeywords', { preference: definedSettingPreference(terminalLineSpacing), valueName: choiceName('settingsGathered.terminal') }),
  entry('terminal-cursor', 'settingsGathered.terminal.cursor', 'settingsGathered.terminal.cursorKeywords', { preference: definedSettingPreference(terminalCursor), valueName: choiceName('settingsGathered.terminal') }),
  entry('terminal-cursor-blinks', 'settingsGathered.terminal.blink', 'settingsGathered.terminal.blinkKeywords', { preference: settingPreference(terminalCursorBlinks), valueName: onOff }),
  entry('terminal-scrollback', 'settingsGathered.terminal.scrollback', 'settingsGathered.terminal.scrollbackKeywords', { preference: definedSettingPreference(terminalScrollback), valueName: lineCount }),
];
