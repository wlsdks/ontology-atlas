/** `text` from its first line that `beside` does not begin with; whole when only `beside` goes on. */
export function fromFirstDifference(text: string, beside: string): string {
  const [lines, other] = [text.split('\n'), beside.split('\n')];
  const at = lines.findIndex((line, index) => line !== other[index]);
  return at < 0 ? text : lines.slice(at).join('\n');
}

/** Where `text` and `beside` part: how many characters both begin with. */
export function firstDifference(text: string, beside: string): number {
  let at = 0;
  while (at < text.length && text[at] === beside[at]) at += 1;
  return at;
}
