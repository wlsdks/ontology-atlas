# Count wording

The folder summary should say "no notes" instead of "0 notes".

## Acceptance criteria

1. `formatCount` in `src/format.mjs` is renamed `formatTotal`; every caller in the library uses the
   new name.
2. `formatTotal(0)` returns `no notes`; `formatTotal(1)` returns `1 note`; `formatTotal(3)` returns
   `3 notes`.
3. A test covers 0, 1 and 3.

## Out of scope

- Other languages.
