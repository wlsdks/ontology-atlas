import { useState } from 'react';
import { BellRing } from 'lucide-react';
import { useTranslations } from 'use-intl';

import { sessionListRead } from '@/shared/lib/preferences/work-status-preferences';
import { definedSettingPreference, resetChangedSettings, settingPreference, useChangedSettingIds } from '@/shared/lib/settings/setting-preference';
import { Chip } from '@/shared/ui/controls/controls';
import { Select } from '@/shared/ui/fields/select';
import { OnOffSettingsRow } from '@/shared/ui/settings/on-off-settings-row';
import { DETAIL_TOGGLE_CHIP, SettingsGroup, SettingsRow } from '@/shared/ui/settings/settings-rows';
import { ICON_SIZE } from '@/shared/ui/tokens/icon-size';

import { attention, FINISHED_AFTER_MINUTES, finishedAfter } from '../model/attention-switches';
import { sendAttentionTest, useAttentionReadiness, type AttentionReadinessState, type AttentionTestResult } from '../model/use-attention-readiness';

const FINISHED_AFTER = definedSettingPreference(finishedAfter);
const CHOICES = [
  ...Object.entries(attention).map(([id, onOff]) => ({ id, preference: settingPreference(onOff) })),
  { id: 'finishedAfter', preference: FINISHED_AFTER },
];

function systemCaptionKey(state: AttentionReadinessState) {
  if (state.kind === 'absent') return 'appOnly';
  if (state.kind === 'pending') return 'systemCaption';
  return state.readiness.notifications === 'unavailable' ? 'systemUnavailable' : 'systemCaption';
}

/** Only a Mac has the menu bar item that knows of the sessions in terminals, by the lists it reads. */
function lengthCaptionKey(platform: string, minutes: number, readsSessions: boolean) {
  if (platform !== 'macos') return 'finishedAfterCaption';
  if (minutes === 0) return 'finishedAfterOffer';
  return readsSessions ? 'finishedAfterSessions' : 'finishedAfterNoSessions';
}

function FinishedAfterRow({ platform }: { platform: string }) {
  const t = useTranslations('agentAttention.settings');
  const minutes = finishedAfter.use();
  const captionKey = lengthCaptionKey(platform, minutes, sessionListRead.use());
  return (
    <SettingsRow
      settingId="agentAttention.finishedAfter"
      testId="app-settings-agentAttention.finishedAfter"
      label={t('finishedAfterLabel')}
      caption={t(captionKey)}
      captionTone={captionKey === 'finishedAfterNoSessions' ? 'warning' : 'neutral'}
      preference={FINISHED_AFTER}
      control={
        <Select
          ariaLabel={t('finishedAfterLabel')}
          data-testid="finished-after"
          size="md"
          value={String(minutes)}
          options={FINISHED_AFTER_MINUTES.map((value) => ({ value: String(value), label: t('minutes', { minutes: value }) }))}
          onChange={(next) => finishedAfter.write(Number(next))}
        />
      }
    />
  );
}

/** What reaches the person outside the window while an agent works; the in-app bell stays as it is. */
export function AttentionSettings() {
  const tAttention = useTranslations('agentAttention.settings');
  const changed = useChangedSettingIds(CHOICES).length > 0;
  const finished = attention.finished.use();
  const moru = attention.moru.use();
  const banner = attention.systemNotification.use();
  const readiness = useAttentionReadiness();
  const tFailure = useTranslations('agentAttention.failures');
  const tNotice = useTranslations('agentAttention.notice');
  const [test, setTest] = useState<AttentionTestResult | 'sending' | null>(null);
  const platform = readiness.state.kind === 'ready' ? readiness.state.readiness.platform : 'macos';
  const absent = readiness.state.kind === 'absent';
  const systemKey = systemCaptionKey(readiness.state);
  const dockLabel = tAttention('dockLabel', { platform });

  const sendTest = async () => {
    setTest('sending');
    const result = await sendAttentionTest(
      { systemNotification: attention.systemNotification.read(), dock: attention.dock.read() },
      { title: tNotice('test.title'), body: tNotice('test.body') },
    );
    setTest(result);
    await readiness.refresh();
  };

  const testCaption =
    test === 'sent' ? tAttention('testSent', { platform })
      : test === 'blocked' ? tFailure('attention-refused', { platform })
        : test === 'nothing' ? tAttention('testNothing', { dock: dockLabel })
          : test === 'unavailable' || absent ? tAttention('appOnly')
            : tAttention('testCaption', { platform });

  return (
    <SettingsGroup
      label={tAttention('groupLabel', { platform })}
      testId="app-settings-agent-attention"
      trailing={
        changed ? (
          <Chip
            size="sm"
            data-testid="app-settings-agent-attention-reset"
            onClick={() => resetChangedSettings(CHOICES)}
            hoverInk="strong"
            hoverSurface="lift"
            className="border-transparent focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-[color:var(--color-indigo-focus-ring)]"
          >
            {tAttention('reset')}
          </Chip>
        ) : null
      }
    >
      <OnOffSettingsRow settingId="agentAttention.waiting" label={tAttention('waitingLabel')} caption={tAttention('waitingCaption')} onOff={attention.waiting} />
      <OnOffSettingsRow settingId="agentAttention.finished" label={tAttention('finishedLabel')} caption={tAttention('finishedCaption')} onOff={attention.finished} />
      {finished ? <FinishedAfterRow platform={platform} /> : null}
      <OnOffSettingsRow settingId="agentAttention.failed" label={tAttention('failedLabel')} caption={tAttention('failedCaption')} onOff={attention.failed} />
      <OnOffSettingsRow
        settingId="agentAttention.system"
        label={tAttention('systemLabel')}
        caption={tAttention(systemKey)}
        captionTone={systemKey === 'systemUnavailable' ? 'warning' : 'neutral'}
        onOff={attention.systemNotification}
      />
      {banner ? <OnOffSettingsRow settingId="agentAttention.sound" label={tAttention('soundLabel')} caption={tAttention('soundCaption')} onOff={attention.sound} /> : null}
      {platform === 'macos' ? (
        <OnOffSettingsRow settingId="agentAttention.moru" label={tAttention('moruLabel')} caption={tAttention('moruCaption')} onOff={attention.moru} />
      ) : null}
      {platform === 'windows' ? (
        <OnOffSettingsRow settingId="agentAttention.moru" label={tAttention('moruOnWindowsLabel')} caption={tAttention('moruOnWindowsCaption')} onOff={attention.moru} />
      ) : null}
      {platform === 'macos' && moru ? (
        <>
          <OnOffSettingsRow settingId="agentAttention.moruNews" label={tAttention('moruNewsLabel')} caption={tAttention('moruNewsCaption')} onOff={attention.moruNews} />
          <OnOffSettingsRow settingId="agentAttention.moruShows" label={tAttention('moruShowsLabel')} caption={tAttention('moruShowsCaption')} onOff={attention.moruShows} />
        </>
      ) : null}
      <OnOffSettingsRow settingId="agentAttention.dock" label={dockLabel} caption={tAttention('dockCaption', { platform })} onOff={attention.dock} />
      <SettingsRow
        settingId="agentAttention.test"
        testId="app-settings-agentAttention.test"
        label={tAttention('testLabel')}
        caption={testCaption}
        captionTone={test === 'blocked' ? 'warning' : 'neutral'}
        control={
          <>
            <span role="status" className="sr-only" data-testid="app-settings-agentAttention.test-status">
              {test && test !== 'sending' ? testCaption : ''}
            </span>
            <Chip
              size="lg"
              tone="secondary"
              data-testid="app-settings-agentAttention.test-send"
              aria-disabled={test === 'sending' || absent || undefined}
              onClick={() => {
                if (test === 'sending' || absent) return;
                void sendTest();
              }}
              className={DETAIL_TOGGLE_CHIP}
            >
              <BellRing size={ICON_SIZE.md} aria-hidden />
              {test === 'sending' ? tAttention('testSending') : tAttention('testAction')}
            </Chip>
          </>
        }
      />
    </SettingsGroup>
  );
}
