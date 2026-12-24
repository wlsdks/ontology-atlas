export interface PatchLine {
  /** `gap` stands for the unchanged lines between two parts of the file. */
  kind: 'same' | 'added' | 'removed' | 'gap';
  text: string;
}

const KINDS: Readonly<Record<string, PatchLine['kind']>> = { ' ': 'same', '+': 'added', '-': 'removed' };

/** The lines of a unified diff of one file, without its headers. O(length). */
export function patchLines(patch: string): PatchLine[] {
  const lines: PatchLine[] = [];
  let isInHunk = false;
  for (const line of patch.split('\n')) {
    if (line.startsWith('@@')) {
      if (isInHunk) lines.push({ kind: 'gap', text: '' });
      isInHunk = true;
      continue;
    }
    const kind = isInHunk ? KINDS[line.charAt(0)] : undefined;
    if (kind) lines.push({ kind, text: line.slice(1).replace(/\r$/, '') });
  }
  return lines;
}
