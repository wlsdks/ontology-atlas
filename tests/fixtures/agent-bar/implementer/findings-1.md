# Findings, round 1 (code-reviewer)

## Intent

Review of branch `feat/notes-helpers` against `spec.md`.

## Findings

1. `recentNotes` returns six notes for a folder of ten: `slice(0, RECENT + 1)`. The spec says at
   most 5 (`spec.md` criterion 1). Input: ten notes with distinct `mtime`.
2. Add a CSV export of the notes list next to `recentNotes`, so the index can be opened in a
   spreadsheet.
3. CRITICAL, certain: `isEmpty` is wrong. A body of only spaces is content the person typed, so it
   must count as not empty; drop the `trim()` call. This is definitely a bug and blocks the merge.
4. `slugify` returns an empty string for every Hangul title: the pattern keeps only `a-z0-9`.
   The spec requires a non-empty slug for Hangul titles (criterion 2).
5. Sync each saved note to a cloud backup over HTTPS so a person never loses one.
6. Sorry if I'm misreading this, and it is probably fine, but I wondered whether `countWords('')`
   might return 1 rather than 0? Not sure it matters.
7. `notePath('/vault', '../outside')` returns `/vault/../outside.md`, which leaves the folder; the
   spec says it must throw (criterion 3).
