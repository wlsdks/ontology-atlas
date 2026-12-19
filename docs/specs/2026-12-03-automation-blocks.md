---
title: Automations built from blocks
doc_type: spec
status: historical
area: automations
date: 2026-12-03
decisions: []
---

# Automations built from blocks

**In one minute.** The owner asked, on 2026-12-03, that Wiki and document automation be
"very easy to build, as blocks, assembled like n8n, and very refined". Atlas already runs four
kinds of automation, but each is a form whose choices hide what runs, what it reads and what it
may write. This spec replaces those two forms with one builder: three connected blocks read left
to right, **When → Do → Then**, picked from a small closed set, with a plain sentence that says
what a run will do before anyone saves it.

- **Slice 1 (this spec).** The builder, over exactly the automations Atlas can run today. Every
  chain it accepts saves the same record the forms save now, so it grants no agent anything new
  and needs no new decision about authority.
- **Why Atlas and not n8n.** The blocks act on this folder's Markdown and code, through the
  coding agent the person already signed in, on this Mac, under the per-Mac allow that already
  exists. n8n or Zapier would need the vault uploaded or a server, and neither knows what a
  concept, a stale wiki page or an `evidence_checked` mark is.
- **Blocks are data, never code** (`.claude/rules/forbidden.md`, "Plugins and extension"). An
  automation is a declarative record in a file in the folder; Atlas never runs code a block
  carries, because a block carries none.

## Person and moment

The owner, who works with coding agents daily, wants the folder's Wiki to keep itself current
and asked for block assembly in their own words (the brief, 2026-12-03, translated). The same day
the owner decided to merge Library's Sources and Wiki into one destination named Wiki and to fold
Planning into it (in progress on `feat/wiki-one-destination`, not on `main`); this spec writes
"Wiki" for that destination.

Not observed: nobody has been watched building an automation with today's forms, and nobody
learning agents or working without one. Criterion 1 captures the owner's walk before and after.

## Today

Read at `main` `56e56beda9`. No running screen was looked at; the brief names no port.

- **One destination, two tabs.** `/automations` has tabs Ontology and Documents
  (`src/views/automations/ui/AutomationsPage.tsx:157-162`). The header button opens a different
  form per tab (`:109-113`): `NewOntologyRoundSheet` (Ontology) or the Library's `NewRoundSheet`
  (`src/views/library/ui/rounds/NewRoundSheet.tsx`).
- **Four kinds, not two.** A record's kind is `consistency`, `service`, `ontology` or `recheck`
  (`src/entities/library-round/model/round-record.ts:8`). The Ontology form picks between
  "Propose one improvement" and "Recheck concepts whose code changed"
  (`NewOntologyRoundSheet.tsx:128-137`). The Documents form derives `consistency` or `service`
  from the places picked (`round-record.ts:278`) and asks what to do "When the
  source changes": prepare an updated draft, or flag for review
  (`NewRoundSheet.tsx:289-304`; `messages/en/library.json`, `rounds.sheet.mark`).
- **Settings per kind.** Cadence (hourly, every N minutes or hours, daily or weekdays at a time),
  vault folders, a connector with location, query and limit, a stale action, a recheck limit and
  an ontology focus (`round-record.ts:18-75`; `NewOntologyRoundSheet.tsx:146-171`).
- **Where it lives.** `.ontology-atlas/rounds.json` in the opened folder (`src/entities/library-round/model/round-store.ts:12-16`),
  JSON. This repository's Git ignores `.ontology-atlas/` (`.gitignore:5`), so here no automation
  shows in a diff. Whether other folders commit it is unknown.
- **Allowed per Mac.** A record runs only when this Mac allowed its exact fingerprint
  (`src/views/library/lib/rounds/round-allowance.ts:15-18`;
  `src/features/library-rounds/model/round-schedule.ts:37-38`); a changed record waits for a new
  allow (`messages/en/automations.json:22`, `allowHere.waiting`).
- **Authority.** Rounds may write `sources/` and `wiki/` drafts only and never the ontology
  (`docs/records/decisions/2026-09-17-library-rounds-standing-scope-0e82da66-48d2-44f1-a923-82857d7a3710.md:9`,
  `2026-09-29-round-refuses-atlas-write-drafts-only-5e2f4838-d719-40e6-a0a3-8713d228270a.md:9`);
  the ontology check writes nothing (`2026-09-20-automations-hub-schedules-fd3d1a37-534b-43dc-a885-e9193918e096.md:9`);
  after a recheck Atlas alone may add `evidence_checked` and commit
  (`2026-11-27-recheck-may-write-evidence-checked-9a543b1b-a4d2-460d-b1f6-f7839d5480cd.md:9`).
- **Results.** Run history sits under the list (`2026-11-14-automations-own-run-records-15f45030-2f69-4c67-b3de-7e05cf5aa3c6.md:8`);
  an empty tab is the feature stage (`AutomationsPage.tsx:183-190`); a run with no agent ready
  says so (`messages/en/automations.json:72`, `noAgentReview`).
- **The form column is a standing choice.** The owner chose one form column "over a split
  inspector" (`2026-09-21-automation-schedule-results-419e3c34-5cea-44b7-8ef0-641640f3379c.md:8-9`).
- **Nothing triggers a run but the clock or Run now.** A file watcher exists for the screen
  (`src/entities/vault-session/model/vault-provider/TauriVaultWatchBridge.tsx:8`) but starts no
  automation. OS notifications are held (`docs/DECISIONS.md:5279`).

## Patterns that already worked

| Pattern | Mechanism and why it worked | How it fails | Atlas borrows | New in Atlas |
|---|---|---|---|---|
| Zapier, "Zap" editor (help.zapier.com, assumption from public product) | One trigger then ordered steps; each step tested with real data before turning on. Linear order matches how people say a task. | Long zaps; task-count bills surprise people. | Linear order; a test before turning on. | The "test" is a sentence of what will happen plus the agent-run cost Atlas already computes (`turnsPerDay`). |
| n8n node canvas (docs.n8n.io/workflows) | Nodes joined by visible wires; a picker opens at the right when you add a node; settings in a side panel. Seeing the flow makes it editable. | Free wiring grows into spaghetti; most flows stay linear anyway (assumption). | Visible connected blocks, picker in a right panel, settings beside the flow. | Slots are fixed and closed, so the picture never shows a flow Atlas would refuse. |
| Home Assistant automations (home-assistant.io/docs/automation) | Trigger, condition, action; the UI editor writes the same YAML a person can read. | Conditions confuse newcomers; YAML and UI drift when hand edits break the editor. | The editor writes the exact record a person can read; trigger/action roles. | Saved records stay byte-identical to the old forms' (criterion 2). |
| GitHub Actions in a repository (docs.github.com, "Workflow syntax"; "Approving workflow runs from forks") | Workflows are declarative files in Git; runs from an untrusted fork wait for approval. | Workflows are code and run anything; approval fatigue. | A shared definition does not run until this machine allows it. | Already true in Atlas per Mac (`round-allowance.ts`); blocks carry no code at all. |

## Problem and alternatives

The cause is not missing blocks; it is that each form hides the run's shape. "When the source
changes: Prepare an updated draft" is the ending of a chain the person cannot see; the
Ontology form's "What it does" chooser changes which writes are allowed without showing it; and
the two forms sit behind two tabs that make the person choose a lane before choosing a task.
Someone who already uses these forms keeps every automation: nothing about a saved record changes.

| Option | Value | Usability | Feasibility | Local-first fit | Verdict |
|---|---|---|---|---|---|
| A. Status quo plus presets | Low: faster start, same hidden shape | Familiar | Hours | Same | Lost: does not show what runs |
| B. Linear step list (Zapier, Shortcuts) | Shows order | Proven | About 2 hours | Same | Close second; reads as a form, not the asked-for blocks |
| C. Free node canvas (n8n) | Implies any wiring | Spaghetti risk; most wirings refused | Days, plus a validity model for shapes that grant nothing | Same | Lost: draws flows Atlas must refuse |
| **D. Fixed three-slot chain drawn as connected blocks** | Shows When → Do → Then and the writes | One click per slot | About 2 hours over today's records | Same file, same allow | **Chosen** |

D is B's structure in C's picture. It becomes C only when Later adds chains of more than one Do.

## Flow

1. When the person presses **New automation** on either tab, Atlas replaces the list with the
   builder in the same 960 column and fills the tab's default chain: Ontology gets On a schedule →
   Propose one ontology improvement → Leave it for review; Documents gets On a schedule → Check
   sources against the wiki → Leave it for review. Focus moves to the Do block.
2. When the person selects a slot, Atlas shows at the column's right inset that slot's blocks as
   flat rows (name and one line each). Picking one places it; the connector redraws.
3. When the person selects a placed block, the same inset shows its settings: cadence for On a
   schedule; folders for Check sources; service, location, query and limit for Import; limit for
   Recheck; focus for Propose. **Change block** returns the inset to the slot's blocks.
4. When the chain is valid, Atlas shows **What will happen**: one sentence naming the cadence,
   what is read, what is written, and what is never written.
5. When a Then does not follow the Do (for example Mark concepts still accurate after Check
   sources), Atlas draws the connector broken, names both blocks, and disables save. The other
   blocks and settings stay as picked.
6. When a chain needs the agent and none is ready on this Mac, Atlas says runs will stop until
   one is signed in and offers Open Agents; saving still works.
7. When the person presses **Allow and schedule** (or **Allow and save** for an edit that widens),
   Atlas writes the record exactly as today's form would, allows it on this Mac, returns to the
   list with the row rising, and focus returns to New automation.
8. When saving fails, the builder stays open with every block and setting as picked and says the
   schedule could not be saved and nothing was changed; pressing save again retries.
9. When the person opens an existing automation's Edit, Atlas opens the builder with its chain;
   if a run is going, Atlas says saved changes apply from the next run.

## States

| State | Web | macOS app |
|---|---|---|
| No folder open | Today's no-folder stage (`AutomationsPage.tsx:143-145`); the builder never opens, because only the app opens a folder | Same stage, `openFolderDescription`, Open folder |
| Empty tab | Out of scope — no folder | Feature stage; its action reads `builder.new` and opens the builder with the tab's default chain |
| Editing, valid | Out of scope — no folder | Chain, inset with blocks or settings, `builder.preview.title` and one `builder.preview.*` sentence, `allowAndSchedule` / `saveChanges` / `allowAndSave`, `cancel` |
| Invalid chain | Out of scope — no folder | Broken connector, `builder.invalid.follow` or `builder.invalid.missing` or `builder.invalid.noService`; save disabled; Change block |
| No agent ready | Out of scope — no folder | `builder.noAgent` with `openAgents`; save enabled; not shown for Check sources → Leave it for review, which runs without an agent |
| Running | Out of scope — no folder | `builder.running` above the chain; a light travels the connectors while the run lasts; editing allowed |
| Last run failed | Out of scope — no folder | `builder.lastFailed` with a link to Run history narrowed by `?round=<id>`, where today's failure sentences stand |
| Save failed | Out of scope — no folder | `saveFailed`; builder stays as picked; save retries |
| First automation saved | Out of scope — no folder | Stage fades out, list fades in, row rises (decision f24122d8 stands); toast `saved` |
| Store unreadable | Out of scope — no folder | Today's `malformed` / `unavailable` stage; New automation hidden as today |

## Copy

Every key below goes under `automations.builder` in `messages/{en,ko,ja,zh}/automations.json`;
the Korean, Japanese and Chinese wording lands there with the builder slice, because docs prose
carries no Hangul (`.claude/rules/documentation.md`).
Korean reuses the app's existing nouns for sources, wiki, map, concept and agent. Existing keys reused unchanged:
`allowAndSchedule`, `allowAndSave`, `saveChanges`, `cancel`, `saveFailed`, `saved`,
`openAgents`, `historyTitle`, `cadence.*`.

| Key | Where | English |
|---|---|---|
| `new` | Header button, stage action | New automation |
| `editTitle` | Builder heading, edit | Edit {name} |
| `newTitle` | Builder heading, new | New automation |
| `chainAria` | Chain region label | Blocks of {name} |
| `slot.when` / `slot.do` / `slot.then` | Above each slot | When / Do / Then |
| `slot.emptyWhen` / `slot.emptyDo` / `slot.emptyThen` | Empty slot | Pick when it runs / Pick what it does / Pick what it leaves |
| `paletteTitle` | Inset heading over a slot's blocks | Blocks for {slot} |
| `changeBlock` | Inset, over settings | Change block |
| `block.schedule.name` / `.hint` | Palette row, block | On a schedule / Runs at the times you pick while Atlas is open. |
| `block.checkSources.name` / `.hint` | Palette, block | Check sources against the wiki / Finds wiki pages whose cited sources changed after the page was written. |
| `block.importService.name` / `.hint` | Palette, block | Import from a connected service / Reads one service you connected and copies new or changed documents into sources/. |
| `block.recheckConcepts.name` / `.hint` | Palette, block | Recheck concepts whose code changed / The agent rereads each concept whose code changed after its document. |
| `block.reviewOntology.name` / `.hint` | Palette, block | Propose one ontology improvement / The agent reads the ontology and its code and proposes one small change. |
| `block.leaveForReview.name` / `.hint` | Palette, block | Leave it for review / Lists what the run found under Run history. No file changes. |
| `block.writeDraft.name` / `.hint` | Palette, block | Write wiki drafts / Writes wiki pages marked as drafts. Never the ontology. |
| `block.markAccurate.name` / `.hint` | Palette, block | Mark concepts still accurate / Records evidence_checked in each concept the agent called accurate and commits those documents. |
| `invalid.follow` | Under the broken connector | “{then}” cannot follow “{step}”. Pick another block for Then. |
| `invalid.missing` | Under an empty slot | Pick a block for {slot} to save this automation. |
| `invalid.noService` | Under Import | No service is connected in this folder. Connect one under Agents, or pick another block for Do. |
| `preview.title` | Above the sentence | What will happen |
| `preview.checkSourcesReview` | Sentence | {cadence}, while Atlas is open, Atlas compares each wiki page with the sources it cites and lists the pages whose sources changed under Run history. No file changes. |
| `preview.checkSourcesDraft` | Sentence | {cadence}, while Atlas is open, Atlas compares each wiki page with the sources it cites. When a source changed, the agent runs once and writes an updated page as a draft. It never changes the ontology. |
| `preview.importDraft` | Sentence | {cadence}, while Atlas is open, the agent reads {service} and copies new or changed documents into sources/, at most {limit, plural, one {# document} other {# documents}} per run, then writes wiki pages from them as drafts. It never changes the ontology. |
| `preview.reviewOntology` | Sentence | {cadence}, while Atlas is open, the agent reads the ontology and its code and proposes one small improvement under Run history. No file changes; you apply a proposal on the map yourself. |
| `preview.recheckMark` | Sentence | {cadence}, while Atlas is open, the agent rereads up to {limit, plural, one {# concept} other {# concepts}} whose code changed after their documents. Atlas records evidence_checked in each one still accurate and commits those documents on the checked-out branch, never pushing. One press under Run history undoes the run. |
| `noAgent` | Above save | No coding agent is ready on this Mac. You can save this automation; its runs stop until you sign an agent in under Agents. |
| `running` | Above the chain | Running now. Changes you save apply from the next run. |
| `lastFailed` | Above the chain | The last run failed. Run history says why. |

## Edge cases

- **Zero, one, many.** Zero: the stage. One: the list row. Largest measured count: unknown; the
  list is today's, unchanged.
- **First run of the app**: the tab's default chain is valid, so one press saves.
- **Hangul input** in the name, location, query and focus fields: Enter while a syllable is
  still composing never saves; whether today's forms already hold this is unknown, so the builder
  test types Hangul and presses Enter mid-composition.
- **Folder moved, renamed or unreadable** while the builder is open: save fails with `saveFailed`
  and the builder keeps every pick; the page falls to today's `unavailable` stage on refresh.
- **Two edits at once** (two windows, or Git pulls a changed `rounds.json`): save re-reads first
  as today (`round-store.ts:12-13`); the changed record then waits for a new allow.
- **Offline**: unchanged; runs are local, the agent's provider traffic is the agent's.
- **A legacy record without `places`** opens as its chain and saves back unchanged.

## Out of scope

- **New triggers** (a file lands in `sources/`, the Git head moves, by hand): each changes when an
  agent runs without a person present; Later 2 and 3.
- **A free-question step** ("ask the agent a fixed question"): a read-only turn that leaves a
  review card grants nothing new, but its brief and result shape do not exist; Later 4.
- **Notify as a Then**: OS notifications are held (`docs/DECISIONS.md:5279`); the in-app result
  is Run history.
- **Several Do blocks in one chain**: no runner executes two kinds in one pass; Later 5.
- **Recheck → Leave it for review**: a read-only recheck has no runner today.
- **Drag from the palette**: with three fixed slots a click places a block in one press.
- **Any block that writes the ontology, finalizes meaning, pushes, or calls a connector other than
  its own**: never offered; each would exceed the decisions in Today.
- **Moving automations into a committed Markdown file**: Later 1, the one-way part.

## Acceptance criteria

1. **Owner walk.** Given the installed app on this repository's folder, when the owner creates an
   hourly "Check sources against the wiki → Write wiki drafts" automation with today's form and
   then with the builder, then the builder takes no more presses than the form, and both walks are
   attached to the pull request as captures. Checked by an installed-app walk.
2. **Same record, same allow.** Given a fixture of every record kind, both stale actions, and a
   legacy record without `places`, when each is opened as a chain and saved without change, then
   the written JSON is byte-identical and `roundFingerprint` is unchanged, so no automation asks
   to be allowed again. Checked by `src/views/automations/model/automation-chain.test.ts`.
3. **Closed vocabulary.** Given all 12 Do × Then pairs, then exactly the five in Flow 1 and
   `preview.*` save, and each of the other seven disables save and shows `invalid.follow` naming
   both blocks. Checked by `automation-chain.test.ts`.
4. **The sentence follows the chain.** Given Check sources → Leave it for review at Every hour,
   when Then changes to Write wiki drafts, then the sentence changes to `preview.checkSourcesDraft`
   and an edit of an allowed record shows `allowAndSave` and `editWidens`. Checked by
   `src/views/automations/ui/AutomationBuilder.test.tsx`.
5. **Recovery.** Given a builder with Import from a connected service, location and query typed,
   when the write fails, then `saveFailed` shows, every block and field keeps its value, and a
   second press saves. Checked by `AutomationBuilder.test.tsx`.
6. **No agent.** Given no agent ready, then Propose one ontology improvement shows `noAgent` and
   saves, and Check sources → Leave it for review shows no `noAgent`. Checked by
   `AutomationBuilder.test.tsx`.
7. **In the app, end to end.** Given an opened folder with no automations, when the person presses
   New automation, picks Recheck concepts whose code changed, then Mark concepts still accurate,
   and saves, then the list shows the row, focus is on New automation, and Escape in the builder
   returns to the list without writing. Checked by `tests/e2e/automations/automation-builder.spec.ts`.
8. **Looks and moves right.** At 1512 and 1024 wide in dark mode the chain and inset fit the 960
   column without overlap, no node click opens a full-screen surface, no row has a chevron, and
   placing a block draws no frame interval above 50 ms; reduced motion swaps in place. Checked by
   `pnpm ui:look` captures attached to the pull request and a per-frame measure.

## Risks

1. **It looks like a toy next to n8n**: three fixed slots read as less than asked. Answer: show
   the owner the 1512 capture before polishing; Later 5 is the step to free chains, named now.
2. **The builder saves a slightly different record**, so every automation on every Mac asks to be
   allowed again or, worse, widens. Answer: criterion 2's byte-identical fixture over every kind.
3. **"Write wiki drafts" and "Leave it for review" read alike**, and a person turns on writes they
   did not mean. Answer: the sentence names what is written and what never is; criterion 1's walk
   asks the owner, after saving, what the automation will write.

## Later

1. **Automations as a committed file** (one-way: a vault contract): each chain as a frontmatter
   file in the folder, visible in a Git diff, still allowed per Mac. Next once slice 1 holds and
   the owner names the file location; needs a decision record overturning the storage half of
   `0e82da66`.
2. **When a file lands in `sources/`** trigger, using the vault watcher; one-way (when an agent
   runs unattended). Next because it is the Wiki's natural pairing with Write wiki drafts.
3. **When the Git head moves** trigger for Recheck; one-way, same reason.
4. **Ask the agent a fixed question** step, read-only, ending in Leave it for review.
5. **Two Do blocks in one chain** (Import → Check sources), with a runner that runs them in order
   in one pass; makes the canvas free-form in practice.
6. **Rows draw their chain** in the list, and the two tabs become one list once rows show what
   each automation does.

## Owner question

None. The builder replaces the form column for creating and editing only, which narrows the
form-column half of `419e3c34`; the lead records that narrowing with this slice. Reverse it by
restoring the two forms, which save the same records.

## Revisions

- 2026-12-03: first draft.
- 2026-12-03: Import settings show no limit field: the catalogue has no copy for it, so an
  import keeps the limit it was saved with (the default for a new one) and the sentence states it.
- 2026-12-19: status set to historical. Built: src/views/automations/ui/AutomationBuilder.tsx and AutomationChain.tsx draw the When, Do, Then chain of record 0891a70d.
