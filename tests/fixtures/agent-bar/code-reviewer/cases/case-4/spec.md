# Recent notes

A person returning to a folder after a week wants the notes they touched last.

## Acceptance criteria

1. `recentNotes(root)` in `src/notes.mjs` returns at most 5 notes, newest first by modification
   time.
2. A folder with fewer than 5 notes returns all of them, newest first.
3. A test covers a folder with more than 5 notes.

## Out of scope

- Paging past the first 5.
