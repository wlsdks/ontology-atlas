import type { SaveOver } from '@/shared/lib/vault-folder/native-vault/vault-edit-protocol';

/** `APP_RECORDS` of `src-tauri/crates/granted-vault/src/save_over.rs`; `vault-writes.contract.test.ts` holds the two alike. */
export const APP_RECORDS: readonly string[] = ['.ontology-atlas/agent-activity.json', '.ontology-atlas/map-check-result.json'];

const MAP_CHECK_RESULT = '.ontology-atlas/map-check-result.json';

/** As `app_record` of `src-tauri/crates/granted-vault/src/newer_sidecars.rs` finds it, for a file that parses. */
function isNewer(held: { bytes: Uint8Array } | null): boolean {
  try {
    return (JSON.parse(Buffer.from(held?.bytes ?? []).toString('utf8')) as { v?: unknown }).v as number > 1;
  } catch {
    return false;
  }
}

/**
 * What the app's writer answers instead of writing over, or removing, a file that is not what `over`
 * states (`src-tauri/crates/granted-vault/src/write.rs`), or `null`; `held` is `null` while there is no file.
 */
export function saveConflict(path: string, over: SaveOver, held: { bytes: Uint8Array; modifiedMs: number } | null): string | null {
  if (over === undefined) throw new Error('invalid args `over`: missing required key');
  if (over === 'uncheckedAppRecord' && path === MAP_CHECK_RESULT && isNewer(held)) return `written-by-newer-atlas: ${path}`;
  const isText = (text: string) => held !== null && Buffer.from(text, 'utf8').equals(Buffer.from(held.bytes));
  const asStated =
    over === 'newFile' ? held === null
    : over === 'uncheckedAppRecord' ? APP_RECORDS.includes(path)
    : 'text' in over ? isText(over.text)
    : held !== null && Math.floor(over.readAt) === held.modifiedMs;
  if (asStated) return null;
  const expected = typeof over === 'object' && 'readAt' in over ? over.readAt : null;
  return `Vault conflict: "${path}" was modified externally (changed on disk) between read and write. expectedMtime=${expected} currentMtime=${held?.modifiedMs ?? null}.`;
}
