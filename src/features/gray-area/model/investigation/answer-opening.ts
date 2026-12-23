const HEADING = /^\s*#{1,6}\s/;
const FENCE = /^\s*(`{3,}|~{3,})/;
const ITEM = /^\s*(?:[-*+]|\d+[.)])\s/;
/** What ends a paragraph without an empty line before it. */
const OTHER = [HEADING, FENCE, ITEM, /^\s*[|>]/];

/**
 * What an answer opens on: its first paragraph, without the headings above it. An answer that opens
 * with a list, a quotation or code opens on the first of that, whole, so nothing is cut in its middle.
 */
export function answerOpening(answer: string): { opening: string; more: boolean } {
  const lines = answer.trim().split('\n');
  const from = lines.findIndex((line) => line.trim() !== '' && !HEADING.test(line));
  if (from < 0) return { opening: answer.trim(), more: false };
  const first = lines[from]!;
  const fence = FENCE.exec(first)?.[1];
  const ends = (line: string) => {
    if (fence) return line.trim().startsWith(fence);
    if (line.trim() === '') return true;
    if (ITEM.test(first)) return ITEM.test(line);
    return OTHER.every((kind) => !kind.test(first)) && OTHER.some((kind) => kind.test(line));
  };
  const length = lines.slice(from + 1).findIndex(ends);
  const to = length < 0 ? lines.length : from + 1 + length + (fence ? 1 : 0);
  return { opening: lines.slice(from, to).join('\n'), more: lines.slice(to).some((line) => line.trim() !== '') };
}
