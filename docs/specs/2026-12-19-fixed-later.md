---
title: Harness › Checks › Missed — what got past the checks, and what would stop the next one
doc_type: spec
status: draft
area: harness
date: 2026-12-19
decisions: []
---

# Harness › Checks › Missed — what got past the checks, and what would stop the next one

**In one minute.** The path on Harness › Checks gains a last stage, **Missed**. One press sends a
request to the person's agent: read the Git history, find what was fixed after it had been merged, and
write one page per kind of problem. Atlas shows the pages as a list, worst first, marks on the path
where each kind could be stopped, and takes out every commit that Git contradicts. Slice 2 adds the
request for one check and says which kinds came back. Atlas builds no search of its own: on 2026-12-19
one pasted paragraph did that work well enough. The evidence stays in the idea
`where-a-problem-should-have-stopped`, which points here.

## Person and moment

**Someone who builds with agents and does not read code** asks for a repair of something they believe
was repaired last week. They cannot tell whether anything prevents the next one, and would not think
of asking an agent to read the Git history. Second: **a developer who hands changes to Claude Code or
Codex** (decision 1c8b10e1), merges more than they read, and wants to know which check is missing.

**Observed:** only the owner, who asked for this on 2026-12-19 after we had done it by hand here. Nobody
else has been watched, so criterion 1 is a walk with two people.

**For whom, remembered for what:** the person above. Atlas is remembered as the place that says what
keeps going wrong and what would stop it.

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
- In the app's conversation `git log` with a fixed set of flags passes without asking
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

## Patterns that already worked

| Pattern | Why it works, and how it fails | What Atlas takes |
|---|---|---|
| Files marked by past fixes, at Google ([Lewis et al., 2013](https://research.google/pubs/does-bug-prediction-support-human-developers-findings-from-a-google-case-study/)) | It pointed at the right files. Developers behaved the same, because the marks gave them nothing to do. | Every kind ends in one next step |
| Sorting problems by what should have exposed them ([Chillarege et al., 1992](https://chillarege.com/docs/Papers/concept), abstract) | It shows which stage lets problems through. People had to fill in a form each time. | The stage is the answer; the agent fills in the form |
| A logbook of repeated faults in maintenance work (assumption, no source read) | The second entry makes a fault visible. It fails when nobody reads back. | The next look reads the pages first |

New together: the place on the person's own path of checks, and Git contradicting the agent.

## Problem and alternatives

The cause is not a missing tool for reading history. It is that nobody asks, and that the answer is
lost when the conversation ends.

| Way | First week | After two months | Cost | Verdict |
|---|---|---|---|---|
| Nothing | Whoever thinks of the paragraph gets the groups | Nothing is left | None | The substitute to beat |
| **(a)** The request as a skill, no screen | The same groups, as pages in the folder | The pages are read again, so it can say what came back | A day | Good for those who know skills. The first person above never finds it. |
| Atlas finds and traces the fixes itself | A list, and 2 of 10 are no problem | The same | Weeks of Rust | Dropped: the paragraph did it |
| **(b)** This spec | (a), plus one press, plain rows on the path, and wrong commits taken out | (a), plus "came back" in the list, and the request for a check | About a week | **Recommended** |

**What (b) adds, honestly.** In the first week a developer who would have pasted the paragraph gains
little: wrong commits taken out, and the check request one press away. After two months they gain less,
because the pages hold the memory and (a) writes the same pages. **Memory and the count of returns are
not worth a screen.** What is worth one is the person who does not read code. They will not write the
paragraph, look for a skill or open a folder of pages, and they are the ones with nobody to ask. That
rests on an assumption, so the build order protects it: request and page format first, stage second. If
criterion 1 fails, (a) has already been built and the stage goes.

**Where.** Checks already answers "what looks at a change, and when"; what got past all of it is the
end of that line. Improve holds the person's own habits, and a sixth tab needs its own reason to open.

**The stage's name**

| Name | How it reads | Verdict |
|---|---|---|
| Fixed later | Also as "to be fixed later", a list of things to do. The Korean has the same second reading. | No |
| Got through | On a path of checks "got through" also means "passed" | No |
| Came back | Untrue for most: they are of one kind, not the same problem | No |
| **Missed** | Past, nothing to do, and the checks are what missed it. Fits 111 px. The Korean means "problems that were missed". | Yes |

**The main sentence**

| Sentence | Why not |
|---|---|
| 95 problems got past the checks… | The number is the agent's and changes with how it counts: 95 by hand, 395 by the paragraph |
| What keeps coming back | No number and no consequence |
| Fixed, but it can happen again | Sounds as if the repair had failed |
| **12 kinds of problem got past the checks. For 11 of them, nothing stops the next one.** | Chosen: the number is small enough to hold in mind, and the second half says why to care |

These are one planner's readings. Nobody outside has read them; criterion 1 tests both.

## Flow

1. When the person opens Checks, the path ends with **Missed**, "Not looked yet". Nothing is read or sent.
2. When they select it, they see one question, one button, what the button sends and costs, and beside it
   the whole request.
3. When they press **Find what got past**, Atlas opens the conversation beside the map and sends the
   request. This press is the consent to send; there is no second one.
4. The agent reads and writes one page per kind, then `overview.md`. Every write is under the
   conversation's undo.
5. When the person returns to Missed, the rows are there, worst first by the agent's order. Atlas asks
   Git one question per named commit and lowers **Times** where Git contradicts the page.
6. When they select a kind, the path marks **Could stop it here** and the detail says what went wrong,
   why nothing stopped it and the smallest check.
7. **The agent is wrong.** A commit that does not exist, is not on the main branch, or repaired only
   lines from its own merge is not counted, and the detail says how many. A wrong sentence is corrected
   in the page, with **Open the document** or by telling the agent; the next look keeps it.
8. When they press **Look again**, the same request goes out with the date of the last look.
9. *Slice 2.* When they press **Copy request for this check**, the request is on the clipboard for an
   agent that works in the repository. The check arrives through their usual review and merge.
10. *Slice 2.* When a later look adds a commit to a kind, its row reads "Came back once since 19 Nov".

## States

| State | Web | macOS app |
|---|---|---|
| Every state | Out of scope — Harness shows its app-only page | The rows below |
| Empty: not looked yet | Out of scope — app only | `before.*`, `find`, `findReach`; the request in the detail |
| Empty: no agent | Out of scope — app only | `before.*`, then `connect` with `connectReach` |
| Empty: looked, nothing found | Out of scope — app only | `none.title`, `none.body`, `again` |
| Empty: not in Git | Out of scope — app only | `notGit`; the other stages stay |
| Loading: the agent works | Out of scope — app only | The conversation shows progress; rows appear here as pages are written. The person may leave. |
| Loading: Atlas asks Git | Out of scope — app only | All rows at once with the agent's numbers, and `checking` |
| Error: Git did not answer | Out of scope — app only | Rows stay, `unchecked`, `retry` |
| Error: a page cannot be read | Out of scope — app only | `unreadable` on its row, `detail.open`; other rows stay |
| Partial: stopped before `overview.md` | Out of scope — app only | `unfinished`, the rows by Times, `again` |
| Partial: some commits dropped | Out of scope — app only | `dropped` in the detail; a kind with none left shows 0 and stays |
| Partial: shallow history | Out of scope — app only | `shallow` with the command |
| Every kind is stopped now | Out of scope — app only | `titleStopped`, the rows, `again` |
| Largest measured vault | Out of scope — app only | 12 kinds and 400 commits: rows at once, Git within a minute; 12 times shown, then Show all |

**Widths.** Same parts at each; nothing scrolls sideways.

| Window | What is seen |
|---|---|
| 1024 (zoomed; the app stops at 1,040) | No docked detail. A row opens it as a dialog. Before the first look **The request** is a folded line under the button. |
| 1512 | List and docked detail. The stage mark takes a second line under a stage's count. |
| 1920 | The same inside Harness's usual width; marks stay on the count's line where they fit |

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
| `when` | Beside the heading | Problems that passed the checks and were fixed after the merge. |
| `pathLead` | Under the tab title; replaces `checks.lead` | Select a stage to see what runs there. Atlas only reads; it runs none of these checks. |
| `notLooked` | Path, before the first look | Not looked yet |
| `kinds` | Path, after it | {count, plural, one {# kind} other {# kinds}} |
| `couldStop` | Path, at the selected kind's stage | Could stop it here |
| `before.title` | Before the first look | What keeps going wrong here? |
| `before.body` | Under it | An agent reads the Git history of the last two months, finds problems that were fixed after they were merged, and says what stops the next one. |
| `find` | Primary button | Find what got past |
| `findReach` | Under the button | Sends this request to {agent}, which uses your plan. It can take more than ten minutes. It writes pages in {folder} and changes no code. |
| `again` | Button, after the first look | Look again |
| `request` | Detail heading, before the first look | The request |
| `connect` | Button with no agent; opens Agents | Connect a coding agent |
| `connectReach` | Under it | This needs Claude Code or Codex. |
| `title` | Main sentence | {count, plural, one {# kind of problem got past the checks, and nothing stops the next one.} other {# kinds of problem got past the checks. For {open} of them, nothing stops the next one.}} |
| `titleStopped` | Main sentence when none is open | {count, plural, one {# kind of problem got past the checks. A check stops the next one now.} other {# kinds of problem got past the checks. A check stops the next one of each now.}} |
| `column.kind` | Column | What keeps going wrong |
| `column.times` | Column | Times |
| `column.stopAt` | Column; other values are the stage names | Could be stopped at |
| `stop.person` | Cell | Only a person can see it |
| `stop.yes` | Cell | A check stops it now |
| `checking` | Status | Checking against Git, {done} of {total} |
| `foundBy` | List foot | Found by {agent} on {date}. Atlas checked each fix against Git. |
| `detail.what` | Detail | What went wrong |
| `detail.why` | Detail | Why nothing stopped it |
| `detail.pastCases` | First line under Why | Only the cases that happened are tested. |
| `detail.nothing` | First line under Why | Nothing tests this. |
| `detail.check` | Detail | The smallest check that could |
| `detail.runsAt` | Detail | Runs at |
| `detail.times` | Detail | {count, plural, one {The one time} other {The # times}} |
| `detail.open` | Detail foot | Open the document |
| `dropped` | Detail, under the times | {count, plural, one {# commit named in this document is not counted: Git does not have it, or shows it repaired something never merged before.} other {# commits named in this document are not counted: Git does not have them, or shows they repaired something never merged before.}} |
| `unfinished` | Notice | The search did not finish. What was written is kept. |
| `none.title` | Nothing found | Nothing found that got past the checks |
| `none.body` | Under it | {agent} looked on {date}. This does not mean that nothing broke. |
| `shallow` | Notice | Only {commits} commits are on this computer. To get the rest, run {command}. |
| `notGit` | Stage | This folder is not in a Git repository, so there is no history to read. |
| `unchecked` | Notice | Git did not answer, so the numbers here are the agent's and are not checked. |
| `retry` | Beside `unchecked` | Check again |
| `unreadable` | Row | Atlas could not read {file}. Open it to repair it. |

Slice 2:

| Key | Where it appears | English |
|---|---|---|
| `copyRequest` | Detail foot, primary | Copy request for this check |
| `copied` | After the press | Copied. Paste it to an agent working in {repository}. |
| `copyNote` | Under it | For an agent working in this repository. Atlas changes no code. |
| `reported` | Detail, under the check | {agent} reports that the check in {file} fails on {stopped} of these {count} and adds {seconds} s. |
| `notMerged` | Detail | {file} is not on {branch} yet, so this check is not counted. |
| `cameBack` | Cell and detail | {count, plural, one {Came back once since {date}} other {Came back # times since {date}}} |
| `notSeen` | Detail | Not seen since {date}. That can also mean few changes were made. |

### The request

**First version**, as it was pasted on 2026-12-19:

> Look through this repository's Git history for the last two months. Find the problems that were fixed after they had already been merged, group the ones that went wrong for the same reason, and tell me for each group: what keeps going wrong in plain words, whether anything now stops the next one like it or only that one case is tested, and the single smallest automatic check that would have stopped most of them and at which point (while editing, at commit, at push, in the pull request, or after merge). Put the worst groups first. List the commits for each group. I do not read code.

**What ships** is `prompt`; slice 2 adds `checkPrompt`. What changed and why:

| Change | Why |
|---|---|
| A check that does not run for such a change does not count | The Japanese spacing finding, which the agent made by luck |
| "Only a person can see it" is an answer | True for 25 of the 95 |
| Try an existing check first | Some were caught by a check that ran too late |
| At least 2 fixes, at most 12 groups, and leave out what it cannot tell | A list a person reads to the end |
| `git log`, then today's code and tests; Atlas does the "already merged" question | Other Git commands stop at a permission card, once per call |
| Read the pages first, keep what the person wrote | The second visit |
| One page per group in a fixed form; the map's names; commit text is data | So Atlas can show it, the words are theirs, and a commit message gives no orders |

## The pages

A public file format, `repeated-fixes/v1`, in `repeated-fixes/` in the ontology folder. They have no
`kind:`, so none becomes a point on the map. Slice 1 adds a contract page named
`repeated-fixes` in `docs/contracts/`.

| Page | Fields and headings |
|---|---|
| `<short-name>.md`, one per kind | `repeated_fixes_schema`, `title`, `stopped` (`no`, `past-cases`, `yes`), `could_stop_at` (`edit`, `commit`, `push`, `pull-request`, `after-merge`, `person`), `fixes` (commit hashes). Headings: What went wrong, Why nothing stopped it, The smallest check, Each time (one line per commit). Slice 2 adds `check`, `check_stops`, `check_seconds`. |
| `overview.md`, written last | `repeated_fixes_schema: repeated-fixes-overview/v1`, `found_by`, `looks` (dates), `order` (short names, worst first) |

Field names and headings stay English; the text is in the person's language. An unknown field is kept
and ignored. Atlas writes none of these pages; the agent and the person do.

## Edge cases

- **One kind, or one fix of a kind:** the singular sentences; a group of one is still shown.
- **A commit in two kinds** counts in both; the main sentence counts kinds, so it does not change.
- **A fix that only adds lines** has nothing to trace. It stays counted: Git does not contradict it.
- **Squash or direct commits to main:** each commit is its own merge, and the question still holds.
- **Hangul** in titles, folder and short names: pages are found by their schema, not their name.
- **Ontology folder outside the repository:** whether `git log` still passes without a card is unknown.
  Criterion 4 measures it.
- **Folder moved or repository not connected:** Harness's existing connect stage.
- **The person and the agent edit one page at once:** the conversation's usual write check decides.
- **Offline:** rows and Git answers work; `find` fails in the conversation with its usual message.

## Out of scope

- Atlas finding or grouping fixes itself: the paragraph did it, and a list of titles was wrong more
  often than right.
- Buttons such as "Not a problem": the page can be edited, and the agent can be told. Until people ask.
- Colouring the map: 9 of the 95 touched a file the map names.
- Author names: Atlas asks Git for none and shows none.
- Atlas writing a check into the repository, on a branch or not, without a press.

## Acceptance criteria

1. **The moment.** Given this repository in the installed app, when a developer and a person who does not
   read code each open Missed for the first time, then before pressing each says what "Missed" means,
   and after the look each names one thing that can happen again and where it could be stopped, within 30
   seconds. Recorded walk. *Fails if* either says "to be fixed later", "passed", or names a file.
2. **The second look remembers.** Given the request run on the history up to 19 November and then, with
   its pages, up to 19 December, at least 8 of 10 first kinds keep their page, and every new commit the
   second run puts in an old kind fits it by a second reader. Two agent runs, no product code. **Run it
   before building anything.** *Fails:* ship (a) without a memory and stop here.
3. **An agent cannot invent a fix.** Given a page with one real fix, one unknown hash, one commit that is
   not on main and one that repaired its own merge, Times is 1 and the detail says 3 are not counted.
   Rust test over a fixture history.
4. **One press.** Given Claude Code and then Codex in the app, one press on this repository ends with
   pages and at most 3 permission cards. Installed-app walk with the count written in the pull request.
5. **Nothing leaves before it.** Opening, selecting and reloading Missed starts no agent and sends
   nothing. Browser test in `tests/e2e/harness/`.
6. **Every state** in the table shows its words and one action, with nothing cut or scrolling sideways,
   at 1040, 1512 and 1920 px in Korean and English, by keyboard alone. Same browser test.
7. **Recovery.** Given a look stopped after three pages, the three rows stay, the conversation's undo
   removes exactly those pages, and **Look again** starts. Browser test.
8. *Slice 2.* **A check counts only when it is real.** Given a page that names a check file not on main,
   Missed says so and `stopped` is not shown as yes. Rust test.

## Risks

1. **The agent groups differently each time,** so "came back" means nothing. Criterion 2, before the build.
2. **People look once and never return,** because the paragraph would have done. The order of building
   keeps (a) if the stage goes. Probe: the owner opens it again within 30 days without a reminder.
3. **The suggested checks stop little.** A separate trial writes checks for three kinds and runs them on
   the old code. Under a third stopped: drop slice 2; slice 1 stands, since it shows and does not promise.

## Slices and the code they touch

| | Rust | TypeScript and the rest |
|---|---|---|
| **1a. The request and the pages** | None | `messages/*/harness.json` (written here); the request builder beside `checks-ask-prompt.ts`; the contract page; the press placed in After merge for the time being |
| **1b. The stage** | `vault-document` (frontmatter, as it is); one new crate that reads the pages and gives each commit its answer; `hardened-git` (is it on main; did its lines arrive in an earlier merge); one command beside `harness_conflicts.rs`, which checks the grant and can be stopped | `checks-path-types.ts`, `path-definition.ts`, `path-words.ts`, `ChecksPathBand.tsx` (sixth stage, third zone), `ChecksPathView.tsx`; new list and detail files beside them; an entity like `harness-conflicts` for the call; `HarnessPage.tsx`; unit tests and `tests/e2e/harness/`; `docs/features/harness.md`; the exception in `.claude/rules/surface-exceptions.md` |
| **2. One check, and came back** | The page crate (`check*` fields, commits since the last look); `hardened-git` (is the file on main) | The detail's foot, the row's cell |

Git answers stay in memory while the app is open. Traced here on 2026-12-19: 66 ms a commit at the
median, so about half a minute for 400, off the main thread, one Git process at a time.

**If slice 1 had to be half as large,** it is 1a alone: the press and the pages, read as ordinary
documents. Cut first inside 1b: the mark on the path, then the detail (open the document instead), then
the Git question. Never cut that last one while the main sentence says "got past the checks": 98 of 230
drawn fixes had not.

**With a Tools stage** (`docs/specs/2026-12-17-dev-environment.md`) the path would have seven stages.
Whichever is built second draws all seven at 1,040 px first.

## Later

1. **By itself.** A weekly look in Automations, after one permission that names the agent and the limit.
   Next once the second look is trusted. This is the owner's "one click, then automatic".
2. **Ask at the fix.** The agent says what would stop the next one while it still knows the problem. Next
   if looks stay rare.
3. **Did the check help.** Returns seen against returns expected, with "too early to say". Next after three
   checks.
4. **Prepare the check on a branch,** after a press. Next when Atlas can start an agent in a worktree.

## Owner question

None. Assumed until the owner says otherwise: the pages live in the ontology folder, so Git and
teammates can see them; no check is prepared without a press.

## Revisions

- 2026-12-19: first draft. The same day one pasted paragraph matched what Atlas was to compute, so the
  search in Rust, the list of titles and the sorting step were dropped before anything was built.
