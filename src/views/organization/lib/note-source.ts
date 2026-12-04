/** Where a typed note lands: a source like any file the person adds, one per note. */
export const NOTES_FOLDER = 'sources/notes';

/** Numbers tried before the note is refused; a day with this many notes is a folder problem. */
const NOTE_NUMBER_LIMIT = 1000;

/**
 * Whether a note can be saved: a blank one says nothing a read could keep.
 */
export function noteIsSavable(text: string): boolean {
  return text.trim() !== '';
}

/** `sources/notes/<date>-<n>.md` for the `n`th note of `date`. */
export function notePath(date: string, n: number): string {
  return `${NOTES_FOLDER}/${date}-${n}.md`;
}

/**
 * Saves `text`, exactly as typed, at the first free `sources/notes/<date>-<n>.md` (`n` from 1).
 * `create` never replaces a file and answers false when the name is taken, so the number a note
 * takes is decided by the folder, not by a listing that could be out of date. Returns the path
 * written.
 */
export async function saveNoteSource(
  create: (relativePath: string, content: string) => Promise<boolean>,
  date: string,
  text: string,
): Promise<string> {
  if (!noteIsSavable(text)) throw new Error('A blank note is not saved.');
  for (let n = 1; n <= NOTE_NUMBER_LIMIT; n += 1) {
    const path = notePath(date, n);
    if (await create(path, text)) return path;
  }
  throw new Error(`No free note name for ${date}.`);
}
