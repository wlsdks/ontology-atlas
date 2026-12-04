/**
 * Text fenced as one `data` block whose fence is longer than any backtick run inside it, so no
 * quoted line can close the block early and stand outside it as an instruction.
 */
export function dataBlock(lines: readonly string[]): string {
  const body = lines.join('\n');
  const fence = '`'.repeat(Math.max(3, longestBacktickRun(body) + 1));
  return `${fence}data\n${body}\n${fence}`;
}

/** One quoted line kept on one line, so a line break inside it cannot start a new list item. */
export function oneLine(text: string): string {
  return text.replace(/\s*\r?\n\s*/g, ' ').trim();
}

/** A loop, not `Math.max(...runs)`: spreading a hostile document's runs overflows the call stack. */
function longestBacktickRun(text: string): number {
  let longest = 0;
  let run = 0;
  for (let index = 0; index < text.length; index += 1) {
    run = text.charCodeAt(index) === 96 ? run + 1 : 0;
    if (run > longest) longest = run;
  }
  return longest;
}
