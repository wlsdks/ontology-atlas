const HEADING = /^\s*#{1,6}\s/;
/** A line that is bold and nothing else, which stands where a heading would. */
const BOLD_HEADING = /^\s*(\*\*|__)(?:(?!\1).)+\1\s*:?\s*$/;
const FENCE = /^\s*(`{3,}|~{3,})/;
const ITEM = /^\s*(?:[-*+]|\d+[.)])\s/;
const QUOTED = /^\s*[|>]/;

interface Block { kind: 'heading' | 'paragraph' | 'other'; from: number; to: number }

function blocksOf(lines: readonly string[]): Block[] {
  const blocks: Block[] = [];
  for (let at = 0; at < lines.length; at += 1) {
    const from = at;
    const first = lines[from]!;
    if (first.trim() === '') continue;
    if (HEADING.test(first)) {
      blocks.push({ kind: 'heading', from, to: from + 1 });
      continue;
    }
    const fence = FENCE.exec(first)?.[1];
    if (fence) {
      while (at + 1 < lines.length && !lines[at + 1]!.trim().startsWith(fence)) at += 1;
      at = Math.min(at + 1, lines.length - 1);
      blocks.push({ kind: 'other', from, to: at + 1 });
      continue;
    }
    const isOther = ITEM.test(first) || QUOTED.test(first);
    const goesOn = (line: string) => line.trim() !== '' && (isOther || ![HEADING, FENCE, ITEM, QUOTED].some((kind) => kind.test(line)));
    while (at + 1 < lines.length && goesOn(lines[at + 1]!)) at += 1;
    blocks.push({ kind: isOther ? 'other' : at === from && BOLD_HEADING.test(first) ? 'heading' : 'paragraph', from, to: at + 1 });
  }
  return blocks;
}

/**
 * What an answer opens on: its first paragraph, without the headings above it. A list, a quotation or
 * code before that paragraph says nothing alone, so it is shown with it; so is what a paragraph that
 * ends in a colon leads to.
 */
export function answerOpening(answer: string): { opening: string; more: boolean } {
  const lines = answer.trim().split('\n');
  const blocks = blocksOf(lines);
  const first = blocks.findIndex(({ kind }) => kind !== 'heading');
  if (first < 0) return { opening: answer.trim(), more: false };
  const last = blocks.findIndex(({ kind, to }, at) => at >= first && kind === 'paragraph' && !/[:：]\s*$/.test(lines[to - 1]!));
  const end = last < 0 ? lines.length : blocks[last]!.to;
  return { opening: lines.slice(blocks[first]!.from, end).join('\n'), more: lines.slice(end).some((line) => line.trim() !== '') };
}
