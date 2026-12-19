import type { SaveOver } from '@/shared/lib/vault-folder/native-vault/vault-edit-protocol';

/**
 * What the app's writer answers instead of writing over, or removing, a file that is not what `over`
 * states (`src-tauri/src/vault/write.rs`), or `null`; `held` is `null` while there is no file.
 */
export function saveConflict(path: string, over: SaveOver, held: { bytes: Uint8Array; modifiedMs: number } | null): string | null {
  if (over === undefined) throw new Error('invalid args `over`: missing required key');
  const isText = (text: string) => held !== null && Buffer.from(text, 'utf8').equals(Buffer.from(held.bytes));
  const asStated =
    over === 'newFile' ? held === null
    : over === 'uncheckedAppRecord' ? path.startsWith('.ontology-atlas/')
    : 'text' in over ? isText(over.text)
    : held !== null && Math.floor(over.readAt) === held.modifiedMs;
  if (asStated) return null;
  const expected = typeof over === 'object' && 'readAt' in over ? over.readAt : null;
  return `Vault conflict: "${path}" was modified externally (changed on disk) between read and write. expectedMtime=${expected} currentMtime=${held?.modifiedMs ?? null}.`;
}
