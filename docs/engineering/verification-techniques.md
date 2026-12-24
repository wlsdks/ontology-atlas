---
title: Verification techniques, and why each was chosen
doc_type: runbook
status: current
area: process
---

# Verification techniques, and why each was chosen

Read this before you add, replace or drop a way of checking a change. It keeps the rules for adding
one, the techniques that wait, those we refused, and the licences of the tools. What is in use has
one file each, with its figures and its limits. The order of the work and its targets are in
[`2026-12-19-fast-verification.md`](../specs/2026-12-19-fast-verification.md).

## Rules for adding one

1. **Ideas only.** Nothing here is copied from the sources: no code, configuration, text or
   picture. Code adapted from elsewhere follows [`third-party-code.md`](third-party-code.md) and is
   named there, not here.
2. **A tool must be open source** under a licence that page allows, read in the tool's own
   repository. Write the licence in the table below in the same change.
3. **Say what was measured and what is expected.** A source's figure is the source's; ours is one we
   ran. An entry stays **expected** until our own run replaces the estimate.
4. **Show that it can fail.** A technique that replaces a check is accepted only when planted faults
   the old check catches are caught by the new one.
5. **Keep what it can miss,** and the sign that would make us return to the old way.

## In use

Each technique in use has its own file in [`docs/improvements/checks/`](../improvements/README.md):
the problem it answers here, what it saved, what it was compared with, what it can miss and where
the idea comes from. Those that shorten a release stand in `release/` beside it.
[The list](../improvements/INDEX.md) gives one line for each. Add a new one there, with its licence
in the table below.

## What we tried on 23 and 24 December 2026

One round on checks, tests and landings, kept whole, the dropped ideas included, as it stood on the
afternoon of 24 December. "On main" and "not on main yet" say where the work was then. **Measured** ran before
and after, **replayed** is a new rule worked out on past runs, **expected** is neither. Where a record
exists, it holds the method and the limits. Why the checks were slow stands in
[the causes](../experiments/2026-12-24-why-checks-and-landings-took-so-long.md).

### Landing and CI

| Tried | Why we expected it to help | Before and after | Verdict, and why |
|---|---|---|---|
| [Mac checks hourly on `main`, not on pull requests](../improvements/checks/macos-is-checked-hourly-on-main.md) | Runs waited for Macs that never came; busy projects do the same ([study](../research/2026-12-24-merging-many-small-changes.md)) | Slowest tenth of Rust runs 57.7 to 14.5 min, replayed on 68 runs | Replaced the same day: [one whole run every four hours](../improvements/checks/one-whole-run-checks-windows-and-macos.md) takes Windows and the app on Linux along. All seven slowest runs had lost a Mac |
| [At most four parts in one branch](../improvements/ways-of-working/parallel-work-joins-in-one-branch.md) | Two to four parts took 0.9 h to `main`, five to ten 4.3 h | Not measured. The trial below broke the rule on purpose and does not settle it | On main. Whether the limit stays is open: the maintainer decides |
| [Everything finished in one branch, checked once](../experiments/2026-12-24-nineteen-branches-in-one-landing.md) | One run in place of one for each part | 19 parts in 239 min, one trial; 10.7 CI machine hours against about 12.9, estimated | Open: the maintainer decides. Step by step below |
| [A check fails only for the change itself](../improvements/checks/a-check-fails-only-for-the-change-itself.md) | Two rules judged something outside the change | 9 of 42 red commits in three days came from them | Kept |
| [A helper program is built once for the same sources](../improvements/checks/a-program-is-built-once-for-the-same-sources.md) | The stored program was not found again | Waiting 14.8 to 10.6 h, replayed on 301 runs | Kept |
| Start test jobs beside the build and wait inside the machine | It saved about 17 s on one run | It held machines for 12.9 h in 192 runs ([case](../experiments/2026-12-24-what-wasted-check-time-in-one-round.md)) | To be replaced: plain waiting is proposed in #5087, not on main yet. It stopped one job of the trial's last train too. Good for one run, bad for a full queue |
| End the runs of a pull request that is closed | Closing does not end them | 36 runs went on for 7.5 machine hours in three days | Open |

### Joining everything, step by step

What we did on 24 December, why, and what each step taught. Times are Korean (UTC+9). The figures, their causes and
the limits are in [the post](../experiments/2026-12-24-nineteen-branches-in-one-landing.md).

| Step | Why we did it so | What happened | What it teaches |
|---|---|---|---|
| Join every finished branch from `main` with `git merge --no-ff`, starting with the largest | A part can be reverted alone, and the small ones meet the large one | 16 merges in 11 min; 6 files in conflict in 4 of them | Joining is the cheap part |
| Let a script settle one kind of conflict only: both sides add lines to a list | It cannot lose a line | It settled 1 of the 6 files; the rest were read | Text merges miss meaning: Git deleted a weakened test without a word while another part had made its helper strong, and one part removed a label that another part's check read |
| Take parts as finished on their agents' word | We believed that their own checks had passed | 3 of the 6 causes CI found lay in one part alone (two shown, one likely). None of those three parts had ever had a CI run | Ask what each part ran. The unused-code check takes about half a minute and names the first one on the part itself |
| Give all failures to one agent | Two repairs of one cause would collide | Five causes of the first run: four repaired by 11:44, the last by 12:05, 41 min after CI was asked | One list, one owner. Every cause was traced to its part |
| Take in what lands meanwhile | Our branch met the same files | Four times between 12:38 and 13:41, 9 files in conflict | This cost grows with the files and with the hours a branch stays open |
| Merge a train before it had landed | To be ready the moment it did | It was rebuilt. Our branch and `main` then had three common ancestors, and the queue refused a merge that local `git` called clean | Merge `main`, or a train that will certainly stand. `git merge-base --all <branch> origin/main` should print one line |
| Read "nothing is open" as "passed" | The watch looked for failures only | Three pushes had no CI at all: a queued pull request runs none, and its runs say "skipped" | Ask for a success by name |
| Take one side of a conflicted file whole | It is quick | Our added tests were gone; the crate no longer compiled, so it was seen before the commit | Settle the lines, and count the tests before and after |
| Queue it like any other pull request | It is the only way to `main` | 77 min. The first train fell with the one before it, a search change of another pull request. The second waited 34 min for one Mac test after all else was green | Any pull request that needs a Mac can meet this. A branch that touches everything nearly always needs one |

**What speaks for doing it again:** conflicts between parts, which a check against `main` cannot see, came
out in minutes; one agent worked through one list; nine open pull requests of ours closed at once.

**What speaks against it:** documents of two files waited four hours; every landing beside it had a chance to conflict;
the machine time saved is within the error of the estimate; and it is one trial, noted by the agent that led it.

**What would tell us more:** the same number of finished parts landed one by one on a similar day. What
reached `main` broken is watched until 2026-12-31.

### Windows tests

Trials ran on GitHub's machines, runs 51481479298 and 51488982137. Machines differ up to 1.8 times on
the same work, so only figures from one machine are compared.

| Tried | Why we expected it to help | Before and after | Verdict, and why |
|---|---|---|---|
| [An empty file for a program no test starts](../improvements/checks/windows-tests-build-no-unused-program.md) | The Linux and Mac jobs already had it | 34 s less on each machine, expected | Kept |
| [Three library lines so that a small change finds the stored libraries](../improvements/checks/a-small-change-reuses-the-stored-libraries.md) | 39 outside libraries were compiled again | Test build 221 to 183 s, measured on three machines | Kept |
| No debug information in the test build | Another project saved 45 % of a build step ([study](../research/2026-12-24-which-checks-are-worth-running.md)) | Our own crates 225 to 183 s, two rounds on one machine | Open. The store needs a new key in the same change, or every run compiles all libraries |
| Another linker, `rust-lld` | Linking is part of every build | 225 to 242 s, two rounds on one machine | Dropped: slower. Cause unknown |
| Six or eight tests at once, not four | Many tests start programs and wait | 244 to 240 s for a third of the tests | Dropped: within the spread. The machine has four cores |
| Virus scanner off the work folders | Another project's run fell from 20 to 5 min, with other changes | 244 to 239 s, one run | Dropped. The scanner is already off on these machines |
| Temporary files on the fast drive | Another project's jobs fell by 11 to 28 % ([study](../research/2026-12-24-keeping-main-healthy-at-high-volume.md)) | 283 to 244 s, one run on the slow drive | Kept, in place since 19 December |
| Build once, hand the programs to the other machines | Each of three machines compiles the same code | 527 s against 468 s for two machines, worked out only | Dropped: by our guess, packing and sending cost more than they save. Not run |
| Two machines in place of three | Each machine repeats the build | With [less asked of Git and the disk](../improvements/checks/windows-tests-ask-less-of-git-and-the-disk.md) the slower of two would test for about 400 s, the slowest of three does for 306 s; two would save about 7 machine minutes a run. Worked out only | Dropped for now: over a minute longer. Look again when the Windows tests take under 2,800 s summed, from about 3,150 s |

### Tests

| Tried | Why we expected it to help | Before and after | Verdict, and why |
|---|---|---|---|
| [Read every test for what it proves](../improvements/checks/every-test-was-read-for-what-it-proves.md) | Some tests could not fail | 549 of 25,653 cases could not catch what they name | Kept |
| Delete tests to save time | Fewer tests, less work | The cases marked for deletion hold 2.45 % of unit test time, expected | Dropped as a way to save time. They go because they prove nothing |
| [Start Git less often](../improvements/app-speed/git-starts-only-for-what-its-files-do-not-say.md) | A count of every start | Git tests 1,998 to 679 s, measured once | Kept |
| Copy a prepared repository for each Git test | Another project does so ([study](../research/2026-12-24-which-checks-are-worth-running.md)) | The tests' own starts were 13 % of all | Dropped before building: the app's starts were the cost |
| Run a changed test three times at once, in mixed orders | A new test ran only once before it landed | Finds 5 of 11 known unsteady tests; in 44 past pull requests it stops 3 | Built for new files, not on main yet. It finds a part, not most |
| The same, one after another | It is gentler on the machine | Finds 2 of 11 | Dropped. These tests fail when the passes slow each other |
| The same, in the order written | An edited file may lean on its order | Finds 1 of 11 | Built for edited files, not on main yet; a mixed pass only reports |
| Show in CI that a repair's test failed before the repair | Nothing asks for it today | It can run for 64 % of 762 repairs | Open. How often it would refuse wrongly is unknown |
| Count what each check catches | Another project took tests out that way, and had to put them back | First table: nine checks never failed in five days | Open. Five days are too few to remove one |

### On our own Mac

| Tried | Why we expected it to help | Before and after | Verdict, and why |
|---|---|---|---|
| Run only the tests near a change here, the far ones in CI | One step ran 303 test files where 7 import the change | 35.7 to 5.7 h of test time, replayed on 258 steps as built (a first draft gave 4.1) | Built, not on main yet. A far defect is learnt one CI round later |
| Clear finished build output by itself | 39 worktrees kept 5 to 83 GB each, and the disk ran full for about 27 min | 27 GB free at 13:32, 509 GB at 13:39, after two sessions removed theirs by hand | Open. A command that does it is proposed in #5081 |
| Give every Rust build a turn | Two places for heavy work should hold, but held 5 to 6 % of the processor time | Not built | Open. Our own command had lost its place when it changed its name |

### What we would do first next time

1. **Save the raw data and count each job once.** We first told 347 machine hours where it was 202, because a
   rerun lists old jobs again. GitHub returned nothing for the five days we tried from 5 to 18 December,
   and it listed only 100 of the joined branch's commits: count those with `git`.
2. **Ask what a slow run waits for before making it faster.** In the slowest tenth 47 of 71 minutes were
   waiting for a Mac. The Windows repairs in place save 34 to 38 seconds each.
3. **Try an idea on one machine before building it.** Two trial runs showed that three Windows ideas
   gain nothing here.
4. **Replay a new rule on past runs.** It shows what the rule misses: that is how we learnt that the
   repeat step finds 5 of 11.
5. **Judge a speed-up by the full queue, not by its own run.** 17 seconds won for one run became 12.9 hours
   held.
6. **Try finished branches against each other, not only against `main`.** 14 of 15 merged with `main`
   without a conflict; among those 14, four pairs then conflicted with one another.
7. **Do not delete tests to save time.** All the cases marked for deletion hold 2.45 % of it.

## Next

| Technique | Why it waits | Idea from |
|---|---|---|
| Map states as files, opened one after another on one page | Needs the reset rules between two states | [MapLibre](https://github.com/maplibre/maplibre-gl-js/blob/main/test/integration/render/render.test.ts) |
| A history of each test's time and verdict | Feeds the two below | [Google](https://research.google/pubs/taming-google-scale-continuous-testing/) |
| Choose browser specs by the modules they were seen to run | Needs the history, to show what it would have missed | [Shopify](https://shopify.engineering/spark-joy-by-running-fewer-tests), [Adyen](https://www.adyen.com/en_SG/knowledge-hub/test-selection-at-adyen) |
| Small deliberate faults in changed lines of the crates that write notes | Adds time; runs on GitHub and blocks nothing | [Google](https://arxiv.org/abs/2102.11378) |
| Depth of review set by computed risk | Needs a baseline of what reviews find | [Meta](https://arxiv.org/html/2605.30208), [Cloudflare](https://blog.cloudflare.com/ai-code-review) |

## Refused

| Technique | Why not here |
|---|---|
| A page that mounts each named state of a panel, as [VS Code](https://github.com/microsoft/vscode/blob/main/src/vs/workbench/test/browser/componentFixtures/) does | The language sweep it was meant for took 23 s, not the recorded 390, which was from before 12 December. Moving to a real screen costs 0.19 s, so it would save 2 to 5 s a spec and need a second entry, its states and a guard on the bundle. Look again for a state no route can reach, or once arriving on the screens costs a spec over 30 s |
| Bazel, Buck or remote execution | Pays across many machines; it would replace a working build for one Mac |
| A learned model that picks tests | Needs a long history of failures this project lacks |
| Deleting tests that never failed | A study of real builds found reduced suites missed the fault in [up to 52 % of failed builds](https://mir.cs.illinois.edu/gyori/pubs/issta18.pdf) |
| Moving the heavy Rust tests to the night, as [SQLite](https://sqlite.org/testing.html) does | Measured first: of 3,424 tests in 1,287 test-seconds, 3,233 take under a second, and the four slowest walked 50,000 files on disk. Those vaults are in memory now. What is left over 10 s protects saving, killed index builds and Git, the faults that must never wait for a night |
| Retrying browser specs on this machine until they pass | Hides the instability it meets |
| One Cargo target folder for all worktrees | Branches can use each other's build output ([16642](https://github.com/rust-lang/cargo/issues/16642), [17312](https://github.com/rust-lang/cargo/issues/17312)) |
| Giving a new worktree another one's type-check record | From a worktree on the same commit the first `pnpm typecheck` fell from 7.0 to 10.2 s to 3.2 to 3.7 s; from one that had moved on, 4.6 to 8.3 s against 4.7 to 8.6 s. `tsc -b` also trusts a file older than the record without reading it: a planted error in one passed until the record was dated back |
| Node's compile cache for the check runner's programs | 19 steps, each run four times with and without, in turn: 15.7 and 15.6 s. `pnpm` already caches its own code and our scripts are small. One folder for all worktrees shares nothing, because an entry is named by the path from the folder to the file |
| Frames as fast as the machine can | Seven of our files took 252 s in place of 155 to 164, and four tests failed |
| Merging first and correcting later | A defect here can damage a person's files, which no correction restores |
| Staged rollout in place of checks | Atlas collects nothing silently, so nothing would report a bad stage |

## Tools and their licences

Read in each tool's repository on 2026-12-19. None ships inside the app; they run while developing.

| Tool | Licence | State |
|---|---|---|
| [Playwright](https://github.com/microsoft/playwright/blob/main/LICENSE) | Apache-2.0 | in use |
| [Vitest](https://github.com/vitest-dev/vitest/blob/main/LICENSE) | MIT | in use |
| [cargo-nextest](https://github.com/nextest-rs/nextest) | Apache-2.0 or MIT | in use |
| [cargo-mutants](https://github.com/sourcefrog/cargo-mutants/blob/main/LICENSE) | MIT | candidate |
| [sccache](https://github.com/mozilla/sccache/blob/main/LICENSE) | Apache-2.0 | candidate; its gain is measured first |

The projects, posts and papers above are read for the method. No part of
them is in this repository.
