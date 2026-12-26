import type { Named } from '@/shared/contract/task-asks';

/** `place`: a line behind a file's name, such as `:12`. */
export type SaidPiece = { kind: 'text'; text: string } | { kind: 'file'; path: string; place: string } | { kind: 'concept'; concept: string };

const QUOTED = /`([^`]*)`|\[\[([^\]]*)\]\]/g;
const PLACE = /(?:#.*|:[\dL][\dL:-]*)$/;

/** The file as the task's list has it. A shorter name is one of the list where a single path there ends in it. */
export function listedPathOf(name: string, listed: readonly string[]): string | null {
  if (listed.includes(name)) return name;
  const ending = listed.filter((path) => path.endsWith(`/${name}`));
  return ending.length === 1 ? ending[0]! : null;
}

/** What stands between backticks, without `./` before it and with the line behind it apart. */
function fileOf(quoted: string): { path: string; place: string } {
  const name = quoted.replace(/^\.\//, '');
  const path = name.replace(PLACE, '');
  return { path, place: name.slice(path.length) };
}

/** `text` with what `pieceOf` finds in its backticks and double brackets; the rest stays as it was written. */
function split(text: string, pieceOf: (quoted: string | undefined, linked: string | undefined) => SaidPiece | null): SaidPiece[] {
  const pieces: SaidPiece[] = [];
  let from = 0;
  for (const match of text.matchAll(QUOTED)) {
    const piece = pieceOf(match[1], match[2]);
    if (!piece) continue;
    if (match.index > from) pieces.push({ kind: 'text', text: text.slice(from, match.index) });
    pieces.push(piece);
    from = match.index + match[0].length;
  }
  if (from < text.length) pieces.push({ kind: 'text', text: text.slice(from) });
  return pieces;
}

/** A line of a report with the names Rust found in it at their places. */
export function piecesOf(text: string, names: readonly Named[]): SaidPiece[] {
  return split(text, (quoted, linked) => {
    if (quoted !== undefined) {
      const file = fileOf(quoted);
      return names.some((name) => name.kind === 'file' && name.path === file.path) ? { kind: 'file', ...file } : null;
    }
    const concept = linked!.split(/[|#]/)[0]!.trim();
    return names.some((name) => name.kind === 'concept' && name.concept === concept) ? { kind: 'concept', concept } : null;
  });
}

/** Rust finds no names in plain words, so only a file the task changed is told apart in them. */
export const piecesOfWords = (text: string, listed: readonly string[]): SaidPiece[] =>
  split(text, (quoted) => {
    const file = quoted === undefined ? null : fileOf(quoted);
    return file && file.path !== '' && listedPathOf(file.path, listed) !== null ? { kind: 'file', ...file } : null;
  });

export const paragraphsOf = (text: string): string[] => text.split(/\n(?:[ \t]*\n)+/).filter((paragraph) => paragraph.trim() !== '');
