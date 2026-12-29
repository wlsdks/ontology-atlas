import { alignLinesQuadratic } from '@/shared/lib/align-lines';

export interface WordPiece {
  text: string;
  isChanged: boolean;
}

const WORDS = /[\p{L}\p{N}_$]+|\s+|[^\p{L}\p{N}_$\s]/gu;

/**
 * Each line of `lines` cut where it differs from `before`. A mark spans the signs and spaces between two
 * changed words. With no text before both, or too much to compare, nothing is told apart.
 */
export function changedWords(lines: readonly string[], before: readonly string[]): WordPiece[][] {
  const whole = () => lines.map((text) => [{ text, isChanged: false }]);
  if (before.length === 0) return whole();
  const tokens = lines.join('\n').split(/(\n)/).flatMap((part) => (part === '\n' ? [part] : (part.match(WORDS) ?? [])));
  const rows = alignLinesQuadratic(before.join('\n').match(WORDS)?.flatMap(byBreaks) ?? [], tokens);
  if (!rows) return whole();
  const isChanged = tokens.map(() => true);
  for (const row of rows) if (row.kind === 'same') isChanged[row.right!.no - 1] = false;

  const cut: WordPiece[][] = [[]];
  tokens.forEach((text, index) => {
    if (text === '\n') return void cut.push([]);
    const line = cut.at(-1)!;
    const last = line.at(-1);
    if (last && last.isChanged === isChanged[index]) last.text += text;
    else line.push({ text, isChanged: isChanged[index]! });
  });
  return cut.map(joined);
}

const byBreaks = (token: string) => token.split(/(\n)/).filter((part) => part !== '');

function joined(line: readonly WordPiece[]): WordPiece[] {
  const out: WordPiece[] = [];
  line.forEach((piece, index) => {
    const isBetween = !piece.isChanged && index > 0 && index < line.length - 1 && !/[\p{L}\p{N}]/u.test(piece.text);
    const isOnlySpace = piece.text.trim() === '';
    const isChanged = isBetween || (piece.isChanged && !isOnlySpace);
    const last = out.at(-1);
    if (last && last.isChanged === isChanged) last.text += piece.text;
    else out.push({ text: piece.text, isChanged });
  });
  return out;
}
