import type { NoteText } from '@/shared/lib/open-vault/open-vault-protocol';

import { askServeProgram, TEXT_COMMANDS } from '../../scripts/design/look/source-text-program.mjs';

export { TEXT_COMMANDS };

/** Answers a command about a text a screen holds (`TEXT_COMMANDS`) as the native bridge would; a failure is the command's string. */
export async function askTextCommand<T>(command: string, args: Record<string, unknown> = {}): Promise<T> {
  if (!TEXT_COMMANDS.includes(command)) throw new Error(`not a command about a held text: ${command}`);
  const answered = await askServeProgram({ ...args, command });
  if ('error' in answered) throw answered.error;
  return answered.ok as T;
}

/** `vault_edit_check_text` over a folder of `files`, its notes by path: which identities they claim decides. */
export async function checkNoteTextIn(files: Readonly<Record<string, string>>, args: Record<string, unknown>): Promise<string> {
  const answered = await askServeProgram({ ...args, command: 'vault_edit_check_text', uid: crypto.randomUUID(), files });
  if ('error' in answered) throw answered.error;
  return answered.ok as string;
}

/** `text` read as the note it would be. */
export async function noteTextThroughRust(text: string): Promise<NoteText> {
  return (await askTextCommand<NoteText[]>('read_note_texts', { texts: [text] }))[0]!;
}

/** The app's runtime module with only these commands behind it, for `vi.mock` of `tauri-vault-runtime`. */
export async function textCommandRuntime(importOriginal: () => Promise<unknown>) {
  return { ...((await importOriginal()) as object), getTauriInvoke: () => askTextCommand, isTauriVaultRuntime: () => true };
}
