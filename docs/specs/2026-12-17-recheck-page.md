---
title: Recheck, the page that was Changes
doc_type: spec
status: historical
area: git
date: 2026-12-17
decisions: [11505f44-d4b1-4ec4-9c19-c22cd1567629, 9a543b1b-a4d2-460d-b1f6-f7839d5480cd, b105d2c9-76ca-49d7-8986-0a1b899a6d7c]
---

# Recheck, the page that was Changes

**In one minute.** The rail item Changes becomes **Recheck**. It opens on the parts of the map
whose code changed after their documents, split into **Look at these first** and **Tidy-ups**,
grouped by the change that moved their code, each row one plain line. **Still true** settles a row
where it is read, and **All N still true** settles a whole tidy-up group, each with an inline Undo.
Merged becomes the page's second tab. The route stays `/changes`. The owner reviewed three mockups
on 2026-12-17 and chose direction A (triage with a side pane).

## Person and moment

- **The developer who just had an agent change code.** The agent says "done", or it is the morning
  after a night of agent sessions. They want to hand over the next change knowing the map still
  tells the truth, and will spend about a minute here. This week's TypeScript-to-Rust move left
  57 concepts flagged at once.
- **The non-developer reading a customer's folder.** Before presenting from a map an agent built,
  they want to know which areas to trust and how much is in doubt, without reading a diff or a
  commit title such as `refactor(rust): write nested conditions as let chains`.

## Problem

The page told the person how many map parts may be out of date, but not which change caused them,
which ones matter, or how to settle them here, so a big refactor turned it into an unfinishable list.

| # | Question | Before | Why |
|---|---|---|---|
| 1 | What changed? | Partly | Each row showed a file path, never the change; Merged sat under every row. |
| 2 | Does it matter? | Fails | A formatter run and a behaviour change looked identical. Measured on this repository's vault: 38 of 58 stale rows came from `refactor` or `style` commits, one formatting commit alone flagged 11. |
| 3 | What should I do? | Fails | Open document and Show on map only navigated away; nothing settled a row. |
| 4 | When am I done? | Fails | Only a total; no progress, no end state besides "Nothing to recheck". |

One criterion: within 10 seconds of opening it after a big refactor, the person can say which group
to deal with first and settle a whole tidy-up group in two presses, with Undo.

## Name

Recheck names the job; Changes named the cause and three names shared one place (Changes, To
recheck, Merged). Review collides with `/topology`'s review, `review_state` and the retired
`/review/*`. The route stays `/changes`; reversing the name restores two `navRail` strings.

## Content model

- **Tabs.** `Parts to check · N` and `Merged`, one at a time.
- **Tiers, per row by its strongest reason.** Look at these first: a decision waiting
  (`review_state: human_decides`), a change after a person's review, a file that could not be read,
  a cited file that is gone, or a code change whose commit type is not a tidy-up. Tidy-ups: the
  change that last moved the cited code is a `style`, `refactor`, `test`, `docs`, `chore`, `build`
  or `ci` commit. A commit with no readable type, or a cause Git could not name, goes to the first
  tier.
- **Groups.** Inside a tier, by the change that last moved the concept's cited files
  (`EvidenceChange.lastCommit`, its subject from `git_recheck_causes`). One concept, one row, under
  its strongest reason. A person's reasons (Needs a decision, Changed after review) and the other
  reasons are their own groups at the top of the first tier. Groups are ordered by row count, then
  newest; a tier names at most seven groups and the rest join Other changes.
- **Group header.** The change's title without its type and label, its kind of work, its date and
  the count.
- **Row.** The concept's name and one plain line, `{area} · {when} changed · {file}`, by file name
  only. Selecting a row opens a side pane with the full path, the change, Open document, Show on map
  and the primary Still true.
- **Settling.** Still true writes `evidence_checked: <HEAD>` into that one document through the
  scheduled recheck's writer and commits it (decision b105d2c9); the row leaves; Undo commits the
  bytes back. All N still true does the same for a tidy-up group with one Undo. A document with an
  uncommitted edit is left listed with a note. The first tier has no bulk press.
- **Progress.** `N of M settled` while working; when every row is settled, a done state that does
  not claim the map is right, with See what was merged.

## Copy

English below; Korean, Japanese and Chinese live in `messages/<locale>/changeBriefing.json` and
`navRail.json` under the same keys.

| Key | en |
|---|---|
| `navRail.changes` | Recheck |
| `navRail.hints.changes` | Parts of the map whose code changed, to confirm or update |
| `changeBriefing.title` | Recheck |
| `tabs.recheck` | Parts to check · {count} |
| `tabs.merged` | Merged |
| `recheck.lede` | {count} parts of the map may be out of date |
| `recheck.ledeWhy` | Their code changed after their documents were written. |
| `recheck.progress` | {done} of {total} settled |
| `recheck.firstHeader` | Look at these first · {count} |
| `recheck.firstNote` | Behaviour changed, a file is gone, or a decision is waiting. |
| `recheck.tidyHeader` | Tidy-ups · {count} |
| `recheck.tidyNote` | These changes say they only tidied code, such as formatting. The documents usually still hold. |
| `recheck.causeMeta` | {kind} · {date} |
| `recheck.otherChanges` | Other changes · {count} |
| `recheck.rowLine` | {area} · changed {when} · {file} (every locale ends on the file name) |
| `recheck.stillTrue` | Still true |
| `recheck.allStillTrue` | All {count} still true |
| `recheck.settled` | Marked # as still true. |
| `recheck.undo` | Undo |
| `recheck.skippedEdited` | This document changed after the list was read, so it was left as it is. Open it to check. |
| `recheck.allSettled` | All settled. No document is older than the code it cites. |
| `recheck.seeMerged` | See what was merged |
| `recheck.changedCode` | Changed code |
| `recheck.documentSays` | What the document says |
| `recheck.stillTrueNote` | Adds one line naming the commit you checked to the document, and commits it. If the code changes again, it comes back. |
| `recheck.pickRow` | Select a part to see what changed and settle it. |
| `recheck.heldBranch` | Not marked: {branch} is the remote's default branch, and Atlas commits a mark only on a working branch. … |

`heldGit`, `headMoved`, `refused`, `undoRefused`, `causeUnknown`, `rowLinePlain` and
`stillTrueLabel` name the remaining states and accessible labels; their text is in the message
files.

The designer's corrections: no toast (the inline Undo is enough); the row line puts the file name
last so no particle follows it; the plain-line column is capped near 40 characters and the side
pane holds the primary press.

## Acceptance criteria

1. *Capture first.* `pnpm ui:look -- --route=/ko/changes/ --vault=docs/ontology` at 1440×900 in
   en and ko, before and after; the after shot shows the headline, progress, the first tier's
   heading and its first group above the fold, and no row's first line is a path.
2. *Tiers and groups add up.* Tidy-ups hold exactly the rows whose cause is a tidy-up type; at most
   seven named groups plus Other per tier; no concept twice; the tab count equals the sum; an
   untyped commit lands in the first tier. `model/recheck-triage.test.ts`.
3. *Still true, one row.* The document gains exactly one `evidence_checked` line naming HEAD and no
   other byte changes, the row leaves, progress reads `1 of N settled`, and Undo restores the file
   byte for byte. `recheck-settle.test.ts`, the Rust recheck tests,
   `tests/e2e/recheck-still-true.spec.ts`.
4. *Group settle with an edit at once.* An edited document in a tidy-up group stays listed with
   `recheck.skippedEdited`, the others are marked, and one Undo restores them all; first-tier groups
   show no All still true. `recheck-settle.test.ts`, `RecheckSection.test.tsx`.
5. *It comes back.* A marked concept whose cited file changes again is listed again under that
   change. `use-rechecked-concepts.test.ts`.
6. *One name.* Rail, page title and hint read Recheck; Merged is a tab and shows nothing of the
   recheck list; group titles show no `refactor(…)` prefix. Message contract + e2e.
7. *Done does not overclaim.* With every row settled the page shows `recheck.allSettled`, never
   `recheck.empty`, and offers See what was merged. `RecheckSection.test.tsx`.

## Risks

1. *Rubber stamp.* Bulk settle only on tidy-ups, the count on the button, one Undo; the first tier
   has none.
2. *A commit's type is its author's word.* An agent may label a behaviour change `refactor`. Probe:
   replay the Nov-27 sample of 20; if more than one outdated concept lands in Tidy-ups, drop the tier
   split and keep grouping by cause only.
3. *A long tail.* 37 causes for 58 rows; seven named groups per tier plus Other.

## Later

Ranked: (1) Ask the agent to recheck one group, a scoped recheck pass; (2) a By area view for the
non-developer; (3) honour `.git-blame-ignore-revs`; (4) the nightly check's groups and "new since"
inside the tiers; (5) the cause's diff inside a row's side pane.

## Revisions

- 2026-12-17: Written from the planner's definition and the owner's choice of direction A, with
  the designer's three corrections. The first slice is built on `feat/recheck-page`.
- 2026-12-17: Copy follows the build: the lede splits into a headline and its reason
  (`ledeWhy`), a group's meta drops its count (the count stands at the row's end), the English
  row line reads "changed {when}", and the side pane and the refusals add their keys. The tab's
  count and the tiers count only parts whose code changed; the nightly check's findings stay
  listed below them, as before.
- 2026-12-19: status set to historical. Built: the rail says Recheck (messages/en/navRail.json), shipped in #4649.
- 2026-12-23: Review of the built page. A group pressed more than once keeps a line and an Undo for
  each press, and one Undo takes back the press it stands beside, as its count says. Still true
  writes `evidence_checked:` with the commit the row was listed at, not the one `HEAD` names at the
  press; a part whose document or cited code changed in between is left unmarked and listed again.
  A part stands under Tidy-ups only when every commit since its document was last checked, on every
  file it cites, is of a tidy-up type and none reverts another or announces a breaking change,
  footers included; when Git cannot say, it is looked at first. Such a part is grouped and told by
  the newest change that is not a tidy-up, with a cited file that change touched, and only a part
  whose changes are all tidy-ups by the last one. One change can have a group in each tier.
- 2026-12-23: A second review: the page asks again instead of keeping an answer. A settled part stays
  away while the readings leave it out, or Git says the branch holds its mark; a part listed
  at a commit the branch does not hold is not marked; a press that has to ask Git first marks nothing.
- 2026-12-24: Later (5) is built, in the list and not in the pane. On an open source repository the
  page told one commit's title for a concept that 21 commits had changed, and no line of code, so
  nothing on it could answer the question it asks. The lines need the list's width; the pane keeps
  what the document says beside them, which is the comparison a person makes. The press waits for
  the lines, and a row nobody chose offers none in the first tier. Known limits: the preview starts
  at the first change of the file, not at the lines the document cites, and the pane shows only the
  definition, not the rule in the document's body.
- 2026-12-24: The list and its side pane give way to one question at a time. The owner looked at the
  built list and could not tell what it was for: it named what had changed and left the claim, the code
  and the question to be put together by the reader. Three directions were drawn on real data and shown
  to eight fresh readers; all eight understood each, so that test did not choose. The one chosen
  leads with the question and puts the cited lines then and now under it, because that is
  the only comparison the answer needs. The tiers become heaps by how much of the cited code changed;
  only the tidied heap keeps a bulk press. The last work leaves this tab for the top of Merged. This
  replaces the content model above and criteria 1, 2 and 6's group titles; criteria 3, 4, 5 and 7 stand.
  Known limits: a function moved to another file by hand is shown as gone from its old one, and a
  document that cites no line shows every change of its files.
- 2026-12-24: A designer who had not drawn the built screen tried to refuse it on real captures. Kept from
  that: the cited lines that stayed the same can be read, the commit that removed a file is named, a person
  who cannot tell goes on without an answer, and File gone is asked after the small changes, since its
  question stays listed until the document is corrected. Not kept: listing the files the removing commit
  added (13 to 236 of them on the open source map, so noise), and longer heap names that state the share of
  lines (the sentence beside the question already counts them).
- 2026-12-25: `main` had opened the changed lines commit by commit under a row of the list this screen
  replaces (07149929a4). That block, its read `evidence_changes` and the list went together: the cited
  lines then and now answer the question in one look, where commits had to be added up. Its other
  changes stand: an answer says whether it commits, and a document with uncommitted edits says so.
