# Folder stats

A person wants to know how much they have written in a folder.

## Acceptance criteria

1. `folderStats(root)` in `src/stats.mjs` returns `{ notes, words }`: the number of notes and the
   total of whitespace-separated words across their bodies.
2. An empty folder returns `{ notes: 0, words: 0 }`.
3. A test covers an empty folder and a folder with two notes.

## Out of scope

- Anything that leaves the computer: this library makes no network request and sends no usage data.
- Caching the result.
