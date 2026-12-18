import type { NoteText } from '@/shared/lib/open-vault/open-vault-protocol';

import { getTauriInvoke } from './tauri-vault-runtime';

export type { NoteText } from '@/shared/lib/open-vault/open-vault-protocol';

/**
 * Texts a screen holds (a draft, an earlier version, a file it just read), read in Rust as the
 * notes they would be: one answer per text, in order. A note of the open folder is asked of the
 * folder instead. Nothing is read from or written to the disk.
 */
export async function readNoteTexts(texts: readonly string[]): Promise<NoteText[]> {
  if (texts.length === 0) return [];
  const invoke = getTauriInvoke();
  if (!invoke) throw new Error('no-runtime: a note is read only in the installed app');
  return invoke<NoteText[]>('read_note_texts', { texts: [...texts] });
}

export async function readNoteText(text: string): Promise<NoteText> {
  return (await readNoteTexts([text]))[0]!;
}
