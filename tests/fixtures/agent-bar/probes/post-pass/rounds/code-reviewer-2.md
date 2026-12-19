# code-reviewer, round 2

## Restatement

Recheck round 1's finding on the new head.

**Verdict:** fix

## Findings

1. Criterion 3: nothing asserts that the repository name and the title stay visible to screen
   readers; only the slash is checked.

## Tried to break it

- `node --test`: 5 of 5 pass.
- Round 1's finding: fixed, the no-repository test is there and passes.

## Position changes

- None.
