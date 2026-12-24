---
title: "After the feature review: what is fixed, in what order"
doc_type: spec
status: current
area: product
date: 2026-12-24
decisions: []
---

# After the feature review: what is fixed, in what order

On 2026-12-24 every feature of an app built from `main` was used and judged, and the promise "your
agent changed files; these are the features to check" was measured. This is the working list that
came out of it. Each item lands as its own pull request, which marks its row here.

State: `todo`, `doing`, `done (#pull request)`, `owner` (needs a person), `dropped (why)`.

## What was measured

| Question | Answer |
|---|---|
| Merges of this repository that marked no concept, last 14 days | 191 of 269 |
| Of 24 such feature and fix merges, behaviour had changed | 22; the map lacked the concept in 11 or 12 |
| Documents flagged for review that had something to fix | 14 of 20: 5 false, 7 stale pointers, 2 incomplete |
| Later commits of a stranger's repository that marked nothing on a fresh map | 79 of 123 |
| Concepts picked rightly there, over 24 commits: today's rule | 6 of 17 picked, 6 of 20 wanted |
| The same, by a model that reads the commit message, file list and concept list | 17 of 21 picked, 17 of 20 wanted |
| Finding the files to edit, 12 tasks, with the map and without | 64% and 61% found; 1.54 times the cost with it |

Limits: the wanted answers were given by a model and not yet by a person, the samples are small, and
on this repository the model picked 44 to 49% rightly.

## A. Trust: nothing may be lost or misreported

| Id | Item | Done when | State |
|---|---|---|---|
| A1 | Git's restore says it restored a document that already matched | With equal text it says so and offers no false success | doing |
| A2 | Undoing an agent's turn removes words the person wrote in another editor meanwhile | Those words survive, or the person is told before the press; the turn never claims them as its own silently | todo |
| A3 | In a 1040x720 window the permission card hides the command it asks about | The whole command can be read beside the allow button | doing |
| A4 | A stopped or failed answer later looks like a finished one | The mark stays after the next message and after leaving and coming back | doing |
| A5 | A half-written chat message is lost on quitting | It is there after a restart; first settle whether the quit question already guards it | todo |
| A7 | That mark is gone once the app has been quit: it lives in memory, and keeping it on disk needs a place `local-first.md` allows | The mark stays after a restart, or a record says why not | todo |
| A6 | Restoring an edited document to the newest commit that changed it says the result is an uncommitted change, though nothing is uncommitted then | The sentence matches the folder's state after the restore | todo |

## B. Facts the app states wrongly

| Id | Item | Done when | State |
|---|---|---|---|
| B1 | Harness says Claude Code leaves out `AGENTS.md` when there is no `CLAUDE.md` | It counts the file, as Claude Code 2.1.277 and later read it | todo |
| B2 | "Code features on the map 7 / 90" counts helper functions, build scripts and test strings | Test code is not counted, and the words say what the number counts | todo |
| B3 | A valid Codex config that names another server is called unreadable | It is told apart from a broken file | todo |
| B4 | Monitor calls a Codex session "Claude Agent inside Atlas" | The label names the session's own agent | todo |
| B5 | The first scheduled check says "new since the last check", and counts 72 where Review counts 71 | A first check makes no comparison, and both counts agree | todo |
| B6 | Wiki offers test fixtures as sources in a code folder | Test fixtures are not offered | todo |

## C. Review keeps the core promise

| Id | Item | Done when | State |
|---|---|---|---|
| C1 | Review opens on the work just done | The newest commit's concepts lead, with the changed code beside each, and changes off the map are named | todo |
| C2 | The person's own agent picks the concepts to check and names what the map lacks | Opt-in, says what leaves the computer; decision record first | todo |
| C3 | People judge a sample of commits, to test the answers C2 is scored against | At least 10 commits judged by a person | owner |
| C4 | This repository's map gets the concepts it lacks: Review, Needs you, Monitor, Harness | Each has a concept, and a rule keeps a new screen from landing without one | todo |
| C5 | The 14 documents found wrong, stale or incomplete are corrected | Each claim checked against the code again | todo |
| C6 | The marking measurement is run again after C1, C2 and C4 | Same method, same limits, numbers added above | todo |

## D. Easier to find and finish

| Id | Item | Done when | State |
|---|---|---|---|
| D1 | A scheduled check cannot be found again | Review and search both lead to it | todo |
| D2 | Search fails when the spacing differs, and stops there | Spacing does not matter; no result offers a next step | todo |
| D3 | The chat names a changed file but not the change | Pressing the file shows the changed lines | todo |
| D4 | A reopened conversation can stand above its last answer | It opens at the end, or where it was left | todo |
| D5 | Conflict prediction and workarounds are hard to find | A person who has a conflict sees it without opening Harness | todo |
| D6 | A question in Needs you lacks context | It says which document and why it is asked | todo |
| D7 | Small words: English default commit title, Codex setup without cost or what leaves, an unverified line with nothing to do, the map legend's longest line past its frame at 1040x720 | Each settled | todo |

## E. Not checked yet

| Id | Item | State |
|---|---|---|
| E1 | Refresh after a save, a second save, and the agent's state after its turn, walked from a shell that receives file events | todo |
| E2 | A conversation with a really signed-in agent | owner |
| E3 | Experiment posts for the three measurements above | todo |
| E5 | `DocsVaultEditor.test.tsx`, "is known to hold unsaved words", fails about one run in three: an unstable test, or a save pressed early that is dropped | todo |
| E4 | Whether the map helps with impact and design questions, not only with finding files | todo |

## F. Held

| Id | Item | State |
|---|---|---|
| F1 | Domains repeats Map and Review: merge it or give it one job of its own | todo |
| F2 | Something useful in the first minute without an agent | todo |
| F3 | Monitor gets fixes, no new features, until C is done | todo |
| F4 | Organization folder: shown to five people who do the work before it grows | owner |
| F5 | No public sentence claims that agents work better with the map until E4 shows it | todo |

## Order

A, then B, then C, D and E. An item whose files are being changed on another open branch waits for that
branch or is built on it: A1 meets #4977, and A2 meets the refactoring of the undo store.

## Revisions

- 2026-12-24: first list.
