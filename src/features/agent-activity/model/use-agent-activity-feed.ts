import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { useLocale } from 'use-intl';

import { freshHeartbeat, heldFolderOf, useLocalVaultState, useVaultIdentityScope } from '@/entities/vault-session';
import {
  forgetLegacyUnscopedReadAt,
  readReadAt,
  writeReadAt,
} from './read-at-storage';
import type { FolderHealthAnswer } from '@/shared/lib/open-vault/graph-protocol';
import { healthOfOpenVault } from '@/shared/lib/open-vault/tauri-open-vault-graph';
import { useVisibleClock } from '@/shared/lib/render-timing/use-visible-clock';
import {
  AGENT_TASK_VISIBLE_WINDOW_MS,
  activeSession,
  deriveAgentWorkSessions,
} from '@/shared/lib/agent-activity/agent-work-session';
import {
  mergeNotices,
  risenVaultProblems,
  type AgentNotificationKind,
  type FolderNotice,
  type VaultProblemCounts,
} from '@/shared/lib/agent-activity/agent-notifications';
import {
  diffVaultShape,
  snapshotVaultShape,
  type VaultShapeNode,
  type VaultShapeSnapshot,
} from '@/shared/lib/agent-activity/vault-shape-events';
import {
  useAgentActivityStatusEnabled,
  useAgentNotificationsEnabled,
  useMutedAgentNotificationKinds,
} from '@/shared/lib/preferences/agent-activity-preferences';
import {
  deriveAgentWorkProjection,
  type AgentLiveWorkInput,
  type AgentWorkProjection,
} from './agent-work-projection';
import { workDecisionsOf } from '@/shared/lib/agent-activity/agent-work';
import { deriveAgentChanges, type AgentChanges } from './agent-changes';
import { activityEntriesOf } from '@/shared/lib/agent-activity/agent-activity-log';

/**
 * One derivation for "what is happening in my folder": the status and the agent changes read the same one, or one says "working" while the other is silent.
 * Sources: `activity.jsonl` (start and end of work, survives a refresh), the manifest snapshot (domains and bridges, so a `(batch)` write is not missed) and the folder's health in Rust (dangling references and cycles).
 * Health reads every document, so it is asked only at work boundaries (once every few minutes), never per poll; the first piece of work only establishes the baseline and raises no problem notification.
 */

const TICK_MS = 30_000;

/**
 * A single "seen up to here": a read flag per notification would accumulate state outside the vault. The external-store grammar is used
 * because reading localStorage during render gives prerender and client different values. The per-vault key lives in `read-at-storage.ts`.
 */
const READ_AT_EVENT = 'ontology-atlas:agent-activity-read';

function subscribeReadAt(onChange: () => void): () => void {
  if (typeof window === 'undefined') return () => undefined;
  window.addEventListener(READ_AT_EVENT, onChange);
  window.addEventListener('storage', onChange);
  return () => {
    window.removeEventListener(READ_AT_EVENT, onChange);
    window.removeEventListener('storage', onChange);
  };
}

const readAtServerSnapshot = () => 0;

function problemCountsOf({ checks, dependencyCyclesPartial }: FolderHealthAnswer): VaultProblemCounts {
  const count = (id: FolderHealthAnswer['checks'][number]['id']) => checks.find((check) => check.id === id)?.count ?? 0;
  return { unresolvedEdges: count('unresolved_edges'), dependencyCycles: count('dependency_cycles'), dependencyCyclesPartial };
}

export interface AgentActivityFeed {
  showStatus: boolean;
  /** The reference time the screen computes "N minutes ago" from, so render never calls `Date.now()`. */
  nowMs: number;
  writing: boolean;
  /** The work the status speaks of. */
  work: AgentWorkProjection;
  lastAt: number | null;
  /** The product name of the agent that identified itself in the last work; the raw id stays in `work.rawAgentName`. Null when unknown. */
  agentName: string | null;
  /** The last target — filled **only when the slug really exists in the manifest.** */
  lastNode: VaultShapeNode | null;
  lastTargetUnnamed: boolean;
  /** The concepts of the open folder by their document, for a name and a kind. */
  conceptOf: (slug: string) => VaultShapeNode | null;
  changes: AgentChanges;
  /** Why the changes may be short of one; empty when every record was read. */
  gaps: AgentChangesGap[];
  /** A person may turn the changes off in Settings. */
  changesEnabled: boolean;
  markAllSeen: () => void;
}

export type AgentChangesGap =
  | { kind: 'unreadable' }
  /** Lines of the agent work log a newer Atlas wrote, which no row stands for. */
  | { kind: 'newerLines'; count: number }
  /** A newer Atlas wrote the heartbeat, so an agent at work now may be missing. */
  | { kind: 'newerHeartbeat' };

/** Part of a record, or all of it, did not read. */
const isShort = (record: { kind: 'read'; damaged: number } | { kind: 'absent' | 'unreadable' } | null | undefined): boolean =>
  record?.kind === 'unreadable' || (record?.kind === 'read' && record.damaged > 0);

/** `isOwnToldElsewhere`: the status leaves `liveWork` out and speaks of what the folder's files tell. */
export function useAgentActivityFeed(liveWork: AgentLiveWorkInput | null = null, isOwnToldElsewhere = false): AgentActivityFeed {
  const { agentActivityLog, agentActivityStatus, agentWork, manifest, status } = useLocalVaultState('agentActivityLog', 'agentActivityStatus', 'agentWork', 'manifest', 'status');
  const locale = useLocale();
  const statusEnabled = useAgentActivityStatusEnabled();
  const changesEnabled = useAgentNotificationsEnabled();
  const mutedKinds = useMutedAgentNotificationKinds() as ReadonlySet<AgentNotificationKind>;

  const vaultScope = useVaultIdentityScope();
  const nowMs = useVisibleClock(TICK_MS);
  const readReadAtForVault = useCallback(() => readReadAt(vaultScope), [vaultScope]);
  const readAt = useSyncExternalStore(
    subscribeReadAt,
    readReadAtForVault,
    readAtServerSnapshot,
  );
  // Clears the pre-scoping global key once; nobody reads it, but leaving it invites "what is this".
  useEffect(forgetLegacyUnscopedReadAt, []);
  const [notices, setNotices] = useState<readonly FolderNotice[]>([]);

  const sessions = useMemo(
    () => deriveAgentWorkSessions(activityEntriesOf(agentActivityLog), nowMs),
    [agentActivityLog, nowMs],
  );
  const work = useMemo(
    () => deriveAgentWorkProjection(agentActivityStatus, sessions, nowMs, isOwnToldElsewhere ? null : liveWork),
    [agentActivityStatus, isOwnToldElsewhere, liveWork, sessions, nowMs],
  );
  const last = sessions.at(-1) ?? null;
  const busy = Boolean(activeSession(sessions));
  /** The id of the work that just **finished** — the moment this value changes is where shape and health are measured. */
  const settledId = last && last.done ? last.id : null;
  const settledEndAt = last && last.done ? last.endAt : null;

  const docs = status === 'loaded' ? manifest?.docs : undefined;
  const identity = status === 'loaded' ? (heldFolderOf(manifest)?.identity ?? null) : null;
  const snapshot = useMemo(
    () => (docs ? snapshotVaultShape(docs, locale) : null),
    [docs, locale],
  );

  const idleSnapshotRef = useRef<VaultShapeSnapshot | null>(null);
  const taskStartSnapshotRef = useRef<VaultShapeSnapshot | null>(null);
  const healthBaselineRef = useRef<VaultProblemCounts | null>(null);
  const reportedSessionRef = useRef<string | null>(null);
  const measuredSessionRef = useRef<string | null>(null);

  // While work is running it **freezes the snapshot from just before** — the current manifest already
  // holds part of that work's result and cannot serve as the comparison basis.
  useEffect(() => {
    if (!snapshot) return;
    if (busy) {
      taskStartSnapshotRef.current ??= idleSnapshotRef.current;
      return;
    }
    idleSnapshotRef.current = snapshot;
  }, [snapshot, busy]);

  useEffect(() => {
    const before = taskStartSnapshotRef.current;
    if (!settledId || settledEndAt === null || !snapshot || !docs) return;
    if (reportedSessionRef.current === settledId) return;
    reportedSessionRef.current = settledId;
    taskStartSnapshotRef.current = null;

    const produced: FolderNotice[] = [];
    if (before) {
      const shape = diffVaultShape(before, snapshot);
      for (const node of shape.domainsAdded) {
        produced.push({ taskId: settledId, id: `${settledId}:domain-added:${node.slug}`, kind: 'domain-added', at: settledEndAt, node });
      }
      for (const node of shape.domainsRemoved) {
        // You cannot fly to a node that is gone — state the name only, with no link.
        produced.push({
          taskId: settledId, id: `${settledId}:domain-removed:${node.slug}`,
          kind: 'domain-removed',
          at: settledEndAt,
          node: null,
          label: node.name,
        });
      }
      for (const node of shape.bridges) {
        produced.push({
          taskId: settledId, id: `${settledId}:bridge:${node.slug}`,
          kind: 'bridge-inserted',
          at: settledEndAt,
          node,
          childCount: node.childCount,
        });
      }
    }
    if (produced.length > 0) {
      // This effect is precisely "external system (the vault on disk) → React state" synchronization.
      // The observation point is a poll, so the render path cannot know it, and it is not a derived
      // value either (it needs the previous snapshot as state). The cascading render happens once, when
      // work ends — measured, once every few minutes.
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setNotices((current) => mergeNotices(produced, current));
    }
  }, [settledId, settledEndAt, snapshot, docs]);

  // Measured once per finished work, at the first revision that stands until Rust answers about it.
  useEffect(() => {
    if (!settledId || settledEndAt === null || identity === null) return;
    if (measuredSessionRef.current === settledId) return;
    let current = true;
    healthOfOpenVault(identity).then((answer) => {
      if (!current) return;
      measuredSessionRef.current = settledId;
      const baseline = healthBaselineRef.current;
      const health = problemCountsOf(answer);
      healthBaselineRef.current = health;
      // "It got sicker" is stated **only when the count rose.** Scolding an already-unhealthy vault at
      // the end of every piece of work is nagging, not notification.
      const problems = baseline ? risenVaultProblems(baseline, health) : null;
      if (!problems) return;
      setNotices((events) =>
        mergeNotices([{ taskId: settledId, id: `${settledId}:problem`, kind: 'vault-problem', at: settledEndAt, node: null, problems }], events));
    }, () => undefined);
    return () => {
      current = false;
    };
  }, [settledId, settledEndAt, identity]);

  const lastAt = work.updatedAt;
  const fresh = lastAt !== null && nowMs - lastAt <= AGENT_TASK_VISIBLE_WINDOW_MS;
  const lastSlug = work.targetSlug;
  const lastNode = lastSlug ? (snapshot?.nodes.get(lastSlug) ?? null) : null;

  const conceptOf = useCallback((slug: string) => snapshot?.nodes.get(slug) ?? null, [snapshot]);
  const changes = useMemo(
    () => deriveAgentChanges({ sessions, notices, decisions: workDecisionsOf(agentWork), heartbeat: freshHeartbeat(agentActivityStatus), mutedKinds, readAt }),
    [sessions, notices, agentWork, agentActivityStatus, mutedKinds, readAt],
  );
  const gaps: AgentChangesGap[] = [];
  if (isShort(agentActivityLog) || isShort(agentWork) || (agentActivityLog?.kind === 'read' && agentActivityLog.newer > 0)) gaps.push({ kind: 'unreadable' });
  if (agentWork.kind === 'read' && agentWork.newer > 0) gaps.push({ kind: 'newerLines', count: agentWork.newer });
  if (agentActivityStatus?.kind === 'newer') gaps.push({ kind: 'newerHeartbeat' });

  const markAllSeen = useCallback(() => {
    // Even if storing is refused, the event marks it seen for the current session.
    writeReadAt(vaultScope, Date.now());
    window.dispatchEvent(new CustomEvent(READ_AT_EVENT));
  }, [vaultScope]);

  // The clock ticks each half minute, so a write just told can be ahead of it; nothing happened in the future.
  const shownNowMs = Math.max(nowMs, lastAt ?? 0, last?.endAt ?? 0);

  return {
    showStatus: statusEnabled && work.mode !== 'idle' && fresh,
    nowMs: shownNowMs,
    writing: work.mode === 'live',
    work,
    lastAt,
    agentName: work.agentName,
    lastNode,
    lastTargetUnnamed: lastAt !== null && lastNode === null,
    conceptOf,
    changes,
    gaps,
    changesEnabled,
    markAllSeen,
  };
}
