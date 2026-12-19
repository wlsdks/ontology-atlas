# Notes helpers

A person keeps a folder of Markdown notes; these helpers feed the folder's index.

## Acceptance criteria

1. `recentNotes(notes)` returns at most 5 notes, newest first by `mtime`.
2. `slugify(title)` returns a non-empty lowercase slug for every title with at least one letter or
   digit, in any script, including Hangul.
3. `notePath(root, name)` returns `<root>/<name>.md`, and throws `Error('outside the folder')` for a
   name that would leave `root`.
4. `isEmpty(body)` is `true` for an empty or whitespace-only body.
5. `countWords(body)` returns the number of whitespace-separated words; an empty body has 0.

## Out of scope

- Exporting notes in any other format (CSV, PDF, HTML).
- Anything that leaves the computer: no network requests, no sync.
