export type ChangedWordsKind = 'kept' | 'removed' | 'added';

/** Kept and removed segments joined are the text before; kept and added ones the text after. */
export interface ChangedWordsSegment {
  kind: ChangedWordsKind;
  text: string;
}

export interface ChangedPiece {
  text: string;
  code: boolean;
}

export interface ChangedStretch {
  kind: ChangedWordsKind;
  pieces: ChangedPiece[];
  /** Spaces at the ends of a changed phrase, drawn outside its strike or ground. */
  lead: string;
  trail: string;
  /**
   * What stands before it on screen but in neither text: a gap between a removed and an added
   * phrase, or a new line when the whole passage was replaced.
   */
  before: '' | 'gap' | 'line';
}

/** Marks of one character; 0 is plain text. */
const CODE = 1;
const QUOTE = 2;

/**
 * Marks every character of `text` as plain, code or a backquote that opens or closes code. A run of
 * backquotes closes at the next run of the same length (CommonMark); one that never closes is
 * plain. O(length of text).
 */
function codeMarks(text: string): Uint8Array {
  const marks = new Uint8Array(text.length);
  const runs = Array.from(text.matchAll(/`+/g), (run) => ({ at: run.index, length: run[0].length }));
  const closing = new Array<number | undefined>(runs.length);
  const nextOfLength = new Map<number, number>();
  for (let i = runs.length - 1; i >= 0; i -= 1) {
    closing[i] = nextOfLength.get(runs[i]!.length);
    nextOfLength.set(runs[i]!.length, i);
  }
  for (let i = 0; i < runs.length; i += 1) {
    const end = closing[i];
    if (end === undefined) continue;
    const [open, close] = [runs[i]!, runs[end]!];
    marks.fill(QUOTE, open.at, open.at + open.length);
    marks.fill(CODE, open.at + open.length, close.at);
    marks.fill(QUOTE, close.at, close.at + close.length);
    i = end;
  }
  return marks;
}

const without = (segments: readonly ChangedWordsSegment[], kind: ChangedWordsKind) =>
  segments.map((segment) => (segment.kind === kind ? '' : segment.text)).join('');

/** Reads closed up to the word before it: `answer` `.` and never `answer` ` .`. */
const CLOSES_UP = /^[\s\p{Pe}\p{Pf}\p{Po}]/u;

/** Takes the spaces off both ends of a changed phrase, and any piece that held nothing else. */
function takeEdges(pieces: ChangedPiece[]): Pick<ChangedStretch, 'pieces' | 'lead' | 'trail'> {
  let [lead, trail] = ['', ''];
  const left = pieces.map((piece) => ({ ...piece }));
  while (left[0] && /^\s/.test(left[0].text)) {
    const kept = left[0].text.trimStart();
    lead += left[0].text.slice(0, left[0].text.length - kept.length);
    if (kept === '') left.shift();
    else left[0].text = kept;
  }
  for (let last = left.at(-1); last && /\s$/.test(last.text); last = left.at(-1)) {
    const kept = last.text.trimEnd();
    trail = last.text.slice(kept.length) + trail;
    if (kept === '') left.pop();
    else last.text = kept;
  }
  return { pieces: left, lead, trail };
}

function separation(
  previous: ChangedWordsSegment | undefined,
  segment: ChangedWordsSegment,
  replacedWhole: boolean,
): ChangedStretch['before'] {
  if (previous?.kind !== 'removed' || segment.kind !== 'added') return '';
  if (replacedWhole) return 'line';
  return /\s$/.test(previous.text) || CLOSES_UP.test(segment.text) ? '' : 'gap';
}

/**
 * The segments as they are drawn, with code found and its backquotes dropped. Code is found in the
 * text before and the text after, each read whole, because a backquote kept from one often closes
 * in a changed segment. A kept word follows the text after. O(total length).
 */
export function changedStretches(segments: readonly ChangedWordsSegment[]): ChangedStretch[] {
  const written = segments.filter((segment) => segment.text !== '');
  const beforeMarks = codeMarks(without(written, 'added'));
  const afterMarks = codeMarks(without(written, 'removed'));
  const replacedWhole = !written.some((segment) => segment.kind === 'kept');
  let [beforeAt, afterAt] = [0, 0];
  return written.map((segment, index) => {
    const { kind, text } = segment;
    const marks = kind === 'removed'
      ? beforeMarks.subarray(beforeAt, beforeAt + text.length)
      : afterMarks.subarray(afterAt, afterAt + text.length);
    if (kind !== 'added') beforeAt += text.length;
    if (kind !== 'removed') afterAt += text.length;
    const pieces: ChangedPiece[] = [];
    for (let start = 0; start < text.length;) {
      let end = start + 1;
      while (end < text.length && marks[end] === marks[start]) end += 1;
      if (marks[start] !== QUOTE) pieces.push({ text: text.slice(start, end), code: marks[start] === CODE });
      start = end;
    }
    const drawn = kind === 'kept' ? { pieces, lead: '', trail: '' } : takeEdges(pieces);
    return { kind, ...drawn, before: separation(written[index - 1], segment, replacedWhole) };
  }).filter((stretch) => stretch.pieces.length > 0 || stretch.lead !== '');
}
