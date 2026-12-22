/** A line that stands by itself: a list's item, a quote, an indented or a `Key: value` line. */
const STANDS_ALONE = /^(\s|[-*+>#|]|\d+[.)]\s|[\w-]+: )/;

/**
 * A commit's body with each paragraph as one line. Git's custom breaks lines at 72 letters, which in a
 * wider column reads as a column of its own; lists, quotes and indented code keep their lines.
 */
export function asParagraphs(body: string): string {
  const lines = body.split("\n");
  let text = lines[0] ?? "";
  for (let at = 1; at < lines.length; at += 1) {
    const line = lines[at]!;
    const before = lines[at - 1]!;
    const goesOn = line !== "" && before !== "" && !STANDS_ALONE.test(line) && !/^(\s|[>#|])/.test(before);
    text += (goesOn ? " " : "\n") + line;
  }
  return text;
}
