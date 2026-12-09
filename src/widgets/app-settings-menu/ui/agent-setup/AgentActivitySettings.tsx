import { useId, useState } from 'react';
import { BellRing } from 'lucide-react';
import { useTranslations } from 'use-intl';

import {
  sendAttentionTest,
  useAttentionReadiness,
  type AttentionReadinessState,
  type AttentionTestResult,
} from '@/features/agent-attention';

import { AGENT_NOTIFICATION_KINDS } from '@/shared/lib/agent-activity/agent-notifications';
import {
  agentAttentionChanged,
  resetAllAgentAttention,
  useAgentAttention,
  writeAgentAttention,
  useAgentActivityStatusEnabled,
  useAgentNotificationsEnabled,
  useMutedAgentNotificationKinds,
  writeAgentActivityStatus,
  writeAgentNotificationsEnabled,
  writeMutedAgentNotificationKinds,
} from '@/shared/lib/preferences/agent-activity-preferences';
import { DETAIL_TOGGLE_CHIP, SegmentSwitch, SettingsGroup, SettingsRow } from '../settings-primitives';
import { cn } from '@/shared/lib/cn';
import { controlClass } from '@/shared/ui/control-class';
import { Chip } from '@/shared/ui/controls/controls';
import { ICON_SIZE } from '@/shared/ui/tokens/icon-size';

export function AgentActivitySettings() {
  const t = useTranslations('nav.settingsMenu');
  const tEvent = useTranslations('agentActivity');
  const statusOn = useAgentActivityStatusEnabled();
  const notificationsOn = useAgentNotificationsEnabled();
  const muted = useMutedAgentNotificationKinds();
  const kindsLabelId = useId();

  const onOff = [
    { value: true, label: t('toggleOn') },
    { value: false, label: t('toggleOff') },
  ];

  return (
    <>
    <SettingsGroup label={t('notifyGroupMap')} testId="app-settings-notify-map">
      <SettingsRow
        settingId="work-in-progress"
        testId="app-settings-agent-status"
        label={t('agentStatusLabel')}
        caption={t('agentStatusCaption')}
        control={
          <SegmentSwitch
            ariaLabel={t('agentStatusLabel')}
            testId="app-settings-agent-status-switch"
            value={statusOn}
            onChange={writeAgentActivityStatus}
            options={onOff}
          />
        }
      />
    </SettingsGroup>
    <SettingsGroup label={t('notifyGroupInbox')} testId="app-settings-notify-inbox">
      <SettingsRow
        settingId="notifications"
        testId="app-settings-agent-notifications"
        label={t('agentNotificationsLabel')}
        caption={t('agentNotificationsCaption')}
        control={
          <SegmentSwitch
            ariaLabel={t('agentNotificationsLabel')}
            testId="app-settings-agent-notifications-switch"
            value={notificationsOn}
            onChange={writeAgentNotificationsEnabled}
            options={onOff}
          />
        }
      />
      {notificationsOn ? (
        <div data-testid="app-settings-agent-notification-kinds" data-setting-id="notification-kinds" className="min-w-0 px-4 py-3">
          <p id={kindsLabelId} className="text-body font-[var(--font-weight-signature)] text-[color:var(--color-text-primary)]">{t('agentNotificationKindsLabel')}</p>
          <div role="group" aria-labelledby={kindsLabelId} className="mt-2 flex flex-wrap gap-1.5">
            {AGENT_NOTIFICATION_KINDS.map((kind) => (
              <KindChip
                key={kind}
                kind={kind}
                on={!muted.has(kind)}
                label={tEvent(EVENT_LABEL_KEY[kind])}
                onToggle={(on) => {
                  const next = new Set(muted);
                  if (on) next.add(kind);
                  else next.delete(kind);
                  writeMutedAgentNotificationKinds(next);
                }}
              />
            ))}
          </div>
        </div>
      ) : null}
    </SettingsGroup>
    <AgentAttentionSettings />
    </>
  );
}

/**
 * One kind the inbox keeps or drops. Its state is a shape, not a hue: a kept kind is a filled check
 * in a solid frame, a dropped one an empty box in a dashed frame, so it reads the same without colour.
 */
function KindChip({
  kind,
  on,
  label,
  onToggle,
}: {
  kind: string;
  on: boolean;
  label: string;
  /** Called with the state before the press. */
  onToggle: (on: boolean) => void;
}) {
  return (
    <button
      type="button"
      aria-pressed={on}
      data-testid={`app-settings-agent-kind-${kind}`}
      data-kind-state={on ? 'on' : 'off'}
      onClick={() => onToggle(on)}
      className={controlClass({
        shape: 'chip',
        size: 'md',
        tone: on ? 'strong' : 'default',
        hoverInk: on ? 'none' : 'secondary',
        className: cn(
          'gap-1.5',
          on
            ? 'border-[color:var(--color-border-strong)] bg-[color:var(--color-overlay-2)]'
            : 'border-dashed border-[color:var(--color-border-strong)] bg-transparent',
        ),
      })}
    >
      <svg aria-hidden width={12} height={12} viewBox="0 0 12 12" className="flex-none">
        {on ? (
          <>
            <rect x="0" y="0" width="12" height="12" rx="3" fill="var(--color-text-primary)" />
            <path d="M3.2 6.2 5.1 8.1 8.9 4" fill="none" stroke="var(--color-panel)" strokeWidth={1.6} strokeLinecap="round" strokeLinejoin="round" />
          </>
        ) : (
          <rect x="0.75" y="0.75" width="10.5" height="10.5" rx="2.5" fill="none" stroke="var(--color-text-quaternary)" strokeWidth={1.5} />
        )}
      </svg>
      {label}
    </button>
  );
}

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
        <SegmentSwitch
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
function AgentAttentionSettings() {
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
          <SegmentSwitch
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
          <SegmentSwitch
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

const EVENT_LABEL_KEY: Readonly<Record<(typeof AGENT_NOTIFICATION_KINDS)[number], string>> = {
  'task-start': 'event.taskStart',
  'task-end': 'event.taskEnd',
  'domain-added': 'event.domainAdded',
  'domain-removed': 'event.domainRemoved',
  'bridge-inserted': 'event.bridgeInserted',
  'vault-problem': 'event.vaultProblem',
};
