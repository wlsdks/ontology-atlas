import { useEffect, useMemo, useState } from 'react';

import { useGitAnswer, useOpenFolderRoot, type GitQuestion } from '@/features/vault-ontology';
import { call } from '@/shared/lib/atlas-client/call';
import type { MergedSinceLook, MergedSinceRead, WhichLook } from '@/shared/contract/git';
import { lookAtGitAgain } from '@/shared/lib/open-vault/git-look';
import { gitReleaseSpan, type ChangeBriefing } from '@/shared/lib/git/tauri-change-briefing';

const mergedSince = (vaultPath: string, projectSlug: string, which: WhichLook): GitQuestion<MergedSinceRead> => ({
  key: `merged-since:${which}:${projectSlug}`,
  async ask() {
    const reply = await call('merged_since', { vaultPath, projectSlug, which });
    if (reply.kind === 'failed') throw new Error(reply.failure.code);
    return { value: reply.value };
  },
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

/**
 * What was merged since the person last looked, asked again whenever Git may have moved. `project` is
 * `null` where Merged reads a repository picked beside the folder, which has no bookmark.
 */
export function useSinceLook(root: string | null, project: string | null, which: WhichLook): SinceLook {
  const vaultPath = useOpenFolderRoot();
  const question = useMemo(() => (vaultPath === null || root === null || project === null ? null : mergedSince(vaultPath, project, which)), [vaultPath, root, project, which]);
  const { value, status } = useGitAnswer(question);
  const look = value?.kind === 'read' ? value.since : null;
  const start = look?.start.kind === 'kept' ? look.start : null;
  const [attempt, setAttempt] = useState(0);
  const { snapshot, base } = start ?? {};
  const tip = look?.tip;
  const key = snapshot && base && tip ? JSON.stringify([root, project, snapshot, base, tip, attempt]) : null;
  const list = JSON.stringify([root, project, base, attempt]);
  const [read, setRead] = useState<{ key: string; list: string; look: MergedSinceLook; data: ChangeBriefing | null } | null>(null);
  useEffect(() => {
    if (key === null || look === null || root === null || project === null || !snapshot || !base || !tip) return;
    let cancelled = false;
    void gitReleaseSpan(root, project, snapshot, base, tip).then(
      (data) => { if (!cancelled) setRead({ key, list, look, data }); },
      () => { if (!cancelled) setRead({ key, list, look, data: null }); },
    );
    return () => { cancelled = true; };
  }, [key, list, look, root, project, snapshot, base, tip]);
  if (question === null) return NONE;
  if (!look) return value === null && status !== 'unreadable' ? READING : NONE;
  /* Newer merges join the list once they are read; until then it stands whole, with the tip it was read at. */
  const current = key !== null && read !== null && (read.key === key || (read.list === list && read.data !== null)) ? read : null;
  return {
    kind: 'read',
    look: current === null || current.key === key ? look : current.look,
    changes: key === null ? null : { data: current?.data ?? null, error: current !== null && current.data === null, loading: current === null },
    refresh: () => { lookAtGitAgain(); setAttempt((count) => count + 1); },
  };
}
