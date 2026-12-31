import { changedWords, type WordRun } from '@/shared/lib/changed-words';
import type { MarkdownNode } from '@/shared/lib/library/citation-tree';

export interface DrawnEdit {
  passage: string;
  replacement: string;
  /** No press would write it as it stands: its new words are marked `data-withheld`. */
  isWithheld?: boolean;
}

const ELEMENT = { removed: 'del', added: 'ins' } as const;

/** Words of a file as its reader sees them: code apart, other marks as they are written. */
const inline = (text: string): MarkdownNode[] => text.split(/(`[^`\n]+`)/).filter(Boolean)
  .map((part) => (/^`[^`]+`$/.test(part) ? { type: 'inlineCode', value: part.slice(1, -1) } : { type: 'text', value: part }));

const drawnRun = ({ text, is }: WordRun, isWithheld = false): MarkdownNode[] => (is === 'same' ? inline(text)
  : [{ type: 'edited', data: { hName: ELEMENT[is], ...(isWithheld && is === 'added' ? { hProperties: { 'data-withheld': '' } } : {}) }, children: inline(text) }]);

/** A code word cut by the comparison would leave a lone backtick, so such an edit is drawn as two whole texts. */
const cutsCode = (runs: readonly WordRun[]) => runs.some(({ text }) => (text.match(/`/g)?.length ?? 0) % 2 === 1);

export function drawnEdit({ passage, replacement, isWithheld }: DrawnEdit): MarkdownNode[] {
  const runs = changedWords(passage, replacement);
  if (runs !== null && !cutsCode(runs)) return runs.flatMap((run) => drawnRun(run, isWithheld));
  return [...drawnRun({ text: passage, is: 'removed' }), { type: 'text', value: ' ' }, ...drawnRun({ text: replacement, is: 'added' }, isWithheld)];
}

/** The part of `node` from `start` to `end` of the file; a node cut through its own marks gives the words as written. */
function slice(node: MarkdownNode, source: string, start: number, end: number): MarkdownNode[] {
  const [from, to] = [node.position!.start.offset!, node.position!.end.offset!];
  if (from >= start && to <= end) return [node];
  return to <= start || from >= end ? [] : inline(source.slice(Math.max(from, start), Math.min(to, end)));
}

/** `block` with those of `edits` that stand in its part of `source` drawn in place, and which they are; `null` when none does. O(edits × children). */
export function drawEdits(block: MarkdownNode, source: string, edits: readonly DrawnEdit[]): { block: MarkdownNode; drawn: readonly DrawnEdit[] } | null {
  const [from, to] = [block.position?.start.offset, block.position?.end.offset];
  if (from === undefined || to === undefined || !block.children?.every(({ position }) => position?.start.offset !== undefined && position.end.offset !== undefined)) return null;
  const own = source.slice(from, to);
  const placed = edits.map((edit) => ({ edit, at: from + own.indexOf(edit.passage) })).filter(({ at }) => at >= from).sort((a, b) => a.at - b.at);
  if (placed.length === 0) return null;
  const children: MarkdownNode[] = [];
  let done = from;
  for (const { edit, at } of placed) {
    children.push(...block.children.flatMap((child) => slice(child, source, done, at)), ...drawnEdit(edit));
    done = at + edit.passage.length;
  }
  children.push(...block.children.flatMap((child) => slice(child, source, done, to)));
  return { block: { ...block, children }, drawn: placed.map(({ edit }) => edit) };
}
