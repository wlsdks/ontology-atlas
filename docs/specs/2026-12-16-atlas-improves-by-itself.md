---
title: Atlas improves a map by itself, starting with a nightly check by fixed rules
doc_type: spec
status: draft
area: automations
date: 2026-12-16
decisions: []
---

# Atlas improves a map by itself, starting with a nightly check by fixed rules

**In one minute.** The owner asked for a system that improves a map without typing and without an AI connection. Three slices, in the promised order; this spec commits only the first.

1. **Rules, no model (this spec).** A new Automations block, *Check the map by fixed rules*, runs once a night with no agent and no AI. What it finds joins Changes › To recheck as two new groups, and the run's row says how many are new since the last check. **It changes no file.**
2. **A small local model (Later).** It rereads the concepts whose code changed, rules check every quote it gives, and Atlas records the ones still accurate. This is the first slice where Atlas changes a map by itself.
3. **Screen off (Later).** On power, lid open, Atlas keeps the Mac awake with the display asleep for a bounded time.

**Why slice 1 only looks.** The candidates for an automatic fix were run on both real vaults and replayed over 7.5 months of this repository's history. They fix 0 files on either vault today. In the history, 2 of 54 path repairs were of a kind a rule can prove. All 54 were repaired within 1.1 hours of the file going (39 of them in one day's port from JavaScript to Rust), so a nightly run would have met none. The same rules do *find* 9 true things on `docs/ontology`, in 5 concepts, that no screen lists today. The finding is built now; the fixing waits for evidence (Later, item 3).

## Person and moment

1. **Who.** The core person of decision 1c8b10e1: a developer who hands changes to Claude Code or Codex and keeps a map of the project in the repository. Second, someone who keeps a map without coding agents and never opens Git.
2. **The moment.** Morning. They open the laptop after agents, or they themselves, changed code yesterday. Before handing over the next change they want to know whether the map still matches, and what to read again.
3. **What is observed.** Nothing about a person in this moment. The evidence is the owner's words of 2026-12-16 ("the system itself should be good enough to improve and do work on its own, without the person typing anything") and the measurements below. Acceptance criterion 1 captures the first real morning.
4. **What each person sees.**
   - *First time:* the Ontology tab's first automation is this check, every night, with one sentence saying what it reads, that nothing leaves the computer and that no file changes.
   - *Every day:* one line in Run history that leads with what is new. The rail tile rings only for something new.
   - *Non-developer:* a concept's name in their language, a file and a date. No slug, hash or rule name.
   - *Developer:* the same row, plus the file Git says a missing one moved to.
5. **For whom, and what Atlas is remembered for.** For the developer whose agents move code faster than the map follows. Each morning Atlas says where the map stopped matching the code since yesterday, and never claims more than it checked.

## Today

**What already exists and is reused**

| Part | Where | Reused for |
|---|---|---|
| Schedules as When → Do → Then blocks, a row per schedule, Run now, Run history | `docs/features/automations.md:42-65` | the whole screen; one new Do block |
| A run with no agent turn | `docs/features/automations.md:83-84` (Pages still match their sources) | the precedent for a rules-only Do |
| The Then block *Leave it for review*: "No file changes" | `messages/en/automations.json` `builder.block.leaveForReview` | this slice's only Then |
| This computer's allowance: the schedule's whole definition, per folder path | `src/shared/lib/connectors/machine-approvals.ts:12-14`, `src/features/library-rounds/model/round-schedule.ts:18-19`, `docs/features/automations.md:183-190` | the allowance, now and when Atlas writes |
| Run records in the folder | `.ontology-atlas/rounds-ledger.jsonl` (`docs/features/automations.md:91-92`) | what is written down |
| Changes › To recheck: the one place that lists what to read again, by concept, with the map's count line | `docs/features/change-briefing.md:42-58`; decision 11505f44 | where findings are shown; two new groups |
| The whole-vault check: cited paths that are gone with a likely new place, code changed after a document, area descriptions older than their contents | `src-tauri/crates/vault-validation/src/lib.rs:16-35`, `path_drift.rs:25-26` | the rules; one rule is new |
| The repair queue with an `executable` flag | `src-tauri/crates/ontology-graph/src/query/selection/maintenance_plan.rs:310-311` | read for counts; it holds no executable action on either vault today |
| Holding a background job under memory pressure and load, at background priority | `src-tauri/src/harness_improve/runtime/schedule.rs:61-71`, `src-tauri/src/system_calls/macos/mod.rs:18-26` | the paused state; the cost budget |
| A missed run catching up once | `docs/features/automations.md:121` | the "morning" in slice 1 |
| Atlas, not the agent, writing one line per concept, listing each, undo per concept, leaving a document a person changed | `docs/features/automations.md:144-158`; decision 9a543b1b | slice 2's write, record and undo |
| The revision of a file's exact bytes, compared at write time | `docs/specs/2026-12-16-mcp-write-revision.md:12-22`, `src-tauri/crates/mcp-server/src/tools/writes/write_guard.rs:387` | a person's edit wins, when Atlas writes |
| The built-in bge-m3 index and the local model connection | `src-tauri/Cargo.toml:196-202`, `src-tauri/crates/vault-index/src/vectors.rs:1-4`, `src-tauri/src/llm/local_endpoint.rs:7`, `src/shared/lib/llm-connection/tauri-secrets.ts:35` | slice 2 |

**What does not exist**

- Schedules run from a TypeScript clock while the app is open (`src/features/library-rounds/model/round-schedule.ts:31-39`), and "this redesign does not add a background service" (`docs/features/automations.md:180-181`).
- Nothing keeps the Mac awake: a search of `src-tauri/` and `src/` for power assertions, activity tokens and thermal state finds no line (searched 2026-12-16).
- The Ontology tab's default automation needs a coding agent (`docs/features/automations.md:51`).
- No rule reads the paths a document's text names; `path_drift` checks only the `path:` key.
- A concept's own panel says "Description is behind what this holds" (`messages/en/summaryFreshness.json`); no screen lists those concepts together.
- No run says what is new since the last one.

**Standing decisions.** fd3d1a37 and 0e82da66 forbid a scheduled pass that writes an ontology file; this slice writes none, so both stand. Harness › Improve's write-after-Keep rule (`.claude/rules/surface-exceptions.md`, the seventh) covers agent memory files and is not touched. No rule file changes in this slice.

## Patterns that already worked

| Pattern | Mechanism, and why it worked | How it fails | Borrowed | New here |
|---|---|---|---|---|
| Safe and unsafe fixes in a linter. Ruff, *The Ruff Linter: Fix safety* (read 2026-12-16), <https://docs.astral.sh/ruff/linter/> | Each rule's fix is classed once. "Ruff only applies safe fixes by default"; the rest need an explicit opt-in | One wrongly classed fix costs trust in every fix | A fix is classed per rule, in advance, by whether meaning is kept; an unmeasured rule is not "safe" | The class is earned by a count on real vaults |
| Wikipedia bot policy (read 2026-12-16), <https://en.wikipedia.org/wiki/Wikipedia:Bot_policy> | A bot is approved for a named task: harmless, useful, "does not consume resources unnecessarily", "performs only tasks for which there is consensus"; it runs "at a rate that permits review" | Floods of edits that change nothing a reader sees | An allowance names one exact task; no write that changes only form | The allowance belongs to one computer and one folder |
| Atlas's recheck (`docs/features/automations.md:129-160`, decision 9a543b1b) | The program writes one line, lists every concept, undoes one at a time, leaves what a person changed | Its commit rules hold it on the default branch | Slice 2 writes through it unchanged | A local model in place of a paid agent turn |
| Harness › Improve's background check (`docs/specs/2026-11-27-harness-self-improvement.md:136-169`, decision a5248290) | Runs without a press only at normal memory pressure and low load, at background priority; writes wait for a person | A busy Mac is never checked; a 24-hour deadline answers that | Both gates and the deadline | The result is a delta ("new since the last check"), not a standing list |

## Problem and alternatives

**The problem.** A map stops matching the code between two agent sessions, and nothing looks unless a person or an agent asks. On `docs/ontology` today, 54 of 84 concepts cite code that changed after their document. To recheck already lists those; what it cannot say is which of them are new this morning, and two kinds of true finding appear nowhere.

**Is "fix it automatically" the cause or a symptom?** A symptom. Atlas's writers already sort relation lists and rewrite links on a rename at the moment of writing, so a rule finds almost nothing left to fix. What remains needs reading, which is slice 2.

### The rules, measured

Run on 2026-12-16 with the built server (`validate_vault`, `maintenance_plan`) and a probe script, on `docs/ontology` (87 concepts, bound to this repository) and `samples/storefront` (125 concepts, no code). "Right" is my own reading of each item. The history column replays this repository's commits since 2026-05-01: 119 changes of a `path:` value, 54 of them repairs of a file that was already gone.

| Candidate | Rule | `docs/ontology` | storefront | Right | A false positive looks like | Verdict |
|---|---|---|---|---|---|---|
| Text names a deleted file (new rule) | a repository path written in the body that Git records as deleted | 6, in 2 concepts | 0 | 6 of 6 | a sentence that says the file was removed | **Listed** (new group) |
| Area description older than its contents | `summary_freshness` | 3 | 0 | 2 clear (4 concepts joined that the text never names); 1 not confirmed | concepts only left, so the text is still true | **Listed** (new group) |
| Code changed after the document | `evidence_drift` | 54 of 84 | not checked: no code | true as a fact; whether the text is wrong is unknown | a change the text never depended on | **Listed** (existing group); new ones marked |
| Cited file moved, unchanged | `path:` is gone; Git records one move of it at 100% similarity | 0 (history: 2) | 0 | 2 of 2 | none found | **Listed** with the new place. Could be fixed alone; not in this slice |
| Cited file moved and changed | as above, under 100% | 0 (history: 11) | 0 | 10 of 11 | `mcp/src/vault.mjs` went 99% to `doc-writes.mjs`; the writer chose `documents.mjs` | **Listed** with the place Git names |
| Cited file deleted | `path:` is gone; Git records no move | 0 (history: 41) | 0 | 41 of 41 as a fact | a shallow clone hides the move | **Listed** (existing "File gone") |
| Broken link between concepts | `dangling-graph-reference` | 0 | 0 | n/a | n/a | Not built: never seen; the answer is a guess or a deletion |
| Missing reverse relation | none | n/a | n/a | n/a | every case | **Dropped.** The meta-model stores one side and derives the other (`docs/ONTOLOGY-ATLAS-SPEC.md:420`) |
| Child and domain disagree; concept without a domain | child's `domain:` against the domain's lists | 0 | 0 | unmeasured | unknown | **Dropped:** a rule that never fired has no measured precision |
| Near-duplicate titles | equal after normalising, 2 edits apart, or 60% shared words | 0 | 0 | unmeasured | "Product search" and "Product detail" | **Dropped** |
| Relation list out of order | `non-canonical-graph-array` | 0 | 0 | n/a | n/a | **Dropped.** Order carries no meaning (`:478-481`); a fix would change form only |
| Section missing from a concept | `boundary-missing`, `uncertainty-missing` | 0 | 63 and 121 | true by rule | n/a | **Not listed.** 184 items on a 125-concept map is noise, and the answer is prose |
| "Not mapped yet" line differs from the measure | `not-mapped-line-mismatch` | 1 | 1 | 2 of 2 | n/a | **Dropped:** the line belongs to the agent's own bookkeeping |

Not counted as deleted-file mentions: 7 paths written relative to their module, 4 files Atlas creates at run time, and 1 partial path. The rule counts only a path Git itself records as deleted.

### The case against building this

1. Nothing here improves the map. It only looks, and the owner asked for a system that works.
2. Most of what it lists (54 of 59 rows) is already in To recheck.
3. A nightly "nothing new" can read as "the map is right", and structural health is not accepted meaning (`AGENTS.md:10`).

It is still worth a release because "what is new since yesterday" is what makes a 54-row list usable, because 9 true findings in 5 rows are shown nowhere today, and because the run record is the only way to learn how often a provable fix occurs outside this repository. What would show it failed is under Risks.

### Alternatives

| Way | Value | Cost | Why it lost or won |
|---|---|---|---|
| Status quo: an agent runs `validate_vault`; To recheck on open | Works here: every path whose file went was repaired within 1.1 hours | Someone must ask; no "new since"; two kinds of finding unseen | Lost for the person with no agent ready and for the daily reader of a long list |
| The existing agent check every six hours | Finds meaning, not only structure | Four agent turns a day; one proposal a run | Stays as it is; this is the free look beneath it |
| The check plus an automatic fix for a file moved unchanged | Atlas "does work" from day one | A second narrowing of fd3d1a37 and 0e82da66, a write path, undo and three more criteria, for a fix measured at zero. A fix also makes a document newer than its code (`docs/ONTOLOGY-ATLAS-SPEC.md:345`), which can turn "read this again" into "current" unread | Lost on the measurement; kept ready as Later, item 3 |
| Only the two new groups in To recheck, no schedule | Smallest | No "new since", no record, and nothing for slices 2 and 3 to extend | Lost; the groups still work without a schedule |
| Extend Harness › Improve, or a new screen | One place named "improve" | Harness is about the agent's instructions; a new screen is new learning | Lost: Automations owns schedules and Changes owns the list |
| **One Do block in Automations; findings in To recheck (chosen)** | A true delta each morning; the instrument for the later slices | One round kind, one rule, copy | Chosen |

## Flow

1. When the person opens Automations › Ontology and presses New automation, Atlas shows the chain *On a schedule → Check the map by fixed rules → Leave it for review*, every day at 03:00, with `builder.preview.checkMapReview` under it. The agent-run check stays one press away under Change block.
2. When they press **Allow and schedule**, Atlas saves the schedule and records its whole definition as allowed on this computer for this folder.
3. When the time comes while Atlas is open, or at the first minute the Mac is awake after it, Atlas checks every concept and shows `mapCheck.working` on the row. Under memory pressure or load it shows `mapCheck.paused` and goes on when both clear, or after 24 hours regardless.
4. When the run ends, Atlas appends one record and the row reads `mapCheck.summary`, `mapCheck.nothingNew` or `mapCheck.nothingFound`, with **Open Changes**. The rail tile rings only when something is new.
5. When the evidence is missing, the row says what was not compared: `mapCheck.noCode` for a folder with no code connection, `mapCheck.noGit` outside a repository. A file Git cannot date is never called deleted or moved.
6. When the person opens Changes, To recheck shows the existing groups and two new ones, *Names a file that is gone* and *Description is behind what it holds*. A row found for the first time by the last check carries *New since the last check*; a missing file whose move Git records reads `recheck.movedTo`.
7. When they press Pause, runs stop and the allowance stays. Remove forgets it; Settings › Privacy lists it and forgets it there too. The two new groups stay, because To recheck computes them when it opens.

**What is written down.** One record per run in `.ontology-atlas/rounds-ledger.jsonl`: times, concepts checked, CPU seconds, peak memory, and per finding the concept's id, the rule, and the path and commit that prove it. No document text is copied. The record never feeds the map: it only says which findings are new, and deleting it makes every finding new once.

### What a run may cost

| Resource | Budget for one run | Measured today | How it is measured |
|---|---|---|---|
| CPU | 30 CPU-seconds at background priority; stops and says so past 120 s of wall time | 6.6 to 6.7 CPU-seconds, 2.0 to 2.3 s wall, for 87 concepts with their Git history | process CPU time before and after, kept in the run record; `/usr/bin/time -l` in the test |
| Memory | 150 MB above the app's own | 94 to 97 MB peak for the whole server process | peak memory footprint, the same two ways |
| Energy | one run a night; wakes nothing and holds nothing awake | not measured | CPU-seconds as the proxy; Activity Monitor's Energy Impact during the installed-app walk |
| Disk | 64 KB a run; the last 90 runs kept | not built | size of the record in the test |

## States

| State | Web | macOS app |
|---|---|---|
| Never asked | Out of scope — the website opens no folder (`.claude/rules/surfaces.md`) | Ontology tab with no automation: the existing first-automation stage, whose action opens the chain of flow step 1. To recheck shows the two new groups without *New* marks |
| Off | Out of scope — same reason | Row state *Paused*, or *Off on this computer* with **Allow on this computer** (existing `state.paused`, `allowHere.*`) |
| Working | Out of scope — same reason | Row *Running* with `mapCheck.working` (12 of 87); the existing Stop; the rest of the app stays usable |
| Paused by load | Out of scope — same reason | `mapCheck.paused`; Stop; it resumes by itself |
| Nothing found | Out of scope — same reason | `mapCheck.nothingFound`, then `mapCheck.noCode` or `mapCheck.noGit` when one applies; the tile does not ring |
| Done, something new | Out of scope — same reason | `mapCheck.summary` with **Open Changes**; the tile rings until the row is read |
| Done, nothing new | Out of scope — same reason | `mapCheck.nothingNew` with **Open Changes**; the tile does not ring |
| Stopped (partial) | Out of scope — same reason | `mapCheck.stopped`; the last finished check stays the one "new" is measured from |
| Failed | Out of scope — same reason | `mapCheck.failed.folder`, `.git` or `.record`; **Run now** |
| Undone | Out of scope — same reason | Out of scope — this slice changes no file, so there is nothing to undo |
| Largest measured vault | Out of scope — same reason | 12,000 concepts (`mcp/README.md:645`): the same row. How To recheck draws a group of thousands of rows was not measured; criterion 8 covers the run only |

## Copy

Written into `messages/en/` and `messages/ko/`, in `automations.json` and `changeBriefing.json`; `messages/ja/` and `messages/zh/` carry the same keys, because the catalogue test requires equal keys in all four languages. Existing keys (`allowAndSchedule`, `runNow`, `state.*`, `allowHere.*`, `builder.block.leaveForReview`) are reused unchanged.

| Key | Where it appears | English |
|---|---|---|
| `automations.builder.block.checkMap.name` / `.hint` | Do block | Check the map by fixed rules / No agent and no AI. Atlas compares each concept with your files and Git. |
| `automations.builder.preview.checkMapReview` | What will happen | {cadence}, while Atlas is open, Atlas checks every concept against your files and Git by fixed rules and lists what is new under Changes, To recheck. No agent and no AI run, and nothing leaves this computer. No file changes. |
| `automations.mapCheck.defaultName` | schedule name | Check the map every night |
| `automations.mapCheck.outcome` | history column | Checked |
| `automations.mapCheck.summary` | row, history | 87 concepts checked: 2 new things to recheck, 59 in all. |
| `automations.mapCheck.nothingNew` | row, history | 87 concepts checked. Nothing new since the last check; 59 still to recheck. |
| `automations.mapCheck.nothingFound` | row, history | 125 concepts checked. Nothing to recheck. |
| `automations.mapCheck.noCode` | under the result | This folder is not connected to code, so Atlas checked only what the concepts say about each other. |
| `automations.mapCheck.noGit` | under the result | This folder is not in a Git repository, so Atlas could not compare any concept with the history of its code. |
| `automations.mapCheck.openChanges` | row action | Open Changes |
| `automations.mapCheck.working` | running row | Checking 12 of 87 concepts. This usually ends within a minute. You can keep working. |
| `automations.mapCheck.paused` | running row | Paused at 12 of 87: this computer is busy. Atlas goes on when it is free again. |
| `automations.mapCheck.stopped` | row, history | Stopped at 12 of 87. No file was changed, and the last finished check still stands. |
| `automations.mapCheck.failed.folder` | failed row | The folder could not be read, so nothing was checked. Check that the folder is where Atlas opened it, then press Run now. |
| `automations.mapCheck.failed.git` | failed row | Git did not answer ({detail}), so Atlas checked only what the concepts say about each other. Open Git to see what it reports, then press Run now. |
| `automations.mapCheck.failed.record` | failed row | The result could not be saved to {file}, so this check does not count. Check that the folder can be written, then press Run now. |
| `changeBriefing.recheck.namesGoneHeader` | To recheck group | Names a file that is gone · 2 |
| `changeBriefing.recheck.namesGone` | its rows | Its text names {path}, deleted on {date} |
| `changeBriefing.recheck.areaBehindHeader` | To recheck group | Description is behind what it holds · 3 |
| `changeBriefing.recheck.areaBehind` | its rows | Its concepts changed 19 days after its description was last written |
| `changeBriefing.recheck.movedTo` | a "File gone" row whose move Git records | File gone. Git shows it moved to {to} on {date} |
| `changeBriefing.recheck.newSinceCheck` | mark on a row | New since the last check |

## Edge cases

- **Zero concepts:** `nothingFound` with 0 checked. **One:** the same row, singular.
- **Largest measured, 12,000 concepts:** within the budgets above, or the run stops and says so.
- **First run:** every finding is new once, so the tile rings once; the second run is the first real delta.
- **Hangul:** a concept is named by its `display_ko` in Korean; a path is compared byte for byte as Git records it, so a Hangul file name in another Unicode form is "gone", never silently matched.
- **Folder moved, renamed or unreadable:** `failed.folder`; the allowance is keyed by the old path, so the moved folder is *Off on this computer*.
- **A person edits while the check runs:** the check reads each file once and writes none; the next run sees the edit.
- **Offline:** no difference; the run uses no network.
- **Not in Git:** `noGit`; only rules that need no history run. **A shallow clone:** a file Git cannot date is not listed as deleted.
- **A mention that is meant** ("`old.ts` was removed in March"): still listed; the row is a prompt to look, and it stops being new after one run.
- **Two schedules of this kind:** "new" is measured from the last finished check of either.

## Out of scope

- **Any automatic change to a concept:** measured at zero today; Later, items 1 and 3.
- **A press that repoints a concept at the file Git names:** it is a write with its own undo, and belongs with Later, item 3.
- **Dismissing a row for good:** a To recheck row offers only Open document and Show on map (`docs/features/change-briefing.md:55-56`), and one more state is not earned by five rows.
- **A system notification:** the rail tile is the only signal, as for every other schedule.
- **Checking while Atlas is closed, or keeping the Mac awake:** Later, item 2.

## Acceptance criteria

1. **The first real morning.** Given the installed app, built from this branch and started out of the owner's sight, with the check scheduled on this repository's `docs/ontology`, when the Mac is next awake after 03:00, then Run history holds one run, To recheck shows *Names a file that is gone* with Companion memories and LLM provider adapter, `git status` shows no changed file under `docs/ontology`, and the owner says in one sentence what Atlas did. *Checked by:* an installed-app walk recorded in the pull request.
2. **The new rule says only true things.** Given a fixture repository whose documents name a file Git deleted, a path relative to a module, a file never in Git, a file that exists, and a file whose deletion a shallow clone hides, when the check runs, then only the first is listed. *Checked by:* `src-tauri/crates/vault-validation/tests/named_file_gone.rs`.
3. **A move is named only when Git records it.** Given a cited file moved unchanged, one moved and edited, and one deleted, when the check runs, then the first two rows name the new place and the third reads "File gone". *Checked by:* the `path_drift` tests in `src-tauri/crates/vault-validation/`.
4. **"New" means new.** Given two runs over an unchanged folder, when the second ends, then its row reads `nothingNew` and the tile does not ring; given one more stale concept before a third run, then that row alone is marked and the count is 1. *Checked by:* `src/features/library-rounds/model/map-check-delta.test.ts`.
5. **Nothing changes and nothing leaves.** Given a run with the network denied and a marker planted in a document, when it ends, then it succeeded, every file outside `.ontology-atlas/` has the bytes it had, no line was added to `.ontology-atlas/llm-audit.jsonl`, and the marker is absent from the run record. *Checked by:* `src-tauri/src/automations/map_check/tests.rs`.
6. **The allowance.** Given a `rounds.json` that arrives with this check switched on, when the folder opens on a computer that never allowed it, then no run starts and the row shows *Off on this computer*. *Checked by:* `src/views/library/lib/rounds/round-allowance.test.ts`.
7. **Every state, in both languages.** Given the faked app runtime, when each state of the States table is driven, then the row shows the listed key in English and in Korean. *Checked by:* `tests/e2e/automations-map-check.spec.ts` and `pnpm ui:look`.
8. **Budgets and recovery.** Given a generated vault of 12,000 concepts with history, when the check runs, then it stays within 30 CPU-seconds and 150 MB or stops with `stopped`, and its record is under 64 KB; and when the app is killed mid-run, the next open shows the earlier finished check as the latest and no half-written record. *Checked by:* `src-tauri/src/automations/map_check/budget_tests.rs`.

**Outline of files and owners** (the slice-planner splits it): the rule and the move classes in `src-tauri/crates/vault-validation/` (Rust); the run and its record behind a bridge `src/shared/lib/automations/tauri-map-check.ts` and `src-tauri/src/automations/` (Rust); the round kind in `src/entities/library-round/`; the delta in `src/features/library-rounds/model/`; the block and row in `src/views/automations/`; the groups in `src/views/change-briefing/`; `docs/features/automations.md`, `docs/features/change-briefing.md` and the bridge roster in `.claude/rules/surfaces.md`.

## Risks

Assume it shipped and failed. The three likeliest reasons:

1. **The same list every morning, so the person stops looking.** *Action in this slice:* the row leads with what is new, and the tile stays quiet otherwise (criterion 4). *What shows failure:* after 30 nights on the owner's vault, Open Changes was pressed from the row on fewer than 3 mornings, or the owner cannot name one concept they reread because of it.
2. **"Nothing to recheck" is read as "the map is right".** *Action in this slice:* the result says what was compared and what was not (`noCode`, `noGit`), and no sentence says correct, healthy or verified. *Probe:* after a week, ask the owner what "Nothing to recheck" promises.
3. **The rules are noisy on maps we never saw.** Both measured vaults were written through Atlas's own writers. *Action in this slice:* the new rule counts only what Git records, with the four negative cases of criterion 2. *Probe:* run the check on two unfamiliar repositories' maps before release (`/ontology-field-trial`) and read every row.

## Later

Ranked. Items 1 to 3 change a map without a press; each needs its own spec, decision record and review.

**When Atlas starts to write, these hold for every item.**

- *The allowance* is this computer's approval of the schedule's exact definition for one folder: given once on **Allow and schedule**, asked again as **Allow and save** when an edit lets the schedule do more, kept on Pause, forgotten on Remove or in Settings › Privacy. A schedule that arrives with a cloned folder is off until allowed here.
- *What is written down:* per change, in the run record, the concept, the rule, the proof, the one value before and after, and the file's revision before and after.
- *A person's edit always wins.* A change is written only if the file still has the revision Atlas read (`docs/specs/2026-12-16-mcp-write-revision.md`). Undo is written only if the file still has the revision the change left; otherwise the file is left and named. A document with uncommitted changes is not touched, and a change a person undid is not made again.
- *Still asked every time:* deleting anything, and anything that leaves the computer.

1. **A small local model rereads what changed (slice 2; next once criterion 1 is observed).**
   - *Jobs, by measured need:* the 54 concepts whose code changed, one at a time, answering "still accurate", "out of date" or "cannot tell"; then the 6 deleted-file mentions.
   - *Rules that check it:* every sentence it quotes must be in the document and every code line in the diff, verbatim; an answer about a concept that was not sent is dropped; two passes must agree; a cut diff takes no "still accurate" (the recheck's rule).
   - *What is written:* only `evidence_checked`, by Atlas, through decision 9a543b1b's path with its undo, and only after the model's answers matched the last 20 verdicts a person or their coding agent gave in this folder. That number is a first guess; no model has been measured on this task. Prose is never written unattended.
   - *How work accumulates:* answers wait in one file under `.ontology-atlas/`, each keyed to the document's revision and its cited files' contents. An answer whose key no longer matches is dropped, so the file can be thrown away and asked again and is never read as the map.
   - *No model installed:* the block says so and links Agents › Models; the rules-only check keeps running. Atlas downloads no model.
   - *Models and licences* (each model's Hugging Face record, read 2026-12-16): Qwen3-4B and Qwen3.5-4B, Apache-2.0; SmolLM3-3B, Apache-2.0; Granite 4.0 Micro, Apache-2.0; Gemma 4 E2B, Apache-2.0; Phi-4-mini, MIT. Gemma 3 and 3n (Gemma terms, gated) and Llama 3.2 (its community licence, gated) are not named in copy. The model runs in the person's own runner over a loopback address, so Atlas ships no weights. The send needs a written exception shaped like the eleventh.
   - *Budget:* at most 25 concepts a night (the recheck's cap); only at normal memory pressure; the model's memory is the runner's, expected near 3 GB for a 4B model at 4 bits and not measured.
2. **Screen off (slice 3; next once slice 2 has more work than a morning catch-up finishes).**
   - *What macOS permits:* an app can hold `PreventUserIdleSystemSleep`, which keeps the system from idle sleep while the display sleeps; Apple's `IOPMLib.h` says it "will prevent the system from sleeping due to a period of idle user activity". Holding it also makes the app ineligible for App Nap, which would slow its timers (Apple, *Energy Efficiency Guide for Mac Apps: Extend App Nap*, 2016, <https://developer.apple.com/library/archive/documentation/Performance/Conceptual/power_efficiency_guidelines_osx/AppNap.html>).
   - *What is impossible:* working with the lid closed. Closing the lid is forced sleep, and "it is not possible to prevent forced sleep, only delay it" (Apple, *Technical Q&A QA1340*, 2014, <https://developer.apple.com/library/archive/qa/qa1340/_index.html>); the header repeats that "the system may still sleep for lid close, Apple menu, low battery". The one exception is Apple's closed-display mode, which needs power, an external display and an external keyboard and pointer (Apple Support article 117373, read only as a search excerpt). Working while Atlas is quit, or in Dark Wake, is also out: the assertion "has no effect if the system is in Dark Wake".
   - *The mode:* on power only; at most 2 hours a night, enforced by the assertion's own timeout; released at once on battery, when macOS reports a thermal state of fair or above (Apple, *Respond to Thermal State Changes*, 2016, <https://developer.apple.com/library/archive/documentation/Performance/Conceptual/power_efficiency_guidelines_osx/RespondToThermalStateChanges.html>), or when the person touches the Mac. The schedule clock moves from TypeScript to Rust. Reading the power source and holding the assertion need a written exception.
   - *Windows and Linux:* not offered at first. Each says in one line that the screen-off mode works on a Mac and that the nightly check still runs while the app is open. Their keep-awake calls were not verified today.
3. **Fix what has one right answer** — repoint a concept whose cited file Git shows moved at 100% similarity, only when its code had not changed since its document, listed and undone in one press. Next when 30 nights of run records, here or in a field trial, hold 5 or more such rows that stayed unrepaired overnight.
4. **Possible duplicates by meaning**, from the built-in bge-m3 index — next when a real vault shows two concepts for one thing; the two here show none.

## Owner question

The first release looks and lists; it changes no file, because the fix that fixed rules can prove was measured at zero. Ship slice 1 that way, with the first automatic change arriving in slice 2?

Recommended: yes. To reverse: build Later item 3 inside slice 1, which adds a decision record narrowing fd3d1a37 and 0e82da66 and about three acceptance criteria.

## Revisions

<!-- One line per change, newest last: what changed and why. An owner decision after the draft is a revision. A reversal of the spec's core is a new spec that names this one in `supersedes`. -->

- 2026-12-16: first draft.
