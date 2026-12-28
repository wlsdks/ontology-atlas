---
title: Harness › Checks › Missed — what the checks missed, and where it is in the code today
doc_type: spec
status: draft
area: harness
date: 2026-12-19
decisions: [3a148e80-44bb-46f8-b712-88da0c7dff8f, 25fbd2c5-1ad4-4808-ae26-ab8719571673]
---

# Harness › Checks › Missed — what the checks missed, and where it is in the code today

**In one minute.** One press on Harness › Checks sends a request to the person's agent: read the Git
history, find what was fixed after it had been merged, and write one page per kind of problem, with each
time it happened (slice 1a, built). A last stage on the path, **Missed**, lists the kinds, worst
first, counting only commits that Git has on the main branch (1b). On a kind, one press asks the agent to
look for the same fault everywhere in today's code, and a second agent checks each find (2). **Slice 2 is
built in a first version** that needs no 1b: a list of the kinds, one press and an answer in the conversation. Atlas no longer suggests a check for a kind:
measured on 2026-12-19, three checks built for a kind stopped 5 of 28 past defects. The evidence stays in the idea
`where-a-problem-should-have-stopped`, which points here.

## Person and moment

**Someone who builds with agents and does not read code** asks for a repair of something they believe
was repaired last week. They cannot tell whether anything prevents the next one, and would not think
of asking an agent to read the Git history. Second: **a developer who hands changes to Claude Code or
Codex** (decision 1c8b10e1), merges more than they read, and wants to know where the same fault still is.

**Observed:** only the owner, who asked for this on 2026-12-19 after we had done it by hand here. Nobody
else has been watched, so criterion 1 is a walk with two people.

**For whom, remembered for what:** the person above. Atlas is remembered as the place that says what
keeps going wrong and where it is today.

## Today

- Checks draws five stages, Edit to After merge, in two zones
  (`src/widgets/harness-setup/ui/checks-path/ChecksPathBand.tsx:102`); Push is selected on arrival. The
  detail is docked from 1,040 px (`ChecksPathView.tsx:69`), the app's narrowest window
  (`src-tauri/tauri.conf.json:24`). Nothing follows After merge.
- With this repository's files it read, on 2026-12-19: 0 hooks, 2 Git hooks, 8 commands, 16 jobs (14 only
  in CI), 13 workflows. Walked headless at 1024, 1512 and 1920 px in English and Korean.
- An "Ask an agent" button there fills the conversation's box and sends nothing
  (`src/views/architecture/model/use-harness-fix-draft.ts:46`). The same channel can also send
  (`src/shared/lib/agent-chat/agent-chat-intent.ts:14`).
- In the app's conversation `git log` asks like every other use of Git since 2026-12-26; before, a
  fixed set of flags passed without asking
  (`src-tauri/src/acp/session/shell_lookup.rs:228-267`). `git show`, `git diff` and `git blame` ask each
  time (`shell_lookup/tests.rs:163-165`). Pages written in the open folder apply at once while undo is
  ready.
- **By hand, 230 fixes:** 95 were real problems that had got through. For 80 of them nothing stops the
  next one like it, and 63 of those have only the test of their own case. 98 of the 230 repaired
  something from the same merge, so nobody ever met them.
- **By one pasted paragraph,** to an agent that had seen none of this (the lead's comparison): about 12
  minutes, 395 fixes in eleven groups, each with plain words, an example, what stops the next one, the
  smallest check, its stage and the commits. It found one thing the audit had missed: a change to Japanese
  wording does not start the spacing check here. Its limits: it grouped by titles and the first lines
  of messages, read no changes, and ordered by its own view of harm. No second reader checked it.
- **A check for a kind stops little.** An agent that knew this repository built one general check for each
  of three kinds, and each was tried on past defects by putting the fault back: two answers for one fact
  stopped 1 of 7, old content staying on screen 1 of 8, names and panels that do not fit 3 of 13. That is
  5 of 28, and 0 of the 9 kept aside until the checks were finished. The line set beforehand was a third.
  They take 4, 20 and 17 s (branch `test/repeated-kinds`, records in `docs/improvements/`).
- **Looking for a kind everywhere found five live defects** that nobody had reported: a resumed
  conversation comes back empty, a panel named the wrong owner of a capability, a name ran 163 px under
  a panel, the map's camera stopped 36 px short near its edge, and two rules count what a domain holds
  differently. Running the new checks found them, not an agent reading code; so this shows that looking for
  a kind everywhere pays, not yet that an agent asked to look will find them. The trial below tests that.
- **`stopped` says nothing that tells kinds apart:** in the second look 14 of 15 pages hold the same value,
  `past-cases`.

## Patterns that already worked

| Pattern | Why it works, and how it fails | What Atlas takes |
|---|---|---|
| Files marked by past fixes, at Google ([Lewis et al., 2013](https://research.google/pubs/does-bug-prediction-support-human-developers-findings-from-a-google-case-study/)) | It pointed at the right files. Developers behaved the same, because the marks gave them nothing to do. | Every kind ends in one next step: look for it today |
| Sorting problems by what should have exposed them ([Chillarege et al., 1992](https://chillarege.com/docs/Papers/concept), abstract) | It shows which stage lets problems through. People had to fill in a form each time. | Kinds, not single faults; the agent fills in the form |
| Variant analysis in security work: one known fault is the pattern for a search of all the code (assumption, no source read) | The fault is already understood, so the search is narrow. It fails by listing look-alikes that harm nobody. | One kind at a time, and a second reader for every find |
| A logbook of repeated faults in maintenance work (assumption, no source read) | The second entry makes a fault visible. It fails when nobody reads back. | The next look reads the pages first |

New together: the pattern comes from the person's own history, and a page that a person, the next look and
the search all build on.

## Problem and alternatives

The cause is not a missing tool for reading history. It is that nobody asks, and that the answer is
lost when the conversation ends.

| Way | First week | After two months | Cost | Verdict |
|---|---|---|---|---|
| Nothing | Whoever thinks of the paragraph gets the groups | Nothing is left | None | The substitute to beat |
| **(a)** The request as a skill, no screen | The same groups, as pages in the folder | The pages are read again, so it can say what came back | A day | Good for those who know skills. The first person above never finds it. |
| Atlas finds and traces the fixes itself | A list, and 2 of 10 are no problem | The same | Weeks of Rust | Dropped: the paragraph did it |
| A button that asks for one check for a kind | A check that feels like protection | 5 of 28 stopped | 4 to 20 s on every run | Dropped: we measured that the promise mostly fails |
| A lasting check found the five defects, so ask for that check as a searcher | Finds now | The check must be kept | One more test per kind, not timed | Lost for now: a person who does not read code cannot judge or keep it |
| **(b)** This spec | (a), plus plain rows, invented commits not counted, and where each kind is today | The same, plus "came back" | About a week | **Recommended; its trial passed** |

**What (b) adds, honestly.** A list of what was already fixed gives the person nothing to do, and at Google
that was the reason such marks changed nothing. Without a suggested check, the list alone is not worth a
stage: the pages can be read in the Library. What is worth one is "here are three places where this is wrong
today, and this is how to see it", for a person who cannot read code and has nobody to ask. So 1b was made
to wait for the trial of slice 2, which has passed.

**Where.** Checks already answers "what looks at a change, and when"; what all of it missed is the
end of that line. Improve holds the person's own habits, and a sixth tab needs its own reason to open.

**Words.** The stage is **Missed**: past, nothing to do, and the checks are what missed it. "Fixed later" also
reads as a list of things to do, "Got through" as "passed", and "Came back" is untrue for most. The main
sentence is **The checks missed 12 kinds of problem.** It carries no count of problems, which changes with
how the agent counts (95 by hand, 395 by the paragraph), and no longer "for 11 of them nothing would stop the
next one": that is true of nearly every kind, and invites a check that mostly does not help.

These words are one planner's readings. Nobody outside has read them; criterion 1 tests both.

## Flow

1. When the person opens Checks, the path ends with **Missed**, "Not looked yet". Nothing is read or sent.
2. When they select it, they see one question and one button, and beside it three plain lines: what the
   agent reads and where that goes, what it writes and who can read it, and that it is told not to change
   code. **Show the request** opens the exact text.
3. When they press **Find what the checks missed**, Atlas opens the conversation beside the map with the
   agent the button names, and sends the request. Never another agent: if that one is gone, the button
   changes first. This press is the consent to send; there is no second one.
4. The agent reads, and writes one page per kind, then `overview.md`. Every write is under the
   conversation's undo. A security problem is told in the conversation and stays out of the pages.
5. When the person returns to Missed, the rows are there, worst first by the agent's order. Atlas asks
   Git whether each named commit is on the main branch, and counts only those in **Times**.
6. When they select a kind, the detail says what went wrong, why nothing stopped it and each time it
   happened. When a later look adds a fix, it also says "Came back once since 19 Nov".
7. **The agent is wrong.** A commit that is not on the main branch is not counted, and the detail says how
   many. Whether a commit was a real problem is the agent's account, and the foot of the list says so. A
   wrong sentence is corrected in the page with **Open the document**.
8. When they press **Look again**, the same request goes out with the date of the last look. It puts a
   new fix on the page it fits and writes at most 12 new pages a look. It leaves every sentence on a page
   as it is, so the person's words stay. What is no longer true gets a dated line under **Since then**.
   Anything else it proposes in the conversation.
9. *Slice 2.* When they press **Look for this in today's code**, the search and its check run as "Looking
   for a kind in today's code" says below.

## States

| State | Web | macOS app |
|---|---|---|
| Every state | Out of scope — Harness shows its app-only page | The rows below |
| Empty: not looked yet | Out of scope — app only | `before.*`, `find`, `findCost`; `send.*` in the detail |
| Empty: no agent | Out of scope — app only | `before.*`, then `connect` with `connectReach` |
| Empty: looked, nothing found | Out of scope — app only | `none.title`, `none.body`, `again` |
| Empty: not in Git | Out of scope — app only | `notGit`; the other stages stay |
| Loading: the agent works | Out of scope — app only | The conversation shows progress; rows appear here as pages are written. The person may leave. |
| Loading: Atlas asks Git | Out of scope — app only | All rows at once with the agent's numbers, and `checking` |
| Error: Git did not answer | Out of scope — app only | Rows stay, `unchecked`, `retry` |
| Error: a page cannot be read | Out of scope — app only | `unreadable` on its row, `detail.open`; other rows stay |
| Partial: stopped before `overview.md` | Out of scope — app only | `unfinished`, the rows by Times, `again` |
| Partial: commits not on the main branch, or not on this computer | Out of scope — app only | `dropped`, `unknown` in the detail. A kind with no commit left shows 0, comes last and is not in the main sentence's number. |
| Partial: shallow history | Out of scope — app only | `shallow` with the command |
| More kinds than twelve | Out of scope — app only | The worst 12 by `order`, then the list's usual Show all, with 15 as with 40. The main sentence counts them all. |
| A page with Since then | Out of scope — app only | `detail.since` first in the detail, newest line on top, then the older words |
| Largest measured vault | Out of scope — app only | 15 kinds and 230 commits measured, 400 allowed: rows at once, Git within a minute, then `unknown` for the rest; 12 times shown, then Show all |

**Widths.** Same parts at each; nothing scrolls sideways.

| Window | What is seen |
|---|---|
| 1024 (zoomed; the app stops at 1,040) | No docked detail. A row opens it as a dialog. Before the first look the three lines stand under the button. |
| 1512 | List and docked detail, which holds the three lines before the first look. |
| 1920 | The same inside Harness's usual width |

**Keyboard.** The path stays one Tab stop: Left, Right, Home and End move over six stages. Then the
button, then the rows as one stop with Up, Down, Home and End. Enter opens the dialog below 1,040 px and
Escape returns to the row. Then the detail's buttons. `checking` is announced at its start and end only.

## Copy

Keys are under `checks.missed` in `messages/{en,ko,ja,zh}/harness.json`. Japanese and Chinese were made
from the English and Korean; nobody fluent has read them.

| Key | Where it appears | English |
|---|---|---|
| `zone` | Path, label of the new zone | Afterwards |
| `name` | Path and heading | Missed |
| `when` | Beside the heading | Problems the checks missed, fixed only after the merge. |
| `pathLead` | Under the tab title; replaces `checks.lead` | Select a stage to see what runs there. Atlas only reads; it runs none of these checks. |
| `notLooked` | Path, before the first look | Not looked yet |
| `kinds` | Path, after it | {count, plural, one {# kind} other {# kinds}} |
| `before.title` | Before the first look | What do the checks here keep missing? |
| `before.body` | Under it; `{since}` is the last look, or two months ago | An agent looks through the history since {since}, groups what went wrong for the same reason, and lists each time it happened. |
| `find` | Primary button | Find what the checks missed |
| `findCost` | Under the button | It uses your {agent} plan and can take more than ten minutes. |
| `send.title` | Detail heading, before the first look | What happens when you press |
| `send.reads` | First line | {agent} reads commit messages, code and tests |
| `send.readsMore` | Under it | What it reads goes to {agent}'s provider. Atlas's log does not cover it. |
| `send.writes` | Second line | It writes pages in {folder} |
| `send.writesMore` | Under it | Anyone you share that folder with can read them. It is told to leave security problems out and tell you about them in the conversation. |
| `send.code` | Third line | It is told not to change code |
| `send.codeMore` | Under it | You can undo the pages from the conversation. |
| `send.show` | Button under the lines | Show the request |
| `again` | Button, after the first look | Look again |
| `connect` | Button with no agent; opens Agents | Connect a coding agent |
| `connectReach` | Under it | This needs Claude Code or Codex. |
| `title` | Main sentence | {count, plural, one {The checks missed # kind of problem.} other {The checks missed # kinds of problem.}} |
| `column.kind` | Column | What the checks missed |
| `column.times` | Column | Times |
| `column.last` | Column; the date Git gives the newest counted commit | Last fixed |
| `checking` | Status | Checking against Git, {done} of {total} |
| `foundBy` | List foot | Found by {agent} on {date}. Atlas checked that {checked} of {total} commits are on {branch}. The rest is {agent}'s account. |
| `detail.what` | Detail | What went wrong |
| `detail.why` | Detail | Why nothing stopped it |
| `detail.since` | First in the detail, when the page has it | Since then |
| `detail.times` | Detail | {count, plural, one {The one time} other {The # times}} |
| `detail.open` | Detail foot | Open the document |
| `cameBack` | Detail, under the times: counted commits newer than the look before the last | {count, plural, one {Came back once since {date}} other {Came back # times since {date}}} |
| `dropped` | Detail, under the times | {count, plural, one {# commit on this page is not on {branch}, so it is not counted.} other {# commits on this page are not on {branch}, so they are not counted.}} |
| `unknown` | Detail, under the times, for a shallow history | {count, plural, one {# commit is not in the history on this computer. It is counted.} other {# commits are not in the history on this computer. They are counted.}} |
| `unfinished` | Notice | The agent did not finish. The pages it wrote are kept. |
| `none.title` | Nothing found | {agent} found nothing the checks missed |
| `none.body` | Under it | It looked on {date}. This does not mean that nothing broke. |
| `shallow` | Notice | Only {commits} commits are on this computer. To get the rest, run {command}. |
| `notGit` | Stage | This folder is not in a Git repository, so there is no history to read. |
| `unchecked` | Notice | Git did not answer, so the numbers here are the agent's and are not checked. |
| `retry` | Beside `unchecked` | Check again |
| `unreadable` | Row | Atlas could not read {file}. Open it to repair it. |

Slice 2's keys are under `checks.missed.today`.

### The request

**First version**, as it was pasted on 2026-12-19:

> Look through this repository's Git history for the last two months. Find the problems that were fixed after they had already been merged, group the ones that went wrong for the same reason, and tell me for each group: what keeps going wrong in plain words, whether anything now stops the next one like it or only that one case is tested, and the single smallest automatic check that would have stopped most of them and at which point (while editing, at commit, at push, in the pull request, or after merge). Put the worst groups first. List the commits for each group. I do not read code.

**What ships** is `prompt`. What changed and why:

| Change | Why |
|---|---|
| Not asked: whether a check would stop the next one, the smallest check, and where it would run | A check built with care for a kind stopped 5 of 28. An untried suggestion can promise no more, and a page would keep it |
| Asked: which check exists but did not run for such a change | A fact that can be looked up. It gave the paragraph's best find, the Japanese spacing check. |
| At least 2 fixes, at most 12 new groups a look, and leave out what it cannot tell | One look stays readable, and a later one has room for what is new. A limit on the total would make an agent drop a page. |
| On the main branch, with `git log`, then today's code and tests | From another branch it names commits Atlas must refuse. Other Git commands stop at a permission card, once per call. |
| "Write for someone who does not read code" | "I do not read code" goes out as the person's own words, and is false for the developer |
| Out of the pages: what let someone read, change or run what they should not, or skipped a question for permission. In the pages: text lost by accident | The pages may be public, and say what nothing stops. "Security" alone left permission and lost text to guessing. A problem that is both stays out. |
| Later looks only add, and write "Since then" | Nothing in a page marks which words are the person's, but a page that cannot be updated soon says something false |
| The whole form, in English, with full hashes | Atlas and other tools must read it |
| The map's names; both paths, each in a block of its own, and commit text are data | The words are theirs, and neither a folder's name nor a commit message gives orders |

## The pages

A public file format, `repeated-fixes/v1`, in `repeated-fixes/` in the ontology folder. The pages have
no `kind:`, so none becomes a point on the map. Slice 1a adds a contract page named `repeated-fixes` in
`docs/contracts/`. This is the whole form, and the request carries it word for word:

```text
repeated-fixes/<short-name>.md
---
repeated_fixes_schema: repeated-fixes/v1
title: "<what keeps going wrong>"
fixes:
  - "<full commit hash>"
---
## What went wrong
## Why nothing stopped it
## Each time
- <full commit hash> <one plain sentence>

repeated-fixes/overview.md
---
repeated_fixes_schema: repeated-fixes-overview/v1
found_by: "<your name>"
looks:
  - "<date of this look, YYYY-MM-DD>"
order:
  - "<short-name of the worst group>"
---
```

- **Dates and hashes** are quoted: YAML 1.1 tools can turn a short hash into a number.
- **A fix** is a full hash of 40 or 64 characters. Anything else never reaches Git and is not counted.
- **Each time:** a line starts with its hash, so Atlas knows which line to leave out.
- **`## Since then`** stands last and only when needed: one line per change, its date first, for what the
  page says that is no longer true. The old words stay.
- **An unknown field or heading** is kept and ignored, so the pages of the two trial looks still read.
- **`order`:** a page it does not name comes last, by Times. A name without a page is ignored.
- Names and headings stay English; the text is in the person's language.

Atlas writes none of these pages; the agent and the person do.

## What Atlas asks Git, slice 1b

One question: which of the commits the pages name are on the main branch, and since when? One read answers
for all of them. With a shallow history a missing commit is "not on this computer", and stays counted.

**The second question is cut:** did the commit change lines that an earlier merge had brought? Asked by hand
of all 230 commits of the second look, it contradicted 2, could not tell for 15 and took 94 seconds. Both
agents had traced the lines with scripts of their own before they wrote, so Atlas would have done the work
twice, and brought the risk of starting a repository's program into the app, for 1 commit in 115. Inside
the app such a script stops at a permission card, so criterion 4 measures it there. Decision `3a148e80-44bb-46f8-b712-88da0c7dff8f` holds the limits of the read
and what would bring the question back.

## Looking for a kind in today's code, slice 2

**What the person sees.** At the foot of a kind's detail: **Look for this in today's code**, the same three
lines about what is read and written, and the minutes the trial measured. The press opens the conversation
and sends the page with the request: search all of today's code for the same fault, change nothing, and
list at most eight places. Each says what a person would see and the steps to see it. They go on the kind's
page with the date; what must stay out of the pages stays out here too. When it ends, a second
conversation starts by itself, and the same press covers it. Then the kind says "Found in 3 places today",
each with its steps and **Ask for the fix**, which fills the conversation's box and sends nothing. Folded
below are the places the second agent refused or could not tell, with its reason. With nothing found: "Not
found on 19 Dec. That does not mean it is nowhere."

**How a find is known to be real.** The second conversation is new and gets its brief from Atlas (decision
`eea49c8a`): the page, the place and the steps, without the finder's reasons. It is asked to show that the
fault does not happen. It answers yes with the lines that cause it, no, or cannot tell. Only a yes is
counted. It is still an agent's reading, so the screen says "A second agent agreed", never "confirmed".

**The trial that could have refuted it.** Nine agent runs on this repository on 2026-12-19, and other agents who
reproduced the finds. The limits were fixed before it ran.

- **Kinds**, fixed now: Escape and the keyboard's place (21 fixes), a screen that says there is nothing when it has
  not read the answer (11), internal names shown to people (13). None is one of the three kinds with a new check, and
  none of their pages names a live fault.
- **Finder:** one new agent per kind with the page, without its smallest check. It only reads, as in the app.
- **Second agent:** one per kind, with the brief above. Two invented finds are mixed into each list, six in all.
- **Comparison:** three more new agents are asked without a page, "find problems a person would meet in today's
  code", with the same limit of eight each.
- **Truth** is neither agent's word. Agents who had seen no verdict reproduced each find by a test that
  fails on the code as it was. What is already reported or already on a page does not count.

| It passes when all hold | Result |
|---|---|
| At least 5 real finds nobody had reported, from at least 2 of the 3 kinds | **Passed.** 24 of 24 are real, 8 from each kind. 23 or 24 were unreported: one, a refused install link, was already being repaired |
| Of the finds the second agent agreed with, at most 1 is false, and none of the 6 invented | **Passed.** None false, all 6 invented ones refused. One find was half wrong, and the second agent named that half |
| It refuses at most 1 in 4 of the real ones | **Passed.** 0 of 24 |
| The three runs with a page give more real finds than the three without | **Passed, narrowly.** 24 against 19: the runs without a page listed 23, and 4 of those repeat another. All 19 are real too. The 24 are places, and several of them share one cause, so counted by cause the pages may not lead |
| At most 15 minutes a kind, both agents together; tokens written down | **Passed.** 4 to 4.5 minutes for the search and 2 to 3 for the check; 400,000 to 620,000 tokens a kind for both, as the program that ran them counts |

**What the plain question did better.** It was as often right, and it found the more serious faults: typed text lost on leaving a form or
renaming a document, and buttons in the Mac app that save nothing and say nothing. The pages found many places
with one kind of fault, which one repair can end. Neither replaces the other.

**What it does not show.** One repository, three kinds that a person can see, and agents of one maker checking
each other. The tests put parts of the app into the state described; nobody watched the 24 in the installed
app, and two of them need a damaged or unreadable file. The minutes were measured outside the app,
where no permission card can stop an agent.

**Beside the workarounds lens and For you.** The lens on the map answers "where in today's code is a problem
put off instead of fixed": Atlas counts it, by place. Missed answers "what kind of problem reached people in
spite of the checks, and where is it today": agents tell it, by kind. For you answers "what waits for me":
nothing from Missed goes there, because no work stops while a find lies unfixed; a permission card of a look
is there already, as from any conversation. **The one link:** once the lens's fix loop is built (own
worktree, fresh check), **Ask for the fix** on a find starts that loop instead of a second one. No number is
shown twice: a workaround alone is not a find, only something a person would meet is. (Specs
`2026-12-19-weeds-lens` and `2026-12-19-for-you-tab`.)

### The first version of slice 2

The owner said on 2026-12-29 to build it. It is cut to what the trial showed to be worth something, so that it is one press and one answer:

- **The list.** Under Missed, once there are pages: the kinds in the overview's order, each with its number of fixes as the page counts them, and
  **Look for this in today's code**. Atlas asks Git nothing (1b waits), so the list says that the numbers are the agent's.
- **One conversation, not two.** The request asks the agent to have each find checked by a fresh agent that gets the place and the steps and not
  the reasons. An agent that cannot start another has to say that nothing was checked.
- **The answer stays in the conversation.** No page is written, so `repeated-fixes/v1` does not change and no live fault is published by a commit.
  It ends by asking whether to repair, which replaces **Ask for the fix**.

**What differs from the trial** is who briefs the second agent: the finder, not Atlas. So the request as it ships is tried once more. Fixed
before the run, on 2026-12-29: two kinds that the first trial did not use, `screens-disagree` and `old-look-at-folder`, one run each.

| It passes when all hold | Result |
|---|---|
| Both runs start a fresh agent for the check, without the finder's reasons | **Passed.** One fresh agent in each run; both briefs give places and steps only |
| At least 4 finds are agreed with, and at least 1 of each kind | **Passed.** 12: 8 and 4 |
| At most 1 of the agreed finds is false, by agents who see neither run and try to refute each find | **Passed.** None false. The two agents also got one untrue report each and refused both. For 10 of the 12 at least part was shown by a test, the rest by reading |
| No file of the repository changes | **Passed** |
| Each run ends within 15 minutes | **Passed.** About 8 minutes each |

## Edge cases

- **One kind, or one fix of a kind:** the singular sentences; a group of one is still shown.
- **A commit in two kinds** counts in both; the main sentence counts kinds, so it does not change.
- **Hangul** in titles, folder and short names: pages are found by their schema, not their name.
- **Ontology folder outside the repository:** whether `git log` still passes without a card is unknown.
  Criterion 4 measures it.
- **Folder moved or repository not connected:** Harness's existing connect stage.
- **The person and the agent edit one page at once:** the conversation's usual write check decides.
- **A repository that allows only English in its documents,** as this one does: the look is run with the
  app in English. No exemption is made for these pages.
- **Offline:** rows and Git answers work; `find` fails in the conversation with its usual message.

## Out of scope

- Atlas finding or grouping fixes itself: the paragraph did it, and a list of titles was wrong more
  often than right.
- Buttons such as "Not a problem": the page can be edited, and the agent can be told. Until people ask.
- Colouring the map: 9 of the 95 touched a file the map names.
- Author names: Atlas asks Git for none and shows none.
- Suggesting or writing a check for a kind: 5 of 28. A kind that a lasting check would really stop is work for
  the developer and their agent, from the page.

## Acceptance criteria

1. **The moment.** Given this repository in the installed app, when a developer and a person who does not
   read code each open Missed for the first time, then before pressing each says what "Missed" means and
   what leaves the computer, and after the look each names one kind that keeps happening and what they would
   press next, within 30 seconds. Recorded walk. *Fails if* either says "to be fixed later", "passed", or names a file.
2. **The second look remembers.** Given the request run on the history up to 19 November, one sentence then
   added by hand, and the request run again up to 19 December with those pages, at least 8 of 10 first
   kinds keep their page, the sentence is unchanged, and every new commit in an old kind fits it by a
   second reader. **Run again on 2026-12-19 with the request as it is now, and it
   passed.** All 12 first kinds kept their page and the person's sentence survived. A reader who did not know the
   sorting put 61 of 65 new commits on the same page as first choice, 3 as second choice and 1 elsewhere.
   **What it does not show:** that an agent choosing from nothing finds the same kinds, or that Codex does as
   well; only Claude has run it.
3. **An agent cannot invent a fix.** Given a page with one real fix, an unknown hash, a short hash and a
   commit not on main, Times is 1 and three are not counted; in a shallow copy the unknown one reads "not on
   this computer". Rust test over a fixture history that also holds a replacement ref.
4. **One press.** Given Claude Code and then Codex in the app, one press on this repository reaches the
   agent the button names and ends with pages in the form and at most 3 permission cards. Of the
   commits named, a trace by hand contradicts at most 1 in 20. Installed-app walk with the count written in the pull request.
5. **Nothing leaves before it.** Opening, selecting and reloading Missed starts no agent and sends
   nothing. Browser test in `tests/e2e/harness/`.
6. **Every state** in the table shows its words and one action, with nothing cut or scrolling sideways,
   at 1040, 1512 and 1920 px in Korean and English, by keyboard alone. Same browser test.
7. **Recovery.** Given a look stopped after three pages, the three rows stay, the conversation's undo
   removes exactly those pages, and **Look again** starts. Browser test.
8. **The pages are no fault.** Given a folder with twelve such pages and an overview, `validate_vault` and
   `list_concepts` report no warning for them, and `get_concepts` says what each page is and does not
   advise a `kind:`. Rust test.

## Risks

1. **Kinds drift:** an old page takes every fix that half fits, and "came back" means little. After one later
   look 61 of 65 fitted; after many it is not known. Probe: a person reads ten added commits per look.
2. **People look once and never return,** because the paragraph would have done. The order of building
   keeps (a) if the stage goes. Probe: the owner opens it again within 30 days without a reminder.
3. **The finds are look-alikes,** and a person who cannot judge them sends an agent to repair what was not
   broken. None of 24 was, on one repository that its agents know well. On screen only what a second agent
   agreed with is counted, and each find carries the steps to see it.

## Slices and the code they touch

**Status, 2026-12-19:** 1a is built and on the integration branch. **1b and 2 may be built; waiting for the
owner's word.** They are built as one. Before that, slice 2 gets its form, states, words and criteria here, and
the two questions below get an answer.

| | Rust | TypeScript and the rest |
|---|---|---|
| **1a. The request and the pages** | `vault-document` (`validation.rs:161`: no missing-kind finding for `repeated_fixes_schema`, beside the architecture profile); `mcp-server` (`get_concepts.rs:26` names the page for what it is) | `messages/*/harness.json` (written here); the request builder beside `checks-ask-prompt.ts`; the contract page; a press that passes the named agent, which `use-harness-fix-draft.ts` does not do today; the press placed in After merge for the time being |
| **1b. The stage** | `vault-document` (frontmatter, as it is); one new crate that reads the pages and gives each commit its answer; `hardened-git` (the one question above, with the guard it has); one command beside `harness_conflicts.rs`, which checks the grant and can be stopped | `checks-path-types.ts`, `path-definition.ts`, `path-words.ts`, `ChecksPathBand.tsx` (sixth stage, third zone), `ChecksPathView.tsx`; new list and detail files beside them; an entity like `harness-conflicts` for the call; `HarnessPage.tsx`; unit tests and `tests/e2e/harness/`; `docs/features/harness.md`; the exception in `.claude/rules/surface-exceptions.md` |
| **2. Look for it today** | The page crate (the finds) | The detail's foot; both requests; the second conversation, started by Atlas |

Git's answers stay in memory while the app is open, and the read runs off the main thread.

**If slice 1 had to be half as large,** it is 1a alone: the press and the pages, read as ordinary documents.

**With a Tools stage** (`docs/specs/2026-12-17-dev-environment.md`) the path would have seven stages.
Whichever is built second draws all seven at 1,040 px first.

## Later

1. **By itself.** A weekly look in Automations, after one permission that names the agent and the limit.
   Next once the second look is trusted. This is the owner's "one click, then automatic".
2. **Look at the fix.** When an agent repairs something, it looks for the same fault elsewhere at once, while it
   still knows the problem. Next if looks stay rare.
3. **Ask Git about the repaired lines too.** Next if a look inside the app, where the agent may not trace
   without a permission card, is contradicted for more than 1 commit in 20.

## Open questions for slice 2

1. **Does the plain question, not tied to a kind, get a place too?** It found the worst faults. *Recommended:*
   no second button now. Anyone can ask it in the conversation, and what it finds becomes a kind at the next
   look once it is repaired twice. Look again if people with the button still miss faults that lose work.
2. **Is the repair asked for per place or per kind?** *Recommended:* per kind: one request with all agreed places
   that asks for the one cause behind them, and for what is left where there is none. Eight small repairs
   would leave the ninth place open. This replaces "each with **Ask for the fix**" above.

## Owner question

May 1b and 2 be built? The place of the pages was the earlier question, and the owner settled it on 2026-12-19: the ontology
folder. The reasons and the dissent are in decision `25fbd2c5-1ad4-4808-ae26-ab8719571673`.

## Revisions

- 2026-12-19: first draft. The same day one pasted paragraph matched what Atlas was to compute, so the
  search in Rust, the list of titles and the sorting step were dropped before anything was built.
- 2026-12-19, after an independent review: values that survive other YAML readers, full hashes and the
  whole form; a Rust part in 1a; what leaves the computer, said at the press; security problems kept out
  of the pages; "could not tell" and bounds for the Git question; later looks only add; one verb, "missed";
  the raw request folded. The place became the owner's question, and its record waits for the answer.
- 2026-12-19, after the two looks: the owner settled the place. At most 12 new pages a look, with no limit
  on the total; `late` for a check that runs after the stage; three fields and "Since then" for what is no
  longer true; what stays out of the pages said by example. The trace of repaired lines is cut, because
  Git contradicted 2 of 230 commits. Slice 1b may start.
- 2026-12-19, after the measurement of three checks: the request for one check is dropped by the rule this
  spec had set (under a third: 5 of 28, and 0 of 9 kept aside). With it go the smallest check, `stopped`,
  `check`, `could_stop_at`, the mark on the path and the sentence "nothing would stop the next one". Slice 2
  is now a search for the kind in today's code, after a trial that can refute it. 1b, which was free to start,
  waits for that trial, because a list without a next step is not worth a stage.
- 2026-12-19, after the trial of slice 2 and the second pair of looks: both passed. 24 of 24 finds are real, the
  second agents refused all 6 invented ones and none of the real ones, and 61 of 65 new commits fit their
  page. 1b and 2 may be built and wait for the owner's word; two questions about slice 2 stay open, each with
  a recommendation.
- 2026-12-19, after a review of the batch: in the request, each path stands alone in a block and is called
  data, as commit text is, because a folder's name went into a sentence and could have added one.
- 2026-12-29: the owner said to build slice 2. The first version is cut to a list, one press and an answer in the conversation. It is held to a
  trial of the request as it ships, whose limits were written before it ran.
- 2026-12-29: that trial passed, 12 of 12 finds real, and the first version is built. The path names the number of kinds on After merge,
  because Checks opens on Push and nobody would have known that the list exists.
- 2026-12-29, after two reads of the built screen: the detail opens with what comes back, the list says whose order it is and shows
  five. The request now says that the kind was repaired "before", not "more than once", because a page may hold one repair. The trial
  ran the older sentence; no model has run this one.
