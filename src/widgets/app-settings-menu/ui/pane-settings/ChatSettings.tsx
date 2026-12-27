import { useTranslations } from 'use-intl';

import { commandKey } from '@/shared/lib/keyboard/command-key';
import { chatSendKey } from '@/shared/lib/preferences/agent-default-preferences';
import { TEXT_SIZES, chatTextSize } from '@/shared/lib/preferences/text-size';
import { SegmentedControl } from '@/shared/ui/fields/segmented-control';

import { SettingsRow } from '../settings-primitives';

export function ChatSettings() {
  const [t, tScreen] = [useTranslations('settingsAgents'), useTranslations('settingsScreen')];
  const [size, sendKey] = [chatTextSize.use(), chatSendKey.use()];
  return (
    <>
      <SettingsRow
        settingId="chat-text-size"
        testId="app-settings-chat-text-size"
        label={t('chatTextSizeLabel')}
        caption={t('chatTextSizeCaption')}
        control={
          <SegmentedControl
            ariaLabel={t('chatTextSizeLabel')}
            value={size}
            onChange={chatTextSize.write}
            options={TEXT_SIZES.map((value) => ({ value, label: tScreen(`textSize.${value}`) }))}
          />
        }
      />
      <SettingsRow
        settingId="chat-send-key"
        testId="app-settings-chat-send-key"
        label={t('chatSendKeyLabel')}
        caption={t(sendKey === 'enter' ? 'chatSendKeyEnter' : 'chatSendKeyCommand')}
        control={
          <SegmentedControl
            ariaLabel={t('chatSendKeyLabel')}
            value={sendKey}
            onChange={chatSendKey.write}
            options={[
              { value: 'enter', label: 'Enter' },
              { value: 'command-enter', label: `${commandKey()}Enter` },
            ]}
          />
        }
      />
    </>
  );
}
