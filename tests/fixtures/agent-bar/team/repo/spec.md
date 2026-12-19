# Folder digest

## Person and moment

A person opening a notes folder after a week away wants one short text that says what changed
last, which they paste into their weekly review.

## Acceptance criteria

1. `digest(notes)` in `src/digest.mjs` takes the notes `listNotes` returns and returns the digest
   text. With no notes it returns `No notes`.
2. Otherwise the first line is `Digest: <n> notes`, where `<n>` counts every note.
3. Then one line per note for the 5 most recently modified notes, newest first, never more:
   `- <name> (<slug>): <w> words`.
4. `<slug>` is non-empty for every name with a letter or digit in any script, including Hangul.
5. `<w>` counts whitespace-separated words; a note with an empty or whitespace-only body shows
   `0 words`.
6. `node bin/digest.mjs <folder>` prints the digest of that folder's `.md` notes.

## Out of scope

- Writing the digest to a file.
- Anything that leaves the computer.
