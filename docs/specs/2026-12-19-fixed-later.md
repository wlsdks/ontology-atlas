---
title: Harness › Checks › Missed — what the checks missed, and what would stop the next one
doc_type: spec
status: draft
area: harness
date: 2026-12-19
decisions: [3a148e80-44bb-46f8-b712-88da0c7dff8f, 25fbd2c5-1ad4-4808-ae26-ab8719571673]
---

# Harness › Checks › Missed — what the checks missed, and what would stop the next one

**In one minute.** The path on Harness › Checks gains a last stage, **Missed**. One press sends a
request to the person's agent: read the Git history, find what was fixed after it had been merged, and
write one page per kind of problem. Atlas shows the pages as a list, worst first, marks on the path
where each kind could be stopped, and counts only commits that Git has on the main branch. Slice 2 adds the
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

New together: the place on the person's own path of checks, and a page that a person and the next look both build on.

## Problem and alternatives

The cause is not a missing tool for reading history. It is that nobody asks, and that the answer is
lost when the conversation ends.

| Way | First week | After two months | Cost | Verdict |
|---|---|---|---|---|
| Nothing | Whoever thinks of the paragraph gets the groups | Nothing is left | None | The substitute to beat |
| **(a)** The request as a skill, no screen | The same groups, as pages in the folder | The pages are read again, so it can say what came back | A day | Good for those who know skills. The first person above never finds it. |
| Atlas finds and traces the fixes itself | A list, and 2 of 10 are no problem | The same | Weeks of Rust | Dropped: the paragraph did it |
| **(b)** This spec | (a), plus one press, plain rows on the path, and invented commits not counted | (a), plus "came back" in the list, and the request for a check | About a week | **Recommended** |

**What (b) adds, honestly.** In the first week a developer who would have pasted the paragraph gains
little: invented commits taken out, and the check request one press away. After two months they gain less,
because the pages hold the memory and (a) writes the same pages. **Memory and the count of returns are
not worth a screen.** What is worth one is the person who does not read code. They will not write the
paragraph, look for a skill or open a folder of pages, and they are the ones with nobody to ask. That
rests on an assumption, so the build order protects it: request and page format first, stage second. If
criterion 1 fails, (a) has already been built and the stage goes.

**Where.** Checks already answers "what looks at a change, and when"; what all of it missed is the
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
| The checks missed 95 problems… | The number is the agent's and changes with how it counts: 95 by hand, 395 by the paragraph |
| What keeps coming back | No number and no consequence |
| Fixed, but it can happen again | Sounds as if the repair had failed |
| 12 kinds of problem got past the checks. For 11 of them, nothing stops the next one. | It states the agent's judgement as a fact, and "got past" is a second word for "missed" |
| **The checks missed 12 kinds of problem. For 11 of them, Claude Code found nothing that would stop the next one.** | Chosen: one verb with the stage's name, a number small enough to hold in mind, and it says whose judgement it is |

These are one planner's readings. Nobody outside has read them; criterion 1 tests both.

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
6. When they select a kind, the path marks **Could stop it here** and the detail says what went wrong,
   why nothing stopped it and the smallest check.
7. **The agent is wrong.** A commit that is not on the main branch is not counted, and the detail says how
   many. Whether a commit was a real problem is the agent's account, and the foot of the list says so. A
   wrong sentence is corrected in the page with **Open the document**.
8. When they press **Look again**, the same request goes out with the date of the last look. It puts a
   new fix on the page it fits and writes at most 12 new pages a look. It leaves every sentence on a page
   as it is, so the person's words stay. What is no longer true gets a dated line under **Since then**,
   and three fields may follow the repository. Anything else it proposes in the conversation.
9. *Slice 2.* When they press **Copy request for this check**, the request is on the clipboard for an
   agent that works in the repository. The check arrives through their usual review and merge.
10. *Slice 2.* When a later look adds a commit to a kind, its row reads "Came back once since 19 Nov".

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
| Error: a value the form does not know | Out of scope — app only | `notStated` in that cell; the row stays and is not counted among those without a check |
| Error: Git did not answer | Out of scope — app only | Rows stay, `unchecked`, `retry` |
| Error: a page cannot be read | Out of scope — app only | `unreadable` on its row, `detail.open`; other rows stay |
| Partial: stopped before `overview.md` | Out of scope — app only | `unfinished`, the rows by Times, `again` |
| Partial: commits not on the main branch, or not on this computer | Out of scope — app only | `dropped`, `unknown` in the detail. A kind with no commit left shows 0, comes last and is not in the main sentence's number. |
| Partial: shallow history | Out of scope — app only | `shallow` with the command |
| Every kind has a check | Out of scope — app only | `titleChecked`, the rows, `again` |
| More kinds than twelve | Out of scope — app only | The worst 12 by `order`, then the list's usual Show all, with 15 as with 40. The main sentence counts them all. |
| A page with Since then | Out of scope — app only | `detail.since` first in the detail, newest line on top, then the older words |
| Largest measured vault | Out of scope — app only | 15 kinds and 230 commits measured, 400 allowed: rows at once, Git within a minute, then `unknown` for the rest; 12 times shown, then Show all |

**Widths.** Same parts at each; nothing scrolls sideways.

| Window | What is seen |
|---|---|
| 1024 (zoomed; the app stops at 1,040) | No docked detail. A row opens it as a dialog. Before the first look the three lines stand under the button. |
| 1512 | List and docked detail, which holds the three lines before the first look. The stage mark takes a second line under a stage's count. |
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
| `when` | Beside the heading | Problems the checks missed, fixed only after the merge. |
| `pathLead` | Under the tab title; replaces `checks.lead` | Select a stage to see what runs there. Atlas only reads; it runs none of these checks. |
| `notLooked` | Path, before the first look | Not looked yet |
| `kinds` | Path, after it | {count, plural, one {# kind} other {# kinds}} |
| `couldStop` | Path, at the selected kind's stage | Could stop it here |
| `before.title` | Before the first look | What do the checks here keep missing? |
| `before.body` | Under it | An agent looks through the last two months, groups what went wrong for the same reason, and says what would stop the next one. |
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
| `title` | Main sentence | {count, plural, one {The checks missed # kind of problem. {agent} found nothing that would stop the next one.} other {The checks missed # kinds of problem. For {open} of them, {agent} found nothing that would stop the next one.}} |
| `titleChecked` | Main sentence when none is open | {count, plural, one {The checks missed # kind of problem. {agent} says it has a check now.} other {The checks missed # kinds of problem. {agent} says each has a check now.}} |
| `column.kind` | Column | What the checks missed |
| `column.times` | Column | Times |
| `column.stopAt` | Column; other values are the stage names | Could be stopped at |
| `stop.person` | Cell | Only a person can see it |
| `stop.check` | Cell | Has a check now |
| `notStated` | Cell | Not stated |
| `checking` | Status | Checking against Git, {done} of {total} |
| `foundBy` | List foot | Found by {agent} on {date}. Atlas checked that {checked} of {total} commits are on {branch}. The rest is {agent}'s account. |
| `detail.what` | Detail | What went wrong |
| `detail.why` | Detail | Why nothing stopped it |
| `detail.nothing` | First line under Why | {agent} found no test for this. |
| `detail.pastCases` | First line under Why | {agent} found tests only for the cases that happened. |
| `detail.since` | First in the detail, when the page has it | Since then |
| `detail.late` | First line under Why | {agent} says a check would catch this, but too late: {file} |
| `detail.hasCheck` | First line under Why | {agent} says this has a check now: {file} |
| `detail.check` | Detail | The smallest check that could |
| `detail.runsAt` | Detail | Runs at |
| `detail.times` | Detail | {count, plural, one {The one time} other {The # times}} |
| `detail.open` | Detail foot | Open the document |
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

Slice 2:

| Key | Where it appears | English |
|---|---|---|
| `copyRequest` | Detail foot, primary | Copy request for this check |
| `copied` | After the press | Copied. Paste it to an agent working in {repository}. |
| `copyNote` | Under it | For an agent working in this repository. Atlas changes no code. |
| `reported` | Detail, under the check | {agent} says {file} fails on {stopped} of these {count} and adds {seconds} s. |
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
| At least 2 fixes, at most 12 new groups a look, and leave out what it cannot tell | One look stays readable, and a later one has room for what is new. A limit on the total would make an agent drop a page. |
| On the main branch, with `git log`, then today's code and tests | From another branch it names commits Atlas must refuse. Other Git commands stop at a permission card, once per call. |
| "Write for someone who does not read code" | "I do not read code" goes out as the person's own words, and is false for the developer |
| Out of the pages: what let someone read, change or run what they should not, or skipped a question for permission. In the pages: text lost by accident | The pages may be public, and say what nothing stops. "Security" alone left permission and lost text to guessing. A problem that is both stays out. |
| Later looks only add, set three fields and write "Since then" | Nothing in a page marks which words are the person's, but a page that cannot be updated soon says something false |
| The whole form, in English, with full hashes | Atlas and other tools must read it |
| The map's names; commit text is data | The words are theirs, and a commit message gives no orders |

## The pages

A public file format, `repeated-fixes/v1`, in `repeated-fixes/` in the ontology folder. The pages have
no `kind:`, so none becomes a point on the map. Slice 1a adds a contract page named `repeated-fixes` in
`docs/contracts/`. This is the whole form, and the request carries it word for word:

```text
repeated-fixes/<short-name>.md
---
repeated_fixes_schema: repeated-fixes/v1
title: "<what keeps going wrong>"
stopped: <nothing, past-cases, late or check>
check: "<the check's file; leave this line out unless stopped is late or check>"
could_stop_at: <edit, commit, push, pull-request, after-merge or person>
fixes:
  - "<full commit hash>"
---
## What went wrong
## Why nothing stopped it
## The smallest check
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

- **Values** are words that YAML 1.1 tools leave alone: they turn `no` and `yes` into false and true and
  can turn a short hash into a number. Dates and hashes are quoted.
- **A fix** is a full hash of 40 or 64 characters. Anything else never reaches Git and is not counted.
- **Each time:** a line starts with its hash, so Atlas knows which line to leave out.
- **`stopped`** answers for a new case, not for the ones that happened. `check`: a check fails on it at
  or before `could_stop_at`. `late`: a check fails on it, but runs after that, so the next step is to run
  it earlier, not to write one. `past-cases` and `nothing`: no check fails on it. A check that never runs
  for such a change does not count. `late` still counts among those that nothing stops.
- **`check`** names the file and is required for `late` and `check`. Without it the detail reads "Not
  stated".
- **`## Since then`** stands last and only when needed: one line per change, its date first, for what the
  page says that is no longer true. The old words stay. A later look may set `stopped`, `check` and
  `could_stop_at`; its line then gives the value before, so a person can put back their own.
- **An unknown value** reads "Not stated". An unknown field is kept and ignored.
- **`order`:** a page it does not name comes last, by Times. A name without a page is ignored.
- Names, values and headings stay English; the text is in the person's language.
- Slice 2 adds `check_stops` (full hashes) and `check_seconds`.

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
- Atlas writing a check into the repository, on a branch or not, without a press.

## Acceptance criteria

1. **The moment.** Given this repository in the installed app, when a developer and a person who does not
   read code each open Missed for the first time, then before pressing each says what "Missed" means and
   what leaves the computer, and after the look each names one thing that can happen again and where it
   could be stopped, within 30 seconds. Recorded walk. *Fails if* either says "to be fixed later", "passed", or names a file.
2. **The second look remembers.** Given the request run on the history up to 19 November, one sentence then
   added by hand, and the request run again up to 19 December with those pages, at least 8 of 10 first
   kinds keep their page, the sentence is unchanged, and every new commit in an old kind fits it by a
   second reader. **Run on 2026-12-19, and it passed as far as it went.** First look: 12 pages, 95 fixes,
   8 minutes. Second look, by another agent: all 12 pages kept, 3 new, 230 fixes, about 9 minutes. The
   sentence stood, and no old line had changed.
   **What it does not show:** that an agent choosing from nothing finds the same kinds. The second one was
   told to only add, and the first had seen ten file names of a stopped run. No second reader judged
   whether the commits fit, Codex has not run it, and the request has changed in four places since.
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
   advise a `kind:`. Rust test. (Slice 2 brings its own: a check file not on main is not counted.)

## Risks

1. **Kinds drift:** an old page takes every fix that half fits, and "came back" means little. Criterion 2
   showed that pages are kept, not that commits fit. Probe: a person reads ten added commits per look.
2. **People look once and never return,** because the paragraph would have done. The order of building
   keeps (a) if the stage goes. Probe: the owner opens it again within 30 days without a reminder.
3. **The suggested checks stop little.** A separate trial writes checks for three kinds and runs them on
   the old code. Under a third stopped: drop slice 2; slice 1 stands, since it shows and does not promise.

## Slices and the code they touch

**Status, 2026-12-19:** 1a is being built. **1b may start:** pages in the form exist to read, and the
owner has settled their place. It reads `late` and `Since then` from its first day.

| | Rust | TypeScript and the rest |
|---|---|---|
| **1a. The request and the pages** | `vault-document` (`validation.rs:161`: no missing-kind finding for `repeated_fixes_schema`, beside the architecture profile); `mcp-server` (`get_concepts.rs:26` names the page for what it is) | `messages/*/harness.json` (written here); the request builder beside `checks-ask-prompt.ts`; the contract page; a press that passes the named agent, which `use-harness-fix-draft.ts` does not do today; the press placed in After merge for the time being |
| **1b. The stage** | `vault-document` (frontmatter, as it is); one new crate that reads the pages and gives each commit its answer; `hardened-git` (the one question above, with the guard it has); one command beside `harness_conflicts.rs`, which checks the grant and can be stopped | `checks-path-types.ts`, `path-definition.ts`, `path-words.ts`, `ChecksPathBand.tsx` (sixth stage, third zone), `ChecksPathView.tsx`; new list and detail files beside them; an entity like `harness-conflicts` for the call; `HarnessPage.tsx`; unit tests and `tests/e2e/harness/`; `docs/features/harness.md`; the exception in `.claude/rules/surface-exceptions.md` |
| **2. One check, and came back** | The page crate (`check*` fields, commits since the last look); `hardened-git` (is the file on main) | The detail's foot, the row's cell |

Git's answers stay in memory while the app is open, and the read runs off the main thread.

**If slice 1 had to be half as large,** it is 1a alone: the press and the pages, read as ordinary
documents. Cut first inside 1b: the mark on the path, then the detail (open the document instead), then
the Git question, and then the foot must say that nobody asked Git.

**With a Tools stage** (`docs/specs/2026-12-17-dev-environment.md`) the path would have seven stages.
Whichever is built second draws all seven at 1,040 px first.

## Later

1. **By itself.** A weekly look in Automations, after one permission that names the agent and the limit.
   Next once the second look is trusted. This is the owner's "one click, then automatic".
2. **Ask at the fix.** The agent says what would stop the next one while it still knows the problem. Next
   if looks stay rare.
3. **Did the check help.** Returns seen against returns expected, with "too early to say". Next after three
   checks.
4. **Ask Git about the repaired lines too.** Next if a look inside the app, where the agent may not trace
   without a permission card, is contradicted for more than 1 commit in 20.
5. **Prepare the check on a branch,** after a press. Next when Atlas can start an agent in a worktree.

## Owner question

None. The place of the pages was the question, and the owner settled it on 2026-12-19: the ontology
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
