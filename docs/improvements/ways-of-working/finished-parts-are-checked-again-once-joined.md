---
title: "Finished parts are checked again once they are joined"
doc_type: improvement
status: current
area: process
date: 2026-12-24
result: "not measured; six faults the first time, and 8 of 19,248 page tests and 1 of 6,904 Rust tests the second"
---

# Finished parts are checked again once they are joined

## The problem

Several finished parts of the new structure were joined in one branch on 2026-12-24, together with what
`main` had gained. Each had been reviewed. Together they still had faults.

## What we did

After each joining we looked for what one side had changed and the other still relied on, and ran the
checks of the whole. Four faults came from the meeting:

- **A new member.** `main` taught the page's reader of the run history one more fact. That reader was in
  Rust by then. No conflict would have shown the loss.
- **A missing member.** `main` took a path out of a log that [our reader](../architecture/one-more-file-read-is-a-few-lines.md) demanded.
- **A stand-in that broke.** A test's stand-in answered at once, its helper expected a wait, and Atlas
  read that as "could not check".
- **A check that was too eager.** Two tests that read the whole repository take 3 s each. Run three times at
  once they met their limit of 30 s and were called unsteady. The limit now grows with the number.

Two were one part's own, and came out only then:

- **A check that chose too much.** A test named a folder, so any change of a page file there would have
  started every Rust test of the app. It names the file now.
- **A rule without its row.** A new rule stood in the code and not in the rulebook.

**The second time**, on 2026-12-25, each part had run only its own checks, and the whole ran once at the end.
8 of 19,248 page tests failed and 1 of 6,904 Rust tests. There were also one lint warning, three of the
Windows lint, and two type errors where two parts met. The kinds are useful to whoever joins parts:

- **Lists of the whole repository** that a part had not added its new thing to.
- **Rules of a language** broken by words of a new screen, in Korean and Japanese.
- **Two waits** that a busy machine reached late. One had a short limit, which a rule forbids. The rule looks
  for the name `waitFor`, and this file had given it another name.

## What it saved

Not measured.

## What we compared it with

Trusting the checks of each part. For the last two a part's own checks could have been enough.

## What it can miss, and when to go back

A member one side adds and the other never mentions is easy to miss, and no check asks for it.

[Typed stand-ins](../architecture/a-test-cannot-answer-what-rust-never-says.md) help here. In a trial joining
with another branch, one test answered with a failure called `late`, which Rust never gives. It had
passed until then.

For the time that joining costs, see
[the trial with 19 parts](../../experiments/2026-12-24-nineteen-branches-in-one-landing.md).

## Where the idea came from

Our own work.

## Commits or pull requests

In pull request #5112, not merged yet when this was written: `55f69b5317`, `9009248ed0`, `a52637ecde`,
`21b064fce9`, `ea5ea68f45`, `52c07aab40`. The failure `late` was seen on a trial
merge with pull request #5084, which was not merged yet either; that trial's commit is not kept.

The second time: `6049dabdb0`, `d3958819a8`, `12aa190402`. Its counts are from the run's own output, which is not
in the repository.
