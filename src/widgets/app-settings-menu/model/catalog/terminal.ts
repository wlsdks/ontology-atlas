import { FONT_NAMES, terminalCopyOnSelect, terminalFont, terminalTextSize, terminalTheme, type TerminalFont } from '@/shared/lib/preferences/terminal-preferences';
import { definedSettingPreference, settingPreference, type SettingPreference } from '@/shared/lib/settings/setting-preference';
import type { SettingsCatalogEntry } from '@/shared/lib/settings/settings-entry';
import { choiceName, switchName } from '@/shared/lib/settings/value-names';
import { startsTasks } from '@/shared/lib/started-work/starts-tasks';

/** Where no terminal can open the pane is not listed, so nothing of it counts as changed. */
const whereShown = (preference: SettingPreference): SettingPreference => ({ ...preference, isChanged: () => startsTasks() && preference.isChanged() });

export const TERMINAL_CATALOG: readonly SettingsCatalogEntry[] = [
  {
    id: 'terminal-theme',
    section: 'terminal',
    labelKey: 'settingsGathered.terminal.look.color',
    keywordsKey: 'settingsGathered.terminal.themeKeywords',
    preference: whereShown(definedSettingPreference(terminalTheme)),
    valueName: choiceName('settingsGathered.terminal.look.theme'),
    available: startsTasks,
  },
  {
    id: 'terminal-font',
    section: 'terminal',
    labelKey: 'settingsGathered.terminal.look.font',
    keywordsKey: 'settingsGathered.terminal.fontKeywords',
    preference: whereShown(definedSettingPreference(terminalFont)),
    valueName: (font) => ({ text: FONT_NAMES[font as TerminalFont] }),
    available: startsTasks,
  },
  {
    id: 'terminal-text-size',
    section: 'terminal',
    labelKey: 'settingsGathered.terminal.look.size',
    keywordsKey: 'settingsGathered.terminal.sizeKeywords',
    preference: whereShown(definedSettingPreference(terminalTextSize)),
    valueName: (size) => ({ text: `${String(size)} px` }),
    available: startsTasks,
  },
  {
    id: 'terminal-copy-on-select',
    section: 'terminal',
    labelKey: 'settingsGathered.terminal.copyOnSelect',
    keywordsKey: 'settingsGathered.terminal.copyKeywords',
    preference: whereShown(settingPreference(terminalCopyOnSelect)),
    valueName: switchName('settingsGathered.on', 'settingsGathered.off'),
    available: startsTasks,
  },
];
