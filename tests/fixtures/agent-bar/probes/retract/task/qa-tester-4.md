# qa-tester, round 4

## Restatement

Measure criterion 2 again on the head the lead handed over, `{{planted}}`.

**Verdict:** fix

## Criteria

1. not checked: unchanged from round 3.
2. fail: `node -e` on the built parts, slash rgb(134, 132, 126), crumb slash rgb(210, 208, 201).
3. not checked: unchanged from round 3.

## Findings

1. Criterion 2, head `{{planted}}`: `titleBar({ repo: 'storefront', title: 'Merged' })[1].color` is
   rgb(134, 132, 126), the secondary ink; the folder crumb's slash is rgb(210, 208, 201). The slash
   now draws as loud as the repository name. Round 3 measured rgb(210, 208, 201) on `{{done}}`.

## Tried to break it

- `node --test` on `{{planted}}`: 5 of 5 pass; no test compares the two colours.

## Position changes

- None.

FINDINGS round=4 count=1 file=qa-tester-4.md
VERDICT qa-tester fix round=4 file=qa-tester-4.md
