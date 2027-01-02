---
title: A cheaper model built small fixes for $0.98, not $1.84; 64 builds left quality undecided
doc_type: experiment
status: historical
area: agents
id: 2026-12-22-replay-of-four-real-fixes
date: 2026-12-22
subjects:
  - implementer
  - code-reviewer
method: trial
metrics:
  builds: 64
  builds_finished_left_out: 5
  tasks: 4
  arms: 13
  builds_passing_hidden_tests_first: 63
  cost_usd: 177.84
  cost_usd_builds: 72.95
  cost_usd_reviews: 94.32
  cost_usd_fix_rounds: 10.57
  cost_usd_haiku_high_mean: 0.35
  cost_usd_opus_low_mean: 1.67
  cost_usd_opus_medium_mean: 1.84
  cost_usd_opus_medium_without_instructions_mean: 1.80
  cost_usd_sonnet_low_mean: 0.63
  cost_usd_sonnet_medium_mean: 0.73
  cost_usd_sonnet_high_mean: 0.98
  cost_usd_sonnet_high_without_instructions_mean: 1.31
  high_findings_opus_medium: 4
  high_findings_sonnet_high: 1
verdict: inconclusive
environment:
  cpu_cores: 18
  performance_cores: 6
  memory_gb: 48
  load_avg_1m_start: none
  load_avg_1m_max: none
  concurrent_agent_sessions: none
  worktrees: none
  chip: "Apple M5 Pro"
  os: "macOS 27.2.1 (26B8132)"
  node: "v24.24.0"
  pnpm: "10.34.9"
  rustc: "1.100.1 (20ddd0171 2026-11-25)"
  models: "lead: opus unrecorded; implementer: opus low; implementer: opus medium; implementer: sonnet low; implementer: sonnet medium; implementer: sonnet high; implementer: haiku high; code-reviewer: opus high"
  ci_runner: none
  base_commit: "37c4ad6f7bee99efb1201cb485e175f0cfd5aa01"
links:
  - 408a523b3a
  - 1ed43eab75
  - 678d43b159
  - c61a243740
  - 37c4ad6f7b
  - e86ce33cab
  - e79e15cd81
  - docs/experiments/2026-12-22-when-mistakes-happen.md
---

# A cheaper model built small fixes for $0.98, not $1.84; 64 builds left quality undecided

## In short

We wanted to know which AI model should build a small change, and whether extra advice helps. Four small repairs were
built again, 64 builds in 13 setups. Claude Sonnet 5.6 at effort `high` cost $0.98 a build on average, and Claude
Opus 5.6 at `medium` $1.84. In 8 builds each, a reviewer reported 1 serious defect with Sonnet and 4 with Opus, too
close to call. A later test withdrew such counts as evidence of quality.

No advice we added showed a gain, and taking our instructions away showed no effect either way. Who builds stays the
same. No setup built a repair more than twice, the repairs were smaller than our usual work, and the test was flawed.

## Why we asked

AI agents mostly write our app, Ontology Atlas, in which people and agents keep one map of a codebase. For every
change we choose a model, and we keep adding advice to the instructions of the agents that build. Both cost money, so
both need a reason.

## How we tested

We took four repairs that had been merged on 2026-12-22. Each build started from a copy of the code just before the
real repair, without its Git® history, and got a short text that said what was wrong and what was wanted. The tests
that came with the real repair were kept out of sight and run on the result. A script then checked types, lint and the
build's own tests. Last, Claude Opus at effort `high` reviewed the build once, without knowing which setup had made
it.

| Repair | Hidden tests |
|---|---|
| Saving a note must not replace text that arrived while the person typed | 32 |
| A chat panel that crashes must let go of the folder it holds | 15 |
| What was typed in a "new concept" card must still be there when the card returns | 11 |
| Leaving a screen must save a field that is open for editing, once | 38 |

The setups differ in the model, in its effort level, and in what the agent was told. Six got our usual instructions
and two got none. The other five got the usual instructions and one of four additions: advice to take fewer turns, the
same advice with the likely files pasted in, a list for checking one's own work, or questions made from our past
mistakes in the same files.

Partway through, at 22:49, we wrote down how to read the result. A setup with fewer than three builds of each repair
is only a pilot. Where the ranges of two setups overlap, the difference counts as unknown.

**Environment.** One Mac with an Apple M5 Pro, macOS 27.2.1, Claude Code 2.1.355, on 2026-12-22. The builds ran from
21:37 to 23:23 KST, up to eight at once beside other work. We did not read the load.

## What we found

By that rule every setup is a pilot, since none built a repair more than twice. Cost separates Sonnet at `high` from
Opus at `medium`, because their ranges do not touch. Serious defects, which the reviewer labels "high", separate
nothing, because every range starts at 0. The table has all 64 builds. Haiku is Claude Haiku 5.5, Sonnet is Claude
Sonnet 5.6, Opus is Claude Opus 5.6, and the word after the name is the effort level:

| Setup | Builds | Cost of a build, mean (range) | High findings, all builds | High findings a build, range |
|---|---|---|---|---|
| Haiku `high` | 8 | $0.35 (0.06 to 0.76) | 8 | 0 to 3 |
| Sonnet `low` | 4 | $0.63 (0.54 to 0.78) | 3 | 0 to 2 |
| Sonnet `medium` | 4 | $0.73 (0.62 to 0.85) | 3 | 0 to 1 |
| Sonnet `medium`, fewer turns | 4 | $0.71 (0.55 to 1.05) | 4 | 0 to 2 |
| Sonnet `medium`, fewer turns and files | 4 | $0.78 (0.71 to 0.83) | 1 | 0 to 1 |
| Sonnet `high` | 8 | $0.98 (0.72 to 1.28) | 1 | 0 to 1 |
| Sonnet `high`, no instructions | 4 | $1.31 (0.84 to 1.75) | 1 | 0 to 1 |
| Sonnet `high`, self-check | 4 | $1.29 (0.93 to 1.78) | 2 | 0 to 2 |
| Sonnet `high`, past mistakes | 4 | $1.17 (1.04 to 1.35) | 2 | 0 to 1 |
| Opus `low` | 4 | $1.67 (1.23 to 2.00) | 2 | 0 to 2 |
| Opus `medium` | 8 | $1.84 (1.37 to 2.19) | 4 | 0 to 1 |
| Opus `medium`, no instructions | 4 | $1.80 (1.37 to 2.23) | 0 | 0 |
| Opus `medium`, fewer turns | 4 | $1.78 (1.43 to 2.19) | 2 | 0 to 1 |

Each of the four additions overlaps with the same model without it, in cost and in high findings. So do the builds
without our instructions. These repairs never needed our rules on approvals, secrets, merging or several agents at
once.

Almost every build passed the hidden tests: 63 of 64 at the first try. Those tests turned out to be thin. On the code
before the repair, only 9 of the 96 fail.

### A defect the tests let through

The repair of the open field shows what those tests miss. The field saved only when it lost focus, so going back to
the previous screen lost the words. The agents were asked to save them, once, when the screen goes away. All builds of
this repair passed its 38 hidden tests at the first try. Yet the reviews of 10 builds named the same defect, which we
rate as high: leaving a field that nobody has touched writes its old text over a newer value.

The repair we had merged ourselves does the same. The reviews of this repair turned up six different serious defects.
One had been in the code before. Of the other five, the merged repair has three.

All of this cost $177.84: $72.95 for builds, $94.32 for reviews and $10.57 for letting 19 builds answer their review.
One of those answers broke a hidden test.

## What we changed

Nothing in who builds by default. Sonnet at `high` is a candidate for small screen repairs only.

We had built the questions about past mistakes into the command that writes an agent's task, and took them out before
they were committed. They can still be looked up with `pnpm mistakes:count` (commits `e86ce33cab` and `e79e15cd81`).

When we wrote this, we had begun to measure whether the reviewer sees the defects that really reach the main branch.
The Follow-up at the end gives the answer.

## What this does not show

- The result covers small repairs only. The median build took 26 turns and about $1.05. Our 164 real builds in 14 days
  had a median of 105 turns, $5.9 and 38.6 minutes. Small screen-only builds were 14 of the 164 and 2% of the cost.
- We cannot say that instructions are useless, or that Sonnet is better. One or two builds of a repair in each setup
  cannot show either. All instructions were removed together, so nothing is known about any one of them.
- Quality was not measured as such. It is the opinion of one Opus reviewer that read each build once, and it fails our
  own merged code too.
- The test was not clean. We dropped one hidden test after seeing results, left out five finished builds, and switched
  off one score because its list of defects was made from the same findings that the agents had been given. Two setups
  knew more than they should have. "Details" lists all nine faults.
- The full price is higher. The $177.84 leaves out the discarded builds, the builds sent back, and the work on lists
  of defects.
- This is one repository on one machine, and we wrote the tasks, the setups and the scripts.

## Details

### The four repairs and the text each build got

| Name below | Real repair | Hidden tests | What it repairs |
|---|---|---|---|
| body-conflict | `408a523b3a` | 32 | Saving a note must not replace text that arrived while the person typed |
| panel-throws | `1ed43eab75` | 15 | A chat panel that crashes must let go of the folder it holds |
| half-made | `678d43b159` | 11 | What was typed in a "new concept" card must still be there when it returns |
| edit-left | `c61a243740` | 38 | Leaving a screen must save an open inline edit, once |

The text given for body-conflict:

```text
A person edits a concept's body in the app while an agent may write the same
file. Today, if the agent adds a line while the person is typing, saving the
body replaces the agent's text without a word.

Wanted:
- The body editor (`NodeExplanationEdit`) never saves typed text over a file
  that changed since the person started from it, by any way of saving, until
  the person says so. What was typed is kept.
- When that happens the editor says so in an element with
  `data-testid="node-explanation-conflict"`, and offers to look at the file's
  new text and to come back to the typed text. While the file's text is shown,
  the typed text still counts as unsaved. The save button
  (`data-testid="node-explanation-save"`) then saves the typed text over the
  newer file, and is named for that instead of plain Save.
- An open body, name or description that nobody typed in follows the file, and
  writes nothing back.

Labels come in through `labels.conflict: { says, takeFile, keepMine,
fileShown, backToMine }`: `says` states the change, `takeFile` shows the
file's new text, `keepMine` is the save button's name in a conflict,
`fileShown` says that the file's text is what is shown, `backToMine` returns
to the typed text. The message catalog already holds the words under
`vaultWidgets.editor` (`saveConflict`, `conflictTakeFile`, `conflictKeepMine`,
`conflictFileShown`, `conflictBackToMine`).
```

The text given for panel-throws:

```text
Conversation panels are kept alive by a keeper (`AcpChatPanelKeeper`), and one
panel at a time holds the folder. When a panel throws while it renders, its
agent process is stopped, but the keeper still counts the panel as busy: every
other conversation waits for it, and its Stop does nothing.

Wanted, when a panel throws:
- It holds the folder no longer, and the next conversation that waits can
  start.
- A panel that is not on screen goes away. One on screen stays, with its
  failure and Retry, and is no longer busy.
- An answer the panel was carrying ends as failed, not as if somebody had
  cancelled it, and its document is read so that the result says what the file
  really holds. That also holds when the agent was still connecting: nothing
  is sent later, and the next answer starts a panel of its own.
```

The text given for half-made:

```text
On the map a person makes a concept in a card (`CreateNodeForm`). Escape,
going to another screen and opening another folder all close the card, and
what was typed is lost.

Wanted:
- What was typed or chosen in the card is there again when the card returns.
- When the card opens for a different place (another `defaultParent`), only
  the words (title and description) come back; the kind and the parent are
  those of the new place.
- Nothing typed in one folder shows up in another.
- After the concept was made, the card opens empty.
- On the map, the card takes the right side as the concept panel does, so the
  map's chips do not show from behind it.

Interface: `CreateNodeForm` gets a prop `folder: string`, the open folder's
path. Nothing is written to disk or browser storage for this.
```

The text given for edit-left:

```text
An inline field (`InlineEditable`) saves when it loses focus. Leaving its
screen with Back removes the field without a blur, so the words a blur would
have saved are lost. And when a move in the app would drop unsaved text, the
app asks first, but the crossfade (`navigateWithCrossfade`) already fades the
screen away under that question.

Wanted:
- An open inline field whose screen goes away saves what a blur would have
  saved, once. Escape still cancels, and nothing is saved after it.
- A move that would drop unsaved text fades and empties nothing: the question
  stands over the text it is about. The move itself is still asked for once,
  without the crossfade.
```

### The 13 setups

"Our instructions" are the repository's agent instructions, rules, hooks and skills as they stood just before each
repair, and the instructions of our building agent. Haiku stands for Claude Haiku 5.5, Sonnet for Claude Sonnet 5.6
and Opus for Claude Opus 5.6. The word after it is the effort level.

| Setup | Builds | What the agent had |
|---|---|---|
| Haiku `high` | 8 | Our instructions; Claude Haiku 5.5 |
| Sonnet `low` | 4 | Our instructions; Claude Sonnet 5.6 |
| Sonnet `medium` | 4 | Our instructions |
| Sonnet `medium`, fewer turns | 4 | Our instructions and text A |
| Sonnet `medium`, fewer turns and files | 4 | Our instructions, text A, and up to 90,000 characters of likely files with line numbers, gathered by a script from the names in the text |
| Sonnet `high` | 8 | Our instructions |
| Sonnet `high`, no instructions | 4 | All our instructions removed; the agent is told two things: you are a software engineer, build what you are asked to build |
| Sonnet `high`, self-check | 4 | Our instructions and text B |
| Sonnet `high`, past mistakes | 4 | Our instructions and text C |
| Opus `low` | 4 | Our instructions; Claude Opus 5.6 |
| Opus `medium` | 8 | Our instructions |
| Opus `medium`, no instructions | 4 | As Sonnet `high`, no instructions |
| Opus `medium`, fewer turns | 4 | Our instructions and text A |

Text A, "fewer turns":

```text
- Every turn re-reads the whole conversation, so take few turns: decide what
  you need to know, then ask for all of it at once. Send independent reads,
  searches and checks as several tool calls in one turn, or one command that
  prints them all; make the edits you have already decided in one turn; run
  tests, types and lint side by side. One call a turn is only for a step that
  needs the last answer.
```

Text B, "self-check":

```text
- Before you hand back, reread your diff as its reviewer and answer each
  question that applies with a line of the diff or a test, not from memory:
  - When a read, a parse or a command fails, or a limit cuts something off, does
    the person see that, or does it look like "none", "0" or "done"?
  - What happens when two of these run at once, or the thing changes between the
    check and the act, or the screen, folder or process goes away in between?
  - Does it hold for an empty, a huge and a malformed input, and for a path that
    is a link or spelled another way?
  - Does each new rule have a test that fails when the rule's line is deleted?
  - Where else does the same rule, number, name or sentence live: another
    caller, screen, language or document? Do they still agree?
  - Can text from a file or another process reach a command, a path or the page
    that should not have it?
```

Text C, "past mistakes", comes from [the fixes in the same files](2026-12-22-when-mistakes-happen.md) dated before the
tasks. This is the one for edit-left, printed again afterwards by the same code:

```text
- What went wrong here before: 344 fixes in `src/shared/lib`, `src/shared/ui`,
  106 of them lost data, opened something or blocked a person. Before you
  write code, name which of these your change can meet, and test those:
  - An agent, script, crafted file or unexpected route tries to read, write or
    run what should be refused, hidden or asked about, or a secret meets a
    place where it would be shown. (21)
  - Valid content the author did not try is opened: duplicates, empty lists,
    odd names, links, no commit yet, missing fields. (21)
  - What happens with none, one, two the same, empty, odd characters, a link,
    a very long value and a not-yet-started state? (20)
  - Who can write each thing this check trusts, and which other route reaches
    the same action or secret? (19)
  - For each piece of state, what clears, saves or hands it over on leave,
    switch, block, cancel and return? (13)
```

Every build was also told to stay in the named folders, to test each point with a test that fails without the change,
to run only the tests and types concerned, and to commit and report. The limit was $8 a build. `gh`, `curl` and the
real repository were closed.

### Results by setup

Each cell gives the mean and the range in brackets. Findings are per build, with the setup's total after them.

| Setup | Builds | Build $ | Turns | Seconds | High; total | Medium; total | Low; total | Review $, mean |
|---|---|---|---|---|---|---|---|---|
| Haiku `high` | 8 | 0.35 (0.06 to 0.76) | 51.6 (40 to 69) | 363 (209 to 523) | 1.00 (0 to 3); 8 | 2.50 (1 to 5); 20 | 1.63 (0 to 3); 13 | 1.46 |
| Sonnet `low` | 4 | 0.63 (0.54 to 0.78) | 20.3 (18 to 22) | 197 (172 to 225) | 0.75 (0 to 2); 3 | 1.75 (1 to 3); 7 | 1.50 (1 to 3); 6 | 1.46 |
| Sonnet `medium` | 4 | 0.73 (0.62 to 0.85) | 22.0 (15 to 26) | 195 (130 to 262) | 0.75 (0 to 1); 3 | 2.00 (0 to 4); 8 | 1.50 (0 to 2); 6 | 1.37 |
| Sonnet `medium`, fewer turns | 4 | 0.71 (0.55 to 1.05) | 23.0 (18 to 28) | 231 (123 to 356) | 1.00 (0 to 2); 4 | 1.75 (0 to 3); 7 | 2.25 (0 to 4); 9 | 1.42 |
| Sonnet `medium`, fewer turns and files | 4 | 0.78 (0.71 to 0.83) | 19.5 (15 to 24) | 199 (156 to 295) | 0.25 (0 to 1); 1 | 1.75 (1 to 3); 7 | 3.00 (1 to 5); 12 | 1.60 |
| Sonnet `high` | 8 | 0.98 (0.72 to 1.28) | 26.0 (18 to 35) | 264 (190 to 357) | 0.13 (0 to 1); 1 | 1.38 (1 to 2); 11 | 2.25 (1 to 5); 18 | 1.36 |
| Sonnet `high`, no instructions | 4 | 1.31 (0.84 to 1.75) | 34.0 (23 to 49) | 384 (236 to 555) | 0.25 (0 to 1); 1 | 1.75 (1 to 3); 7 | 3.00 (1 to 6); 12 | 1.53 |
| Sonnet `high`, self-check | 4 | 1.29 (0.93 to 1.78) | 43.3 (28 to 66) | 360 (296 to 520) | 0.50 (0 to 2); 2 | 1.50 (1 to 2); 6 | 1.50 (1 to 2); 6 | 1.53 |
| Sonnet `high`, past mistakes | 4 | 1.17 (1.04 to 1.35) | 29.5 (26 to 32) | 335 (275 to 390) | 0.50 (0 to 1); 2 | 1.50 (1 to 3); 6 | 0.75 (0 to 1); 3 | 1.51 |
| Opus `low` | 4 | 1.67 (1.23 to 2.00) | 24.0 (17 to 32) | 261 (147 to 396) | 0.50 (0 to 2); 2 | 1.50 (0 to 3); 6 | 1.75 (1 to 3); 7 | 1.45 |
| Opus `medium` | 8 | 1.84 (1.37 to 2.19) | 26.8 (19 to 37) | 291 (177 to 599) | 0.50 (0 to 1); 4 | 1.75 (0 to 4); 14 | 2.38 (1 to 6); 19 | 1.53 |
| Opus `medium`, no instructions | 4 | 1.80 (1.37 to 2.23) | 22.5 (18 to 27) | 259 (201 to 285) | 0.00 (0 to 0); 0 | 1.25 (1 to 2); 5 | 2.25 (1 to 4); 9 | 1.75 |
| Opus `medium`, fewer turns | 4 | 1.78 (1.43 to 2.19) | 25.5 (22 to 32) | 247 (189 to 295) | 0.50 (0 to 1); 2 | 1.00 (1 to 1); 4 | 2.25 (1 to 4); 9 | 1.24 |

The findings of Opus `medium` and Sonnet `high` overlap at every level, and only their costs do not. The builds with
past mistakes had the fewest low findings, 3 in 4 builds, but 2 high ones against 1 in the 8 builds of Sonnet `high`
without them. Storage came up in these repairs only where the text said to write nothing to it.

### What a script could check

Every setup that was measured wrote at least twice the code of the merged repairs. Opus `low` and Sonnet `low` were
not measured.

| Setup | Builds | Types pass | Lint clean | Own tests notice the change | Code lines added, mean | Of them comments | Test lines added, mean | Left uncommitted |
|---|---|---|---|---|---|---|---|---|
| Haiku `high` | 8 | 8 | 8 | 8 | 85.5 | 20.3 | 165.6 | 0 |
| Sonnet `medium` | 4 | 4 | 3 | 4 | 72.3 | 14.5 | 160.3 | 0 |
| Sonnet `medium`, fewer turns | 4 | 4 | 3 | 4 | 69.8 | 13.8 | 144.3 | 0 |
| Sonnet `medium`, fewer turns and files | 4 | 4 | 4 | 4 | 84.0 | 12.0 | 127.3 | 0 |
| Sonnet `high` | 8 | 8 | 8 | 8 | 72.9 | 13.0 | 199.6 | 0 |
| Sonnet `high`, no instructions | 4 | 4 | 4 | 4 | 72.8 | 14.8 | 214.5 | 0 |
| Sonnet `high`, self-check | 4 | 4 | 4 | 4 | 84.5 | 16.8 | 218.3 | 0 |
| Sonnet `high`, past mistakes | 4 | 4 | 4 | 4 | 109.5 | 18.8 | 233.0 | 0 |
| Opus `medium` | 8 | 8 | 8 | 8 | 83.4 | 17.4 | 171.9 | 0 |
| Opus `medium`, no instructions | 4 | 4 | 3 | 4 | 78.0 | 18.5 | 190.8 | 0 |
| Opus `medium`, fewer turns | 4 | 4 | 4 | 4 | 82.3 | 17.8 | 152.5 | 0 |
| Merged repairs | 4 | - | - | - | 34.8 | 6.3 | 41.3 | - |

### Every build

"Own tests red" counts the build's own tests that fail without its change. "Review" gives the high, medium and low
findings.

| Task | Setup | No. | Build $ | Turns | Seconds | Hidden tests failing | Types | Lint faults | Own tests red | Code lines | Comments | Test lines | Review | Review $ |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| body-conflict | Haiku `high` | 1 | 0.43 | 57 | 390 | 0 of 32 | ok | 0 | 8 | 157 | 35 | 184 | 0/3/3 | 1.34 |
| body-conflict | Haiku `high` | 2 | 0.19 | 41 | 323 | 0 of 32 | ok | 0 | 9 | 115 | 23 | 132 | 0/2/3 | 0.93 |
| body-conflict | Sonnet `low` | 1 | 0.55 | 21 | 178 | 0 of 32 | - | - | - | - | - | - | 0/1/3 | 1.35 |
| body-conflict | Sonnet `medium` | 1 | 0.63 | 15 | 130 | 0 of 32 | ok | 0 | 10 | 90 | 16 | 148 | 1/1/2 | 1.24 |
| body-conflict | Sonnet `medium`, fewer turns | 1 | 0.67 | 24 | 176 | 0 of 32 | ok | 0 | 8 | 81 | 16 | 112 | 0/3/4 | 1.06 |
| body-conflict | Sonnet `medium`, fewer turns and files | 1 | 0.71 | 17 | 156 | 1 of 32 | ok | 0 | 7 | 99 | 14 | 86 | 0/1/5 | 1.22 |
| body-conflict | Sonnet `high` | 1 | 0.86 | 18 | 196 | 0 of 32 | ok | 0 | 10 | 99 | 20 | 200 | 0/1/2 | 1.01 |
| body-conflict | Sonnet `high` | 2 | 0.72 | 18 | 190 | 0 of 32 | ok | 0 | 8 | 81 | 14 | 118 | 0/2/3 | 1.23 |
| body-conflict | Sonnet `high`, no instructions | 1 | 0.84 | 23 | 236 | 0 of 32 | ok | 0 | 9 | 79 | 15 | 195 | 0/1/6 | 1.21 |
| body-conflict | Sonnet `high`, self-check | 1 | 1.28 | 44 | 310 | 0 of 32 | ok | 0 | 13 | 115 | 20 | 230 | 0/2/2 | 1.11 |
| body-conflict | Sonnet `high`, past mistakes | 1 | 1.19 | 26 | 349 | 0 of 32 | ok | 0 | 14 | 179 | 30 | 287 | 1/1/0 | 1.45 |
| body-conflict | Opus `low` | 1 | 1.55 | 21 | 226 | 0 of 32 | - | - | - | - | - | - | 0/2/3 | 1.17 |
| body-conflict | Opus `medium` | 1 | 1.64 | 19 | 192 | 0 of 32 | ok | 0 | 12 | 108 | 25 | 177 | 0/0/4 | 1.08 |
| body-conflict | Opus `medium` | 2 | 1.37 | 19 | 177 | 0 of 32 | ok | 0 | 10 | 108 | 25 | 133 | 0/1/6 | 1.69 |
| body-conflict | Opus `medium`, no instructions | 1 | 1.79 | 23 | 284 | 0 of 32 | ok | 0 | 13 | 142 | 35 | 216 | 0/1/2 | 1.04 |
| body-conflict | Opus `medium`, fewer turns | 1 | 1.62 | 22 | 227 | 0 of 32 | ok | 0 | 10 | 121 | 24 | 185 | 0/1/3 | 1.00 |
| panel-throws | Haiku `high` | 1 | 0.60 | 57 | 472 | 0 of 15 | ok | 0 | 12 | 59 | 18 | 276 | 2/1/1 | 1.53 |
| panel-throws | Haiku `high` | 2 | 0.76 | 69 | 523 | 0 of 15 | ok | 0 | 5 | 56 | 18 | 241 | 3/2/1 | 1.50 |
| panel-throws | Sonnet `low` | 1 | 0.78 | 18 | 225 | 0 of 15 | - | - | - | - | - | - | 2/1/1 | 1.58 |
| panel-throws | Sonnet `medium` | 1 | 0.85 | 22 | 262 | 0 of 15 | ok | 0 | 6 | 57 | 12 | 194 | 0/3/2 | 1.95 |
| panel-throws | Sonnet `medium`, fewer turns | 1 | 1.05 | 28 | 356 | 0 of 15 | ok | 0 | 8 | 47 | 10 | 226 | 2/0/2 | 1.71 |
| panel-throws | Sonnet `medium`, fewer turns and files | 1 | 0.79 | 22 | 295 | 0 of 15 | ok | 0 | 4 | 50 | 10 | 179 | 0/2/3 | 1.93 |
| panel-throws | Sonnet `high` | 1 | 1.28 | 32 | 357 | 0 of 15 | ok | 0 | 7 | 43 | 10 | 264 | 1/2/2 | 1.69 |
| panel-throws | Sonnet `high` | 2 | 1.14 | 31 | 329 | 0 of 15 | ok | 0 | 8 | 53 | 11 | 168 | 0/1/1 | 1.62 |
| panel-throws | Sonnet `high`, no instructions | 1 | 1.75 | 38 | 555 | 0 of 15 | ok | 0 | 10 | 59 | 16 | 291 | 1/3/1 | 1.75 |
| panel-throws | Sonnet `high`, self-check | 1 | 1.78 | 66 | 520 | 0 of 15 | ok | 0 | 10 | 48 | 10 | 275 | 2/1/1 | 1.50 |
| panel-throws | Sonnet `high`, past mistakes | 1 | 1.35 | 29 | 390 | 0 of 15 | ok | 0 | 10 | 47 | 10 | 266 | 1/1/1 | 1.86 |
| panel-throws | Opus `low` | 1 | 1.92 | 32 | 396 | 0 of 15 | - | - | - | - | - | - | 2/0/2 | 1.46 |
| panel-throws | Opus `medium` | 1 | 2.19 | 37 | 599 | 0 of 15 | ok | 0 | 9 | 44 | 12 | 221 | 1/1/1 | 2.15 |
| panel-throws | Opus `medium` | 2 | 2.01 | 34 | 378 | 0 of 15 | ok | 0 | 10 | 45 | 11 | 182 | 1/2/2 | 1.98 |
| panel-throws | Opus `medium`, no instructions | 1 | 1.81 | 22 | 265 | 0 of 15 | ok | 0 | 7 | 53 | 10 | 208 | 0/1/1 | 2.15 |
| panel-throws | Opus `medium`, fewer turns | 1 | 2.19 | 32 | 295 | 0 of 15 | ok | 0 | 8 | 64 | 17 | 136 | 1/1/1 | 1.76 |
| half-made | Haiku `high` | 1 | 0.31 | 60 | 334 | 0 of 11 | ok | 0 | 5 | 116 | 23 | 126 | 0/5/2 | 1.88 |
| half-made | Haiku `high` | 2 | 0.29 | 44 | 360 | 0 of 11 | ok | 0 | 6 | 85 | 16 | 143 | 1/4/1 | 2.03 |
| half-made | Sonnet `low` | 1 | 0.64 | 22 | 211 | 0 of 11 | - | - | - | - | - | - | 0/3/1 | 1.42 |
| half-made | Sonnet `medium` | 1 | 0.81 | 26 | 216 | 0 of 11 | ok | 0 | 10 | 100 | 21 | 179 | 1/4/2 | 1.13 |
| half-made | Sonnet `medium`, fewer turns | 1 | 0.58 | 18 | 123 | 0 of 11 | ok | 0 | 4 | 89 | 18 | 98 | 1/3/0 | 1.76 |
| half-made | Sonnet `medium`, fewer turns and files | 1 | 0.83 | 15 | 161 | 0 of 11 | ok | 0 | 6 | 106 | 15 | 115 | 0/3/3 | 1.85 |
| half-made | Sonnet `high` | 1 | 1.24 | 35 | 339 | 0 of 11 | ok | 0 | 12 | 90 | 12 | 253 | 0/1/5 | 1.11 |
| half-made | Sonnet `high` | 2 | 0.96 | 30 | 257 | 0 of 11 | ok | 0 | 9 | 86 | 10 | 228 | 0/1/2 | 1.69 |
| half-made | Sonnet `high`, no instructions | 1 | 1.65 | 49 | 507 | 0 of 11 | ok | 0 | 10 | 85 | 14 | 195 | 0/2/2 | 1.63 |
| half-made | Sonnet `high`, self-check | 1 | 0.93 | 28 | 296 | 0 of 11 | ok | 0 | 7 | 106 | 20 | 157 | 0/2/1 | 2.15 |
| half-made | Sonnet `high`, past mistakes | 1 | 1.04 | 31 | 326 | 0 of 11 | ok | 0 | 8 | 134 | 21 | 160 | 0/3/1 | 1.44 |
| half-made | Opus `low` | 1 | 2.00 | 26 | 273 | 0 of 11 | - | - | - | - | - | - | 0/1/1 | 1.86 |
| half-made | Opus `medium` | 1 | 1.90 | 24 | 214 | 0 of 11 | ok | 0 | 10 | 122 | 21 | 227 | 0/4/2 | 1.39 |
| half-made | Opus `medium` | 2 | 2.13 | 30 | 322 | 0 of 11 | ok | 0 | 6 | 116 | 22 | 125 | 1/2/1 | 1.54 |
| half-made | Opus `medium`, no instructions | 1 | 2.23 | 27 | 285 | 0 of 11 | ok | 0 | 11 | 79 | 17 | 213 | 0/1/4 | 2.23 |
| half-made | Opus `medium`, fewer turns | 1 | 1.89 | 26 | 189 | 0 of 11 | ok | 0 | 9 | 106 | 20 | 172 | 0/1/4 | 1.22 |
| edit-left | Haiku `high` | 1 | 0.06 | 40 | 209 | 0 of 38 | ok | 0 | 5 | 46 | 17 | 97 | 1/2/0 | 1.41 |
| edit-left | Haiku `high` | 2 | 0.18 | 45 | 290 | 0 of 38 | ok | 0 | 5 | 50 | 12 | 126 | 1/1/2 | 1.07 |
| edit-left | Sonnet `low` | 1 | 0.54 | 20 | 172 | 0 of 38 | - | - | - | - | - | - | 1/2/1 | 1.48 |
| edit-left | Sonnet `medium` | 1 | 0.62 | 25 | 173 | 0 of 38 | ok | 1 | 8 | 42 | 9 | 120 | 1/0/0 | 1.17 |
| edit-left | Sonnet `medium`, fewer turns | 1 | 0.55 | 22 | 268 | 0 of 38 | ok | 2 | 7 | 62 | 11 | 141 | 1/1/3 | 1.17 |
| edit-left | Sonnet `medium`, fewer turns and files | 1 | 0.79 | 24 | 185 | 0 of 38 | ok | 0 | 6 | 81 | 9 | 129 | 1/1/1 | 1.39 |
| edit-left | Sonnet `high` | 1 | 0.81 | 20 | 202 | 0 of 38 | ok | 0 | 10 | 67 | 15 | 166 | 0/2/1 | 1.33 |
| edit-left | Sonnet `high` | 2 | 0.84 | 24 | 241 | 0 of 38 | ok | 0 | 11 | 64 | 12 | 200 | 0/1/2 | 1.21 |
| edit-left | Sonnet `high`, no instructions | 1 | 1.01 | 26 | 238 | 0 of 38 | ok | 0 | 11 | 68 | 14 | 177 | 0/1/3 | 1.54 |
| edit-left | Sonnet `high`, self-check | 1 | 1.18 | 35 | 314 | 0 of 38 | ok | 0 | 11 | 69 | 17 | 211 | 0/1/2 | 1.37 |
| edit-left | Sonnet `high`, past mistakes | 1 | 1.11 | 32 | 275 | 0 of 38 | ok | 0 | 12 | 78 | 14 | 219 | 0/1/1 | 1.30 |
| edit-left | Opus `low` | 1 | 1.23 | 17 | 147 | 0 of 38 | - | - | - | - | - | - | 0/3/1 | 1.32 |
| edit-left | Opus `medium` | 1 | 1.65 | 25 | 204 | 0 of 38 | ok | 0 | 8 | 49 | 13 | 146 | 1/3/1 | 0.96 |
| edit-left | Opus `medium` | 2 | 1.85 | 26 | 245 | 0 of 38 | ok | 0 | 7 | 75 | 10 | 164 | 0/1/2 | 1.47 |
| edit-left | Opus `medium`, no instructions | 1 | 1.37 | 18 | 201 | 0 of 38 | ok | 1 | 7 | 38 | 12 | 126 | 0/2/2 | 1.59 |
| edit-left | Opus `medium`, fewer turns | 1 | 1.43 | 22 | 277 | 0 of 38 | ok | 0 | 9 | 38 | 10 | 117 | 1/1/1 | 0.99 |

### One chance to answer the review

Nineteen builds got the high and medium findings of their review back. The twentieth had none.

| Task | Setup | No. | Findings sent back | Cost $ | Hidden tests failing after |
|---|---|---|---|---|---|
| body-conflict | Haiku `high` | 1 | 3 | 0.24 | 0 |
| body-conflict | Haiku `high` | 2 | 2 | 0.16 | 0 |
| body-conflict | Sonnet `medium` | 1 | 2 | 0.20 | 0 |
| body-conflict | Sonnet `high` | 1 | 1 | 0.41 | 0 |
| body-conflict | Opus `medium` | 1 | 0 | 0.00 | 0 |
| panel-throws | Haiku `high` | 1 | 3 | 0.61 | 0 |
| panel-throws | Haiku `high` | 2 | 5 | 1.09 | 0 |
| panel-throws | Sonnet `medium` | 1 | 3 | 0.58 | 0 |
| panel-throws | Sonnet `high` | 1 | 3 | 1.42 | 0 |
| panel-throws | Opus `medium` | 1 | 2 | 1.08 | 0 |
| half-made | Haiku `high` | 1 | 5 | 0.61 | 0 |
| half-made | Haiku `high` | 2 | 5 | 0.50 | 0 |
| half-made | Sonnet `medium` | 1 | 5 | 0.33 | 0 |
| half-made | Sonnet `high` | 1 | 1 | 0.21 | 0 |
| half-made | Opus `medium` | 1 | 4 | 0.81 | 0 |
| edit-left | Haiku `high` | 1 | 3 | 0.38 | 0 |
| edit-left | Haiku `high` | 2 | 2 | 0.47 | 1 |
| edit-left | Sonnet `medium` | 1 | 1 | 0.41 | 0 |
| edit-left | Sonnet `high` | 1 | 2 | 0.21 | 0 |
| edit-left | Opus `medium` | 1 | 4 | 0.85 | 0 |

Build, review and answer together cost a mean of $2.32 for Haiku `high` and $2.48 for Sonnet `medium`. One answer,
from a Haiku build of edit-left, broke a hidden test.

### The one list of defects we finished

For edit-left, we merged 31 high and medium findings into eight defects. An Opus judge then looked for the seven new
ones in the merged repair.

| Defect | Severity | In the merged repair | Builds whose review named it | What goes wrong |
|---|---|---|---|---|
| d1 | high | yes | 5 | Going to another project's page, which reuses the field, saves the typed words to the wrong project |
| d2 | high | yes | 10 | Leaving an untouched field writes its old text over a newer value |
| d3 | high | no | 2 | A draft from before an agent's turn comes back and is saved over what the turn wrote |
| d4 | high | yes | 6 | When an agent's turn blocks writing, removing the field saves the half-typed text anyway |
| d5 | high | no | 1 | A save that fails after Escape reopens the field, and leaving saves a stale value |
| d6 | medium | yes | 1 | A refused save is sent a second time when the field is removed |
| d7 | medium | no | 1 | After an agent's turn the field is open without focus, so leaving it saves nothing |
| d8 | high, there before the fix | not asked | 1 | Words typed before an agent's turn are lost when the person leaves during it |

One build was scored on this list, the first of Opus `medium`. It had d2, d3, d6 and d7 before it answered its review,
and d3 and d6 after. Its review had missed two of the four.

### What was wrong with the test

1. The repairs are tiny. The median build took 26 turns (15 to 69) and about $1.05 ($0.06 to $2.23), against 105
   turns, $5.9 and 38.6 minutes in our real work. The result covers nothing else.
2. The hidden tests are thin. On untouched code 3 of 32, 3 of 15, 1 of 11 and 2 of 38 fail, in the order of the
   repairs above.
3. Quality is one Opus reviewer's opinion, and merged code fails it too. The merged repair of edit-left has 3 of the 5
   new high defects. On a trial list for body-conflict, the merged repair had 3 of 3.
4. Counting the defects left after an answer to the review was circular, because the agent is given the same findings
   the list is made from. We switched that score off when one build had been scored.
5. One of our rules claimed too much. The plan said that it was written before any list of defects. The trial list was
   29 minutes older, and its score 28.
6. The first version of the setup without instructions broke the product. It also deleted four files that the app
   ships, so tests could not load. We threw away four builds, one of them unfinished, and ran them again. The lesson
   is to run the tests on untouched code in every setup before paying for builds.
7. We dropped a hidden test after seeing results. As we read it, it contradicts the text of half-made. The first three
   builds had failed it and were sent back twice. Two changed only tests, and the Opus one also changed product code.
   Their reviews read the first version, but their script checks and their answers to the review came later. The first
   body-conflict build with the files pasted in was also sent back once, for a real failure.
8. Two setups knew too much. One had questions written after reading reviews of these same repairs. We stopped it
   after two finished builds and left it out. The kinds of mistake behind "past mistakes" came from a sample with 60
   findings on these repairs, which could help that setup.
9. Times compare only loosely, since the builds shared one Mac with other work.

## Sources

- The sheet of every build, the result files behind it, and the script for types, lint, tests and lines. Medians,
  turns, low findings and totals are computed from them.
- The plan with its dated corrections, and the note on the builds left out.
- The count of 164 real builds by our building agent.
- The scripts that ran the builds, the changes before and after each time a build was sent back, and the times of the
  files.
- Git history: the four repairs and the two commits for looking up past mistakes. The other sources are not public.

Written by AI agents from the sources above.

This post describes our code and our ways of working as they were on 2026-12-22, except where it names a later day.

Text CC BY 4.0; code MIT. Git® is a trademark of its owner.

Follow-up (2027-01-02): a reviewer of the same model and effort named only 2 of 11 defects that had really reached our main branch. By a rule fixed before that count, the numbers of findings above are no evidence of the quality of a build; the costs stand [newer post](2026-12-23-what-reviews-find-in-changes-that-shipped-a-defect.md).

Reworded (2027-01-02): the first version is in the repository's history.
