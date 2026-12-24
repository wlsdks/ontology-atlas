import { useState } from 'react';
import { BellRing } from 'lucide-react';
import { useTranslations } from 'use-intl';

import { Chip } from '@/shared/ui/controls/controls';
import { SegmentedControl } from '@/shared/ui/fields/segmented-control';
import { DETAIL_TOGGLE_CHIP, SettingsGroup, SettingsRow } from '@/shared/ui/settings/settings-rows';
import { ICON_SIZE } from '@/shared/ui/tokens/icon-size';

import { agentAttentionChanged, resetAllAgentAttention, useAgentAttention, writeAgentAttention } from '../model/attention-preferences';
import { sendAttentionTest, useAttentionReadiness, type AttentionReadinessState, type AttentionTestResult } from '../model/use-attention-readiness';

interface AttentionMomentRowProps {
  setting: 'waiting' | 'finished' | 'failed';
  settingId: 'attention-waiting' | 'attention-finished' | 'attention-failed';
  label: 'waitingLabel' | 'finishedLabel' | 'failedLabel';
  caption: 'waitingCaption' | 'finishedCaption' | 'failedCaption';
  value: boolean;
  options: readonly { value: boolean; label: string }[];
}

/** One moment that may call the person back; each row is written out so the settings search can find its anchor. */
function AttentionMomentRow({ setting, settingId, label, caption, value, options }: AttentionMomentRowProps) {
  const tAttention = useTranslations('agentAttention.settings');
  return (
    <SettingsRow
      settingId={settingId}
      testId={`app-settings-${settingId}`}
      label={tAttention(label)}
      caption={tAttention(caption)}
      control={
        <SegmentedControl
          ariaLabel={tAttention(label)}
          testId={`app-settings-${settingId}-switch`}
          value={value}
          onChange={(next) => writeAgentAttention(setting, next)}
          options={options}
        />
      }
    />
  );
}

function systemCaptionKey(state: AttentionReadinessState) {
  if (state.kind === 'absent') return 'appOnly';
  if (state.kind === 'pending') return 'systemCaption';
  return state.readiness.notifications === 'unavailable' ? 'systemUnavailable' : 'systemCaption';
}

/** What reaches the person outside the window while an agent works; the in-app bell stays as it is. */
export function AttentionSettings() {
  const t = useTranslations('nav.settingsMenu');
  const tAttention = useTranslations('agentAttention.settings');
  const values = useAgentAttention();
  const readiness = useAttentionReadiness();
  const tNotice = useTranslations('agentAttention.notice');
  const [test, setTest] = useState<AttentionTestResult | 'sending' | null>(null);
  const platform = readiness.state.kind === 'ready' ? readiness.state.readiness.platform : 'macos';
  const absent = readiness.state.kind === 'absent';
  const systemKey = systemCaptionKey(readiness.state);
  const dockLabel = tAttention('dockLabel', { platform });

  const onOff = [
    { value: true, label: t('toggleOn') },
    { value: false, label: t('toggleOff') },
  ];

  const sendTest = async () => {
    setTest('sending');
    const result = await sendAttentionTest(
      { systemNotification: values.systemNotification, dock: values.dock },
      { title: tNotice('test.title'), body: tNotice('test.body') },
    );
    setTest(result);
    await readiness.refresh();
  };

  const testCaption =
    test === 'sent' ? tAttention('testSent', { platform })
      : test === 'blocked' ? tAttention('testBlocked', { platform })
        : test === 'nothing' ? tAttention('testNothing', { dock: dockLabel })
          : test === 'unavailable' || absent ? tAttention('appOnly')
            : tAttention('testCaption', { platform });

  return (
    <SettingsGroup
      label={tAttention('groupLabel', { platform })}
      testId="app-settings-agent-attention"
      trailing={
        agentAttentionChanged(values) ? (
          <Chip
            size="sm"
            data-testid="app-settings-agent-attention-reset"
            onClick={resetAllAgentAttention}
            hoverInk="strong"
            hoverSurface="lift"
            className="border-transparent focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-[color:var(--color-indigo-focus-ring)]"
          >
            {tAttention('reset')}
          </Chip>
        ) : null
      }
    >
      <AttentionMomentRow
        setting="waiting"
        settingId="attention-waiting"
        label="waitingLabel"
        caption="waitingCaption"
        value={values.waiting}
        options={onOff}
      />
      <AttentionMomentRow
        setting="finished"
        settingId="attention-finished"
        label="finishedLabel"
        caption="finishedCaption"
        value={values.finished}
        options={onOff}
      />
      <AttentionMomentRow
        setting="failed"
        settingId="attention-failed"
        label="failedLabel"
        caption="failedCaption"
        value={values.failed}
        options={onOff}
      />
      <SettingsRow
        settingId="attention-system-notification"
        testId="app-settings-attention-system-notification"
        label={tAttention('systemLabel')}
        caption={tAttention(systemKey, { platform })}
        captionTone={systemKey === 'systemUnavailable' ? 'warning' : 'neutral'}
        control={
          <SegmentedControl
            ariaLabel={tAttention('systemLabel')}
            testId="app-settings-attention-system-notification-switch"
            value={values.systemNotification}
            onChange={(next) => writeAgentAttention('systemNotification', next)}
            options={onOff}
          />
        }
      />
      <SettingsRow
        settingId="attention-dock"
        testId="app-settings-attention-dock"
        label={dockLabel}
        caption={tAttention('dockCaption', { platform })}
        control={
          <SegmentedControl
            ariaLabel={dockLabel}
            testId="app-settings-attention-dock-switch"
            value={values.dock}
            onChange={(next) => writeAgentAttention('dock', next)}
            options={onOff}
          />
        }
      />
      <SettingsRow
        settingId="attention-test"
        testId="app-settings-attention-test"
        label={tAttention('testLabel')}
        caption={testCaption}
        captionTone={test === 'blocked' ? 'warning' : 'neutral'}
        control={
          <>
            <span role="status" className="sr-only" data-testid="app-settings-attention-test-status">
              {test && test !== 'sending' ? testCaption : ''}
            </span>
            <Chip
              size="lg"
              tone="secondary"
              data-testid="app-settings-attention-test-send"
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
