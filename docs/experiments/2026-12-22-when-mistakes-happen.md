---
title: Serious mistakes seldom show on the ordinary path
doc_type: experiment
status: historical
area: agents
id: 2026-12-22-when-mistakes-happen
date: 2026-12-22
subjects:
  - fix-commits
  - code-review
method: audit
metrics:
  window_days: 60
  mistakes_counted: 3191
  mistakes_from_fix_commits: 2841
  mistakes_from_real_reviews: 234
  mistakes_from_blind_reviews: 116
  mistakes_serious: 883
  mistakes_serious_every_time: 82
  mistakes_lost_or_wrong_data: 304
  serious_share_rust_git_pct: 69.9
  serious_share_rust_git_without_protection_pct: 60.6
  serious_share_map_drawing_pct: 8.7
  serious_share_map_drawing_without_protection_pct: 8.7
  fix_commits_naming_agent_coauthor: 2724
  classifier_sample: 180
  classifier_agreement_cause_pct: 82.2
  classifier_agreement_moment_pct: 85.6
  cost_usd: 9.03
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
  models: "lead: opus unrecorded; taxonomy: opus high; classifier: sonnet medium; second-classifier: opus medium; code-reviewer: opus high"
  ci_runner: none
  base_commit: "58e0efa3ed2518ef27a3d4654629fb554c66f0a8"
links:
  - 366803cbf0
  - 408a523b3a
  - deaa1add6a
  - 0ba4e84f0e
  - 541e75e7af
  - 026e6cbae1
---

# Serious mistakes seldom show on the ordinary path

## Question

What causes the mistakes in an app that AI agents mostly write, and at which
moment does each show itself? A model filed 3,191 mistakes somebody had found.
Of the 883 serious ones, 82 (9.3%) show every time, on the ordinary path; the
rest were filed under a condition, such as rarer content or a save still
running. No cause dominates: the commonest, a legal input nobody listed, is 415
(13.0%).

## Why it mattered

Questions asked before a change is handed back should come from our own
history, not from a guess.

## Method

**The app** is a desktop program in TypeScript and Rust. It draws a map from a
folder of Markdown notes that people and AI agents both edit, reads the
project's Git® history, and gives agents access through an MCP server.

**How much agents wrote.** Of 2,862 fix commits, 2,724 name Claude or Codex as
co-author. That does not say who wrote which line. The count:

```sh
git log 58e0efa3ed --no-merges --since=2026-10-23T22:31:00+09:00 \
  --format='%s%x01%(trailers:key=Co-Authored-By,valueonly,separator=;)' |
  awk -F'\001' '/^fix(\(|:)/ {n++; if (tolower($2) ~ /claude|codex/) c++}
    END {print c, n}'
```

**What was collected:**

| Source | Records | What it is |
|---|---|---|
| Fix commits | 2,862 | Every non-merge commit on the main branch in the 60 days before the run whose subject starts with `fix:` or `fix(`. Dated 2026-10-23 to 2026-12-22. |
| Real reviews | 234 | Numbered items in messages sent to a building agent in the last 14 days, kept when the start of the message mentions a verdict, a review or a fix round. A script split them, so an item is not always one clean finding. |
| Blind reviews | 116 | Every finding (14 high, 48 medium, 54 low) from the reviews finished by then in a replay: four past tasks built again by several models. The reviewer, Claude Opus 5.6 at `high`, saw the task and the change, not which model wrote it. |

**Classes.** No person chose them. Opus at `high` read the first 520 characters
of 380 evenly spaced records (260 fix commits, 60 of each review kind). It
returned 16 moments and 18 causes, plus "other" and "no author mistake".

**Filing.** Claude Sonnet 5.6 at `medium` gave each record one cause, moment,
harm and area, 50 at a time. It saw up to 800 characters (for a commit, its
message) and up to four file names, not the diff. It filed 21 as no author
mistake.

**Serious** means lost or wrong data, exposed or unsafe (a secret, a
permission, an unsafe write), or blocked (the person cannot do it).

**Second opinion.** Opus at `medium` refiled 180 evenly spaced records:

| Judgement | Same answer, of 180 | Share |
|---|---|---|
| Cause | 148 | 82.2% |
| Moment | 154 | 85.6% |
| Harm | 159 | 88.3% |
| Area | 177 | 98.3% |
| Serious or not (Sonnet 48, Opus 50) | 168 | 93.3% |

**Cost:** filing $7.55, second opinion $0.78, classes $0.70; the reviews are
not included.

**Environment:** one Apple M5 Pro Mac, macOS 27.2.1, Claude Code 2.1.355,
2026-12-22, about 22:31 to 22:39 KST; no tools, no project settings. Load was
not read.

## Results

### The causes, and what to ask about each

Another team could reuse this table. The wording is the model's, shortened.
"Other" holds the remaining 44.

| # | Cause | What the author did | Ask or run before handing back | Mistakes | Share |
|---|---|---|---|---|---|
| 1 | case not listed | Wrote for the usual shape and did not list the other values the type, format or data allows. | Ask: what happens with none, one, two the same, empty, odd characters, a link, a very long value and a not-yet-started state? | 415 | 13.0% |
| 2 | sibling missed | Added or changed behaviour at the place in front of them and did not search for the other callers, doors, adapters, scripts, lists or strings that need the same change. | Run: search for every user of the thing changed and list each as done or not needed. | 343 | 10.7% |
| 3 | one picture judged | Looked at one window, text size, zoom and resting picture and assumed the rest would hold. | Run: capture the smallest window, larger text, longest name and open panel, and sample the frames between start and end for overlap, cut-off and jumps. | 302 | 9.5% |
| 4 | wrong yardstick | Used something easy to read (a time, a name, an order, a nearby date, a raw text match, a different unit) as if it were the fact in question. | Ask: what exactly does this value measure, and when can it differ from what I claim it means? | 259 | 8.1% |
| 5 | repo gate skipped | Ran only the checks of their own slice and did not know or run the repository-wide rule that covers the change. | Run: the full contract, lint, vocabulary and registration set over the changed files before handing back. | 221 | 6.9% |
| 6 | protection bypassed | Guarded the expected path and trusted a name, file, variable or permission that someone else can set, or gave more access than needed. | Ask: who can write each thing this check trusts, and which other route reaches the same action or secret? | 173 | 5.4% |
| 7 | state outlives owner | Wrote how state begins but not what happens to it when its owner leaves, is replaced, pauses or comes back. | Ask: for each piece of state, what clears, saves or hands it over on leave, switch, block, cancel and return? | 170 | 5.3% |
| 8 | platform assumed | Relied on behaviour of one operating system, file system, browser, runtime or system language. | Ask: what do Windows, Linux, macOS, Safari and another system language do with this call, and which run proves it? | 164 | 5.1% |
| 9 | failure read as answer | Handled only success, so an error, refusal, timeout or unknown became empty, clean, permitted or the wrong kind of error. | Run: make each call fail once and assert that the result differs from empty and from success. | 152 | 4.8% |
| 10 | unread as newcomer | Placed correct information without reading the whole screen from the top as someone who does not know the code. | Ask: does each line tell this reader something new, in the order they need it, in words they know? | 148 | 4.6% |
| 11 | claim not backed | Wrote a message, hint, card, document or comment from intention or memory and did not trace it to the condition that makes it true. | Ask: for each sentence, which line of code guarantees it, in every state where it is shown? | 147 | 4.6% |
| 12 | outside tool assumed | Relied on a belief about Git, GitHub, a test harness, a renderer, a web policy, a vendor or a licence without checking its documentation or a real answer. | Ask: where is the recorded real output or the written rule that shows it behaves this way? | 137 | 4.3% |
| 13 | rule kept twice | Wrote a second copy of a decision, constant or count instead of calling the existing one, and the copies gave different answers. | Ask: does another place already answer this question, and can both call one function or be held equal by a test? | 131 | 4.1% |
| 14 | stale held value | Read or received a value, waited or let the person type, and then wrote or acted on it as if nobody else could have changed it meanwhile. | Ask: between reading this and using it, who else can change it, and do I compare with the text or state it was made from? | 118 | 3.7% |
| 15 | work not bounded | Did not count how often the work runs or how it grows with folder size, keystrokes, renders or jobs. | Ask: how many reads, renders or runs does this cause for the largest folder, and what stops it? | 117 | 3.7% |
| 16 | guard without failing test | Added a rule or guard and saw green tests, but never checked that a test turns red without it. | Run: delete or invert each new condition and label mapping and require at least one failing test. | 65 | 2.0% |
| 17 | focus not followed | Assumed a mouse and eyes, and did not ask where focus, caret or selection stands after an element is replaced, opened or updated. | Run: do the whole task by keyboard and assert the focused element and selection after each step. | 55 | 1.7% |
| 18 | half-done steps | Wrote a sequence of writes, moves or clean-ups with no plan for a stop between two of them. | Run: stop the operation after each step, start again, and assert that nothing is lost, stuck or left behind. | 30 | 0.9% |

### Causes by source and harm

| # | Cause | All | Fixes | Real reviews | Blind reviews | Lost or wrong data | Exposed or unsafe | Blocked | Misled | Slowed | Looks or reads badly | Team only | Serious share |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| 1 | case not listed | 415 | 385 | 24 | 6 | 64 | 7 | 69 | 102 | 11 | 111 | 51 | 33.7% |
| 2 | sibling missed | 343 | 312 | 23 | 8 | 23 | 22 | 41 | 72 | 15 | 76 | 94 | 25.1% |
| 3 | one picture judged | 302 | 298 | 4 | 0 | 1 | 1 | 23 | 4 | 2 | 269 | 2 | 8.3% |
| 4 | wrong yardstick | 259 | 234 | 20 | 5 | 31 | 5 | 14 | 93 | 17 | 61 | 38 | 19.3% |
| 5 | repo gate skipped | 221 | 217 | 4 | 0 | 0 | 0 | 4 | 1 | 1 | 42 | 173 | 1.8% |
| 6 | protection bypassed | 173 | 148 | 25 | 0 | 2 | 162 | 0 | 2 | 0 | 0 | 7 | 94.8% |
| 7 | state outlives owner | 170 | 146 | 6 | 18 | 47 | 5 | 27 | 19 | 35 | 35 | 2 | 46.5% |
| 8 | platform assumed | 164 | 157 | 7 | 0 | 19 | 2 | 44 | 18 | 4 | 16 | 61 | 39.6% |
| 9 | failure read as answer | 152 | 136 | 14 | 2 | 14 | 12 | 14 | 88 | 3 | 7 | 14 | 26.3% |
| 10 | unread as newcomer | 148 | 137 | 11 | 0 | 3 | 1 | 2 | 13 | 11 | 118 | 0 | 4.1% |
| 11 | claim not backed | 147 | 116 | 25 | 6 | 4 | 2 | 8 | 105 | 2 | 1 | 25 | 9.5% |
| 12 | outside tool assumed | 137 | 132 | 5 | 0 | 13 | 8 | 21 | 17 | 9 | 20 | 49 | 30.7% |
| 13 | rule kept twice | 131 | 117 | 14 | 0 | 14 | 3 | 11 | 56 | 1 | 29 | 17 | 21.4% |
| 14 | stale held value | 118 | 89 | 11 | 18 | 53 | 10 | 18 | 11 | 6 | 16 | 4 | 68.6% |
| 15 | work not bounded | 117 | 112 | 5 | 0 | 0 | 0 | 18 | 0 | 76 | 5 | 18 | 15.4% |
| 16 | guard without failing test | 65 | 9 | 12 | 44 | 0 | 0 | 0 | 0 | 0 | 0 | 65 | 0.0% |
| 17 | focus not followed | 55 | 44 | 3 | 8 | 6 | 0 | 17 | 3 | 19 | 10 | 0 | 41.8% |
|  | other | 44 | 24 | 20 | 0 | 0 | 0 | 0 | 0 | 5 | 15 | 24 | 0.0% |
| 18 | half-done steps | 30 | 28 | 1 | 1 | 10 | 0 | 8 | 6 | 0 | 3 | 3 | 60.0% |

**Blind reviews found other things than the history holds**, a guard without a
failing test above all. Part of this is our doing: the reviewer was asked by
name for rules without a failing test and for cases that lose data.

### The moments

| Moment | When it shows | Mistakes | Share |
|---|---|---|---|
| every time | The ordinary path on the author's own machine shows it at the first use or reading, with no special content, timing or size. | 654 | 20.5% |
| unusual content | Valid content the author did not try is opened: duplicates, empty lists, odd names, links, no commit yet, missing fields. | 423 | 13.3% |
| repo check | Lint, types, a contract, a vocabulary rule or a registration check turns red on the change or on main, before a person meets a fault. | 289 | 9.1% |
| another setup | The app or tool runs on another operating system, file system, browser, installed build or interface language than the author's. | 222 | 7.0% |
| tight room | The space is smaller, larger or shared differently than in the author's picture, or the map rests at another zoom, and the still picture is wrong. | 216 | 6.8% |
| while running | A save, read, build, agent turn or page load has not finished, and an action or late answer arrives in between. | 193 | 6.0% |
| protection tested | An agent, script, crafted file or unexpected route tries to read, write or run what should be refused, hidden or asked about, or a secret meets a place where it would be shown. | 187 | 5.9% |
| after failure | A read, write, network call or process is refused, times out or dies, and the app must say so or recover. | 182 | 5.7% |
| large amount | The number of files, rows, edges, bytes or keystrokes grows until it is slow, heavy, cut off or past a limit. | 142 | 4.5% |
| landing or release | The merge queue, CI runner, release job, promotion or hosted check runs, and stops, waits, passes wrongly or leaves something out. | 120 | 3.8% |
| leave or return | The person goes to another screen, folder or item, closes a panel, or returns to where they were, within one session. | 119 | 3.7% |
| mid motion | An animation, transition or redraw is under way, and a jump, blink, overlap or needless repaint shows in the frames between start and end. | 114 | 3.6% |
| next code change | Today's behaviour is right, but a later edit can break or bypass the rule and no test or check will notice. It is found only by removing the rule or in review. | 106 | 3.3% |
| changed underneath | An agent, another program or a refresh changes a file or value while a person has it open or holds an older copy. | 85 | 2.7% |
| later run | The same action is done again, the app is relaunched, or hours or days pass, and what the earlier run left matters. | 79 | 2.5% |
| keyboard or reader | The person moves, types or listens without the mouse, and focus, caret, visible focus mark, name or announcement is wrong. | 60 | 1.9% |

### Moments by source and harm

| Moment | All | Fixes | Real reviews | Blind reviews | Lost or wrong data | Exposed or unsafe | Blocked | Misled | Slowed | Looks or reads badly | Team only | Serious share |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| every time | 654 | 584 | 69 | 1 | 25 | 11 | 46 | 171 | 47 | 278 | 76 | 12.5% |
| unusual content | 423 | 395 | 28 | 0 | 85 | 14 | 58 | 178 | 7 | 65 | 16 | 37.1% |
| repo check | 289 | 286 | 3 | 0 | 1 | 0 | 4 | 2 | 3 | 42 | 237 | 1.7% |
| another setup | 222 | 204 | 18 | 0 | 18 | 4 | 56 | 31 | 6 | 45 | 62 | 35.1% |
| tight room | 216 | 210 | 3 | 3 | 1 | 1 | 26 | 5 | 2 | 180 | 1 | 13.0% |
| while running | 193 | 169 | 11 | 13 | 45 | 12 | 34 | 42 | 22 | 29 | 9 | 47.2% |
| protection tested | 187 | 162 | 25 | 0 | 4 | 174 | 2 | 3 | 0 | 0 | 4 | 96.3% |
| after failure | 182 | 163 | 10 | 9 | 23 | 10 | 29 | 89 | 4 | 16 | 11 | 34.1% |
| large amount | 142 | 132 | 10 | 0 | 3 | 0 | 28 | 13 | 64 | 26 | 8 | 21.8% |
| landing or release | 120 | 114 | 6 | 0 | 2 | 3 | 3 | 2 | 1 | 0 | 109 | 6.7% |
| leave or return | 119 | 97 | 5 | 17 | 39 | 2 | 14 | 12 | 32 | 19 | 1 | 46.2% |
| mid motion | 114 | 113 | 1 | 0 | 0 | 0 | 1 | 1 | 1 | 107 | 4 | 0.9% |
| next code change | 106 | 36 | 26 | 44 | 0 | 5 | 0 | 0 | 1 | 0 | 100 | 4.7% |
| changed underneath | 85 | 53 | 5 | 27 | 46 | 2 | 7 | 21 | 2 | 6 | 1 | 64.7% |
| later run | 79 | 67 | 12 | 0 | 12 | 2 | 9 | 34 | 7 | 7 | 8 | 29.1% |
| keyboard or reader | 60 | 56 | 2 | 2 | 0 | 0 | 22 | 6 | 18 | 14 | 0 | 36.7% |

### Lost or wrong data

The first four moments hold 215 of these 304 mistakes (70.7%).

| Moment | Mistakes, of 304 | Share |
|---|---|---|
| unusual content | 85 | 28.0% |
| changed underneath | 46 | 15.1% |
| while running | 45 | 14.8% |
| leave or return | 39 | 12.8% |
| every time | 25 | 8.2% |
| after failure | 23 | 7.6% |
| another setup | 18 | 5.9% |
| later run | 12 | 3.9% |
| protection tested | 4 | 1.3% |
| large amount | 3 | 1.0% |
| landing or release | 2 | 0.7% |
| tight room | 1 | 0.3% |
| repo check | 1 | 0.3% |

| Cause | Mistakes, of 304 | Share |
|---|---|---|
| case not listed | 64 | 21.1% |
| stale held value | 53 | 17.4% |
| state outlives owner | 47 | 15.5% |
| wrong yardstick | 31 | 10.2% |
| sibling missed | 23 | 7.6% |
| platform assumed | 19 | 6.3% |
| rule kept twice | 14 | 4.6% |
| failure read as answer | 14 | 4.6% |
| outside tool assumed | 13 | 4.3% |
| half-done steps | 10 | 3.3% |
| focus not followed | 6 | 2.0% |
| claim not backed | 4 | 1.3% |
| unread as newcomer | 3 | 1.0% |
| protection bypassed | 2 | 0.7% |
| one picture judged | 1 | 0.3% |

### Serious mistakes: moment against cause

Column numbers are the cause numbers above; an empty cell is zero.

| Moment | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10 | 11 | 12 | 13 | 14 | 15 | 16 | 17 | 18 |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| every time | 10 | 31 | 2 | 3 |  | 1 | 6 | 1 |  | 6 | 11 | 7 | 3 | 1 |  |  |  |  |
| while running | 4 | 8 |  | 6 |  | 2 | 19 | 1 | 3 |  |  | 4 | 1 | 41 | 2 |  |  |  |
| changed underneath | 2 | 1 |  | 8 |  |  | 1 | 1 | 2 |  | 1 |  |  | 33 |  |  | 6 |  |
| leave or return | 3 | 6 |  | 3 |  |  | 42 |  |  |  |  |  |  | 1 |  |  |  |  |
| later run | 6 | 2 |  | 4 |  |  | 4 |  | 4 |  |  | 2 | 1 |  |  |  |  |  |
| after failure | 4 | 5 |  | 1 |  | 2 | 5 |  | 24 |  |  | 1 |  | 1 | 1 |  |  | 18 |
| another setup | 3 | 8 |  | 2 | 1 | 1 |  | 58 | 1 |  |  | 4 |  |  |  |  |  |  |
| tight room | 2 | 1 | 23 |  |  |  | 1 |  |  |  |  |  | 1 |  |  |  |  |  |
| mid motion |  |  |  |  |  |  | 1 |  |  |  |  |  |  |  |  |  |  |  |
| unusual content | 94 | 10 |  | 16 |  | 1 |  | 3 | 1 |  |  | 17 | 15 |  |  |  |  |  |
| large amount | 6 | 1 |  | 3 |  |  |  |  |  |  | 1 | 2 | 3 |  | 15 |  |  |  |
| keyboard or reader | 1 |  |  | 1 |  |  |  | 1 |  |  | 1 |  | 1 |  |  |  | 17 |  |
| repo check | 1 |  |  |  | 3 |  |  |  | 1 |  |  |  |  |  |  |  |  |  |
| landing or release |  | 2 |  | 1 |  | 1 |  |  | 1 |  |  | 1 |  | 2 |  |  |  |  |
| protection tested | 4 | 11 |  | 1 |  | 152 |  |  | 3 |  |  | 4 | 3 | 2 |  |  |  |  |
| next code change |  |  |  | 1 |  | 4 |  |  |  |  |  |  |  |  |  |  |  |  |

### By part of the code

Fix commits only, test files left out. The parts do not overlap, but a commit
that touches two counts in both. "Protection left out" drops the fixes filed
under the moment "protection tested".

| Part | Fixes | Serious | Share | Fixes, protection left out | Serious, protection left out | Share, protection left out | Commonest causes of the serious | Commonest moments of the serious |
|---|---|---|---|---|---|---|---|---|
| Rust that reads Git, sources and confined files | 183 | 128 | 69.9% | 137 | 83 | 60.6% | protection bypassed 25%, platform assumed 16%, case not listed 15%, outside tool assumed 10%, sibling missed 8% | protection tested 35%, unusual content 32%, another setup 16%, after failure 6%, changed underneath 4% |
| MCP server | 211 | 103 | 48.8% | 189 | 81 | 42.9% | case not listed 21%, protection bypassed 17%, sibling missed 12%, platform assumed 8%, outside tool assumed 7% | unusual content 30%, protection tested 21%, every time 15%, another setup 11%, large amount 9% |
| Rust, everything else | 576 | 271 | 47.0% | 496 | 191 | 38.5% | protection bypassed 27%, case not listed 20%, stale held value 9%, platform assumed 8%, sibling missed 7% | protection tested 30%, unusual content 23%, while running 11%, another setup 10%, after failure 7% |
| Screen state and logic | 860 | 279 | 32.4% | 815 | 235 | 28.8% | case not listed 17%, state outlives owner 15%, protection bypassed 15%, sibling missed 10%, stale held value 8% | unusual content 18%, protection tested 16%, every time 15%, leave or return 11%, while running 10% |
| Screens | 915 | 199 | 21.7% | 896 | 182 | 20.3% | state outlives owner 18%, case not listed 13%, sibling missed 13%, one picture judged 10%, protection bypassed 10% | every time 19%, leave or return 14%, unusual content 11%, tight room 10%, while running 9% |
| Map drawing | 311 | 27 | 8.7% | 311 | 27 | 8.7% | case not listed 19%, wrong yardstick 19%, one picture judged 15%, sibling missed 11%, failure read as answer 7% | every time 26%, keyboard or reader 15%, tight room 15%, unusual content 15%, after failure 7% |
| Scripts and CI | 401 | 53 | 13.2% | 385 | 40 | 10.4% | protection bypassed 30%, platform assumed 13%, case not listed 11%, sibling missed 11%, stale held value 8% | protection tested 25%, another setup 15%, unusual content 15%, every time 11%, landing or release 9% |
| Agent instructions and settings | 58 | 19 | 32.8% | 50 | 12 | 24.0% | protection bypassed 37%, state outlives owner 21%, failure read as answer 16%, half-done steps 5%, platform assumed 5% | protection tested 37%, after failure 16%, every time 11%, leave or return 11%, changed underneath 5% |

**The gap between parts is not from security sweeps alone.** Between the first
row and the map drawing it is 61.2 points, and still 51.9 with protection fixes
left out. That moment is a stand-in for the sweeps, not a list of them.

### Six cases

Picked by us from 36 that a script took evenly from the commonest serious pairs.

- **Unusual content, case not listed** (`366803cbf0`). A title such as
  `Keep "all"` lost its last quote mark.
- **Changed underneath, stale held value** (`408a523b3a`). Saving a
  note silently replaced a line an agent had added while the person typed.
- **While running, stale held value** (`deaa1add6a`). The app checked that a
  file name was free, then wrote an empty file over one made in between.
- **Leave or return, state outlives owner** (`0ba4e84f0e`). A run outlived a
  switch of folder and wrote the old folder's schedules over the new one's.
- **After failure, half-done steps** (`541e75e7af`). A commit that ran too long
  was killed and left a lock file, so every later Git command failed.
- **Protection tested, protection bypassed** (`026e6cbae1`). A permission row
  cut the command short, so a push chained behind `git status` could be allowed
  unseen.

## What we changed

Nothing yet. The data feeds two things, and we claim no effect: questions given
to a building agent according to the files it changes, now being tested in a
replay of real fixes, and the choice of model by part of the code.

## What it does not show

- **Mistakes nobody found.** Only found ones are here.
- **What a person would meet.** Several fixes came from deliberate sweeps,
  security audits above all, which enlarges "protection tested" and most
  serious shares by part.
- **A rate.** We counted fixes, not lines or changes, so a part's share is not
  how risky it is to change.
- **Small differences.** The two models disagree on 32 of 180 causes and 26 of
  180 moments, so a few percent between classes means nothing. No person
  checked the filing.
- **The cause itself.** The model read the author's account, cut short when
  long, not the code.
- **Several faults in one commit.** Each message gets one cause and one moment.
  A mistake found in review and fixed later can appear twice.
- **Blind reviews in general.** Their shares describe four tasks, one of them
  reviewed for only one model by then.
- **A trend.** The window opens late on 23 October; we compare no months.
- One repository, one machine, one filing run; we wrote the app, the agents and
  the scripts.

## Sources

- The sheet of every figure, generated from the filed records, and sums of it.
- The scripts that collected, reviewed, classified and counted.
- Git history: fix commits, files, co-authors and the six cases.
- File times of the outputs, for the run's time; the lead's account, for the
  sweeps.

Written with AI agents; edited by the maintainer.

Text CC BY 4.0; code MIT. Git® is a trademark of its owner.
