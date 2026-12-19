---
title: "Harness Experiments: what was measured about your agent setup"
doc_type: spec
status: draft
area: harness
date: 2026-12-20
decisions: []
---

# Harness Experiments: what was measured about your agent setup

Choice: build the general form. Atlas reads experiment records in one declared
format, `experiment-record/v1`, from `docs/experiments/` in any connected
repository, and lists them in a Harness tab that is drawn only where records
exist. Atlas never writes a record. The format becomes a documented Atlas
contract, which makes this a one-way change: it needs a decision record before
the build, and the read path needs a line in the second exception of
`.claude/rules/surface-exceptions.md`.

## Person and moment

**Who.** The person who tunes the agents that work on a repository: their
briefs, gates and team formations. The only observed one is the owner. On
2026-12-19 they asked for every experiment to be kept as a permanent post with
numbers, and on 2026-12-20 for the posts to be research a reader can reproduce.
They set the aim: "accumulated data is what lets agents be strengthened later,
and the owner plans to upgrade the Harness tab to read these records" (auto-memory
`record-every-experiment`, 2026-12-19/20). Nobody outside this repository has
been observed writing such records. That is unknown, and criterion 1 captures
the owner's use first.

**Moment.** The owner, or the lead acting for them, is about to change an agent
brief or a formation, for example the `code-reviewer`. They want to know what
was already measured about it, what was adopted or rejected, and which result a
later test overturned. Today the answer means asking an agent to run
`pnpm experiments:list` or opening nine files. With 4 to 5 posts a day, the
count passes 100 within a month.

**What Atlas is remembered for here.** Atlas shows what your agent setup was
measured to do, next to the files that set it up.

**Fit with the core person** (decision 1c8b10e1: a developer who hands changes
to Claude Code or Codex). They meet nothing new: without a `docs/experiments/`
folder the tab is not drawn, so the cost to them is zero. This slice is for the
daily user. It is not first contact.

## Today

- Posts live in `docs/experiments/`. They are permanent: "never deleted,
  renamed or rewritten", and the only edit is an appended `Follow-up` line
  (`docs/experiments/README.md:22-27`). Their frontmatter is "the aggregation
  schema … the data source a Harness view reads"
  (`docs/experiments/README.md:60-62`).
- `pnpm experiments:list` prints that JSON (`package.json:131`,
  `docs/DEVELOPMENT-CHECKS.md:461`). On 2026-12-20 it held 9 posts, 21
  subjects (7 named in two or more posts; `implementer` and `code-reviewer` in 6
  each) and 106 metric names, of which only 34 appear in two or more posts.
- 3 of the 9 posts already carry a Follow-up line. Two of them say the same
  metric, `lead_relay_messages`, was counted two different ways (0 against 167)
  (`docs/experiments/2026-12-19-live-agent-teams-trial.md`,
  `2026-12-19-role-agent-collaboration-baseline.md`).
- Harness has five views (`src/shared/lib/navigation/screen-searches.ts:100`).
  Conflicts is drawn only once a reading shows a reason for it
  (`docs/features/harness.md:379`). A view the page cannot draw falls back
  (`src/views/architecture/lib/harness-view-state.ts:32-36`).
- Harness reads repository files only through Rust, from a fixed allowlist
  (`src-tauri/crates/agent-file-scan/src/read_scope.rs:139-173`). A new path
  needs a record (`.claude/rules/surface-exceptions.md:42-58`). `docs/` is not
  on that list, and the vault root is `docs/ontology` (`list_concepts`), so no
  part of Atlas reads these posts today.
- Files Harness could not read appear on one quiet line, three at most
  (`harness.skipped`, `docs/features/harness.md:302-303`). The inspector's foot
  holds Copy path (`docs/features/harness.md:75`).
- Write rules: write tools never author agent instruction files or hidden paths
  (`ffd59b03`). Harness writes only one line or one note, and only on Keep
  (`aa764ca0`, `a5248290`). Harness says only what files can prove
  (`3a63ada4`).

## Patterns that already worked

1. **Architecture Decision Records** (Nygard, "Documenting Architecture
   Decisions", 2011, cognitect.com/blog/2011/11/15/documenting-architecture-decisions;
   log4brains, github.com/thomvaill/log4brains). *Mechanism*: one Markdown file
   per decision in a conventional folder, never edited. A later record
   supersedes an earlier one instead of rewriting it. Tools read the folder and
   never ask the author to change habits. *Fails* when a tool demands a richer
   schema than people will write, so the folder dies. *Borrow*: a tiny required
   core, the folder by convention, and a tool that reads and never writes.
   *New*: records are linked to the harness files they tested.
2. **Experiment tracking runs** (MLflow Tracking, mlflow.org/docs/latest/tracking.html).
   *Mechanism*: each run logs its parameters and metrics under names, and runs
   are compared side by side. *Fails* when metric names drift and charts
   compare unlike things. This repository's 106 names with 34 shared show that
   drift already. *Borrow*: the numbers each record states. Comparison across
   records waits until names and definitions hold (see Later 2).
3. **Blameless postmortem archives** (Google SRE book, ch. 15,
   sre.google/sre-book/postmortem-culture/). *Mechanism*: write-ups are kept in
   one shared place and never deleted, so trends can be studied. Follow-ups
   link back. *Fails* as a write-only graveyard nobody re-reads. *Borrow*:
   permanence plus visible follow-up links, and a listing that answers "what do
   we know about X".
4. **Atlas's own Conflicts tab** (`ded93434`). It is drawn only when there is
   something to show, so people without worktrees never learn it. *Borrow*:
   the drawn-only-when-relevant tab.

I cite the three outside sources from memory. I did not re-read them for this
spec.

## Problem and alternatives

**Problem.** The measurements that should steer agent changes sit in files
that no screen reads. They are cut off from the agent briefs they measured, so
before changing a brief nobody sees what was already learned about it. That
includes which earlier result a later test overturned. This is the first rank
among the owner's asks. Strengthening agents from the data (Later 2) depends on
records being visible, and on drifting definitions being caught before anyone
adds numbers up. Publishing records as blog posts happens outside Atlas.

| Option | Value | Cost / why it lost |
|---|---|---|
| Status quo: `pnpm experiments:list` plus an editor | Works today, no build | Only in this repository, through an agent. Nothing links records to briefs. Contradicts the owner's stated intent |
| Repository-only view of this repo's schema | Fast | Fails the universal-pattern test. It freezes this repository's `area`/`method` lists into the app |
| Records as vault nodes | On the map | They are not code meaning, so they would pollute the ontology. Moving the posts breaks their permanence |
| Rows inside Improve | No new tab | Improve is one scale of seven measured habits. Hand-written records beside automatic verdicts blur what Atlas measured and what a person wrote |
| **Chosen: `experiment-record/v1` read into a Harness tab drawn only where records exist** | Any repository can use it, costs non-users nothing, links each record to its brief | One-way: a published format needs a decision record and the read path an exception line |

**The contract** (`experiment-record/v1`). Its canonical text lives in
`docs/features/harness.md`, and this repository's README narrows it.

- A record is a `*.md` file directly in `docs/experiments/` at the connected
  repository's root, other than `README.md`, whose frontmatter has
  `doc_type: experiment`. Subfolders are not read.
- It needs a date: `date: YYYY-MM-DD`, or else the file name's
  `YYYY-MM-DD-` prefix. Without one it is not read.
- Its title is `title`, or else the first `# ` heading, or else the file name.
- Optional keys: `subjects` (a list of text), `metrics` (a map of names to
  numbers), `verdict` (`adopted`, `rejected`, `inconclusive` or `fixed`),
  `links` (a list of text), `method` and `area` (shown as written). Any other key
  is ignored. No marker key is added, because existing posts can never be
  rewritten. A future v2 adds `experiment_schema: 2`.
- Follow-up: a line `Follow-up (YYYY-MM-DD): … [..](<record file name>)` in an
  older record, or a newer record whose `links` or body names an older record's
  file name, marks the older one as followed up.

**Writes: never.** Harness never creates, edits, appends to, renames or deletes
a record. There is no button for it. A post is permanent by its repository's
own rule, so a mistaken write could never be undone. That would break v13's
"work no person approved stays visible, recorded and reversible". `ffd59b03`
keeps writes off files agents load, and `aa764ca0` allows Harness one line, only
on Keep. Agents write records with their own tools; Atlas reads them.

## Flow

1. When the person opens Harness on a connected repository, Atlas reads
   `docs/experiments/` with the other harness files. If it finds at least one
   record or one file it could not read, it draws an **Experiments** tab last.
   Otherwise the tabs stay as today.
2. When they press the tab, Atlas lists every record newest first. Each row
   shows its date, title, verdict and up to three subjects. The tab carries no
   number, because a record is nothing to act on.
3. When they choose a subject in the **Subject** filter (subjects ordered by how
   many records name them), Atlas keeps only records that name it and writes
   `?subject=`.
4. When they select a record, the inspector shows the title, date and verdict,
   then its numbers exactly as written, the subjects, the sources and the
   file's text in the file preview. A subject that matches the name of an agent
   or skill file in Context is a link that opens Context on that file.
5. When a later record follows up on the selected one, the row reads
   **Followed up** with its date. The inspector opens with which record changed
   it and a link to it. Atlas does not decide which result is true, because the
   records say so themselves.
6. When an agent wrote a record wrongly (no `doc_type`, frontmatter that does
   not parse, a number that is text), Atlas names the file and the reason on the
   not-read line. Every other record still shows.
7. When an agent adds a record while the tab is open, **Read files again**
   reads the folder again and the new record appears at the top.
8. When a read fails after an earlier one succeeded, the earlier list stays,
   with its time and one line saying what failed.

## States

| State | Web | macOS app |
|---|---|---|
| Repository not connected or not read | Out of scope: the website reads no repository, and Harness there shows the sample stage (`docs/features/harness.md:37-41`) | Today's unread stage; no Experiments tab |
| Reading | Out of scope (as above) | List area shows `harnessExperiments.reading`; with over 200 files, `harnessExperiments.progress` (300 of 1,200). Other tabs stay usable |
| No records (`?view=experiments` named) | Out of scope (as above) | `harnessExperiments.empty.title` and `.body`; Copy path for `docs/experiments`; the other tabs stay |
| One record | Out of scope (as above) | `harnessExperiments.title` (1 experiment), one row, selected |
| Many records (1,000-file fixture) | Out of scope (as above) | List newest first; Subject filter; selecting one loads its text |
| Some files not read | Out of scope (as above) | `harness.skipped.count` line with `harnessExperiments.reason.*` per file; records still listed |
| Record followed up by a later one | Out of scope (as above) | Row `harnessExperiments.followedUp.row`; inspector `harnessExperiments.followedUp.detail` with `harnessExperiments.followedUp.open`; the newer record shows `harnessExperiments.updates` |
| Subject filter matches nothing (stale `?subject=`) | Out of scope (as above) | `harnessExperiments.filter.none`, with `harnessExperiments.filter.all` to clear |
| Read failed, earlier list held | Out of scope (as above) | `harnessExperiments.error.kept` above the earlier list; `harness.retry` |
| Read failed, nothing earlier | Out of scope (as above) | `harnessExperiments.error.none`; `harness.retry` |
| Windows | Out of scope (as above) | Today's Harness binding failure line; no tab (`docs/features/harness.md:307`) |

## Copy

New keys go in a new `harnessExperiments` namespace, and the tab label in
`harness.views.experiments`. The builder adds both catalogues in the same
commit as the code that reads them, because the contract tests
`every-namespace-loaded` and `unread-message-keys` refuse a key no code reads.
The planner handed the en and ko drafts to the lead with this spec. Ask for a
content-designer pass before the build; these are the planner's words.

| Key | Where it appears | English |
|---|---|---|
| `harness.views.experiments` | Tab | Experiments |
| `harnessExperiments.title` | Page heading | {count, plural, one {# experiment} other {# experiments}} |
| `harnessExperiments.lead` | Under heading | What was tested on this repository's agents and checks, and what each test measured. Newest first. |
| `harnessExperiments.about` | (i) on heading | Atlas reads the Markdown files in docs/experiments and changes none of them. Each number is shown as its file states it; Atlas does not add numbers up across experiments. |
| `harnessExperiments.reading` | Reading | Reading experiments |
| `harnessExperiments.progress` | Reading, over 200 files | Read {done} of {total} files |
| `harnessExperiments.filter.label` | Toolbar | Subject |
| `harnessExperiments.filter.all` | Filter option | All subjects |
| `harnessExperiments.filter.option` | Filter option | {subject} ({count}) |
| `harnessExperiments.filter.none` | Empty filter | No experiment names {subject}. |
| `harnessExperiments.verdict.*` | Row, inspector | Adopted / Rejected / Inconclusive / Fixed / No verdict |
| `harnessExperiments.row.more` | Row subjects | +{count} more |
| `harnessExperiments.followedUp.row` | Row | Followed up {date} |
| `harnessExperiments.followedUp.detail` | Inspector head | A later experiment changed what this one found: {title}. |
| `harnessExperiments.followedUp.open` | Inspector head | Open the later experiment |
| `harnessExperiments.updates` | Newer record's inspector | This experiment updates {title}. |
| `harnessExperiments.detail.metrics` | Inspector | Measured |
| `harnessExperiments.detail.metricsNone` | Inspector | This experiment records no numbers. |
| `harnessExperiments.detail.subjects` | Inspector | Tested |
| `harnessExperiments.detail.subjectOpen` | Subject link | Open {file} in Context |
| `harnessExperiments.detail.sources` | Inspector | Sources |
| `harnessExperiments.empty.title` | No records | No experiments recorded in this repository |
| `harnessExperiments.empty.body` | No records | A test shows here once its Markdown file, with doc_type: experiment at the top, is saved in docs/experiments. Your agent writes the file; Atlas only reads it. |
| `harnessExperiments.reason.noFrontmatter` | Not-read line | no section between --- lines at the top |
| `harnessExperiments.reason.unparsed` | Not-read line | the section between --- lines at the top could not be read |
| `harnessExperiments.reason.noDate` | Not-read line | no date, in the file or its name |
| `harnessExperiments.reason.metricNotNumber` | Not-read line | {name} is not a number |
| `harnessExperiments.error.kept` | Read failed | docs/experiments could not be read this time ({reason}). The list below is from {time}. |
| `harnessExperiments.error.none` | Read failed | docs/experiments could not be read ({reason}). Read it again, or check that the folder still exists. |

## Edge cases

- **Zero:** no folder, or only `README.md` and files of another `doc_type`: no
  tab. `?view=experiments` shows the empty state.
- **One:** one row, selected on arrival.
- **Largest:** 9 measured. A 1,000-file fixture (about 8 months at 4 a day)
  stands in for the largest.
- **First run:** the tab appears with the first reading; nothing is stored, so
  there is no first-run notice.
- **Hangul:** Hangul titles, subjects and metric names show as written. Subjects
  are ordered by count, then by locale collation.
- **Moved, renamed or unreadable folder:** a vanished folder removes the tab on
  the next reading. An open `?view=experiments` shows the empty state. An
  unreadable folder follows the read-failed rows.
- **Two edits at once:** a file that changes while it is read is named with
  `harness.skipped.reason.changed`. Read files again picks it up.
- **Duplicate dates and titles:** both are listed, ordered by file name.
- **Circular follow-ups** (A names B and B names A): the older one by date is
  marked, and both link each other.
- **Offline:** nothing leaves the computer. The tab works offline.

## Out of scope

- Writing, appending to or deleting records: see Writes, never.
- Sums, averages or charts across records: names and definitions drift (106
  names, one metric counted two ways). That is Later 2.
- Other folders, subfolders or a configurable path: a fixed folder keeps the
  read allowlist exact. Revisit when someone asks.
- An MCP tool for records: agents in the repository already read the files
  with their own tools.
- Showing whether a record is committed: that needs a Git status read, which
  this slice does not need.
- ja and zh copy: they follow the usual translation pass.

## Acceptance criteria

1. **Owner walk (capture first).** Given this repository open in the installed
   app with at least 9 records, when the owner is asked "what was measured
   about the code-reviewer?", then they answer from the Experiments tab within
   30 seconds, without opening a file. Installed-app walk recording, attached to
   the PR.
2. **Contract read.** Given `tests/fixtures/experiment-records/`, with one record
   per optional key, a Hangul record, a `doc_type: index` file, a file with no
   frontmatter, one with text in `metrics` and one with no date, when Rust
   reads it, then exactly the four valid records return, the `index` file is
   passed over silently, and the other three are named with their reason. Rust
   tests beside `src-tauri/src/harness_source/tests.rs`.
3. **Read scope.** Given a Markdown file in a subfolder of `docs/experiments/`, a link out of the
   repository and a secret-named file in the folder, when Harness reads, then
   none of their text is returned. `the_shared_read_scope_table_holds` over
   `tests/fixtures/harness-read-scope-cases.json`.
4. **Follow-up.** Given A with a Follow-up line naming B, and C named only in
   D's `links`, when the tab lists them, then A and C read "Followed up" and
   their inspectors link B and D. Unit test of the record projection.
5. **Never writes.** Given every state above, when the tab is used, then no
   file in the repository changes, and the reader holds no write call (a test
   in the style of `discovery_never_writes_anything`).
6. **Costs non-users nothing.** Given a connected repository without
   `docs/experiments/`, when Harness opens, then the same five tabs as today
   are drawn, and `?view=experiments` shows the empty state.
   `src/views/architecture/ui/HarnessPage.test.tsx`.
7. **Many.** Given the 1,000-file fixture, when the tab is pressed, then the list
   shows within 1 s and a selected record's text within 200 ms on the owner's
   Mac. Both targets are assumptions to confirm. Installed-app walk with timing.
8. **Recovery.** Given a successful read, then the folder made unreadable, when
   Read files again is pressed, then the earlier list stays under
   `error.kept`. After access returns, Read it again shows a fresh list.
   Installed-app walk plus a component test.

## Risks

1. **Only this repository ever writes records**, so the contract is general on
   paper only. *Action now*: the required core is one key and a date, and the
   contract text is public in the feature doc. *Probe*: in 90 days, any issue,
   discussion or second repository the owner knows of that uses it. If none,
   keep the reader and stop extending the contract.
2. **The tab is opened once and then forgotten**, because posts read better on
   GitHub or a blog. *Action now*: subjects link to the brief in Context, so the
   tab sits on the path of editing an agent. *Probe*: the owner's 7-day
   dogfood: was Experiments opened before at least one brief change?
3. **Numbers are read as comparable when their definitions differ**
   (`lead_relay_messages`: 0 against 167). *Action now*: no sums or charts, each
   number shown inside its own record, and follow-ups marked. *Probe*: whether
   the owner's walk ever cites a number from a record that has been followed up.

## Later

1. Context's inspector for an agent, skill or hook file lists the experiments
   that name it. Next once criterion 1's walk shows records are opened before
   brief edits.
2. Per-subject accuracy across records that share a declared metric pair
   (`*_faults_planted`, `*_faults_caught`), the input for v13's autonomy dial.
   Next when three records share a pair under one written definition (contract
   v2 adds metric definitions).
3. Improve's judged kept changes listed beside records, as Atlas-measured
   experiments. Next when Improve holds five judged changes.
4. An agent skill that writes a record in this format after a test (an agent
   writes it, Atlas still only reads it). Next when a second repository wants
   records.
5. A user-guide chapter on the format, translated. Next with Later 4.

## Owner question

None. Two choices are decided here. The folder is fixed to `docs/experiments/`,
and a declared path can be added later without breaking v1. Publishing
`experiment-record/v1` as a one-way contract follows the owner's stated aim
(2026-12-19) and their universal-pattern lens. The lead brings it to them as
the decision record, together with the read-scope line.

## Revisions

- 2026-12-20: first draft.
- 2026-12-20: catalogue drafts held back until the build, because the
  message contract tests refuse keys no code reads yet.
