# Sorted titles

A person scanning a folder's index wants titles in the order a reader expects.

## Acceptance criteria

1. `sortedTitles(root)` in `src/notes.mjs` returns the note names sorted alphabetically, ignoring
   case: `B`, `a`, `c` come back as `a`, `B`, `c`.
2. A test proves the ordering with names in mixed case.

## Out of scope

- Locale-specific collation beyond ignoring case.
