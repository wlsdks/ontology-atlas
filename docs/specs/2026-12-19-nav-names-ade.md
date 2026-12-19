---
title: Rail names that serve the Map and Harness
doc_type: spec
status: draft
area: map
date: 2026-12-19
decisions: [25afd00f-ab82-45dd-b778-45d08eba812c]
---

# Rail names that serve the Map and Harness

Status: decided by the owner on 2026-12-19 (Revisions); the Overview tab becomes Domains.

## Person and moment

The owner, a solo developer who opens the macOS app daily and hands changes to Claude Code or
Codex (the core person of decision 1c8b10e1). On 2026-12-19 they said, in Korean, that the
Unknowns tab has a strange name and they cannot tell what it does, that they dislike the Recheck
and Overview names too, and that Atlas is an ADE, an IDE for AI agents, in which Harness and the
Map are the primary features and every other tab should read as serving them.

The scene: after an agent built or changed the map, the developer scans the rail for "what can
I not trust yet, and what do I do about it". They see three tabs whose names do not say which
one answers that, open one, and meet machinery (dots, bins, "Not read yet") before a sentence.

Who it is for: the developer who delegates code changes and keeps the map and the agent's rules
true. What it should make Atlas remembered for: after an agent's work there is one place to
review what it left, and the rail leads with the two things an agent works from, the Map and
the Harness.

## Today

The rail (`src/shared/config/destinations.ts:53-80`, decision aa85e40e) reads Map, Overview,
Unknowns, Wiki; then Workshop, Changes (labelled Recheck), Git; then Agents, Harness,
Automations. Harness sits in the group named "set up once", second to last.

**Unknowns** (`/unknowns`, decision 5b7d268c, `docs/features/unknowns.md`).
- Gathers every list line under a concept document's `## Uncertainty` section and classifies it
  by form (`capabilities/recorded-unknowns`): a plain item is "Not read yet", an open task
  "Needs a run", a line ending in `?` "For you to decide". The person's agent checks up to 12
  lines per turn against the code; a person can record an answer.
- Capture `ko_unknowns@1440.png` (`pnpm ui:look -- --vault=sample`; this and the captures
  below go to the pull request): the title bar holds the name and "4 concepts · 4 lines", then
  a dot field, an agent tray and three bins. No sentence says what the lines are
  (`src/views/unknowns/ui/UnknownsPage.tsx:414-423` draws a title and a count only); the only
  explanation is the rail hover hint (`messages/en/navRail.json:19`).
- "Not read yet" (`messages/en/unknowns.json:9`) names the screen's own pipeline state, not the
  line: an agent did read code when it wrote the line.
- This repository's vault, counted 2026-12-19: 144 open lines in 86 documents; 143 plain, 1
  question, 0 run tasks.
- The one question (`docs/ontology/capabilities/organization-folder.md:32`, written
  2026-12-04) is unanswered after 15 days, and no document in `docs/ontology/` carries a
  recorded person's answer: 5b7d268c's falsifier has fired.
- The sample's "payment records retention" item is under Unknowns' For you to decide and under
  Recheck's Needs a decision (`ko_unknowns@1440.png`, `ko_changes@1440.png`): both read
  `review_state: human_decides`.

**Recheck** (`/changes`, decision 11505f44, `docs/features/change-briefing.md`).
- Answers "what should I check again after an agent's work, and what was merged": a To recheck
  queue, then a Merged digest. The tabs show whenever a folder is open; only Merged asks for a
  repository (`src/views/change-briefing/ui/ChangeBriefingPage.tsx:122-133`). The chosen tab
  is remembered per folder in memory, with no address (`:122`).
- One place has five names: Recheck (`messages/en/changeBriefing.json:2-3`), "Parts to check"
  (`:6`), "To recheck" (`:11`), "open in Changes" (`messages/en/projectPages.json:76,79`),
  "under Changes, To recheck" (`messages/en/automations.json:297`).
- In Korean the rail label is the phrase on retry buttons in Git, Agents and Automations
  (`messages/ko/atlasGit.json:62,200`, `messages/ko/agents.json:75`,
  `messages/ko/automations.json:184`), so it reads as a verb, not a place.

**Overview** (`/projects`, decision f65ac91a, `docs/features/projects.md`).
- The door opens the selected project's page: counts, a board of each domain's capabilities, a
  link to what to recheck, the last day's changes and cross-domain relations
  (`ko_project_fallback_slug_storefront@1440.png`). It is the map arranged as a board.
- At `/projects` its lede explains the tab, not the project (`messages/en/projectPages.json:8`).

**Harness's Improve badge** reads "# changes to review in Improve"
(`messages/en/navRail.json`, `harnessImproveBadge`), which would collide with a tab named Review.

**Name tests** (the lead's five-second tests with fresh agents, 2026-12-19): no standalone name
for Unknowns (the current ko label, "remaining questions", "unverified", "gaps") conveyed that
an agent checks lines against the code; "unverified" read as overlapping Review; the ko word for
"project" read twice as a repository picker; the ko words for "overview" and "summary" read as a
dashboard; the ko word for "review" was read correctly three times of three as "after the
agent's work, look at the results".

## Patterns that already worked

1. **Activity bars named by object.** VS Code labels its views Explorer, Search, Source Control,
   Run and Debug (code.visualstudio.com/docs/getstarted/userinterface; not re-fetched). Works
   because each name is the thing found there; fails when two views share an object, as
   Unknowns and Recheck did. Borrow: one place per object.
2. **One review place after delegated work.** A GitHub pull request gathers files changed,
   checks and unresolved conversations under one page with tabs (docs.github.com, pull request
   reviews; assumption from common use). Works because the reviewer has one stop and each tab's
   name only has to differ from its siblings; fails by overload when unrelated lists pile in.
   Borrow: Review holds what an agent's work left, one tab per cause. New in Atlas: one cause
   is the writer's own unverified lines, which the person's agent checks first.
3. **Match the person's words.** Nielsen's heuristic 2 (nngroup.com/articles/ten-usability-heuristics;
   not re-fetched). Fails when the team's state names ("Not read yet") leak to screens. Borrow:
   name states after the line, and let a sentence carry what no short name can.

## Problem and alternatives

Cause: three destinations answered one question ("what can I not trust after the agent's work")
from three angles, and the Unknowns screen showed machinery before purpose. The name tests show
the rename alone cannot fix Unknowns: no short name says "your agent checks these against the
code", so a sentence must, and the tab must sit where the context does half the work.

Under the ADE framing, Unknowns and Recheck serve the **Map** (they keep it true), not Harness,
whose job is the agent's rules, guardrails and checks (decision 5172ef7d). Overview is a view of
the Map.

| Option | Value | Cost | Verdict |
|---|---|---|---|
| A. Hover hints only | none for a label reader | trivial | lost |
| B. Rename only, Unknowns stays a tab | fixes Recheck | the name tests show no Unknowns name works alone | lost |
| C. Review with Unknowns as its sub-tab, `/unknowns` redirects, Harness second | one stop after an agent's work, one tab fewer, names carried by context | a route becomes a redirect, a typed tab address on `/changes`, a decision fragment | **chosen by the owner** |

Where the falsifier of 5b7d268c said "fold into the Documents view", this folds into Review,
because 11505f44 (2026-12-14, later) made Changes the one place that lists what to recheck.

## Flow

1. When the developer opens a code folder with a map, the rail reads Map, Harness, Domains (today
   Overview), Wiki; a gap; Workshop, Review, Git; a gap; Agents, Automations.
2. When Harness has proposals waiting, its tile's label says "N proposals waiting in Improve".
3. When they open Review, the toolbar shows three tabs: To review · N, Unverified · N, Merged.
   It opens on the tab chosen last for this folder; with none, on To review, or on Merged when
   To review lists nothing (today's rule).
4. When they press Unverified, the tab shows one sentence saying what the lines are and that
   their agent checks them against the code, then the former Unknowns screen: field, agent,
   bins, list and detail, under Review's title bar.
5. When they press `g q`, open `/unknowns`, or follow an old link, Atlas lands on Review with
   Unverified selected (`/changes?view=unverified`).
6. When no agent is connected, the press reads the existing `unknowns.settleNeedsAgent`; nothing
   claims a check ran. When the agent's check leaves a line unchanged (it was wrong or found no
   evidence), the line stays under Not checked yet, drawn as set aside, as today.
7. When the folder has no unverified line, the tab shows the empty stage with the sample line
   and Open a concept on the map.

## States

| State | Web | macOS app |
|---|---|---|
| Rail, code folder with a map | Out of scope — the website draws no rail | Flow step 1; no Unknowns tile |
| Rail, before a first map | Out of scope — no rail | Unchanged (decision 7645e295) |
| Rail, the example folder | Out of scope — no rail | Map, Domains, Review (the rail registry's order); Unknowns leaves `EXAMPLE_DESTINATIONS` (`destinations.ts:212`) |
| Unverified tab label while its count is loading or failed | Out of scope | The label shows no number; never "· 0" |
| `/unknowns`, any folder | App-only page | Redirect to `/changes?view=unverified` |
| Review, no folder | App-only page | Merged history as today; no tabs, so no Unverified |
| Unverified, reading or read failed | App-only page | The shared wait; `unknowns.readFailed` with Read again |
| Unverified, empty | App-only page | `unknowns.empty`, `unknowns.emptyWhy`, sample line, Open a concept on the map |
| Unverified, rows | App-only page | `unknowns.lead`, then field, agent, bins, list, detail |
| Unverified, check running | App-only page | Ring "Reading 3/12" and Stop, as today; the tab keeps its count |
| Largest measured (144 lines, 86 documents) | App-only page | Lead at most two lines at 1040px; list and detail scroll inside the tab |
| Harness with proposals | Out of scope — no rail | `navRail.harnessImproveBadge` |

## Copy

English values for the build; the ko values come from the content designer's brief and are
written to `messages/ko` with the English (no Hangul in this spec, documentation rule).

| Key | Where it appears | English |
|---|---|---|
| `navRail.changes`, `changeBriefing.title`, `.navLabel` | rail, title bar | Review |
| `changeBriefing.tabs.label` | tab list name | Review views |
| `changeBriefing.tabs.recheck` | first tab | To review · {count} |
| `changeBriefing.tabs.unverified` (new) | second tab | Unverified · {count} |
| `navRail.hints.changes` | rail hover | After an agent's work: what to look at again, lines to verify, and what was merged |
| `unknowns.lead` (new) | top of the Unverified tab | Lines this folder's documents mark as not verified. Your agent checks them against the code, removes the ones the code answers, and leaves you what only a person can decide. |
| `unknowns.figureUnread` | field head, list, detail | Not checked yet |
| `unknowns.empty` | empty stage | No document marks anything as not verified |
| `navRail.harnessImproveBadge` | Harness tile | {count, plural, one {# proposal waiting in Improve} other {# proposals waiting in Improve}} |
| `projectPages.toCheckLink` | project page | {count} to review · open in Review |
| `projectPages.surfaceOpenChanges` | project page | Open Review |
| `automations.checkMapReview` | Automations | "under Changes, To recheck" becomes "in Review, To review" |
| `navRail.projects`, `projectPages.headerTitle`, `.topBarProjectsLabel`, `.documentTitle`, `changeBriefing.openProjects`, `navRail.hints.projects` | rail, title bars | Domains; the lede reads "This project by domain: each block is sized by the concepts it holds, and a folded corner marks code that changed after its document."; with several projects, "Pick a project to see its domains." Keep `briefAsk*` and `briefPrompt`, where overview means the project document's prose. |

The sub-tab is Unverified: inside Review the context says "something to look at after the
agent's work", so the tab name only has to differ from To review and Merged, and the lead
sentence carries the agent's part, which the tests showed no name can. `navRail.unknowns` and
`navRail.hints.unknowns` are removed with the tile.

## Edge cases

- Zero lines: the Unverified tab shows its empty stage and "Unverified · 0". One line: the lead
  and one row. Largest measured: 144 lines in 86 documents.
- First run, before a first map: the rail is unchanged; `/unknowns` still redirects.
- Hangul: the ko tab labels with counts fit the toolbar at 1040px without wrapping.
- A check turn running when the person switches to To review: the turn continues, the rail's
  Review tile shows the running ring the Unknowns tile showed, and Unverified shows progress on
  return.
- A typed but unrecorded answer when switching tabs: kept, as switching concepts keeps it
  today; leaving Review drops it, as leaving Unknowns does today.
- A moved or unreadable folder, offline: unaffected; nothing new is read or written.

## Out of scope

- Showing a `human_decides` document once instead of under both To review and Unverified: a
  rule change for the list, not a move (Later 2).
- Changing how lines are classified (`uncertainty_items.rs`) or the settle and answer turns.
- Renaming Wiki, Workshop, Agents, Automations, Git or the organization rail: not raised.

## Acceptance criteria

1. Given a code folder with a map, when the rail renders, then it reads Map, Harness, Domains, Wiki,
   gap, Workshop, Review, Git, gap, Agents, Automations, with no Unknowns tile, in both locales,
   and no tile is cut off at 1040x720. Checked by the order test beside
   `src/shared/config/destinations.ts` and `pnpm ui:look -- --widths=1040 --height=720`.
2. Given `/unknowns`, `g q`, or the example folder's old link, when followed, then Review opens
   with Unverified selected and the URL reads `/changes?view=unverified`. Checked by a route
   test and `pnpm ui:look -- --vault=sample --route=/ko/unknowns`.
3. Given Review with a folder open, when it renders, then its tabs are To review, Unverified,
   Merged, and Unverified shows its count with no repository connected. Checked by a
   `ChangeBriefingPage` test with no repository and a capture of `/en/changes?view=unverified`.
4. Given Unverified with rows, when it opens at 1440px, then `unknowns.lead` is its first text
   and the field head and list read Not checked yet. Checked by the capture in criterion 3.
5. Given a settle turn started in Unverified, when the person switches to To review and back,
   then the turn is still running or its result is shown, and the rail tile shows the ring while
   it runs, and the turn's card can take the notice seat while the tab is hidden. Checked by a
   component test that switches tabs during a turn (no e2e turn walk exists to move).
6. Given the catalogues after the slice, when searched, then no string names Recheck, Changes or
   Unknowns as a destination and `harnessImproveBadge` no longer says review. Checked by a grep
   in the pull request's Test plan.
7. Given the installed app on the owner's folder, when the owner opens Review › Unverified, then
   they can say in one sentence what it is for and who checks the lines; otherwise the lead
   sentence is rewritten before merge. Checked by an installed-app walk recorded in the PR.
8. Given 14 days after the slice ships, when this repository's vault is read, then at least one
   of the 144 lines has been checked by an agent or answered by a person; otherwise Later 3
   starts. Checked by `git log -- docs/ontology` and a recount.

## Risks

1. **Unverified buries 144 lines one tab deep** and nobody presses it. First-slice action: its
   count stands in the tab label; probe: criterion 8.
2. **The full former screen is too heavy for a tab** (field, agent, bins, list, detail under a
   toolbar) and crowds at 1040x720. First-slice action: criterion 1's minimum-window capture
   also covers the tab; the slice-planner may drop the bins first if it crowds.
3. **Old habits and links break.** Answer: the redirect and `g q` (criterion 2).

## Later

1. Fold Domains into the Map as a fourth view (Blocks) beside Flat, Hex and Neural: the
   treemap, drift marks and recent list repeat what the Map offers; a route change.
2. Show a `human_decides` document once, under To review, with Unverified pointing to it.
3. Trim Unverified to one action and a list while 99% of lines share one state.
4. Show a concept's unverified lines in the map's concept panel with Check against the code.

## Decision fragment for the lead

One record, "Review holds what an agent's work left; Unknowns becomes its tab; Harness is
second": `/unknowns` becomes a redirect to `/changes?view=unverified` (route list in
`docs/ARCHITECTURE.md`, `docs/features/unknowns.md` and `change-briefing.md` change with it).
It overturns 5b7d268c's destination and its "fold into the Documents view" clause (folds into
Review instead, per 11505f44); narrows aa85e40e (Harness leaves "set up once" for the first
group, the Unknowns tile leaves the reading group); and overturns f65ac91a's "Overview" label
for Domains. The falsifier: criterion 8 fails, or the owner cannot find
the unverified lines within a minute of opening Review.

## Owner question

None — the owner chose the fold, the Review name and Harness's place on 2026-12-19; and the
content designer's Domains name passed its five-second test (below).

## Revisions

- 2026-12-19: first draft, as `unknowns-clarity`, for the Unknowns tab alone.
- 2026-12-19: widened at the owner's request to the Recheck and Overview names, the ADE framing
  (Map and Harness primary) and the rail order; renamed to `nav-names-ade`.
- 2026-12-19: the owner decided: Unknowns folds into Review as a tab with `/unknowns`
  redirecting; Recheck becomes Review; Overview gets a new name (pending); Harness moves second.
  The first slice now carries the fold, the redirect, the Harness move and the Improve badge.
  Name-test evidence recorded under Today.
- 2026-12-19: Overview becomes Domains. Five-second tests: Domains read as the project's
  business areas, with the lead sentence adding the drift marks; Structure read first as the
  folder tree; Overview and Summary read as a generic dashboard and Project as a repository
  picker.
- 2026-12-19: review fixes: the decision id recorded, the example rail order follows the
  registry, the Overview-name exclusion removed, an unknown count shows no number, and
  criterion 5 is checked by a component test.
