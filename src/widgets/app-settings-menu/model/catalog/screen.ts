import { moruRestMovesPreference } from '@/features/moru';
import { staysAfterClosing } from '@/shared/lib/desktop-shell/stays-after-closing';
import { goesOnAfterQuit } from '@/shared/lib/desktop-shell/goes-on-after-quit';
import { agentsAfterQuitPreference } from '@/shared/lib/preferences/agents-after-quit-preference';
import { closingPreference } from '@/shared/lib/preferences/closing-preference';
import { launchFolderPreference } from '@/shared/lib/preferences/launch-folder-preference';
import {
  DEFAULT_AUDIENCE_PLAIN,
  readKeptAudiencePlain,
  resetAudiencePlain,
  subscribeAudiencePlain,
} from '@/shared/lib/preferences/audience-preference';
import { DEFAULT_RAIL_NAMES, readRailNames, resetRailNames, subscribeRailNames } from '@/shared/lib/preferences/rail-names';
import { DEFAULT_TEXT_SIZE, readTextSize, resetTextSize, subscribeTextSize } from '@/shared/lib/preferences/text-size';
import { planUsePreference } from '@/shared/lib/preferences/plan-use-preference';
import { definedSettingPreference, settingPreference } from '@/shared/lib/settings/setting-preference';
import type { SettingsCatalogEntry } from '@/shared/lib/settings/settings-entry';
import { choiceName, switchName } from '@/shared/lib/settings/value-names';

import { moruOnScreenPreference } from '../moru-on-screen';

export const SCREEN_CATALOG: readonly SettingsCatalogEntry[] = [
  { id: 'language', section: 'screen', labelKey: 'settingsScreen.languageLabel' },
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
    id: 'rail-names',
    section: 'screen',
    labelKey: 'settingsScreen.railNamesLabel',
    keywordsKey: 'settingsScreen.railNamesKeywords',
    preference: settingPreference({
      read: readRailNames,
      fallback: DEFAULT_RAIL_NAMES,
      reset: resetRailNames,
      subscribe: subscribeRailNames,
    }),
    valueName: choiceName('settingsScreen.railNames'),
  },
  {
    id: 'view-mode',
    section: 'screen',
    labelKey: 'settingsScreen.viewModeLabel',
    keywordsKey: 'settingsScreen.viewModeKeywords',
    preference: settingPreference({
      read: readKeptAudiencePlain,
      fallback: DEFAULT_AUDIENCE_PLAIN,
      reset: resetAudiencePlain,
      subscribe: subscribeAudiencePlain,
    }),
    valueName: switchName('settingsScreen.viewModePlain', 'settingsScreen.viewModeDev'),
  },
  {
    id: 'launch-folder',
    section: 'screen',
    labelKey: 'settingsScreen.launchLabel',
    keywordsKey: 'settingsScreen.launchKeywords',
    preference: definedSettingPreference(launchFolderPreference),
    valueName: choiceName('settingsScreen.launch'),
  },
  ...(goesOnAfterQuit()
    ? [{
        id: 'agents-after-quit',
        section: 'screen',
        labelKey: 'settingsScreen.agentsAfterQuitLabel',
        keywordsKey: 'settingsScreen.agentsAfterQuitKeywords',
        preference: definedSettingPreference(agentsAfterQuitPreference),
        valueName: choiceName('settingsScreen.agentsAfterQuit'),
      } satisfies SettingsCatalogEntry]
    : []),
  ...(staysAfterClosing()
    ? [{
        id: 'closing',
        section: 'screen',
        labelKey: 'settingsScreen.closingLabel',
        keywordsKey: 'settingsScreen.closingKeywords',
        preference: definedSettingPreference(closingPreference),
        valueName: choiceName('settingsScreen.closing'),
      } satisfies SettingsCatalogEntry, {
        // No default to differ from: Atlas turns it on by itself once, and macOS keeps it.
        id: 'opens-with-mac',
        section: 'screen',
        labelKey: 'settingsScreen.opensWithMacLabel',
        keywordsKey: 'settingsScreen.opensWithMacKeywords',
      } satisfies SettingsCatalogEntry, {
        id: 'plan-use',
        section: 'screen',
        labelKey: 'settingsScreen.planUseLabel',
        keywordsKey: 'settingsScreen.planUseKeywords',
        preference: definedSettingPreference(planUsePreference),
        valueName: switchName('nav.settingsMenu.toggleOn', 'nav.settingsMenu.toggleOff'),
      } satisfies SettingsCatalogEntry]
    : []),
  {
    id: 'moru-on-screen',
    section: 'screen',
    labelKey: 'settingsScreen.moru.onScreenLabel',
    keywordsKey: 'settingsScreen.moru.onScreenKeywords',
    preference: moruOnScreenPreference,
    valueName: choiceName('settingsScreen.moru.onScreen'),
  },
  {
    id: 'moru-rest-moves',
    section: 'screen',
    labelKey: 'settingsScreen.moru.restMovesLabel',
    keywordsKey: 'settingsScreen.moru.restMovesKeywords',
    preference: settingPreference(moruRestMovesPreference),
    valueName: switchName('nav.settingsMenu.toggleOn', 'nav.settingsMenu.toggleOff'),
  },
];
