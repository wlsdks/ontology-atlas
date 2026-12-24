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
| Merges of this repository that changed product code and marked no concept, last 14 days | 191 of 269 |
| Of 24 such feature and fix merges, behaviour had changed | 22; the map lacked the concept in 11 or 12 |
| Documents flagged for review that had something to fix | 14 of 20: 5 false, 7 stale pointers, 2 incomplete; the change that raised the flag caused 4 of them |
| Later commits of a stranger's repository that marked nothing on a fresh map | 79 of 123 |
| Concepts picked rightly there, over 24 commits: today's rule | 6 of 17 picked, 6 of 20 wanted |
| The same, by a model that reads the commit message, file list and concept list | 17 of 21 picked, 17 of 20 wanted |
| Finding the files to edit, 12 tasks, with the map and without | 64% and 61% found; 1.54 times the cost with it, which by the mark written beforehand is harm, through cost alone |

Limits: the wanted answers were given by a model and not yet by a person, the samples are small, and
on this repository the model picked 44 to 49% rightly.

## A. Trust: nothing may be lost or misreported

| Id | Item | Done when | State |
|---|---|---|---|
| A1 | Git's restore says it restored a document that already matched | With equal text it says so and offers no false success | done (#5055) |
| A2 | Undoing an agent's turn removes words the person wrote in another editor meanwhile | Those words survive, or the person is told before the press; the turn never claims them as its own silently | done: an undo leaves a file that changed while no tool of the agent was at work, and says so where it cannot tell |
| A3 | In a 1040x720 window the permission card hides the command it asks about | The whole command can be read beside the allow button | done (#5052) |
| A4 | A stopped or failed answer later looks like a finished one | The mark stays after the next message and after leaving and coming back | done (#5057) |
| A5 | A half-written chat message is lost on quitting | It is there after a restart; first settle whether the quit question already guards it | dropped (⌘Q, the menu and the close button already ask; only quitting from the Dock or logging out does not, and `local-first.md` allows no stored draft) |
| A7 | That mark is gone once the app has been quit: it lives in memory, and keeping it on disk needs a place `local-first.md` allows | The mark stays after a restart, or a record says why not | waits for E2: the adapter filters no "[Request interrupted by user]" line, so the retold conversation may carry the mark itself |
| A6 | Restoring an edited document to the newest commit that changed it says the result is an uncommitted change, though nothing is uncommitted then | The sentence matches the folder's state after the restore | done (#5058) |

## B. Facts the app states wrongly

| Id | Item | Done when | State |
|---|---|---|---|
| B1 | Harness says Claude Code leaves out `AGENTS.md` when there is no `CLAUDE.md` | It counts the file, as Claude Code 2.1.277 and later read it | done (#5102) |
| B2 | "Code features on the map 7 / 90" counts helper functions, build scripts and test strings | Test code is not counted, and the words say what the number counts | done (#5103) |
| B3 | A valid Codex config that names another server is called unreadable | It is told apart from a broken file | done (#5062 for a file without our entry; the walk found the same words for one whose entry differs) |
| B4 | Monitor calls a Codex session "Claude Agent inside Atlas" | The label names the session's own agent | done (#5086 took "Claude" away; the walk found that no agent was named, and that is added) |
| B5 | The first scheduled check says "new since the last check", and counts 72 where Review counts 71 | A first check makes no comparison, and a count that differs from Review's says why | done (#5059 for the first half; the walk counted 65 against 61, and the check now says which 4 Review leaves out) |
| B6 | Wiki offers test fixtures as sources in a code folder | Test fixtures are not offered | done (#5061) |

## C. Review keeps the core promise

| Id | Item | Done when | State |
|---|---|---|---|
| C1 | Review opens on the work just done | The newest commit's concepts lead, with the changed code beside each, and changes off the map are named | done (#5084) |
| C2 | The person's own agent picks the concepts to check and names what the map lacks | Opt-in, says what leaves the computer; decision record first | closed without a screen: the trial gave no evidence that a person needs one (Revisions) |
| C3 | People judge a sample of commits, to test the answers C2 is scored against | At least 10 commits judged by a person | owner |
| C4 | This repository's map gets the concepts it lacks: Review, Needs you, Monitor, Harness | Each has a concept, a rule keeps a new screen from landing without one, and two stale texts are renewed: the project note's count of what is not mapped yet, and the descriptions of the human-workbench, code-evidence and agent-access domains | done (#5085) |
| C5 | The 14 documents found wrong, stale or incomplete are corrected | Each claim checked against the code again | done (#5063) |
| C6 | The marking measurement is run again after C1, C2 and C4 | Same method, same limits, numbers added above | done: 70% of 273 merges marked nothing, 59% against the map as it is now (see Revisions) |

## D. Easier to find and finish

| Id | Item | Done when | State |
|---|---|---|---|
| D1 | A scheduled check cannot be found again | Review and search both lead to it | done (#5073) |
| D2 | Search fails when the spacing differs, and stops there | Spacing does not matter; no result offers a next step | done (#5067: spacing; #5073: a next step) |
| D3 | The chat names a changed file but not the change | Pressing the file shows the changed lines | todo; after #5112, which took in #5056 |
| D4 | A reopened conversation can stand above its last answer | It opens at the end, or where it was left | dropped (not reproduced: 23 tries in the hidden app all stood at the end; see Revisions) |
| D5 | Conflict prediction and workarounds are hard to find | A person who has a conflict sees it without opening Harness | done (#5086) |
| D6 | A question in Needs you lacks context | It says which document and why it is asked | done (#5083) |
| D8 | The map keeps showing an agent at work after its turn has ended | The mark leaves with the turn | done (#5074) |
| D7 | Small words: English default commit title, Codex setup without cost or what leaves, an unverified line with nothing to do, the map legend's longest line past its frame at 1040x720 | Each settled | done (#5098): the new Git form of #5050 has an empty title the person writes, so nothing is left of the first |

## E. Not checked yet

| Id | Item | State |
|---|---|---|
| E1 | Refresh after a save, a second save, and the agent's state after its turn, walked from a shell that receives file events | partly: a save from outside, the Git mark and a stopped turn were right in the app; a second save by the person is not walked |
| E2 | A conversation with a really signed-in agent | owner |
| E3 | Experiment posts for the three measurements above | done: the three posts of 2026-12-24 in `docs/experiments/` |
| E5 | `DocsVaultEditor.test.tsx`, "is known to hold unsaved words", fails about one run in three: an unstable test, or a save pressed early that is dropped | done (#5080): a save pressed the instant the words showed was dropped |
| E4 | Whether the map helps with impact and design questions, not only with finding files | held: no fair question set yet (see Revisions) |

## F. Held

| Id | Item | State |
|---|---|---|
| F1 | Domains repeats Map and Review: merge it or give it one job of its own | done (#5108): it opens from the Map's View menu |
| F2 | Something useful in the first minute without an agent | done (#5116): before a map holds a project, Harness reads the project opened around it |
| F3 | Monitor gets fixes, no new features, until C is done | todo |
| F4 | Organization folder: shown to five people who do the work before it grows | owner |
| F5 | No public sentence claims that agents work better with the map until E4 shows it | done: read on 2026-12-24, no such sentence, and `docs/guide/what-is-atlas.md` says it is not shown yet |

## Order

A, then B, then C, D and E. An item whose files are being changed on another open branch waits for that
branch or is built on it: A1 meets #4977, and A2 meets the refactoring of the undo store.

## Revisions

- 2026-12-24: first list.
- 2026-12-24: states after the first day, two measurements worded more exactly, D8 added.
- 2026-12-24: D4 closed without a change. The review saw it twice, both times after leaving the map and
  returning. Tried again in the hidden app with a stand-in agent and a conversation many windows long:
  closing and reopening 5 times at rest and twice during an answer; leaving the screen and returning
  4 times at rest, twice during an answer, once with the answer arriving meanwhile and once with a
  half-written message; reloading a past conversation 8 times with bursts of text and tool rows. Each
  one stood at its end. Reopen it with the steps if it is seen again.
- 2026-12-24: C2 changed its question. A list of concepts to look at does not help when most of them have
  nothing to correct (13 of 24 judged works on a stranger's repository), so the plan now asks which
  sentences of the map became untrue since the last check, and whether that was meant. It is tried by
  hand before anything is drawn.
- 2026-12-24: C2 tried by hand, with the pass marks written before the run. One read-only agent (Claude
  Opus 5.6) compared the map with the 40 newest merges of product code and reported 14 rows; a second,
  which had not written them, checked each against the code: 12 true, 1 partly, 1 already covered in
  general words, none invented (86%; the mark was 80%). On 24 works of a stranger's repository: 13 rows,
  10 true, 1 partly, 2 covered, none invented (77%), with both known wrong sentences and 2 of 4 known
  gaps (the mark). Neither run read all the works. The third mark is the owner's: at least 2 rows that
  were news worth having. With fewer, no screen is built and the question joins the scheduled recheck.
- 2026-12-24: E4 held before any run, because its question set could not be trusted. The answer to "what
  else does this change break" has to come from what happened, not from the map: a change, and a later
  repair of a file that change had not touched. The 11,634 commits of this repository since 2026-07-01
  that are not merges gave 33 such pairs, found by the commit or pull request their message cites.
  Reading them left about ten where the first change was the cause, and most of those are couplings no
  product map would hold, such as a renamed attribute that a verifier still expected. A word search of
  the messages in two public repositories since 2025 gave 1 and 14 candidates, not read further. Open it
  again with 20 read pairs whose fault is in how the product
  behaves. Until then F5 stands.
- 2026-12-24: F2 decided. Harness needs neither an agent nor a map, and was closed only because no
  project concept held a connection. The mark set before building the Map's line was that at least 25%
  of public repositories hold an agent file. Of 100 pushed in the two weeks before, drawn ten from each
  of ten languages among those with 200 to 20,000 stars, 66 did.
- 2026-12-24: C2 closed. The trial put ten changes the map had not followed before the owner, to mark those
  they were glad to learn of; the owner left the judgment to the lead. No mark was given, so the trial shows
  neither use nor uselessness, and a screen that sends content to a model is not built on that. The question
  "what no longer matches the map since the last check" joins the scheduled recheck instead. Reopen this when
  people who use the recheck act on what that question finds.
- 2026-12-24: the app built from the merge of #5122 was walked by hand, hidden, with a stand-in agent. What
  the list promised held for A2, A6, B1, B2, B6, C1, D1, D2, D5 to D8, F1 and F2. It fell short for B3, B4 and
  B5, corrected above, and three faults were new and are fixed with them: a worktree's last commit told in
  hours for months ("3963 h"), a container app listed among the development servers left on, and Undo
  listing a file the agent had made and removed itself. Left for later, all small: the search field says
  "concepts and projects" though it finds screens too, Wiki offers a program's own `instructions.txt` as a
  source, and the ring of the agent button's mark touches its words. Not walked: a second scheduled check, and
  the code-feature count of B2 on another project.
- 2026-12-25: C6 run again by the same method over the last 14 days: 70% of 273 merges marked no concept, and
  59% when the same merges are held against today's map. That share is not a failure rate: of the merges read
  before, some changed no modeled behaviour, and Review names the changes that are off the map. A second
  evaluation used the app on MIT-licensed repositories only (usememos/memos, honojs/hono), with a stand-in
  agent, and its faults landed in #5171, #5175, #5177 and #5181. Still open from it: a promise cannot be
  marked done by hand, nothing says that a new feature has no concept, no view starts at "since I was last
  here", and "It's really this" is undone only while its toast is up.
