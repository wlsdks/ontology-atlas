import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { useTranslations } from 'use-intl';

import { useLocalVaultState, useVaultSessionIdentityScope } from '@/entities/vault-session';
import { activityEntriesOf } from '@/shared/lib/agent-activity/agent-activity-log';
import { deriveAgentWorkSessions } from '@/shared/lib/agent-activity/agent-work-session';
import { chatWaits } from '@/shared/lib/agent-chat/chat-waits';
import type { ObservedRunsStore } from '@/shared/lib/agent-runs/observed-runs';
import { openProjectNameAt } from '@/shared/lib/projects-folder/open-project-names';
import { getTauriVaultRootPath } from '@/shared/lib/vault-folder/native-vault/tauri-vault-runtime';

import {
  attentionBridgeAvailable,
  readAttentionReadiness,
  requestWindowAttention,
  sendNotification,
  windowFocused,
} from './attention-bridge';
import { EMPTY_ATTENTION_LEDGER, nextAttention, type AttentionAlert, type AttentionMoment } from './attention-moments';
import { attention, finishedAfter } from './attention-switches';
import { observeChatWaits, observeHostedRuns, observeLogSessions } from './attention-sources';

/** A log session ends after five quiet minutes; this is how often that is re-judged. */
const LOG_TICK_MS = 30_000;

export interface AttentionNoticeCopy {
  title: string;
  body: string;
}

/** A log session ends when the agent stops writing, which is all the log can say: not that its task is done. */
function copyKeyOf(alert: Pick<AttentionAlert, 'moment' | 'source'>): string {
  return alert.source === 'log' && alert.moment === 'finished' ? 'quiet' : alert.moment;
}

export function useAttentionNoticeCopy(): (alert: Pick<AttentionAlert, 'moment' | 'agent' | 'folderName' | 'source'>) => AttentionNoticeCopy {
  const t = useTranslations('agentAttention.notice');
  return (alert) => {
    const agent = alert.agent ?? t('unknownAgent');
    const key = copyKeyOf(alert);
    return {
      title: t(`${key}.title`, { agent }),
      body: alert.folderName ? t(`${key}.body`, { folder: alert.folderName }) : t(`${key}.bodyNoFolder`),
    };
  };
}

/** Raises each alert by the deliveries the person keeps on; a window that has focus by now gets none. */
async function deliver(
  alerts: readonly AttentionAlert[],
  copyOf: (alert: AttentionAlert) => AttentionNoticeCopy,
  delivery: { systemNotification: boolean; dock: boolean },
): Promise<void> {
  if (await windowFocused()) return;
  const readiness = delivery.systemNotification ? await readAttentionReadiness() : null;
  const canNotify = readiness?.kind === 'ready' && readiness.readiness.notifications === 'available';
  for (const alert of alerts) {
    if (canNotify) {
      const { title, body } = copyOf(alert);
      await sendNotification(title, body);
    }
  }
  if (delivery.dock && alerts.length > 0) {
    await requestWindowAttention(alerts.some((alert) => alert.moment === 'waiting'));
  }
}

/**
 * Watches the app session's agent runs, the mounted conversations' open requests and the open
 * folder's activity log, and tells the person of each moment while the window is in the
 * background. Inert outside the installed app.
 */
export function useAgentAttentionWatch(store: ObservedRunsStore): void {
  const snapshot = useSyncExternalStore(store.subscribe, store.read, store.readServer);
  const waits = useSyncExternalStore(chatWaits.subscribe, chatWaits.read, chatWaits.readServer);
  const { agentActivityLog, handle } = useLocalVaultState('agentActivityLog', 'handle');
  const scope = useVaultSessionIdentityScope();
  const copyOf = useAttentionNoticeCopy();
  const [nowMs, setNowMs] = useState(() => Date.now());
  const ledgerRef = useRef(EMPTY_ATTENTION_LEDGER);
  const desktop = attentionBridgeAvailable();

  useEffect(() => {
    if (!desktop) return;
    const timer = window.setInterval(() => setNowMs(Date.now()), LOG_TICK_MS);
    return () => window.clearInterval(timer);
  }, [desktop]);

  const tasks = useMemo(() => {
    if (!desktop) return [];
    const folderName = openProjectNameAt(handle && getTauriVaultRootPath(handle)) ?? handle?.name ?? null;
    const sessions = deriveAgentWorkSessions(activityEntriesOf(agentActivityLog), nowMs);
    return [
      ...observeHostedRuns(snapshot, { scope, name: folderName }),
      ...observeChatWaits(waits),
      ...observeLogSessions(sessions, folderName),
    ];
  }, [agentActivityLog, desktop, handle, nowMs, scope, snapshot, waits]);

  const latestCopy = useRef(copyOf);
  useEffect(() => {
    latestCopy.current = copyOf;
  });

  useEffect(() => {
    if (!desktop) return;
    const moments = new Set<AttentionMoment>(
      (['waiting', 'finished', 'failed'] as const).filter((moment) => attention[moment].read()),
    );
    const focused = document.hasFocus() && document.visibilityState === 'visible';
    const { ledger, alerts } = nextAttention(ledgerRef.current, tasks, { focused, moments, finishedAfterMs: finishedAfter.read() * 60_000 });
    ledgerRef.current = ledger;
    if (alerts.length === 0) return;
    void deliver(alerts, latestCopy.current, { systemNotification: attention.systemNotification.read(), dock: attention.dock.read() });
  }, [desktop, tasks]);
}
