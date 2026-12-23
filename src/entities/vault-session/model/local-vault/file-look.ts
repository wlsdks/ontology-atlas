import { seenAt } from './copy-into-sources';

/** One look at a file: its exact text, or why it could not be read, told when the look is used. */
export type FileLook = { text: string } | { failure: unknown };

/** Looks at the file at `path`, as a question about it opens. Never rejects. */
export async function lookAtFile(root: FileSystemDirectoryHandle | null, path: string): Promise<FileLook> {
  try {
    if (!root) throw new Error('no-open-folder');
    const seen = await seenAt(root, path);
    if (!seen || !('text' in seen)) throw new Error(`${path} is not a UTF-8 text file`);
    return { text: seen.text };
  } catch (failure) {
    return { failure };
  }
}

/** The text a look held; throws why there is none. */
export function textLookedAt(look: FileLook): string {
  if ('failure' in look) throw look.failure;
  return look.text;
}

/**
 * Whether the file at `path` still is what a write left there (`null`: no file), so undoing that
 * write can still succeed. A file that cannot be read now may be read later, so it counts as left.
 */
export async function isStillAsLeft(root: FileSystemDirectoryHandle | null, path: string, left: string | null): Promise<boolean> {
  if (!root) return true;
  try {
    const now = await seenAt(root, path);
    return now === null ? left === null : 'text' in now && now.text === left;
  } catch {
    return true;
  }
}
