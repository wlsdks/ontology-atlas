import { recentNotesOfOpenVault } from '@/shared/lib/open-vault/tauri-open-vault-evidence';
import { useGitAnswer, type GitQuestion } from './git-answers';

const NONE: readonly string[] = [];

const RECENT_NOTES: GitQuestion<readonly string[]> = {
  key: 'recent-notes',
  async ask(at, look, folder) {
    const reply = await recentNotesOfOpenVault(at, look, Date.now());
    if (reply.answer === 'history-moving') return 'moving';
    const { docs } = folder.manifest;
    return { value: reply.notes.flatMap((note) => docs[note]?.slug ?? []) };
  },
  isSame: (shown, next) => shown.length === next.length && shown.every((slug, at) => slug === next[at]),
};

/**
 * The slugs of the notes changed within the last week, the newest first, judged by Rust; `null` until
 * Git has answered, and nothing asked, while `isShown` is false. A note is dated by its last commit, and by its file only
 * when it changed since or Git cannot say: a clone stamps every file with the same moment.
 */
export function useRecentNotes(isShown = true): readonly string[] | null {
  const { value, status } = useGitAnswer(isShown ? RECENT_NOTES : null);
  return value ?? (status === 'unreadable' ? NONE : null);
}
