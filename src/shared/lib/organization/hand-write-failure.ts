/**
 * How a hand write's command fails (`docs/features/organization.md`, "Making, changing and removing by hand"): with the
 * string `organization-hand-<code>` or `organization-hand-<code>: <detail>`, or with
 * `organization-file-changed` when the folder moved under the write and the call may be made again.
 * Each form turns a code into its own sentence beside its own field.
 */

const HAND_PREFIX = 'organization-hand-';
export const FILE_CHANGED = 'organization-file-changed';

/** The failure as the text a command rejected with. */
export function rawFailure(error: unknown): string {
  if (typeof error === 'string') return error;
  if (error instanceof Error) return error.message;
  return String(error);
}

/** Whether the folder moved under the write: the call may be made again. */
export function isFileChanged(error: unknown): boolean {
  const raw = rawFailure(error);
  return raw === FILE_CHANGED || raw.startsWith(`${FILE_CHANGED}:`);
}

/** A hand refusal's code (`title-taken`) and its machine detail; `null` for any other failure. */
export function handRefusalOf(error: unknown): { code: string; detail: string } | null {
  const raw = rawFailure(error);
  if (!raw.startsWith(HAND_PREFIX)) return null;
  const rest = raw.slice(HAND_PREFIX.length);
  const split = rest.indexOf(':');
  return split < 0 ? { code: rest, detail: '' } : { code: rest.slice(0, split), detail: rest.slice(split + 1).trim() };
}

/**
 * Runs a hand write, and once more if the folder changed under the first call: a change that
 * lands between the read and the write is not the person's to resolve. A second change refuses.
 */
export async function withOneRetry<T>(write: () => Promise<T>): Promise<T> {
  try {
    return await write();
  } catch (error) {
    if (!isFileChanged(error)) throw error;
    return write();
  }
}
