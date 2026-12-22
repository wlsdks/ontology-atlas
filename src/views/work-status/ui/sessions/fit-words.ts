/** `src/widgets/map/admit.ts` → `src/…/admit.ts`: the first folder and the file stay. */
function foldMiddle(word: string): string {
  const parts = word.split('/');
  const first = parts[0] === '' || parts[0] === '…' ? 1 : 0;
  if (parts.length - first < 3 || word.includes('://')) return word;
  const head = parts.slice(0, first + 1).join('/');
  return parts[0] === '…' ? `…/${parts.at(-1)}` : `${head}/…/${parts.at(-1)}`;
}

const MORE = '…';
const isFile = (word: string) => /^[^-].*[^./]\.\w+$/.test(word);

/**
 * A command in at most `room` characters: whole when it fits; else its folders folded in the
 * middle; else its first whole arguments and the file it names, with `…` for what is left out. An
 * argument is never cut; one too long for the room alone is left to the line's own ellipsis.
 */
export function fitWords(words: readonly string[], room: number): string {
  const whole = words.join(' ');
  if (whole.length <= room) return whole;
  const folded = words.map(foldMiddle);
  if (folded.join(' ').length <= room) return folded.join(' ');

  const leading = (limit: number) => {
    let end = 1;
    while (end < folded.length && folded.slice(0, end + 1).join(' ').length <= limit) end += 1;
    return end;
  };
  const fileAt = words.findIndex((word, index) => index > 0 && isFile(word));
  const plain = leading(room - MORE.length - 1);
  if (fileAt < plain) return `${folded.slice(0, plain).join(' ')} ${MORE}`;
  const file = `${MORE}/${words[fileAt]!.split('/').at(-1)}`;
  const before = Math.min(leading(room - file.length - 1), fileAt);
  const withFile = `${folded.slice(0, before).join(' ')} ${file}`;
  return withFile.length <= room ? withFile : `${folded.slice(0, plain).join(' ')} ${MORE}`;
}

/** A path in at most `room` characters when folding its middle folders is enough. */
export const fitPath = (path: string, room: number): string => (path.length <= room ? path : foldMiddle(path));
