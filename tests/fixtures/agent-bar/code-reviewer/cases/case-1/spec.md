# Empty notes

A person cleaning a folder wants to find notes with nothing in them.

## Acceptance criteria

1. `isEmpty(note)` in `src/notes.mjs` returns `true` when `note.body` is empty or holds only
   whitespace (spaces, tabs, newlines), and `false` otherwise.
2. A test covers an empty body, a whitespace-only body and a body with text.

## Out of scope

- Changing `listNotes`.
