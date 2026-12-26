import { useTranslations } from 'use-intl';

import { IS_CLAUDE_IN_TERMINAL } from '@/shared/lib/agent-chat/claude-in-terminal';
import { tellAsking } from '@/shared/lib/agent-chat/tell-asking';
import {
  useAskBeforeEveryWrite,
  writeAskBeforeEveryWrite,
} from '@/shared/lib/preferences/agent-write-preferences';

import { SegmentSwitch, SettingsRow } from '../settings-primitives';

export function AskBeforeEveryWriteSettings() {
  const t = useTranslations('settings');
  const ask = useAskBeforeEveryWrite();
  return (
    <SettingsRow
      settingId="ask-before-every-write"
      testId="app-settings-ask-before-every-write"
      label={t('askBeforeEveryWriteLabel')}
      caption={ask ? t('askBeforeEveryWriteOnCaption') : t(IS_CLAUDE_IN_TERMINAL ? 'askBeforeEveryWriteOffCaptionTalk' : 'askBeforeEveryWriteOffCaption')}
      control={
        <SegmentSwitch
          ariaLabel={t('askBeforeEveryWriteLabel')}
          value={ask}
          options={[
            { value: true, label: t('askBeforeEveryWriteOn') },
            { value: false, label: t('askBeforeEveryWriteOff') },
          ]}
          onChange={(next) => {
            writeAskBeforeEveryWrite(next);
            // An agent that a reloaded page left behind has no chat that would stop it.
            void tellAsking();
          }}
          testId="app-settings-ask-before-every-write-switch"
        />
      }
    />
  );
}
