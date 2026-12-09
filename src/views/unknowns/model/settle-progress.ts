import type { RecordedUnknown } from '@/shared/lib/vault-folder/native-vault/tauri-recorded-unknowns';

/**
 * How many of the sent lines a running turn has reached: a line counts once the agent reported
 * writing its document, by file (`capabilities/a.md`) or by concept tool (`capabilities/a`).
 * O(s + w) for s sent lines and w written names.
 */
export function settleProgress(sent: readonly RecordedUnknown[], written: readonly string[]): number {
  const touched = new Set<string>();
  for (const name of written) touched.add(name.endsWith('.md') ? name.slice(0, -3) : name);
  let done = 0;
  for (const row of sent) if (touched.has(row.slug)) done += 1;
  return done;
}
