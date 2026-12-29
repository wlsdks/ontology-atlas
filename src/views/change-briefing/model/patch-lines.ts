export interface PatchLine {
  /** `gap` stands for lines left out before a shown one; its text is the heading the next lines stand under, or ''. */
  kind: 'same' | 'added' | 'removed' | 'gap';
  text: string;
  /** Its number in the file now, or in the file before for a removed line; a gap has none. */
  number?: number;
}

/** One changed part of a file. */
interface PatchPart {
  /** The nearest line above the part that Git takes for a heading, as in `import {`. */
  above: string;
  lines: PatchLine[];
}

const KINDS: Readonly<Record<string, PatchLine['kind']>> = { ' ': 'same', '+': 'added', '-': 'removed' };
const PART_START = /^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@ ?(.*)$/;
const gap = (heading: string): PatchLine => ({ kind: 'gap', text: heading.trim() });

/** The parts of a unified diff of one file, without its headers. O(length). */
function patchParts(patch: string): PatchPart[] {
  const parts: PatchPart[] = [];
  let [before, now] = [1, 1];
  for (const line of patch.split('\n')) {
    const start = PART_START.exec(line);
    if (start) {
      [before, now] = [Number(start[1]), Number(start[2])];
      parts.push({ above: start[3] ?? '', lines: [] });
      continue;
    }
    const kind = KINDS[line.charAt(0)];
    if (!kind) continue;
    parts.at(-1)?.lines.push({ kind, text: line.slice(1).replace(/\r$/, ''), number: kind === 'removed' ? before : now });
    if (kind !== 'added') before += 1;
    if (kind !== 'removed') now += 1;
  }
  return parts;
}

/** Every line of the diff in order, a gap between two parts. */
export function patchLines(patch: string): PatchLine[] {
  return patchParts(patch).flatMap((part, at) => (at === 0 ? part.lines : [gap(part.above), ...part.lines]));
}

/** What a diff without a changed line did to the file. */
export function changeWithoutLines(patch: string): 'added' | 'removed' | 'other' {
  if (/^new file mode /m.test(patch)) return 'added';
  return /^deleted file mode /m.test(patch) ? 'removed' : 'other';
}

/** A line that brings names in from another file; one that passes them on (`export … from`, `pub use`) is what the file offers. */
const IMPORT = /^\s*(?:import\b(?!\()|from\s+\S+\s+import\b|use\s+[\w:{]|#\s*include\b|using\s+(?:static\s+)?[\w.]+\s*;|package\s+[\w.]+\s*;?\s*$|(?:const|let|var)\s+[^=]+=\s*require\()/;
const opened = (text: string) => (text.match(/[({]/g)?.length ?? 0) - (text.match(/[)}]/g)?.length ?? 0);

/** Where the first change outside the part's imports is, or -1. O(length). */
function firstChangeOutsideImports({ above, lines }: PatchPart): number {
  let depth = IMPORT.test(above) ? Math.max(0, opened(above)) : 0;
  return lines.findIndex(({ kind, text }) => {
    if (text.trim() === '') return false;
    // A list of names over several lines is indented until the line that closes it.
    if (depth > 0 && /^[\s)}]/.test(text)) {
      depth = Math.max(0, depth + opened(text));
      return false;
    }
    depth = IMPORT.test(text) ? Math.max(0, opened(text)) : 0;
    return depth === 0 && !IMPORT.test(text) && kind !== 'same';
  });
}

const isChange = ({ kind }: PatchLine) => kind === 'added' || kind === 'removed';

/**
 * The first `most` lines, less a last change cut among its removed lines: without what replaces them
 * they read as a deletion. It stays when it is the only change there, or when so little would be left
 * that the preview said nothing. O(length).
 */
function cutBetweenChanges(lines: PatchLine[], most: number): PatchLine[] {
  const shown = lines.slice(0, most);
  const next = lines[most];
  if (shown.at(-1)?.kind !== 'removed' || !next || !isChange(next)) return shown;
  const before = shown.findLastIndex((line) => line.kind !== 'removed');
  const lastChange = shown.slice(0, before + 1).findLastIndex(isChange);
  return lastChange + 1 < most / 3 ? shown : shown.slice(0, lastChange + 1);
}

/** Lines kept above the first change a preview shows. */
const LINES_ABOVE = 2;

/**
 * At most `most` lines that say what the change does: all of a short diff, else from the first change
 * outside the imports, or from the start when nothing else changed. O(length).
 */
export function previewLines(patch: string, most: number): PatchLine[] {
  const whole = patchLines(patch);
  if (whole.length <= most) return whole;
  const parts = patchParts(patch);
  for (const [at, part] of parts.entries()) {
    const change = firstChangeOutsideImports(part);
    if (change < 0) continue;
    const from = Math.max(0, change - LINES_ABOVE);
    const rest = [{ ...part, lines: part.lines.slice(from) }, ...parts.slice(at + 1)];
    const lines = cutBetweenChanges(rest.flatMap(({ above, lines }, next) => (next === 0 ? lines : [gap(above), ...lines])), most);
    if (at === 0 && from === 0) return lines;
    // Past the part's start another heading may stand between it and the first line shown.
    return [gap(from === 0 ? part.above : ''), ...lines];
  }
  return cutBetweenChanges(whole, most);
}

export const shownCount = (lines: readonly PatchLine[]) => lines.filter((line) => line.kind !== 'gap').length;
