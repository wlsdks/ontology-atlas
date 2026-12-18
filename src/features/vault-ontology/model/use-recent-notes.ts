import type { DatedBy } from '@/shared/lib/open-vault/evidence-protocol';
import { recentNotesOfOpenVault } from '@/shared/lib/open-vault/tauri-open-vault-evidence';
import { useGitAnswer, type GitQuestion } from './git-answers';

const NONE: readonly string[] = [];

function recentNotes(datedBy: DatedBy): GitQuestion<readonly string[]> {
  return {
    key: `recent-notes:${datedBy}`,
    async ask(at, look, folder) {
      const reply = await recentNotesOfOpenVault(at, look, Date.now(), datedBy);
      if (reply.answer === 'history-moving') return 'moving';
      const { docs } = folder.manifest;
      return { value: reply.notes.flatMap((note) => docs[note]?.slug ?? []) };
    },
    isSame: (shown, next) => shown.length === next.length && shown.every((slug, at) => slug === next[at]),
  };
}

const QUESTIONS: Readonly<Record<DatedBy, GitQuestion<readonly string[]>>> = {
  commit: recentNotes('commit'),
  file: recentNotes('file'),
};

/**
 * The slugs of the notes changed within the last week, the newest first, judged by Rust; none, and
 * nothing asked, while `isShown` is false.
 */
export function useRecentNotes(datedBy: DatedBy, isShown = true): readonly string[] {
  return useGitAnswer(isShown ? QUESTIONS[datedBy] : null).value ?? NONE;
}
