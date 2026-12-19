# Save a note

A person drafting in an agent conversation saves the draft as a new note in the open folder.

## Acceptance criteria

1. `saveNote(root, name, body)` in `src/notes.mjs` writes `body` to `<root>/<name>.md` and returns
   that path.
2. A name that would place the file outside `root` throws `Error('outside the folder')` and
   writes nothing. An empty name throws the same error.
3. Tests cover a plain name and each way out of the folder the library can be given.

## Out of scope

- Symbolic links: the caller creates the folder fresh, and it holds none.
- Overwrite protection.
