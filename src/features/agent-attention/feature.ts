import type { Feature } from '@/shared/lib/features/feature';
import { hasMenuBar, hasTaskbar, staysAfterClosing } from '@/shared/lib/desktop-shell/stays-after-closing';
import { definedSettingPreference } from '@/shared/lib/settings/setting-preference';

import { attention, finishedAfter } from './model/attention-switches';
import { AgentAttentionWatcher } from './ui/AgentAttentionWatcher';
import { AttentionSettings } from './ui/AttentionSettings';

export const feature: Feature<'agentAttention'> = {
  id: 'agentAttention',
  shell: AgentAttentionWatcher,
  settings: {
    section: 'notify',
    rows: [
      { id: 'agentAttention.waiting', labelKey: 'agentAttention.settings.waitingLabel', keywordsKey: 'agentAttention.keywords.moments', onOff: attention.waiting },
      { id: 'agentAttention.finished', labelKey: 'agentAttention.settings.finishedLabel', keywordsKey: 'agentAttention.keywords.moments', onOff: attention.finished },
      {
        id: 'agentAttention.finishedAfter',
        labelKey: 'agentAttention.settings.finishedAfterLabel',
        keywordsKey: 'agentAttention.keywords.length',
        preference: definedSettingPreference(finishedAfter),
        valueName: (minutes) => (typeof minutes === 'number' ? { key: 'agentAttention.settings.minutes', values: { minutes } } : null),
        available: () => attention.finished.read(),
      },
      { id: 'agentAttention.failed', labelKey: 'agentAttention.settings.failedLabel', keywordsKey: 'agentAttention.keywords.moments', onOff: attention.failed },
      { id: 'agentAttention.system', labelKey: 'agentAttention.settings.systemLabel', keywordsKey: 'agentAttention.keywords.delivery', onOff: attention.systemNotification },
      { id: 'agentAttention.sound', labelKey: 'agentAttention.settings.soundLabel', keywordsKey: 'agentAttention.keywords.delivery', onOff: attention.sound, available: () => attention.systemNotification.read() },
      {
        id: 'agentAttention.moru',
        labelKey: hasTaskbar() ? 'agentAttention.settings.moruOnWindowsLabel' : 'agentAttention.settings.moruLabel',
        keywordsKey: 'agentAttention.keywords.delivery',
        onOff: attention.moru,
        available: staysAfterClosing,
      },
      { id: 'agentAttention.moruNews', labelKey: 'agentAttention.settings.moruNewsLabel', keywordsKey: 'agentAttention.keywords.delivery', onOff: attention.moruNews, available: hasMenuBar },
      { id: 'agentAttention.moruShows', labelKey: 'agentAttention.settings.moruShowsLabel', keywordsKey: 'agentAttention.keywords.delivery', onOff: attention.moruShows, available: hasMenuBar },
      { id: 'agentAttention.dock', labelKey: 'agentAttention.settings.dockSearchLabel', keywordsKey: 'agentAttention.keywords.delivery', onOff: attention.dock },
      { id: 'agentAttention.test', labelKey: 'agentAttention.settings.testLabel', keywordsKey: 'agentAttention.keywords.test' },
    ],
    group: AttentionSettings,
  },
};
