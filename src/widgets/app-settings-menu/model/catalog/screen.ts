import { staysAfterClosing } from '@/shared/lib/desktop-shell/stays-after-closing';
import { closingPreference } from '@/shared/lib/preferences/closing-preference';
import { launchFolderPreference } from '@/shared/lib/preferences/launch-folder-preference';
import {
  DEFAULT_AUDIENCE_PLAIN,
  readKeptAudiencePlain,
  resetAudiencePlain,
  subscribeAudiencePlain,
} from '@/shared/lib/preferences/audience-preference';
import { DEFAULT_TEXT_SIZE, readTextSize, resetTextSize, subscribeTextSize } from '@/shared/lib/preferences/text-size';
import { DEFAULT_GLYPH_SET, readGlyphSet, resetGlyphSet } from '@/shared/lib/preferences/canvas-appearance-preferences';
import { subscribeToPreferenceChange } from '@/shared/lib/preferences/preference-storage/preference-change-event';
import { definedSettingPreference, settingPreference } from '@/shared/lib/settings/setting-preference';
import type { SettingsCatalogEntry } from '@/shared/lib/settings/settings-entry';
import { choiceName, switchName } from '@/shared/lib/settings/value-names';

export const SCREEN_CATALOG: readonly SettingsCatalogEntry[] = [
  { id: 'language', section: 'screen', labelKey: 'settingsScreen.languageLabel' },
  {
    id: 'launch-folder',
    section: 'screen',
    labelKey: 'settingsScreen.launchLabel',
    keywordsKey: 'settingsScreen.launchKeywords',
    preference: definedSettingPreference(launchFolderPreference),
    valueName: choiceName('settingsScreen.launch'),
  },
  ...(staysAfterClosing()
    ? [{
        id: 'closing',
        section: 'screen',
        labelKey: 'settingsScreen.closingLabel',
        keywordsKey: 'settingsScreen.closingKeywords',
        preference: definedSettingPreference(closingPreference),
        valueName: choiceName('settingsScreen.closing'),
      } satisfies SettingsCatalogEntry, {
        id: 'opens-with-mac',
        section: 'screen',
        labelKey: 'settingsScreen.opensWithMacLabel',
        keywordsKey: 'settingsScreen.opensWithMacKeywords',
      } satisfies SettingsCatalogEntry]
    : []),
  {
    id: 'view-mode',
    section: 'screen',
    labelKey: 'settingsScreen.viewModeLabel',
    preference: settingPreference({
      read: readKeptAudiencePlain,
      fallback: DEFAULT_AUDIENCE_PLAIN,
      reset: resetAudiencePlain,
      subscribe: subscribeAudiencePlain,
    }),
    valueName: switchName('settingsScreen.viewModePlain', 'settingsScreen.viewModeDev'),
  },
  {
    id: 'type-size',
    section: 'screen',
    labelKey: 'settingsScreen.textSizeLabel',
    preference: settingPreference({
      read: readTextSize,
      fallback: DEFAULT_TEXT_SIZE,
      reset: resetTextSize,
      subscribe: subscribeTextSize,
    }),
    valueName: choiceName('settingsScreen.textSize'),
  },
  {
    id: 'concept-icons',
    section: 'screen',
    labelKey: 'settingsScreen.conceptIconsLabel',
    preference: settingPreference({
      read: readGlyphSet,
      fallback: DEFAULT_GLYPH_SET,
      reset: resetGlyphSet,
      subscribe: subscribeToPreferenceChange,
    }),
    valueName: choiceName('nav.settingsMenu.glyphSet'),
  },
  { id: 'motion', section: 'screen', labelKey: 'settingsScreen.motionLabel' },
];
