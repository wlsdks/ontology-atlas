import { useEffect, useMemo, useState } from 'react';

import { useGitAnswer, useOpenFolderRoot, type GitQuestion } from '@/features/vault-ontology';
import { call } from '@/shared/lib/atlas-client/call';
import type { MergedSinceLook, MergedSinceRead, WhichLook } from '@/shared/contract/git-history';
import { lookAtGitAgain } from '@/shared/lib/open-vault/git-look';
import { gitReleaseSpan, type ChangeBriefing } from '@/shared/lib/git/tauri-change-briefing';

async function askMergedSince(vaultPath: string, projectSlug: string, which: WhichLook): Promise<MergedSinceRead> {
  const reply = await call('merged_since', { vaultPath, projectSlug, which });
  if (reply.kind === 'failed') throw new Error(reply.failure.code);
  return reply.value;
}

const mergedSince = (vaultPath: string, projectSlug: string, which: WhichLook): GitQuestion<MergedSinceRead> => ({
  key: `merged-since:${which}:${projectSlug}`,
  ask: async () => ({ value: await askMergedSince(vaultPath, projectSlug, which) }),
  isSame: (shown, next) => JSON.stringify(shown) === JSON.stringify(next),
});

/** The changes after the commit last seen, as Merged reads any period. */
interface LookChanges {
  data: ChangeBriefing | null;
  error: boolean;
  loading: boolean;
}

export type SinceLook =
  /** Nothing here keeps a bookmark, or Git could not say: Merged opens as it does without one. */
  | { kind: 'none' }
  | { kind: 'reading' }
  /** `changes` is `null` where the commit last seen is not in the branch, so the dates are read instead. */
  | { kind: 'read'; look: MergedSinceLook; changes: LookChanges | null; refresh: () => void };

const NONE: SinceLook = { kind: 'none' };
const READING: SinceLook = { kind: 'reading' };

/** The span as read, by the commits it was read between. */
interface ReadSpan {
  key: string;
  list: string;
  tip: string;
  data: ChangeBriefing | null;
}

async function readSpan(root: string, project: string, which: WhichLook, vaultPath: string, span: { snapshot: string; base: string; tip: string }) {
  const data = await gitReleaseSpan(root, project, span.snapshot, span.base, span.tip);
  if (data?.status !== 'stale') return { data, tip: span.tip };
  /* The branch moved after the bookmark was read: the same list is asked for as it stands now. */
  const value = await askMergedSince(vaultPath, project, which);
  const start = value.kind === 'read' && value.since.start.kind === 'kept' ? value.since.start : null;
  if (value.kind !== 'read' || start === null || start.base !== span.base) return { data, tip: span.tip };
  return { data: await gitReleaseSpan(root, project, start.snapshot, start.base, value.since.tip), tip: value.since.tip };
}

/**
 * What was merged since the person last looked, asked again whenever Git may have moved. `project` is
 * `null` where Merged reads a repository picked beside the folder, which has no bookmark. `isHeld`
 * leaves the list as it stands while one of its changes is read.
 */
export function useSinceLook(root: string | null, project: string | null, which: WhichLook, isHeld: boolean): SinceLook {
  const vaultPath = useOpenFolderRoot();
  const question = useMemo(() => (vaultPath === null || root === null || project === null ? null : mergedSince(vaultPath, project, which)), [vaultPath, root, project, which]);
  const { value, status } = useGitAnswer(question);
  const look = value?.kind === 'read' ? value.since : null;
  const { snapshot, base } = look?.start.kind === 'kept' ? look.start : {};
  const [attempt, setAttempt] = useState(0);
  const tip = look?.tip;
  const key = snapshot && base && tip ? JSON.stringify([root, project, snapshot, base, tip, attempt]) : null;
  const list = JSON.stringify([root, project, base, attempt]);
  const [read, setRead] = useState<ReadSpan | null>(null);
  /* Newer merges join the list once they are read; until then it stands whole, with the tip it was read at. */
  const stands = read !== null && read.list === list && read.data !== null;
  const waits = isHeld && stands;
  useEffect(() => {
    if (key === null || waits || vaultPath === null || root === null || project === null || !snapshot || !base || !tip) return;
    let cancelled = false;
    void readSpan(root, project, which, vaultPath, { snapshot, base, tip }).then(
      (span) => { if (!cancelled) setRead({ key, list, ...span }); },
      () => { if (!cancelled) setRead({ key, list, tip, data: null }); },
    );
    return () => { cancelled = true; };
  }, [key, list, waits, vaultPath, root, project, which, snapshot, base, tip]);
  if (question === null) return NONE;
  if (!look) return value === null && status !== 'unreadable' ? READING : NONE;
  const current = key !== null && read !== null && (read.key === key || stands) ? read : null;
  return {
    kind: 'read',
    look,
    changes: key === null ? null : { data: current?.data ?? null, error: current !== null && current.data === null, loading: current === null },
    refresh: () => { lookAtGitAgain(); setAttempt((count) => count + 1); },
  };
}
