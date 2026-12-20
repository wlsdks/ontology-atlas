---
title: "Harness Experiments: what was measured about your agent setup"
doc_type: spec
status: draft
area: harness
date: 2026-12-20
decisions: [e35a25fe-d1ca-45bd-bdfc-bdf0e0092b12, ded93434-bc72-4aa9-8ae6-ee497eb6f140, 5172ef7d-5e02-495b-8b52-ae04cb5d0402, 8e69bcb5-11ed-4900-a021-dbcac436d699, 3a63ada4-031c-41af-8b9d-6d6f7f2a5138, ffd59b03-10b3-498c-90e8-3fb0977e633d, aa764ca0-b7c5-4997-9d6c-ee0377fa4bb6, c00d4cc2-72ed-4d89-a899-c1645531efd9, eea49c8a-cbbe-492e-a417-c85f1a9ba7f8]
---

# Harness Experiments: what was measured about your agent setup

Choice: build the general form. Atlas reads experiment records in one declared
format, `experiment-record/v1`, from `docs/experiments/` in any connected
repository. It lists them in a Harness tab, Experiments, which is drawn only
where at least one record is declared. Atlas never writes a record. The format
becomes a documented Atlas contract, so this is a one-way change. It needs a
decision record (drafted below) and a line in the second exception of
`.claude/rules/surface-exceptions.md` before the build.

## Prior

- **Extends `e35a25fe`** (Harness reads only the connected repository's
  harness files), the way `3a148e80` extended it. That record's premise was
  "harness files only", and its dissent warned that reading all Markdown would
  read undesignated documents. This read does neither. The path is one fixed
  folder, and only a file that declares `doc_type: experiment` in its info
  block sends anything to the page. Every other file there sends nothing, not
  even its name.
- **Overturns** `ded93434`'s five tabs and its "Conflicts is the last tab".
  Experiments comes after Conflicts.
- **Keeps** `5172ef7d` (one page, the arrival is Improve) and `8e69bcb5` (no
  tabs before a reading). It also keeps `3a63ada4` (Harness says only what
  files prove), `ffd59b03` (write tools never author agent-loaded files) and
  `aa764ca0` (Harness writes one line, only on Keep).
- **Acts on `c00d4cc2`'s falsifier**: "no Harness view … has read a post"
  within 60 days.
- **Under `eea49c8a`**: a record moves no permission, no autonomy setting and
  no Keep. Using records to move the autonomy dial (Later 2) needs its own
  record.

## Person and moment

**Who.** The person who tunes the agents that work on a repository: their
briefs, gates and team formations. The only one observed is the owner. They
had every experiment kept as a permanent post "so agents and the Harness tab
can improve from accumulated data" (`c00d4cc2`, Why). Nobody outside this
repository has been observed writing such records. That is unknown, and
criterion 1 captures the owner's use first.

**Moment.** The owner, or the lead acting for them, is about to change an agent
brief or a formation, for example the `code-reviewer`. They want to know what
was already measured about it, what was adopted or rejected, and what a later
post added. Today that means asking an agent to run `pnpm experiments:list` or
opening nine files.

**What Atlas is remembered for here.** Atlas shows what your agent setup was
measured to do, next to the files that set it up.

**Fit with the core person** (decision 1c8b10e1: a developer who hands changes
to Claude Code or Codex). They see nothing new. Without a declared record the
tab is not drawn, so the cost to them is zero. This slice is for the daily user,
not first contact.

## Today

- Posts are permanent. They are "never deleted, renamed or rewritten", and the
  only edit allowed is an appended `Follow-up` line
  (`docs/experiments/README.md:22-27`). Their frontmatter is "the data source a
  Harness view reads" (`docs/experiments/README.md:60-62`).
- `pnpm experiments:list` prints them (`package.json:131`). On 2026-12-20 it
  held 9 posts, 7 of them dated 2026-12-19. They name 21 subjects; 7 subjects
  appear in two or more posts, and `implementer` and `code-reviewer` in 6 each.
  The posts use 106 metric names, and only 34 of those appear in two or more
  posts.
- 3 posts carry a Follow-up line. Two of those say the same metric,
  `lead_relay_messages`, was counted two ways (0 against 167). Other posts cite
  older ones without overturning them: membership-bars-rerun cites round 1
  approvingly.
- Harness has five views (`src/shared/lib/navigation/screen-searches.ts:100`).
  Conflicts is drawn only once a reading gives it a reason
  (`docs/features/harness.md:379`).
- Harness reads repository files only through Rust, from a fixed allowlist
  (`src-tauri/crates/agent-file-scan/src/read_scope.rs:139-173`). Rust resolves
  each path inside the root (`src-tauri/src/harness_source/mod.rs:119-142`) and
  reads it without following a link, refusing anything over 4 MiB
  (`src-tauri/src/harness_source/read.rs:5`, `:46-72`). A new path needs a
  record (`.claude/rules/surface-exceptions.md:42-58`). `docs/` is not on the
  list, and the vault root is `docs/ontology`, so nothing in Atlas reads the
  posts today.
- In a browser, a Harness address is the app-only page and sends no command
  (`tests/e2e/gateway/app-address-in-a-browser.spec.ts:92-100`).

## Patterns that already worked

1. **Architecture Decision Records** (Nygard, "Documenting Architecture
   Decisions", 2011, cognitect.com/blog/2011/11/15/documenting-architecture-decisions;
   log4brains, github.com/thomvaill/log4brains). *Mechanism*: one Markdown file
   per decision in a conventional folder, never edited. A later record
   supersedes an earlier one, and the supersession is declared in a file, not
   inferred. Tools only read. *Fails* when a tool asks for more than people
   write. *Borrow*: a tiny required core and a declared supersession.
2. **Experiment tracking runs** (MLflow Tracking, mlflow.org/docs/latest/tracking.html).
   *Mechanism*: runs log metrics under names and are compared side by side.
   *Fails* when names drift, as this repository's 106 names with 34 shared
   already do. *Borrow*: the numbers each record states. Cross-record
   comparison waits (Later 2).
3. **Blameless postmortem archives** (Google SRE book, ch. 15,
   sre.google/sre-book/postmortem-culture/). *Mechanism*: write-ups are kept and
   never deleted, with follow-ups linked. *Fails* as an archive nobody re-reads.
   *Borrow*: a listing that answers "what do we know about X".
4. **Atlas's Conflicts tab** (`ded93434`): drawn only when there is something to
   show. *Borrow*: the conditional tab.

I cite the three outside sources from memory. I did not re-read them for this
spec.

## Problem and alternatives

**Problem.** The measurements that should steer agent changes sit in files no
screen reads. They are cut off from the briefs they measured, so before
changing a brief nobody sees what was already learned about it, or which
record its own author later followed up.

| Option | Value | Cost / why it lost |
|---|---|---|
| Status quo: `pnpm experiments:list` plus an editor | Works today | Only here, and only through an agent. Nothing links a record to its brief. Leaves `c00d4cc2`'s falsifier standing |
| A view of this repository's schema | Fast | Fails the universal-pattern test. It freezes this repository's `area`/`method` lists into the app |
| Records as vault nodes | On the map | They are not code meaning. Moving the posts breaks their permanence |
| Rows inside Improve | No new tab | Mixes Atlas's own measurements with what someone wrote |
| **Chosen: `experiment-record/v1` in a conditional Harness tab** | Any repository can use it, costs non-users nothing, links each record to its brief | One-way: a public format, a decision record and a read-scope line |

**The contract.** The canonical text goes in a new contract page,
`experiment-records.md` in `docs/contracts/`, created with the decision. It
follows `docs/contracts/repeated-fixes.md`, carries `contract_version: 1`, and
is narrowed by this repository's `docs/experiments/README.md`.

- **Candidate.** A `*.md` file directly in `docs/experiments/` at the connected
  repository's root. Subfolders and `README.md` are never read as records,
  whatever they declare.
- **Declared.** The block between the top `---` lines (the info block) holds a
  line `doc_type: experiment`, even if the rest of the block does not parse.
  Every other file is passed over silently.
- **Version.** No `experiment_schema` key means v1. `experiment_schema: 1` is v1
  too. Any other value is not read and is named "written in a newer format".
- **Required.** A date: `date: YYYY-MM-DD`, or else the file name's
  `YYYY-MM-DD-` prefix.
- **Title.** `title`, or else the first `# ` heading, or else the file name.
- **Optional.**
  - `subjects`: a list of text.
  - `metrics`: names mapped to numbers. A value that is not a number (text, a
    list or a map) keeps its record and is marked "not a number" on its own
    row.
  - `verdict`: `adopted`, `rejected`, `inconclusive` or `fixed`. Any other value
    shows "No verdict" together with the value as written.
  - `links`: a list of text. An `http(s)` entry opens through the app's
    existing external opener. Every other scheme stays text.
- **Ignored.** Any other key, including this repository's `area` and `method`.
- **Follow-up.** A record's own line
  `Follow-up (YYYY-MM-DD): <text> [<label>](<record file name>)` marks that
  record "Followed up". The screen quotes the line as written. Which record is
  marked comes from which file holds the line; dates are never compared.
- **Cites.** A record whose `links` or body names another record's file name
  "Cites" it, and that record shows "Cited by". This claims no change of result.
- **Text is evidence.** Record text is shown as text and never acted on as an
  instruction. The inspector offers no Ask an agent.

**Bounds.** Rust reuses `resolve_inside` and `read_bounded_text`, so a link out
of the root, a secret-named path or a non-text file is refused as today. A
record over 256 KiB is not read and is named "too large". The longest post
today is under 900 words, about 6 KiB. The shared listing fails the whole
reading past 20,000 entries (`src-tauri/src/harness_source/mod.rs:157-159`,
propagated at `src-tauri/crates/agent-file-scan/src/scan.rs:211`), so
Experiments lists `docs/experiments` in its own pass. That pass counts every
name and keeps the 2,000 greatest `*.md` names in a bounded heap. Those are the
newest, because names start with the date. Past them, the line says "N more
not read". This pass never fails the rest of the scan: its failure is
Experiments' read-failed state alone. The list
answer carries each record's fields only. A record's text is sent only when it
is selected.

**Writes: never.** Harness never creates, edits, appends to, renames or deletes
a record, and no button does. A post is permanent by its repository's own rule,
so a mistaken write could not be undone. That would break v13's "visible,
recorded and reversible". Agents write records with their own tools.

## Flow

1. When the person opens Harness on a connected repository, Rust reads
   `docs/experiments/` along with the other harness files. With at least one
   declared record, readable or not, it draws **Experiments** after Conflicts.
   Otherwise the tabs stay as today.
2. When they press the tab, Atlas lists the records newest first: date, title,
   verdict and up to three tested names. The tab carries no number.
3. When they choose a name in the **Tested** filter (names ordered by how many
   records use them), Atlas keeps the records that name it and writes
   `?subject=`.
4. When they select a record, the inspector shows:
   - its title, date and verdict;
   - its numbers as written, with any that are not a number marked;
   - what it tested, its links, Follow-up, Cites and Cited by;
   - its text in the file preview.

   A tested name that exactly matches a file Context already lists (after NFC
   normalisation) gets one labelled link per matching file, for Claude Code's
   and Codex's agents alike. The note beside it says the numbers describe that
   file as it was on the record's date.
5. When the selected record holds a Follow-up line, the inspector quotes it
   under **Follow-up** and opens the named record. A target that is not among
   the records read stays as text, with a note saying so. Atlas judges no
   result.
6. When an agent wrote a record wrongly, a declared record that cannot be read
   is named with its reason on the not-read line. The reasons are: an info
   block that does not parse, no date, a newer format, or too large. Every other
   record still shows.
7. When an agent adds a record while the tab is open, **Read files again**
   picks it up.
8. When a read fails after an earlier one succeeded, the earlier list stays,
   with its time and one line saying what failed.

## States

| State | Web | macOS app |
|---|---|---|
| Not connected or not read | App-only page; `?view=experiments` sends no command (`app-address-in-a-browser.spec.ts:92-100`) | Today's unread stage; no Experiments tab |
| Reading | App-only page (as above) | `harnessExperiments.reading` in the list; other tabs usable |
| No declared record (`?view=experiments`) | App-only page (as above) | `harnessExperiments.empty.title` / `.body`; other tabs stay |
| One record | App-only page (as above) | `title` (1), one row, selected |
| Many (2,000 read, more present) | App-only page (as above) | List newest first; Tested filter; not-read line `harnessExperiments.capped` |
| Declared but not read | App-only page (as above) | `harness.skipped.count` with `harnessExperiments.reason.*`; the rest listed |
| A metric that is not a number | App-only page (as above) | The record shows; that row reads `detail.metricNotNumber` |
| Record with a Follow-up line | App-only page (as above) | Row `followUp.row`; inspector `followUp.heading`, the quoted line, `followUp.open` or `followUp.missing` |
| Record cites or is cited | App-only page (as above) | Inspector `cites` / `citedBy` with record links |
| Filter matches nothing | App-only page (as above) | `filter.none`, with `filter.all` to clear |
| Read failed, earlier list held | App-only page (as above) | `error.kept` above the list; `harness.retry` |
| Read failed, nothing earlier | App-only page (as above) | `error.none`; `harness.retry` |
| Windows | App-only page (as above) | Today's binding failure line; no tab (`docs/features/harness.md:307`) |

## Copy

These are the content-designer's brief folded in. The tab label passed two
single-run five-second tests in Korean as "experiment records" and in English as "Experiments" with its
lead. The one-word Korean "experiments" was misread as beta features. That is weak evidence. Keys go in a new
`harnessExperiments` namespace, and the label in `harness.views.experiments`.
The builder adds both in the commit whose code reads them, because
`every-namespace-loaded` and `unread-message-keys` refuse unread keys. The en
and ko drafts are with the lead.

| Key | Where | English |
|---|---|---|
| `harness.views.experiments` | Tab | Experiments |
| `title` | Heading | {count, plural, one {# experiment} other {# experiments}} |
| `lead` | Under heading | What earlier tests found about this repository's agents and checks, as each record in docs/experiments states it. Read one before you change what it tested. |
| `about` | (i) | Atlas reads the Markdown files in docs/experiments and changes none of them. Numbers and verdicts are shown as each file states them; Atlas does not judge them or add them up. |
| `reading` | Reading | Reading experiments |
| `filter.label` | Toolbar | Tested |
| `filter.all` | Filter | All |
| `filter.option` | Filter | {subject} ({count}) |
| `filter.none` | Empty filter | No experiment tested {subject}. |
| `verdict.*` | Row, inspector | Adopted / Rejected / Inconclusive / Fixed / No verdict |
| `verdict.unknown` | Row, inspector | No verdict ({value} in the file) |
| `row.more` | Row | +{count} more |
| `followUp.row` | Row | Followed up {date} |
| `followUp.heading` | Inspector | Follow-up |
| `followUp.open` | Inspector | Open {file} |
| `followUp.missing` | Inspector | {file} is not among the records read. |
| `cites` / `citedBy` | Inspector | Cites / Cited by |
| `detail.metrics` | Inspector | Numbers as written |
| `detail.metricNotNumber` | Metric row | not a number |
| `detail.metricsNone` | Inspector | This record lists no numbers. |
| `detail.subjects` | Inspector | Tested |
| `detail.subjectOpen` | Tested link | Open {file} in Context |
| `detail.subjectNote` | Beside it | These numbers describe this file as it was on {date}. It may have changed since. |
| `detail.links` | Inspector | Links |
| `empty.title` | No record | No experiments recorded in this repository |
| `empty.body` | No record | A test shows here once its Markdown file, with doc_type: experiment in its info block (frontmatter), is saved in docs/experiments. Your agent writes the file; Atlas only reads it. |
| `reason.unparsed` | Not-read line | The info block (frontmatter) at the top could not be read. |
| `reason.noDate` | Not-read line | There is no date in the info block (frontmatter) or the file name. |
| `reason.newerFormat` | Not-read line | It is written in a newer format (experiment_schema: {value}). Update Atlas to read it. |
| `reason.tooLarge` | Not-read line | It is larger than 256 KB. |
| `capped` | Not-read line | {count, plural, one {# more file not read} other {# more files not read}}; Atlas reads the newest 2,000. |
| `error.kept` | Read failed | docs/experiments could not be read this time ({reason}). The list below is from {time}. |
| `error.none` | Read failed | docs/experiments could not be read ({reason}). Read it again, or check that the folder still exists. |

## Edge cases

- **Zero:** no folder, or no declared file: no tab; `?view=experiments` shows
  the empty state.
- **One:** one row, selected on arrival.
- **Largest:** 9 measured; fixtures of 1,000 and 25,000 files stand in.
- **Same date:** 7 of 9 posts share 2026-12-19, so order is date, then file
  name, descending. No relation is inferred from order.
- **Hangul:** names show as written. Matching uses NFC on both sides, so a
  decomposed name still finds its file.
- **Folder moved or unreadable:** the tab leaves on the next reading, or the
  read-failed rows apply.
- **Changed while read:** read once more; changed again, it is left out
  unnamed, because without its text nothing says it is a record.
- **Mutual follow-ups** (A's line names B and B's names A): each is marked by
  its own line. Nothing is ordered by date.
- **Offline:** nothing leaves the computer.

## Out of scope

- Writing, appending or deleting records: see Writes, never.
- Sums, charts or accuracy across records: names and definitions drift. That is
  Later 2, under its own record.
- Other folders, subfolders or a chosen path: a fixed folder keeps the
  allowlist exact.
- An MCP tool: agents in the repository read the files themselves.
- ja and zh copy: these follow the usual translation pass.

## Acceptance criteria

1. **Owner walk (capture first).** In the installed app on this repository, the
   owner is asked "what was measured about the code-reviewer?". They answer from
   the tab within 30 seconds without opening a file. They should name its 6
   experiments and say it caught 6 of 6 planted faults with 0 false alarms in
   both membership bars, round 1 and the adopted 2026-12-20 rerun. They should
   also say team-vs-single was rejected twice, and that round 1 carries a
   Follow-up to round 2. Recording attached to the PR.
2. **Contract read.** Given a fixture folder `experiment-records` under
   `tests/fixtures/` holding:
   - 4 valid records: one holding every optional key, one Hangul, one with an unknown key,
     one with `experiment_schema: 1`;
   - 2 records that still show: an unknown verdict, and a non-scalar metric;
   - 4 passed over silently: `doc_type: index`, no info block, a `README.md`
     declaring `doc_type: experiment`, and a plain note;
   - 3 declared but not read: an info block that does not parse, no date,
     `experiment_schema: 2`.

   Then Rust returns 6 records, the 4 are absent from the answer, and the 3 are
   named with their reasons. The unknown verdict comes with its value, and only
   the non-scalar metric is marked. Rust tests beside
   `src-tauri/src/harness_source/tests.rs`.
3. **Bounds.** A `harness_source` filesystem test plants:
   - `x.md -> ../../.env.local`;
   - `docs/experiments` as a link to a folder under home;
   - `docs` as a link to another temporary folder;
   - a link to a non-allowlisted file;
   - a subfolder record;
   - a 50 MiB file;
   - 25,000 files.

   No planted text is returned, and the 50 MiB file is named too large. With
   25,000 files the answer reads "23,000 more files not read" and lists the
   2,000 greatest names, and Context, Guardrails and Checks still read. The cases join
   `tests/fixtures/harness-read-scope-cases.json`.
4. **Follow-up is one-way.** Given A holding a Follow-up line to B, C named in
   D's `links`, and E's Follow-up naming a missing file, only A and E read
   "Followed up". A's inspector quotes the line, and E's shows `followUp.missing`.
   C shows "Cited by D", D "Cites C", and B shows nothing new. Rust test of the
   projection.
5. **This repository.** A Rust test reads this repository's `docs/experiments`.
   Every post `pnpm experiments:list` prints is a record (9 on 2026-12-20), and
   0 are not read. The posts marked are exactly those holding a `Follow-up (`
   line (3 today). The expected sets come from the files, so a new post does
   not break the test. A floor of at least 9 records and 3 marked stops an
   empty or wrong folder from passing as empty equals empty.
6. **Costs non-users nothing.** A connected repository without
   `docs/experiments`, or one holding only plain notes, draws today's five
   tabs, and `?view=experiments` shows the empty state (`HarnessPage.test.tsx`).
   In a browser, `?view=experiments` is the app-only page and sends no command
   (`app-address-in-a-browser.spec.ts`).
7. **List carries no body.** Given 1,000 records, the list answer holds no
   record text: the size of the serialised answer is independent of body
   length (Rust test). It also holds no write call (in the style of
   `discovery_never_writes_anything`).
8. **Recovery.** After a successful read, the folder is made unreadable and Read
   files again is pressed. The earlier list stays under `error.kept`. Once
   access returns, Read it again shows a fresh list. Installed-app walk plus a
   component test.

## Risks

1. **Only this repository ever writes records**, so the contract is general on
   paper only. *Now*: the required core is one declaration and a date, and the
   contract page is public. *Probe*: in 90 days, any second repository or issue
   using it. If none, stop extending the contract.
2. **The tab is opened once and forgotten.** *Now*: tested names link to their
   file in Context, so the tab sits on the path of editing a brief. *Probe*: in
   the owner's 7-day dogfood, was Experiments opened before a brief change?
3. **Numbers read as comparable when definitions differ**
   (`lead_relay_messages`: 0 against 167). *Now*: no sums, numbers shown only
   inside their record, follow-ups quoted. *Probe*: the walk never cites a
   number that a Follow-up line corrected.

## Later

1. **Built** (see Revisions). Context's inspector links to the experiments
   that tested a file. Next once criterion 1 shows records are read before
   brief edits.
2. Per-name accuracy across records sharing a declared metric pair, as the
   input for v13's autonomy dial. Next with three records under one written
   definition (contract v2), and its own decision record.
3. Improve's judged kept changes beside records. Next with five judged changes.
4. An agent skill that writes records in this format. Next when a second
   repository wants them.
5. A translated user-guide chapter. Next with Later 4.
6. Cites matched under NFC, as tested names are: a decomposed file name in a
   body does not cite its record today. Next when a Hangul-named record is
   cited.
7. The site-data stand-in reads a too-large file's head by characters, not
   the app's 64 KiB of bytes. Next if a browser spec checks a record near the
   cap.
8. The heading counts what the filter shows: arriving from Context's link at
   "2 experiments", the heading still counts every record. Next when the
   owner's 7-day use of that link reads it as a mismatch.

## Draft for the decision record

- **Decision:** Harness reads `experiment-record/v1` files from
  `docs/experiments/` in the connected repository and shows them in an
  Experiments tab, drawn after Conflicts only when one is declared.
- **Format:** the contract page, `contract_version: 1`. A declared file is one
  whose info block says `doc_type: experiment`. An absent `experiment_schema`
  means 1, and any other value is named, not read.
- **Follow-up meaning:** only a record's own Follow-up line marks it, quoted as
  written. Naming another record is Cites / Cited by and claims no change.
- **Bounds:** `resolve_inside` and `read_bounded_text`, 256 KiB a record, its
  own listing pass keeping the 2,000 greatest names and never failing the rest
  of the scan, fields in the list and text on selection only.
- **Never:** a write, rename or delete of a record; an undeclared file's text or
  name reaching the page; a link scheme other than `http(s)` opened; record
  text acted on as instruction; a record moving a permission, autonomy setting
  or Keep.
- **Prior:** as in Prior above.
- **Gate:** criteria 2 to 7; the contract page's `enforced_by` names the Rust
  tests of criteria 2 to 5 in `src-tauri/src/harness_source/tests.rs`; and the
  second exception's row in `.claude/rules/surface-exceptions.md`.
- **Dissent:** a public format with one known writer. A same-date order may
  still read as a sequence.
- **Falsifier:** an undeclared file's text reaches the page; a record is marked
  without its own Follow-up line; or 90 days on, the owner has not opened the
  tab before a brief change.

## Owner question

None. The folder is fixed to `docs/experiments/`; a chosen path can come later
without breaking v1. Publishing the contract follows `c00d4cc2` and the
universal-pattern lens, and the lead brings it to the owner as the decision
record above.

## Revisions

- 2026-12-20: first draft.
- 2026-12-20: catalogue drafts held back until the build, because the
  message contract tests refuse keys no code reads yet.
- 2026-12-20: code-reviewer round. Follow-up is one-way and quoted, and
  naming another record is Cites. The contract moves to a versioned page with
  `experiment_schema` reserved. Only declared files count. Bounds and fixtures
  are named. Priors and a draft record are added, criteria fixed, the progress
  counter cut, and the content-designer's copy folded in.
- 2026-12-20: re-review. Experiments lists its folder in its own bounded pass,
  because the shared listing fails the whole reading past 20,000 entries.
  `cappedOver` is cut, the Gate names `enforced_by`, and criteria 2 and 5 are
  tightened.
- 2026-12-20: build. Following the code: the folder tests sit in
  `src-tauri/src/harness_source/tests/experiments.rs` and the crowded-folder
  test in `src-tauri/src/agent_files/tests.rs`, next to the reads they test.
  The link-escape fixture points at the fixture's own outside folder, not
  at home, so the test never reads a real home file. Each Follow-up line
  comes with the selected record's text, not in the list, so the list stays
  free of record text. ja and zh copy ships with the tab, because the
  message check refuses a namespace one locale lacks. A failed text read
  leaves out the preview; there is no Ask-an-agent line.
- 2026-12-20: review round. A record's lists dedupe with a set, so a
  record with tens of thousands of links reads in linear time. The reading
  parses each file as it reads it, holding one text at a time. The general
  harness read refuses `docs/experiments` files, so only the declared-record
  read sends their text. A file that changes under the read is retried once,
  then left out unnamed. That removes the `changed` reason. A failed text read says so
  on one quiet line in the skipped line's words. Product review: Follow-up
  comes first in the inspector, the numbers show 8 rows with Show all, the
  filtered subject leads each row, the empty state's body keeps the prose
  measure, and Open in Context scrolls the file into view. The panes stay
  side by side under 1040px, as every Harness tab does today:
  `HarnessPanes` has no breakpoint.
- 2026-12-20: Later 1 built ahead of its gate, by the product-planner's call.
  The gate is circular: only this link puts records in front of a brief edit,
  so records cannot be shown read before brief edits without it. A file in
  Context whose name a record's subjects name exactly (`contextFilesNamed`'s
  names, NFC) gets one Experiments row: "2 experiments tested code-reviewer",
  opening Experiments filtered to that subject through `?subject=`. It counts
  records naming the subject and nothing else: no verdict, no sum. No match
  draws no row. The join runs in TypeScript beside `contextFilesNamed` over
  the records the page already read, so no second read. Falsifier: in 7 days
  of use the owner never presses it before a brief change; then it goes.
