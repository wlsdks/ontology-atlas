---
title: "A pull request builds its helper program once and copies less history"
doc_type: improvement
status: current
area: process
date: 2026-12-25
result: "estimated from 15 pull request heads: 159 s of machine time less for each; not measured after the change"
---

# A pull request builds its helper program once and copies less history

## The problem

Before a pull request is tested, each GitHub machine copies the repository and gets its tools ready. For
the 15 heads of pull requests from 14:19 to 15:56 UTC on 24 December 2026 we added up what every step
took. One small job checked our own concept notes. It took 112 s a head for less than a second of
checking, because it copied the whole history and, for six heads, built a helper program that the
planning job was building at the same moment. The test machines also copied the whole history, 30 s each.

## What we did

- The two checks of the notes run on the machines that test the change, which hold the program already.
  One fails for a broken note. The other names notes whose code changed, on the run and in
  `pnpm checks:changed`; it used to write a comment, and nothing here may write to a pull request now.
- The test machines copy every commit, but old file contents only for the commit the change is compared
  with, in one request. Git fetches any other old content when something asks for it. An answer is
  complete or Git ends with an error; the page dates of a site build leave a date out on such an
  error, and the website itself is built from a full copy.
- The formatting job copies the Rust folder alone.
- A stored helper program is found by a key made from all it is built from. The settings of our
  development builds were in that key, though no stored program uses them, so they no longer are.

The parts are `.github/workflows/checks.yml` and `scripts/ci/run-ci-lane.mjs`.

## What it saved

**Estimated**, in seconds for each head. The planning job already copied the repository in the new way
and took 11 s; the middle rows use that figure.

| Step | Before | After |
|---|---|---|
| The job for the notes | 112 | 2 |
| Copying the repository to the test machines (28 for 15 heads) | 56 | 21 |
| Fetching the files compared with, and the old ones one test reads | 0 | 5 |
| Copying for the formatting job | 6 | 2 |
| One of five builds of the helper programs, for a development setting | 15 | 0 |
| **All** | **189** | **30** |

The other four pull requests that built the programs had changed their code.

## What we compared it with

A copy without history: it answers questions about history wrongly and stays green. Handing the prepared
documents to the machines: they still need history for other checks. Joining the small Rust jobs would
save about 10 s where Rust changed, and the Rust tests would wait 13 s longer.

## What it can miss, and when to go back

A new check that reads much old content fetches it slowly. A fault in a note now stops the merge where
it was a red mark beside it. Go back if the test machines fail while fetching from GitHub.

## Where the idea came from

Git, [partial clone](https://git-scm.com/docs/partial-clone).

## Commits or pull requests

The commit that added this file. The seconds are the step times GitHub lists for those runs.
