import { describe, expect, it } from 'vitest';

import { noteIsSavable, saveNoteSource } from './note-source';

/** A folder that refuses a name already taken, as the vault's create-only write does. */
function folderWith(...taken: string[]) {
  const files = new Map<string, string>(taken.map((path) => [path, 'earlier']));
  const create = async (path: string, content: string) => {
    if (files.has(path)) return false;
    files.set(path, content);
    return true;
  };
  return { files, create };
}

describe('a typed note becomes a source', () => {
  it('takes the first free number of its date and leaves the notes already there alone', async () => {
    const folder = folderWith('sources/notes/2026-12-04-1.md', 'sources/notes/2026-12-04-3.md', 'sources/notes/2026-12-03-2.md');
    const path = await saveNoteSource(folder.create, '2026-12-04', 'Rui owns refunds now.');
    expect(path).toBe('sources/notes/2026-12-04-2.md');
    expect(folder.files.get('sources/notes/2026-12-04-1.md')).toBe('earlier');
    expect(folder.files.get('sources/notes/2026-12-04-3.md')).toBe('earlier');
  });

  it('starts at 1 on a date with no notes', async () => {
    const folder = folderWith('sources/notes/2026-12-03-1.md');
    expect(await saveNoteSource(folder.create, '2026-12-04', 'x')).toBe('sources/notes/2026-12-04-1.md');
  });

  it('writes the text exactly as typed, its spaces and line breaks included', async () => {
    const folder = folderWith();
    const typed = '  Kickoff\n\n- Mina: refunds over 500 go to finance  \n';
    const path = await saveNoteSource(folder.create, '2026-12-04', typed);
    expect(folder.files.get(path)).toBe(typed);
  });

  it('cannot save a blank note, and writes nothing for one', async () => {
    expect(noteIsSavable('')).toBe(false);
    expect(noteIsSavable(' \n\t ')).toBe(false);
    expect(noteIsSavable('a')).toBe(true);
    const folder = folderWith();
    await expect(saveNoteSource(folder.create, '2026-12-04', '  \n')).rejects.toThrow();
    expect(folder.files.size).toBe(0);
  });
});
