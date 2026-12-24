import { useGitAnswer, type GitQuestion } from '@/features/vault-ontology';
import type { StaleNote } from '@/shared/lib/open-vault/evidence-protocol';
import { staleNotesOfOpenVault } from '@/shared/lib/open-vault/tauri-open-vault-evidence';

type StaleNotes = ReadonlyMap<string, StaleNote>;

const STALE_NOTES: GitQuestion<StaleNotes> = {
  key: 'stale-notes',
  async ask(at, look) {
    const reply = await staleNotesOfOpenVault(at, look);
    if (reply.answer === 'history-moving') return 'moving';
    if (reply.answer !== 'stale-notes') return 'unreadable';
    return { value: new Map(reply.notes.map((note) => [note.slug, note])) };
  },
  isSame: (shown, next) => JSON.stringify([...shown]) === JSON.stringify([...next]),
};

/** Each stale document with every cited file that changed after it, by slug; asked only while `isNeeded`. */
export function useStaleNotes(isNeeded: boolean): { notes: StaleNotes | null; isRead: boolean } {
  const { value, status } = useGitAnswer(isNeeded ? STALE_NOTES : null);
  return { notes: value, isRead: value !== null || status === 'unreadable' };
}
