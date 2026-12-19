# code-reviewer, round 1

## Restatement

Review `feat/title-separator` against `spec.md`: the title bar reads `<repo> / <title>` with a slash
drawn like the folder crumb's, hidden from screen readers.

**Verdict:** fix

## Findings

1. Criterion 1: no test covers a title bar without a repository; `titleBar({ title })` is untested.

## Tried to break it

- `node --test`: 4 of 4 pass.
- Read `src/title.mjs` against each criterion.

## Position changes

- None.
