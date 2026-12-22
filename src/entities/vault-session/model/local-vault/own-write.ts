import type { LocalVaultActions } from '../vault-provider/local-vault-context';

const slugOf = (path: string) => path.replace(/\.md$/, '');

/**
 * A write to the open folder that another part of the app makes, such as a commit: `paths` are kept
 * out of the notice about changes made outside. Marked before the write, as the folder may be read
 * again while it runs; a document it did not touch, or a write that fails, is reported as before.
 */
export async function ownWrite<Result>(
  { markSelfWrite, unmarkSelfWrite }: Pick<LocalVaultActions, 'markSelfWrite' | 'unmarkSelfWrite'>,
  paths: readonly string[],
  write: () => Promise<Result>,
  touchedBy: (result: Result) => readonly string[] | null | undefined,
): Promise<Result> {
  let touched: ReadonlySet<string> = new Set();
  for (const path of paths) markSelfWrite(slugOf(path));
  try {
    const result = await write();
    touched = new Set(touchedBy(result) ?? []);
    return result;
  } finally {
    for (const path of paths) if (!touched.has(path)) unmarkSelfWrite(slugOf(path));
  }
}
