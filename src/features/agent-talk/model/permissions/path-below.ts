/** Either separator: an agent on Windows names paths with `\`, and some tools mix the two. */
export const PATH_SEPARATOR = /[\\/]/;

/** The root without the separators it may end with, of either kind. */
export function trimRoot(root: string): string {
  return root.replace(/[\\/]+$/, '');
}

/**
 * The segments of `path` below `root`, or null when it is not `root` or below it; `[]` is the root
 * itself. Either separator follows the root, and the root may end with either.
 */
export function segmentsBelow(root: string, path: string): string[] | null {
  const trimmed = trimRoot(root);
  if (!trimmed) return null;
  if (path === trimmed || trimRoot(path) === trimmed) return [];
  if (!path.startsWith(`${trimmed}/`) && !path.startsWith(`${trimmed}\\`)) return null;
  return path.slice(trimmed.length + 1).split(PATH_SEPARATOR).filter(Boolean);
}

/** What macOS opens as other letters although their lower case is their own: a long s and the ligatures. */
const WRITTEN_OUT = /[\u017f\ufb00-\ufb06]/g;

/** A folder name as the file system compares it on macOS and Windows: composed, any letter case. */
export function foldedSegment(segment: string): string {
  return segment.normalize('NFC').toLowerCase().replace(WRITTEN_OUT, (letter) => letter.normalize('NFKC'));
}
