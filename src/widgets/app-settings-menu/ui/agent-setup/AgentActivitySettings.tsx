import { useId } from 'react';
import { useTranslations } from 'use-intl';

import { AGENT_NOTIFICATION_KINDS } from '@/shared/lib/agent-activity/agent-notifications';
import {
  useAgentActivityStatusEnabled,
  useAgentNotificationsEnabled,
  useMutedAgentNotificationKinds,
  writeAgentActivityStatus,
  writeAgentNotificationsEnabled,
  writeMutedAgentNotificationKinds,
} from '@/shared/lib/preferences/agent-activity-preferences';
import { SegmentSwitch, SettingsGroup, SettingsRow } from '../settings-primitives';
import { cn } from '@/shared/lib/cn';
import { controlClass } from '@/shared/ui/control-class';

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

const EVENT_LABEL_KEY: Readonly<Record<(typeof AGENT_NOTIFICATION_KINDS)[number], string>> = {
  'task-start': 'event.taskStart',
  'task-end': 'event.taskEnd',
  'domain-added': 'event.domainAdded',
  'domain-removed': 'event.domainRemoved',
  'bridge-inserted': 'event.bridgeInserted',
  'vault-problem': 'event.vaultProblem',
};
