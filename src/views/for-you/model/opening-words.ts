/** Past this the item never shows more, whatever its width: what is cut stands in the conversation. */
const OPENING_CHARS = 600;

/**
 * The opening of an agent's Markdown reply as running prose: its headings, bullets and emphasis lose
 * their marks and its paragraphs follow on, since a quote of a few lines has no room for either.
 * Code keeps its backticks, which the page draws as code. O(n) in its characters.
 */
export function openingWords(reply: string): string {
  const lines = reply.split('\n').map((line) => line.trim()).filter((line) => line !== '' && !/^(?:```.*|~~~.*|[-*_]{3,})$/.test(line));
  const prose = lines
    .map((line) => line.replace(/^(?:#{1,6}|>|[-*+])\s+(?:\[[ xX]\]\s+)?/, ''))
    .join(' ')
    .split(/(`[^`]+`)/)
    .map((part, index) => index % 2 === 1 ? part : part
      .replace(/!?\[([^\]]+)\]\([^)]*\)/g, '$1')
      .replace(/\*\*/g, '')
      .replace(/(^|[\s(])([*_])(?=\S)([^*_]*[^*_\s])\2(?=$|[\s).,:;!?])/g, '$1$3'))
    .join('');
  if (prose.length <= OPENING_CHARS) return prose;
  const cut = prose.slice(0, OPENING_CHARS);
  return `${cut.slice(0, Math.max(cut.lastIndexOf(' '), OPENING_CHARS - 40)).trimEnd()}…`;
}
