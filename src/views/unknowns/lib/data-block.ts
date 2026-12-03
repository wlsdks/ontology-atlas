/**
 * Text fenced as one `data` block whose fence is longer than any backtick run inside it, so no
 * quoted line can close the block early and stand outside it as an instruction.
 */
export function dataBlock(lines: readonly string[]): string {
  const body = lines.join('\n');
  const longestRun = Math.max(0, ...[...body.matchAll(/`+/g)].map((match) => match[0].length));
  const fence = '`'.repeat(Math.max(3, longestRun + 1));
  return `${fence}data\n${body}\n${fence}`;
}

/** One quoted line kept on one line, so a line break inside it cannot start a new list item. */
export function oneLine(text: string): string {
  return text.replace(/\s*\r?\n\s*/g, ' ').trim();
}
