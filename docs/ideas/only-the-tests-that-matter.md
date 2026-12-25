---
title: Each agent runs only the tests that matter
doc_type: idea
status: draft
area: harness
date: 2026-12-25
description: "Atlas should not choose or skip tests for an agent; it could say which tests near a change were never run."
---

# Each agent runs only the tests that matter

**In one minute.** The owner asks for a switch: tests are clearly divided, and each worktree or session
runs exactly the ones its change needs. Can it be made? For one repository, yes: ours does much of it, and
it takes constant care. For any repository, by a switch that is right by itself, no.

**Verdict: do not build the switch.** Agents already pick their tests, little is repeated, and the tools
that can choose safely exist in the languages themselves. A wrong choice hides a fault, while a slow run
only costs time. **Test first, in its place,** the opposite: do not control the agent, but tell the person
which tests near the change *did not run*.

**The strongest argument against building anything here.** The most that could be saved is small, and a
project with its own checks before the merge already finds what an agent left out. Then our line would tell
people something they learn a few minutes later anyway.

**Words.** A test *reaches* a file when it uses that file, directly or through others. A *near* test
reaches it in one or two steps. *Choosing* means running only the tests a change can reach. *Keeping a
pass* means not running a test again while everything it read is the same.

## Person and moment

1. **A developer with four agents.** Each one says "tests pass". One ran a single test file, another
   ran everything for the third time. The developer wants neither.
2. **Someone who handed work to an agent and does not program.** They read "tests pass" and believe that
   the product was tested. They cannot know that two of nine were run.

The owner asked for this on 2026-12-25. Neither scene was observed; the figures below come from our own
sessions.

## What the records say

Counted from the agents' session files on one computer, 18 to 25 December: 5,681 unit and Rust test
commands that agents typed, 62 hours together. Our own check command is left out.

**Agents already choose.**

| The command names | Commands | Hours |
|---|---|---|
| Single test files, or a filter | 4,055 (71%) | 45.4 |
| A folder or a package | 1,314 | 15.3 |
| No target at all | 312 | 1.3 |

So a switch that says "not everything" would touch 2% of the time, and at most a quarter with the folders.
Whether they choose *well* is another question, and these files do not answer it.

**Little is repeated.** For the unit tests of the page and the scripts, we asked of each file run
whether the same file had passed before, and whether anything it reaches was changed since:

| | 18 to 25 December, 37.9 h | Since 24 December 18:00, 7.1 h |
|---|---|---|
| First run anywhere | 16% | 18% |
| Changed since the pass, here or in the other worktree | 70% | 57% |
| A merge or a change of branch lies between | 4% | 8% |
| **Passed in another worktree, no change seen** | **8%** | **13%** |
| **Passed in this worktree, no change seen** | **2%** | **4%** |

The two bold rows are what keeping passes could save: 10 to 17%. Treat it as an estimate, not a limit.
A file counts as changed when a writing command names it, which finds too many changes. A change that came
in with another start of the branch is not seen, which finds too few. A command over several files is
divided evenly among them.

**Our own tool saves about as much.** In 113 recorded check runs, kept passes saved 66 minutes beside
892 taken (the tool's own estimate). One cause it was so little is repaired since: after 150 merges the
app's Rust result could be used again
[0 times, and now 67](../improvements/checks/a-crate-reruns-for-the-files-it-reads.md) (calculated).

## Two halves

| | A. Choose what a change can reach | B. Do not repeat what passed |
|---|---|---|
| What helps more here | On our pull requests: [27% less test time](../improvements/checks/a-pull-request-runs-the-tests-near-it.md), calculated | 10 to 17% of typed test time |
| What must be known | What a change could break | Everything a test read |
| When it is wrong | A test is left out and **nobody is told** | An old pass is shown as new |
| Safer | No: near is a guess | Yes, if the list of what was read is complete; it still needs a tool that records it |
| Whose job | The language's tool, set up in the project | The build tool. [Build the same thing once](build-once-across-worktrees.md) already says so (its way E); it stays there |

## What being wrong costs

We build this with full attention, for one repository, and were still wrong again and again:

- A kept list chose [60 rule tests](../improvements/checks/every-change-runs-every-contract-test.md) and
  missed the one that mattered. In two months 40 repairs were made for rules that existed and had not run.
  Now all of them run.
- A test that opens a file [shows no import](../improvements/checks/a-test-is-chosen-by-what-it-reads.md).
  After the repair, one pull request still passed and broke two such tests for everybody, for 84 minutes.
- The key of a kept pass [left out two inputs](../improvements/checks/a-pass-is-kept-until-its-input-changes.md)
  until 24 December.
- The list of what the Rust tests read [fell behind in three days](../improvements/checks/a-crate-reruns-for-the-files-it-reads.md).
  Each run said so, and nobody read it.

**The net.** Here every contract test runs on each pull request, everything else on `main` within about an
hour, and all of it before a release. That is why a wrong choice costs us half an hour and not a broken
product. In another repository the net may not exist. Atlas can read the files that describe a project's
checks, but not always tell what they run. So: *no full run before the merge or release that Atlas can
name, no leaving out.*

**What such a switch may never claim:** "all needed tests ran", "tested", or "safe to merge".

## What Atlas can know in any repository

It may read which files import which. That finds near tests in the languages it reads. It does not see
a file opened by name, a value from a database, a setting, or what is decided while the program runs.

**The languages already have the tool.** Read on 2026-12-25, each on its own page.

| Tool | Chooses by | Its own limit |
|---|---|---|
| [Vitest](https://vitest.dev/guide/cli.html), [Jest](https://jestjs.io/docs/cli) | Imports of the changed files | Not imports made while running. Compares with Git, so it repeats passes since that commit |
| [pytest-testmon](https://testmon.org/) | What each test really executed, by content | One data file that every copy must have; first it runs everything |
| [Go](https://pkg.go.dev/cmd/go) | Keeps passes by itself, files and settings it read included | Whole packages |
| [Bazel](https://bazel.build/docs/user-manual) | Repeats only when the test or what it declares changed | [Tests must declare all they use](https://bazel.build/reference/test-encyclopedia) |
| [Gradle](https://docs.gradle.org/current/userguide/java_testing.html) | Keeps results; choosing by prediction is a separate feature | The store between copies must be turned on |
| [Nx](https://nx.dev/docs/features/ci-features/affected), [Turborepo](https://turborepo.dev/docs/reference/run) | Packages a change affects | Whole packages |
| [cargo-nextest](https://nexte.st/docs/filtersets/) | A package and those that use it, when named | Does not find the change; [determinator](https://github.com/guppy-rs/guppy/tree/main/tools/determinator) does |

A large company that learned the choice from its own past runs halved the cost and still
[reported over 95% of failing tests](https://arxiv.org/abs/1810.05286) (abstract). So even with years of
data a few are missed, by design, with a full run behind it.

**So whose part is what?**

| Way | Verdict |
|---|---|
| Atlas chooses the tests itself | **No.** The tools above do it with knowledge Atlas lacks |
| Atlas shares passes between sessions | **No.** It would have to know everything a test read, in every language |
| The person's agent sets up the project's own tool, in a change the person merges | **Yes, but not here.** It is one more row in *Build the same thing once*, with that file's proof |
| Atlas says which near tests did not run | **Test first**, below |

**What the map adds.** A tool says "test 14 of 2,000". The map could say "Undo after an agent's write:
no test near it was run". That is worth something to the second person. It cannot *choose* tests: in our own
map 5 of 48 elements and 9 of 42 capabilities name a test, and together they name 19 of 2,691 test files.

## Reaching agents Atlas did not start

The idea [Atlas shares the computer](share-the-computer.md), of the same day, looked at hooks, small programs an agent runs before
each command, that make it wait. Here a hook would have to do more:

| Way | What can go wrong |
|---|---|
| Swap the command | The agent reports a test it did not run. **Never** |
| Refuse the command | A wrong refusal hides a fault, and the agent looks for a way around |
| A command of ours the agent is told to use | It forgets. Then it runs *more* tests, not fewer |
| **The project's own test tool leaves out what passed** | Works however the command is typed, for every agent and person. We did [this for Vitest](../improvements/checks/a-run-by-hand-skips-what-passed.md) |

One difference matters. An agent that ignores a *turn* spoils it for all. An agent that ignores a *choice*
only spends time. So no hook is needed, and no switch: a setting in the project does more.

## "Clearly divided"

- **Fast, slow, needs a browser:** useful, and nobody should write it by hand. The time comes from the
  last run, the browser from the tool that starts it. A label a person writes is wrong after the next change.
- **Which ability it proves:** a claim, not a measurement. The imports can say "this test reaches this
  ability", always up to date. That it *proves* it, only a person can accept, and here few have been written.

So divide by what can be measured, and let the rest be a sentence on the map.

## What to test in its place

> 9 tests are near this change. 2 ran after the last edit. 7 did not.

One line beside the change, for a person. It chooses nothing, blocks nothing and cannot hide a fault. When
Atlas does not know, it says "Atlas cannot tell which tests are near". It never says "tested".

**A hint from our records.** Up to 24 December, 449 failed runs on GitHub held 21 real faults in unit tests.
A test within two steps of the change would have shown 20 of them. They reached GitHub all the same; why
is not recorded. It is a small number, in a repository full of checks.

**The test, without a screen.** Two open-source projects that are not ours, with none of our commands. An
agent does 20 small tasks and stops when it says "done". Then a script lists the near tests, sees which ran
after the last edit, runs the others and at last the whole suite. Each failure is tried again on the
state before the change, so that an old fault does not count.

| Judged on 8 January 2027 | |
|---|---|
| A near test that did not run fails because of the change | In at least **3 of 20** tasks, or the idea is dropped |
| Near tests listed for a task | At most 20 in the middle. A list of 200 tells nobody anything |
| A failure that only far tests show | Counted and reported: it is what the line cannot promise |

**Forecast:** 30% that it reaches 3 of 20. The lead reads it on that day. Newer agents may simply run the
whole suite of a small project, and then the line has nothing to say.

## What the owner has to decide

1. Is "we do not choose tests for the agent, we say what did not run" the right turn of this wish?
2. May we spend the agent runs on the 20 tasks?
3. Only if it passes: Atlas would have to read *which* tests an agent ran. Today it keeps no command text
   from the session files. That needs a decision record.

If a switch is wanted all the same, it belongs in Harness › Checks, only for a project whose full run
Atlas can name, and only through the project's own tool.

## Words on screen

| Place | First choice | Others |
|---|---|---|
| The line | **{ran} of {near} nearby tests ran after the last edit** | {n} nearby tests did not run |
| Not known | Atlas cannot tell which tests are near | |
| The switch, if ever | Run nearby tests first | Skip tests that already passed |
| Under it | Agents run the tests near their change. The project still runs all of them before the merge. | |

## Where the figures come from

Only counts were taken from the session files. Commands that wait or run in the background are left out; the
time is that of the whole command, so a chain may hold more than tests. Imports are those of today's code,
not of the moment of the run. Figures about our checks are those of the linked records.
