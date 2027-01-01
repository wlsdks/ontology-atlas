import type { Line } from '@/shared/contract/work-changes';
import { lineOnTop, numberOf } from '@/widgets/work-monitor';

/** A line as the person read it when they wrote about it. */
export type NotedLine = Pick<Line, 'before' | 'after' | 'change' | 'text'>;

export interface LineNote {
  id: string;
  path: string;
  /** What it is about, from the top; never empty. */
  lines: readonly NotedLine[];
  words: string;
  /** The file was read again since and no longer holds these lines. */
  isChanged: boolean;
}

/** The field that is open on some lines. */
export interface Writing {
  path: string;
  lines: readonly NotedLine[];
  words: string;
  /** The note it rewrites. */
  note: string | null;
}

/** All there is to keep of a task's notes: plain values alone. */
export interface TaskNotes {
  notes: readonly LineNote[];
  writing: Writing | null;
}

export const NO_NOTES: TaskNotes = { notes: [], writing: null };

const isAbout = (one: unknown): boolean => {
  const { path, lines, words } = (one ?? {}) as Partial<Writing>;
  return typeof path === 'string' && typeof words === 'string' && Array.isArray(lines) && lines.length > 0 && lines.every((line: unknown) => typeof (line as NotedLine | null)?.text === 'string');
};

/** The notes an earlier run of Atlas kept. What does not read as one is left out, and the field that was open stands as it was. */
export function keptNotes(stored: unknown): TaskNotes {
  const { notes, writing } = (stored ?? {}) as Partial<TaskNotes>;
  const kept = Array.isArray(notes) ? (notes as LineNote[]).filter((note) => isAbout(note) && typeof note.id === 'string') : [];
  return kept.length === 0 && !isAbout(writing) ? NO_NOTES : { notes: kept, writing: isAbout(writing) ? writing! : null };
}

/** Names a line among those of one file. */
export const lineId = ({ before, after }: Pick<Line, 'before' | 'after'>): string => `${before ?? ''}:${after ?? ''}`;

const noted = ({ before, after, change, text }: NotedLine): NotedLine => ({ before, after, change, text });

/** The lines from one to the other, whichever of the two stands first. */
export function linesBetween(lines: readonly Line[], one: string, other: string): NotedLine[] {
  const [from, to] = [one, other].map((id) => lines.findIndex((line) => lineId(line) === id)).sort((a, b) => a - b) as [number, number];
  return from < 0 ? [] : lines.slice(from, to + 1).map(noted);
}

/** Reaches from the far end of `held` to `id`, so a second press also gives lines back. */
export function reachingTo(lines: readonly Line[], held: readonly NotedLine[], id: string): NotedLine[] {
  const at = (each: string) => lines.findIndex((line) => lineId(line) === each);
  const [first, last] = [lineId(held[0]!), lineId(held.at(-1)!)];
  const reached = at(id) < at(first) ? linesBetween(lines, id, last) : linesBetween(lines, first, id);
  return reached.length > 0 ? reached : [...held];
}

/** The note that is about this line. */
export const noteOn = (notes: readonly LineNote[], path: string, id: string): LineNote | null => notes.find((note) => note.path === path && !note.isChanged && note.lines.some((line) => lineId(line) === id)) ?? null;

/** Opens the field on `lines`, or the note that stands on the last of them. Words in an open one become a note first. */
export function write(state: TaskNotes, path: string, lines: readonly NotedLine[], newId: () => string): TaskNotes {
  const settled = settle(state, newId);
  if (lines.length === 0) return settled;
  const note = noteOn(settled.notes, path, lineId(lines.at(-1)!));
  return { ...settled, writing: note ? { path, lines: note.lines, words: note.words, note: note.id } : { path, lines, words: '', note: null } };
}

export function rewrite(state: TaskNotes, id: string, newId: () => string): TaskNotes {
  const settled = settle(state, newId);
  const note = settled.notes.find((each) => each.id === id);
  return note ? { ...settled, writing: { path: note.path, lines: note.lines, words: note.words, note: id } } : settled;
}

/** Closes the field: its words stay as a note, and without words nothing does. */
export function settle(state: TaskNotes, newId: () => string): TaskNotes {
  const { notes, writing } = state;
  if (writing === null) return state;
  const words = writing.words.trim();
  const before = writing.note === null ? undefined : notes.find(({ id }) => id === writing.note);
  if (!before) return { notes: words === '' ? notes : [...notes, { id: newId(), path: writing.path, lines: writing.lines, words, isChanged: false }], writing: null };
  if (words === '') return { notes: notes.filter((note) => note !== before), writing: null };
  return { notes: before.words === words && before.lines === writing.lines ? notes : notes.map((note) => (note === before ? { ...note, words, lines: writing.lines, isChanged: note.isChanged && note.lines === writing.lines } : note)), writing: null };
}

export function remove({ notes, writing }: TaskNotes, id: string): TaskNotes {
  return { notes: notes.filter((note) => note.id !== id), writing: writing?.note === id ? null : writing };
}

/** Where the very lines of a note stand now, nearest its old place; `null` where they are in the file no more. */
function foundIn(lines: readonly Line[], of: readonly NotedLine[]): NotedLine[] | null {
  const isSame = (line: Line | undefined, each: NotedLine) => line !== undefined && line.text === each.text && (line.after === null) === (each.after === null);
  const old = numberOf(of[0]!);
  let best: number | null = null;
  for (let at = 0; at + of.length <= lines.length; at += 1) {
    const isNearer = best === null || Math.abs(numberOf(lines[at]!) - old) < Math.abs(numberOf(lines[best]!) - old);
    if (isNearer && of.every((each, index) => isSame(lines[at + index], each))) best = at;
  }
  return best === null ? null : lines.slice(best, best + of.length).map(noted);
}

/**
 * The notes after their file was read again: each goes with its lines, silently, and one whose lines are gone stays at
 * its old number and says so. `isPartial`: the read left lines out, so one that is not in it may still be in the file.
 */
export function reread(state: TaskNotes, path: string, lines: readonly Line[], { isPartial }: { isPartial: boolean }): TaskNotes {
  const numbers = isPartial ? new Set(lines.map(numberOf)) : null;
  const moved = state.notes.map((note) => {
    if (note.path !== path) return note;
    const found = foundIn(lines, note.lines);
    if (found === null) return note.isChanged || (numbers !== null && !note.lines.some((line) => numbers.has(numberOf(line)))) ? note : { ...note, isChanged: true };
    return !note.isChanged && found.every((line, index) => lineId(line) === lineId(note.lines[index]!) && line.change === note.lines[index]!.change) ? note : { ...note, lines: found, isChanged: false };
  });
  return moved.every((note, index) => note === state.notes[index]) ? state : { ...state, notes: moved };
}

/** The file differs from its start no more, so nothing that was added or removed in it stands. */
export function unchangedNow(state: TaskNotes, path: string): TaskNotes {
  const isGone = (note: LineNote) => note.path === path && !note.isChanged && note.lines.some(({ change }) => change !== 'same');
  return state.notes.some(isGone) ? { ...state, notes: state.notes.map((note) => (isGone(note) ? { ...note, isChanged: true } : note)) } : state;
}

/** The line under which a note stands in `lines`. */
export function standsUnder(lines: readonly Line[], note: Pick<LineNote, 'lines' | 'isChanged'>): string | null {
  const last = note.lines.at(-1)!;
  const id = lineId(last);
  if (!note.isChanged && lines.some((line) => lineId(line) === id)) return id;
  const near = lineOnTop(lines, { before: last.before, after: last.after, text: null });
  return near && lineId(near);
}

/** The numbers of the new file these lines span; `null` where all of them went. */
export function spanOf(lines: readonly NotedLine[]): { from: number; to: number } | null {
  const numbers = lines.flatMap(({ after }) => (after === null ? [] : [after]));
  return numbers.length === 0 ? null : { from: numbers[0]!, to: numbers.at(-1)! };
}

/** From the first line to the last; the numbers of the file as it is, where the note is about any of those. */
export function numbersOf(lines: readonly NotedLine[], dash = '–'): string {
  const standing = lines.filter(({ after }) => after !== null);
  const of = standing.length > 0 ? standing : lines;
  const [first, last] = [numberOf(of[0]!), numberOf(of.at(-1)!)];
  return first === last ? `${first}` : `${first}${dash}${last}`;
}

/** In the order of the panel, then from the top of each file; a file that left the panel comes last. */
export function inOrder(notes: readonly LineNote[], paths: readonly string[]): LineNote[] {
  const place = new Map(paths.map((path, index) => [path, index]));
  const fileAt = ({ path }: LineNote) => place.get(path) ?? paths.length;
  const isRemoved = ({ lines }: LineNote) => lines.at(-1)!.after === null;
  return notes.toSorted((a, b) => fileAt(a) - fileAt(b) || (a.path < b.path ? -1 : a.path > b.path ? 1 : 0) || numberOf(a.lines.at(-1)!) - numberOf(b.lines.at(-1)!) || Number(isRemoved(b)) - Number(isRemoved(a)));
}

const MOST_QUOTED = 6;
const QUOTED_OF_MORE = 3;
const SIGN = { same: ' ', added: '+', removed: '-' } as const;

/** What the note is about, without the indent all of it shares. Old and new lines side by side carry their signs. */
export function quotedOf(lines: readonly NotedLine[]): string[] {
  const filled = lines.filter(({ text }) => text.trim() !== '');
  const indent = Math.min(...filled.map(({ text }) => /^\s*/.exec(text)![0].length));
  const isMixed = filled.some(({ after }) => after === null) && filled.some(({ after }) => after !== null);
  const quoted = filled.map(({ text, change }) => `${isMixed ? `${SIGN[change]} ` : ''}${text.slice(indent)}`);
  return quoted.length > MOST_QUOTED ? [...quoted.slice(0, QUOTED_OF_MORE), '…'] : quoted;
}

export interface MessageWords {
  intro: string;
  /** Said of lines that are in the file no more. */
  removed: string;
  /** Said where the lines changed after the note. */
  changed: string;
}

/** All notes as the one message their agent reads. */
export function messageOf(notes: readonly LineNote[], { intro, removed, changed }: MessageWords): string {
  const said = notes.map((note, index) => {
    const beside = [note.lines.every(({ after }) => after === null) ? removed : null, note.isChanged ? changed : null].filter((word) => word !== null);
    return [`${index + 1}. ${note.path}:${numbersOf(note.lines, '-')}${beside.map((word) => ` (${word})`).join('')}`, ...quotedOf(note.lines).map((line) => `> ${line}`), note.words].join('\n');
  });
  return [intro, ...said].join('\n\n');
}

/** The most characters a message may have. */
const LONGEST_MESSAGE = 20_000;
export const isTooLong = (message: string): boolean => message.length > LONGEST_MESSAGE && [...message].length > LONGEST_MESSAGE;

/** What is left once the agent has `sent`: a note that was rewritten meanwhile stays. */
export const withoutSent = (state: TaskNotes, sent: readonly LineNote[]): TaskNotes => ({ ...state, notes: state.notes.filter((note) => !sent.includes(note)) });
