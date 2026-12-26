import { useTranslations } from 'use-intl';

import { IS_CLAUDE_IN_TERMINAL } from '@/shared/lib/agent-chat/claude-in-terminal';
import {
  useWikiWriteMode,
  writeWikiWriteMode,
  type WikiWriteMode,
} from '@/shared/lib/preferences/library-preferences';
import { SegmentedControl } from '@/shared/ui/fields/segmented-control';

import { SettingsRow } from '../settings-primitives';

export function WikiWriteModeSettings() {
  const t = useTranslations('settings');
  const mode = useWikiWriteMode();
  return (
    <SettingsRow
      settingId="wiki-write-mode"
      testId="app-settings-wiki-write-mode"
      label={t('wikiWriteModeLabel')}
      caption={mode === 'auto' ? t(IS_CLAUDE_IN_TERMINAL ? 'wikiWriteModeAutoCaptionTalk' : 'wikiWriteModeAutoCaption') : t('wikiWriteModeAskCaption')}
      control={
        <SegmentedControl<WikiWriteMode>
          ariaLabel={t('wikiWriteModeLabel')}
          value={mode}
          onChange={(next) => writeWikiWriteMode(next)}
          options={[
            { value: 'auto', label: t('wikiWriteModeAuto'), testId: 'app-settings-wiki-write-mode-auto' },
            { value: 'ask', label: t('wikiWriteModeAsk'), testId: 'app-settings-wiki-write-mode-ask' },
          ]}
        />
      }
    />
  );
}
