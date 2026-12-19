---
title: Harness › Checks — how long each pre-push lane takes
doc_type: spec
status: historical
area: harness
date: 2026-12-15
decisions: [d0d0a522-bd49-4702-809f-b24ccfb407e1]
---

# Harness › Checks — how long each pre-push lane takes

**In one minute.** Push gains one group, **Push times**: a small table with the whole push first,
then each lane its hook ran, slowest first. Each row shows its last result and the range of its
recent passing runs. The heading names the branch the last push went to and when. A Recent pushes
button in that heading opens the last 10, so a person whose agent pushed a minute before another
agent can find their own branch. The figures come from one file the repository's own `pre-push` appends to, in
the repository's common Git folder: one line per lane and one per push, capped at 1,000 lines.
Atlas reads that file by its fixed name and nothing else there, runs nothing, and stores nothing.
With no file, one line and one Ask an agent button set recording up. Parent:
`2026-12-14-harness-checks-path.md`, its Later 1.

## Person and moment

1. **The owner, dogfooding the installed app on this repository** (2026-12-14, via the lead): "It
   would be better if CI and pre-push could be managed from the Harness tab too." His standing rule
   is that a CI failure after a local pass is a defect of the local gate. The hook he owns reports a
   90 s budget it does not enforce, because 367 s of push once went unseen "because nothing printed
   it" (`.githooks/pre-push:226-230`). Agents push in parallel worktrees. The lead counted three
   pushing on the morning of 2026-12-15, and 6 checkouts. So the lane summary lands in an agent's
   transcript, and "the last push" is often another agent's.
2. **Someone learning coding agents** (not observed). Their agent pushes and the push "takes a
   while". They want one number and one word: how long it takes, and whether it passed.
3. **Someone who wants an ontology without agents:** not served.

**For whom, remembered for what:** a developer whose agents push. Atlas shows how long a push
really waits, what it really ran, and for which branch, from a record the repository's own hook
writes. No capture of Push with times exists, so criterion 1 takes one first.

## Today

- The hook times each lane into a temporary folder (`.githooks/pre-push:115-121`) and deletes the
  folder when it exits (`:74-76`). It prints `ok/FAIL <lane> <n>s` per lane (`:198-211`) and the
  total against `BUDGET_SECONDS=90` (`:21`, `:231-236`). The budget is "reported, never enforced"
  (`:226-228`; `docs/DECISIONS.md:68`).
- Lanes run only when the branch's changes match their paths (`:135-180`). Three lanes can be
  skipped, each with a printed reason. `unit` (`:161`) and `crates` (`:176`) are skipped because an
  earlier run passed on this content. `crates` is also skipped when cargo is missing (`:174`). Two
  more messages concern the whole push. No base means no lanes are chosen (`:54`). No lane matching
  ends a passing push (`:182`). Every push sends the same commit, HEAD (`:39-42`). None of this is
  kept.
- The only stored durations are a hand-written snapshot that "goes stale"
  (`docs/DEVELOPMENT-CHECKS.md:263-266`). Only the whole hook has a budget (`:270-273`). `unit`
  reruns only the test files a change reaches (`scripts/lib/prepush/unit-pass-record.mjs:20-47`).
  So it either takes seconds or about 50 s (`DEVELOPMENT-CHECKS.md:271`): two populations.
- The hook already keeps one record in a Git folder: `atlas-prepush-unit-passes.json`
  (`unit-pass-record.mjs:16`, written by temporary file and rename, `:80-84`). It sits in the
  per-worktree folder (`scripts/ci/prepush-unit-record.mjs:28`).
- Harness denies every `.git` path (`src-tauri/src/harness_source/scope.rs:175`;
  `src/entities/agent-files/model/harness-read-scope.ts:65-66`). Improve's sixteenth exception
  already resolves a repository's common Git folder without running Git
  (`src-tauri/src/harness_improve/runtime/roots.rs:51`, record `0dd7655c`). A new path needs a record
  (`.claude/rules/surface-exceptions.md:56`).
- Push lists the `pre-push` row, Checks it runs, then Scripts it calls
  (`src/widgets/harness-setup/model/checks-path/path-definition.ts:76-87`). Its heading's Ask action
  drafts into the map conversation through `onAskAgent` and sends nothing
  (`src/widgets/harness-setup/ui/checks-path/checks-ask-prompt.ts:26-36`).
- `RangeMark` draws a band, an optional tick and a dot on one scale, with figures as text beside it
  (`src/shared/ui/measure/range-mark.tsx`).

**Unknown:** how often the owner opens Checks; whether Harness rereads after a push or only on
Read files again (`harness.reread`); pushes per day here.

## The questions Push must answer

| # | In the person's words | Who | Evidence | Answered by |
|---|---|---|---|---|
| 1 | "How long does my push wait?" | both | 367 s went unseen; the snapshot goes stale | Whole push: last time and range of recent passes |
| 2 | "Did *my branch's* push run its checks and pass? What was skipped, and why?" | developer; a learner reads only "passed" | lanes run by path or are skipped on a proof; agents push in parallel | the heading's branch, the Last push column with the skip's cause, and Recent pushes |
| 3 | "Which lane is the slow one?" | developer | `unit` is 49-53 s of 50 s | lanes sorted by their range's high end, on one scale |
| 4 | "Am I inside the budget?" | developer | the only budget is the whole hook's | the heading's budget, and the over-budget word |
| 5 | "Is it getting slower?" | developer | the creep to 367 s | Later 2 |

## Patterns that already worked

| Pattern | Mechanism, and why it worked | How it fails | Atlas borrows |
|---|---|---|---|
| [lefthook output summary](https://lefthook.dev/configuration/output/) | After a hook, it prints each command's status and duration and the total | printed, not kept; unseen when an agent pushes | status and seconds per lane, plus a total |
| [Turborepo run summary](https://turbo.build/blog/turbo-1-9-0) | Each run writes per-task timings into a local, ignored folder, for comparison later | a file per run; [may hold environment values](https://gist.github.com/ItsWendell/dbc2cd74dc8ae2d7bfa3a50afa32f079) | a record written as the tool runs, read later. One capped file instead of one per run |
| [CircleCI Insights](https://circleci.com/docs/guides/insights/insights-glossary/) | Duration as P50 (median), compared with an earlier median | a median of a two-population job is a time no run took | the opposite lesson: Atlas shows the range and no median |
| [Git's common folder](https://git-scm.com/docs/gitrepository-layout) | Every worktree shares one folder Git never commits | tools that write there are invisible to the person | one record for every worktree, never in `git status` |

## Problem and alternatives

**Cause or symptom.** The cost of a push is invisible. It is printed once into a transcript nobody
reads, and written down by hand where it goes stale. With parallel agents, a figure without its
branch answers nobody's question. Speeding up a lane is the person's next step, not this spec's.

**Where the record lives.**

| Option | Gives | Costs | Verdict |
|---|---|---|---|
| **`<common Git folder>/atlas-push-times.tsv`** | one record for all 6 checkouts; never committed; the hook finds it with `git rev-parse --git-common-dir` | one exception row and the common-folder walk Improve already has; an independent review of the read path | **chosen** |
| A Git-ignored file in the checkout | easy to see and delete | splits the record across checkouts, and Atlas reads only the bound one; it needs an ignore line everywhere | loses |
| Atlas's app data folder | Atlas owns it | no hook can find it without knowing Atlas | loses |
| Status quo | nothing to build | invisible when an agent pushes | loses |

**Whose push (the lead's options).**
- **(a) Record the pushed branches and show them.** Chosen: it costs one field, and Q2 is
  unanswerable without it.
- **(b) No branch, worded never to imply "yours".** Loses: it demotes Q2, the owner's rule.
- **(c) Show only the bound checkout's current branch.** Loses: Atlas would read `HEAD` in the Git
  folder, a second new read. Two of the checkouts here are detached, so they have no current branch.

**"Usually" is cut.** A median of a two-population lane is a time no push took. The same holds for
Whole push, where docs-only pushes sit beside code pushes. The range of recent passes answers Q1
honestly. The range's high end answers Q3 ("how long can this lane make me wait"). No ranked
question loses; Q1's answer becomes "between 2 and 58 s" instead of "usually 6 s".

**What the person gives up:** about 7 rows of height on Push, above Checks it runs.

## The record (format 1)

One UTF-8 file, `atlas-push-times.tsv`, in the repository's common Git folder. One record per line,
fields separated by one tab, each line ending in `\n`.

- `lane⇥<name>⇥<outcome>⇥<seconds>[⇥<cause>]`. Outcome is `pass`, `fail` or `skip`. Seconds runs
  from 0 to 86,400 (0 for `skip`). Name is 1-64 characters with no tab. Cause appears only on a
  skip. `proven` means an earlier run passed on this same content. `missing` means its tool is not
  installed here. Any other word reads as no cause.
- `push⇥<ended>⇥<outcome>⇥<seconds>⇥<branches>[⇥<budget>]`. Ended is Unix seconds. Outcome is `pass`
  or `fail`. Seconds is the whole hook's wait. Branches are the remote branch names the push
  updates, without `refs/heads/`, each at most 255 characters, separated by spaces, at most 5; `-`
  when it updates none (tags only, or deletions). Git ref names hold no spaces, so the list is
  unambiguous. Budget is optional, in seconds.
- **One push, one write.** The hook appends a push's lane lines and then its push line in one write,
  when it finishes. A push that ran no lane writes only its push line. An interrupted push, or one
  that exits before choosing lanes, writes nothing.
- **Small.** Past 1,200 lines, the file keeps its last 1,000, through a temporary file and a rename.
  Recording never fails or slows a push: an error is ignored.
- **Readers skip** blank lines, `#` lines, unknown kinds, malformed lines, lane lines with no push
  line after them (a malformed push line takes the lane lines before it along), and extra trailing
  fields. A breaking change takes a new file name.
- **Not recorded:** commit, command, path, log.

**Derived, never stored.**
- *Last push:* the last push line, its branches and its lane lines.
- *Range:* the lowest and highest of a lane's (or the whole push's) last 20 `pass` runs, shown from
  2 runs. A failed run can stop early, and a skip is 0.
- *Rows:* lanes named in the last 20 pushes.
- *Recent pushes:* the last 10 pushes, newest first.

**What Atlas reads:** that one file, by fixed name, in the common Git folder. Atlas finds that
folder as the sixteenth exception does: a `.git` folder; a `.git` file's `gitdir:` admin folder
inside its `commondir`'s `worktrees/` that names the root back; or, with no `commondir`, the folder
its `gitdir:` names, unless that is another checkout's `.git` (a submodule's). The file must be
regular, have a single name (no hard link) and is opened without following a link. Atlas reads at most its last 256 KiB, at Harness's scan and on Read files again. **Never:**
any other file in the Git folder, a listing of it, or a write.

**Exception text (for the lead's decision record).** These are appends to the second exception:
- **Files:** "; and `atlas-push-times.tsv` in the repository's common Git folder, found as the
  sixteenth finds it (a `.git` folder, or a `.git` file's `gitdir:` admin folder inside its
  `commondir`'s `worktrees/` that names the root back, or, with no `commondir`, the folder its
  `gitdir:` names, unless that is another checkout's `.git`), by fixed name, regular, no link
  followed, a single name (no hard link), at most its last 256 KiB"
- **Never returned:** "; any other file in a Git folder, or a listing of one"
- **Gate:** "; `only_the_push_times_file_is_read_in_the_git_folder`"
- **Record:** "; push times: `<new record>`"

## What slice 1 does

1. **This repository's `pre-push` writes the record.** That covers lanes that ran, the three skips
   with their cause (`proven` at `:161` and `:176`, `missing` at `:174`), the no-lane push (`:182`),
   branches and budget. `docs/features/harness.md` documents format 1. "Lane budgets" in
   `DEVELOPMENT-CHECKS.md` names the record as where measured times live.
2. **Push times** sits after the `pre-push` row. It is a table with **one heading row**:
   - first cell `checks.push.title`, which also heads the name column;
   - `checks.push.columnLast` over the last-push column;
   - `checks.push.columnRange` over the range column;
   - the **`checks.push.recent.open`** button at the right.

   The name column has the width of the command rows' first column, so the last-push column starts
   where `.githooks/pre-push` and the commands below start. Values are left-aligned.
3. **Rows:** Whole push first, then lanes by their range's high end, slowest first; lanes with no
   range by last time, then by name. Every row is static. Cells:
   - Name, mono, as written.
   - Last: a time, `status.failed`, `status.skipped` with its cause, or `status.notRun`. On Whole
     push of a passing push with a budget, `withinBudget` or `overBudget`.
   - Range: with 2 or more passes, `range` and a `RangeMark` on one shared scale. The band runs from
     low to high, the dot sits at last, there is no tick, and the verdict is `null`, so the ink is
     neutral. With 1 pass, `rangeOne` and the dot only. With none, `rangeZero` and no track.

   `ShareBar` does not fit: lanes run in parallel, so a lane is not a share of the push.
4. **The `recent.open` button opens Recent pushes.** Its unique content is the branches, so it earns
   the dialog. Each push is one line: when · branches · its time (`status.failed`, or
   `overBudget` in warning ink) · `recent.skipped`, with each lane named through `recent.lane` (or
   `recent.noLanes`), last because it may wrap. The foot carries `checks.push.source` with **Copy
   file path** (`loop.copyPath`).
5. **No record:** `checks.push.none` and an outline **Ask an agent to record push times** button.
   It drafts `checks.push.askRecordPrompt` (format 1 in full) through the same `onAskAgent` as
   `askPush`, and sends nothing.
6. **Ink:** neutral. The Failed word uses the error tone and the over-budget word uses warning; each
   is a word too. The tab's warning dot is unchanged, and so is the band.

## Flow

1. When an agent pushes, `pre-push` runs its lanes and, as it ends, appends their lines and one push
   line, with the branches the push updates.
2. When the person opens Checks (Push selected) or presses Read files again, Push times shows the
   last push's branch, when it ran, and every lane's last result and range.
3. When the last push was another agent's branch, the person presses the Recent pushes button and
   finds their branch among Recent pushes, with what it skipped.
4. When a lane was skipped and CI then fails on what it covers, or an agent says "unit passed", the
   screen still says Skipped and why. Atlas never turns a skip into a pass, and never infers a
   branch from the checkout.
5. When there is no record, the person presses Ask an agent, reviews the agent's change, pushes, and
   presses Read files again.
6. When the file cannot be read, one line names it and how to recover. The rest of Push stays.

## States

| State | Website | macOS app |
|---|---|---|
| Any | App-only page | as below |
| Not connected, reading, nothing found | App-only page | the parent spec's states |
| No record, `pre-push` read | App-only page | `checks.push.title`, `checks.push.none` and `checks.push.askRecord` |
| No record, no `pre-push` | App-only page | no group; the parent's hollow Push |
| Bound to a folder with no `.git` of its own (a repository's subfolder), `pre-push` read | App-only page | `checks.push.title` and `checks.push.noGitFolder`; no `none`, no Ask, nothing read above the folder |
| Unreadable (folder or link at that name, not UTF-8, no valid push line) | App-only page | `checks.push.unreadable` with the path and Copy file path; the rest of Push stays |
| One push | App-only page | last cells filled; range reads `checks.push.rangeOne` with the dot only, or `checks.push.rangeZero` for a lane that never passed |
| Many pushes | App-only page | every cell filled |
| Last push updated several branches | App-only page | `checks.push.branchMore` in `columnLast`; Recent pushes lists all |
| Last push updated no branch | App-only page | `checks.push.columnLastNoBranch` |
| A lane failed | App-only page | `checks.push.status.failed` (error tone) |
| A lane skipped | App-only page | `checks.push.status.skipped`, with its cause when recorded |
| A lane in recent pushes, not the last | App-only page | `checks.push.status.notRun`; its range still shows |
| Over budget | App-only page | Whole push last cell `checks.push.overBudget` (warning tone) |
| Old record | App-only page | `{when}` reads "3 weeks ago" |
| Record present, hook not read (`.husky/pre-push`) | App-only page | Push times shown; Push not hollow |
| Windows host | App-only page | Out of scope: Harness's binding is macOS-only |

## Copy

Namespace `harness`, in `messages/{en,ko,ja,zh}/harness.json`. `{when}` comes from `format.relativeTime`
(`src/views/architecture/ui/improve/HarnessImproveView.tsx:95`). `{time}` is a `checks.push.time.*`
form. `{hook}` is the hook's path, through `visibleLine`, as `askPushPrompt` passes it.

| Key | Where | English |
|---|---|---|
| `checks.push.title` | group heading | Push times |
| `checks.push.columnLast` | column | Last push to {branches}, {when} |
| `checks.push.columnLastNoBranch` | column | Last push, {when} |
| `checks.push.branchMore` | in {branches} | {branch} and {count} more |
| `checks.push.columnRange` | column | Range of recent passes |
| `checks.push.withinBudget` | Whole push, last cell | {time} · budget {budget} |
| `checks.push.whole` | first row | Whole push |
| `checks.push.time.seconds` | any time | {seconds} s |
| `checks.push.time.minutes` | any time | {minutes} min{seconds, plural, =0 {} other { # s}} |
| `checks.push.time.underOne` | a 0 s run | under 1 s |
| `checks.push.range` | range cell | {low}–{high} |
| `checks.push.rangeOne` | range cell, 1 pass | {place, select, last {1 pass} other {{time} · 1 pass}} |
| `checks.push.rangeZero` | range cell, no pass | No pass yet |
| `checks.push.status.failed` | last cell | Failed · {time} |
| `checks.push.status.skipped` | last cell | {cause, select, proven {Skipped · passed before on this content} missing {Skipped · tool not installed here} other {Skipped}} |
| `checks.push.status.notRun` | last cell | Not run |
| `checks.push.overBudget` | Whole push, last cell | {time} · over the {budget} budget |
| `checks.push.none` | no record | No push times yet. An agent can make {hook} record them in this repository's Git folder; Atlas only reads that file. |
| `checks.push.askRecord` | no record, button | Ask an agent to record push times |
| `checks.push.noGitFolder` | no `.git` at the bound folder | Push times are read from the repository's top folder. Bind Harness there to see them. |
| `checks.push.unreadable` | unreadable | Atlas could not read {file} in this repository's Git folder. Delete it and push again, and {hook} starts a new one. |
| `checks.push.recent.title` | dialog title | Recent pushes |
| `checks.push.recent.open` | heading, right, button | {count, plural, one {# recent push} other {# recent pushes}} |
| `checks.push.recent.skipped` | dialog line | Skipped: {lanes} |
| `checks.push.recent.lane` | each of {lanes} | {cause, select, proven {{lane} (passed before)} missing {{lane} (not installed)} other {{lane}}} |
| `checks.push.recent.noLanes` | dialog line | Nothing ran |
| `checks.push.source` | dialog foot | From {file} in this repository's Git folder, which {hook} writes. Atlas only reads it. |
| `checks.push.askRecordPrompt` | drafted message | below |

`checks.push.askRecordPrompt`, English:

```
Make {hook} in this repository record how long each push takes, so Atlas can show it under Harness › Checks › Push.
Append to atlas-push-times.tsv in the folder `git rev-parse --git-common-dir` prints. Format 1: one record per line, fields separated by one tab.
lane<TAB>name<TAB>pass|fail|skip<TAB>seconds[<TAB>cause]
push<TAB>end time in Unix seconds<TAB>pass|fail<TAB>seconds the whole hook took<TAB>branches[<TAB>budget seconds]
- Write a lane line for each check the hook ran or skipped. On a skip, cause is proven (an earlier run passed on this same content) or missing (its tool is not installed); leave it out otherwise.
- branches are the remote branch names this push updates, without refs/heads/, separated by spaces, at most 5; write - when there are none.
- Write a push's lane lines and then its push line in one append, when the hook finishes. A push that runs nothing writes only its push line. An interrupted push writes nothing.
- When the file passes 1,200 lines, keep its last 1,000 through a temporary file and a rename.
- Recording must never fail or slow a push: ignore every error.
Show me the change before you commit it.
```

Korean, Japanese and Chinese, written from these: `messages/{ko,ja,zh}/harness.json`.

Reused: `loop.copyPath`, `checks.showAll`, `checks.showFewer`, `harness.reread`. Hangul keeps
`break-keep`. That makes 24 new strings, down from 36.

## Edge cases

- **Zero, one, largest:** see States. The cap holds at least 166 pushes at six lines each. Here, 5
  lanes plus Whole push, so nothing folds.
- **First run:** no record until the first push after the hook change.
- **Hangul** lane and branch names are shown as written and never split mid-word.
- **Moved, renamed or unreadable folder:** Harness's grant and rebind stages. The record moves with
  `.git`.
- **Detached checkouts** push `HEAD:refs/heads/<name>`, so the remote branch name is still recorded.
- **A renamed lane** shows its old name as Not run until it leaves the last 20 pushes. That is true,
  and it ends by itself.
- **Two pushes at once:** each appends once. A trim racing an append can lose one push's lines; that
  is accepted, and a torn end is skipped.
- **Clock skew:** rows follow file order. A future `ended` reads as now.
- **Offline:** nothing changes.

## Out of scope

- **A trend:** Later 2.
- **A median "usually":** cut in revision 2 (Problem and alternatives).
- **Filtering by branch:** Recent pushes lists 10, and Later 3 filters.
- **Refreshing when the record changes:** Read files again in slice 1.
- **Atlas writing or clearing the record.**
- **Per-lane budgets:** none exist.
- **Commit and pre-commit times.**
- **CI job times:** the parent's Later 2.

## Acceptance criteria

1. **Today, captured first.** Given the inspect app on this repository, when Checks opens on Push,
   then a 1440×900 dark capture, ko and en, is attached before any code changes (installed-app
   walk).
2. **The moment.** Given 10 or more real pushes recorded from several worktrees, when the owner
   opens Checks, then within ten seconds he names the last push's branch and wait, the slowest lane,
   and, for his own branch, whether it skipped a lane and why. A newcomer says how long a push takes.
   Recorded walk, both personas.
3. **The hook writes the record, and never fails a push.** In scratch repositories, a passing push
   appends lane lines and `push … pass <branch>`. A failing lane writes `fail` on both lines. Each of
   the three skip sites writes its cause. A no-lane push writes only a push line. A detached push to
   `HEAD:refs/heads/x` records `x`. An interrupted push writes nothing. 1,201 lines become 1,000. A
   read-only Git folder still passes (`scripts/ci/prepush.test.mjs`).
4. **Honesty.** Given fixtures (no file; 1 push; 25 pushes from 3 branches; 1 passing run of a lane;
   malformed lines; a torn end; a lane absent from the last 20), every figure and branch on screen
   equals one computed from the lines. *Fails if* a range shows from one run, a median appears
   anywhere, a torn end counts, lane times are summed into the push, a skip reads as a pass, or a
   branch is shown that the push line does not hold (unit test beside the model, and
   `ChecksPathView.test.tsx`).
5. **Local-first boundary.** Only `<common Git folder>/atlas-push-times.tsv` is read. A link at that
   name, a folder, a `commondir` that does not point back, `config`, `HEAD` and
   `atlas-prepush-unit-passes.json` are refused. At most 256 KiB is read. Nothing is written or
   spawned (`only_the_push_times_file_is_read_in_the_git_folder`,
   `tests/fixtures/harness-read-scope-cases.json`, the parent's process-count probe in
   `tests/e2e/harness/harness-checks-path.spec.ts`).
6. **States read.** Each State row renders its key. Lane rows are table rows under column headers.
   The Recent pushes button opens its dialog from the keyboard. The `RangeMark` is hidden from
   assistive technology, and its figures are text (`ChecksPathView.test.tsx`; an axe pass in the e2e spec).
7. **Recovery.** Given a folder named `atlas-push-times.tsv`, Push shows `checks.push.unreadable` with
   its path, and the rest of Push stays. After it is removed and a push is made, Read files again
   shows that push (e2e spec, then an installed-app walk).
8. **Ask sets it up.** Pressing `checks.push.askRecord` fills the conversation box with
   `askRecordPrompt`, and nothing is sent (draft-intent test). In a fresh repository with a plain
   `pre-push`, an agent given only that draft adds a writer within 15 minutes, and after one push
   Atlas shows Push times (installed-app walk).

## Risks

1. **Nobody looks.** The agent pushes and the owner never opens Push. *Probe:* after a week, ask
   which lane or budget he changed because of this group. *Proves it wrong:* none. Then move the
   Whole push figure to where pushes are watched (Workshop) and retire the group.
2. **His branch is not among the last 10.** Many agents push, and Recent pushes scrolls his away.
   *Probe:* during the week, count the times his branch's last push was older than the tenth.
   *Proves it wrong:* more than once a day. Then bring Later 3 (filter by branch) into the next
   slice.
3. **The format stays this repository's.** *Probe:* criterion 8's fresh-repository walk. *Proves it
   wrong:* the agent cannot add a writer from the draft. Then simplify format 1 before it ships to
   anyone else.

## Later

1. **Is it getting slower:** the last 20 pushes as a small trace. Next when the walk shows the owner
   comparing visits from memory.
2. **The pushed commit** as a trailing push field, for the parent's Later 2 ("Push passed on this
   commit, CI failed"). Next with that slice.
3. **Recent pushes filtered by branch.** Next if Risk 2's count says so.
4. **Refresh when the record changes.** Next if the walk shows stale figures right after a push.
5. **A record as proof the hook runs:** replace `checks.path.hooksFolder`'s "runs only if" with "last
   ran {when}". Next after slice 1 ships.

## Owner question

None. Decided: the record lives in the common Git folder and carries the pushed branches. To
reverse the first, use a Git-ignored file in the bound checkout and accept the split record. To
reverse the second, drop the field and reword `columnLast`, which demotes Q2.

## Revisions

- 2026-12-15: first draft, outside the repository, from the parent spec's Later 1.
- 2026-12-15: lead review.
  - Push lines carry the pushed branches, and Whole push opens Recent pushes, because Q2 needs
    whose push.
  - Ask an agent to record push times moved into slice 1.
  - Cut: the not-named mark, and the Usually column (a median of two populations).
  - The skip note became a fixed cause word.
  - Lane rows are static.
  - Strings went from 36 to 24.
- 2026-12-15: review of the built captures.
  - One heading row; the Recent pushes button replaces Whole push as the way in, so every row is
    static.
  - The last-push column starts where the command rows' second column does.
  - The budget moved into Whole push's last cell (`withinBudget`, `overBudget`).
  - `rangeNone` ("After 2 passes") became `rangeOne` and `rangeZero`; a lane that never passed
    draws no track.
  - Recent pushes names each skipped lane's cause (`recent.lane`).
  - `branchMore` reads "and N more".
- 2026-12-15: moved into the repository with slice 1's screen. Korean copy now lives only in the
  message files (the documentation language gate), and the drafted prompt writes its tab as a
  `{tab}` argument, because ICU reads a literal `<TAB>` as a tag.
- 2026-12-15: built from the corrected captures. `rangeOne` takes `place`: `last` when the one
  pass is the last push's own run, whose time already stands in the Last cell, so only the count
  shows.
- 2026-12-15: a binding with no `.git` of its own (a subfolder of a repository) gets its own state,
  `noGitFolder`, and one line saying where push times are read. "No push times yet" and its Ask
  were false there when the top folder's hook was recording. Atlas still reads nothing above the
  bound folder.
- 2026-12-19: status set to historical. Built 2026-12-15 from the corrected captures; cited by docs/features/harness.md.
