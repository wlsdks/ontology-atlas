---
title: Atlas improves a map by itself, starting with a nightly check by fixed rules
doc_type: spec
status: historical
area: automations
date: 2026-12-16
decisions: [1c8b10e1-3dc3-4905-b086-b50f9484c91a, fd3d1a37-534b-43dc-a885-e9193918e096, 0e82da66-48d2-44f1-a923-82857d7a3710, 9a543b1b-a4d2-460d-b1f6-f7839d5480cd, 11505f44-d4b1-4ec4-9c19-c22cd1567629, a5248290-ba9d-48ff-b4df-d6d713a6cea0]
---

# Atlas improves a map by itself, starting with a nightly check by fixed rules

**In one minute.** The owner asked for a system that improves a map without typing and without an AI connection. It comes in three steps; this spec builds only the first, and `docs/specs/2026-12-17-map-improvement-later-steps.md` holds the other two.

- **Step 1 (this spec).** A new Automations block, *Check the map by fixed rules*, runs once a night with no agent and no AI. It compares every concept with the files and their Git history, and **changes no document**.
- Its findings join Changes › To recheck as two new groups.
- Its row says how many findings are new since the last check, and the rail tile rings only then.

**Why step 1 only looks.** Run on both real vaults, the rules fix 0 documents and find 9 true things, in 5 concepts, that no screen lists. Replayed over 7.5 months of this repository's history, every cited path whose file went was repaired within 1.1 hours, so a nightly fix would have met none.

## Person and moment

1. **Who.** The core person of decision 1c8b10e1: a developer who hands changes to Claude Code or Codex and keeps a map of the project in the repository. Second, someone who keeps a map without coding agents and never opens Git.
2. **The moment.** Morning. Agents, or they themselves, changed code since they last looked. Before handing over the next change they want to know whether the map still matches and what to read again.
3. **What is observed.** Nothing about a person in this moment. The evidence is the owner's words of 2026-12-16 ("the system itself should be good enough to improve and do work on its own, without the person typing anything") and the measurements below. Criterion 1 captures the first real morning.
4. **What each person sees.**
   - *First time, in a code folder:* To recheck says no check has finished yet and offers **Schedule the nightly check**, which opens the block chain with one sentence on what it reads.
   - *Every day:* one line in Run history that leads with what is new. The rail tile rings only for something new.
   - *Non-developer:* a concept's name in their language, a file and a date. No slug, hash or rule name.
   - *Developer:* the same row; the branch is named when the last check ran on another one.
5. **For whom, and what Atlas is remembered for.** For the developer whose agents move code faster than the map follows. Atlas says where the map stopped matching the code since the last check, and never claims more than it compared.

## Today

Code lines are those of the 2.16.0 tree.

| Part | Where | Used here for |
|---|---|---|
| Schedules as When → Do → Then blocks, a row per schedule, Run now, Run history | `docs/features/automations.md:42-65` | the screen; one new Do block |
| A run with no agent turn | `docs/features/automations.md:83-84` | the precedent for a rules-only Do |
| This computer's allowance: the schedule's whole definition, per folder path | `src/shared/lib/connectors/machine-approvals.ts:12-14`; `roundFingerprint`, `src/entities/library-round/model/round-record.ts:258-270` | the allowance |
| One pass at a time: a running pass empties the due list and refuses Run now and Undo | `src/features/library-rounds/model/round-schedule.ts:37`, `src/views/library/lib/rounds/use-rounds-runner.ts:348,770,795` | why a busy computer delays the start instead of pausing a run |
| The ledger, one writer in TypeScript, the last 500 lines of every kind | `src/entities/library-round/model/round-ledger.ts:9,254` | one line per check |
| A schedule file with one unknown kind reads as malformed, and every schedule in it stops | `src/entities/library-round/model/round-record.ts:319,367` | why the check is saved in its own file |
| Dating paths in Git: 512 paths a call, the newest 3,000 commits that touch them | `MAX_DATED_PATHS`, `DATING_WINDOW_COMMITS` in `src-tauri/crates/source-scan/src/path_dating.rs` | the paged walk |
| `validate_vault`'s list of concepts whose code changed, cut at 50 rows | `src-tauri/crates/vault-validation/src/evidence_drift.rs:25,511-513` | not used: the check keeps every row |
| The recheck's own paging of that walk | `src/views/library/lib/rounds/recheck-candidates.ts:10,25-33` | the model for paging |
| Area descriptions behind their list of concepts, project and domain only; `ShortHistory` when history cannot tell | `src-tauri/crates/vault-validation/src/summary_freshness.rs:23,28-40` | one rule; `ShortHistory` rows are not findings |
| Every Git read asks for no rename detection | `src-tauri/crates/hardened-git/src/repository.rs:289,352,392,424` | why "moved to" is not in this step |
| Hidden and credential-named paths | `is_hidden_name`, `is_credential_name` in `src-tauri/crates/confined-files/src/private_names.rs:36,55` | paths the new rule never names |
| Changes › To recheck, by concept, with the map's count line | `docs/features/change-briefing.md:42-58`; decision 11505f44 | where findings are shown |
| The load gates of Harness › Improve's check | `src-tauri/src/harness_improve/runtime/schedule.rs:61-71`; decision a5248290 | when a check may start |
| A missed run catching up once | `docs/features/automations.md:121` | the "morning" |

**What does not exist.** No rule reads the paths a document's text names. A concept's own panel says "Description is behind what this holds" (`messages/en/summaryFreshness.json`), but no screen lists those concepts together. No run says what is new since the last one. A code folder's rail has no Automations tile (`docs/features/automations.md:13-17`).

**Standing decisions.** fd3d1a37 and 0e82da66 forbid a scheduled pass that writes an ontology file; this step writes none, so both stand, and no rule file changes. 9a543b1b is the write path step 2 will use.

## Patterns that already worked

| Pattern | Mechanism, and why it worked | How it fails | Borrowed | New here |
|---|---|---|---|---|
| Safe and unsafe fixes in a linter. Ruff, *The Ruff Linter: Fix safety* (read 2026-12-16), <https://docs.astral.sh/ruff/linter/> | Each rule's fix is classed once; "Ruff only applies safe fixes by default" | One wrongly classed fix costs trust in every fix | A rule that was never measured is not "safe" | The class is earned by a count on real vaults; none earned it |
| Wikipedia bot policy (read 2026-12-16), <https://en.wikipedia.org/wiki/Wikipedia:Bot_policy> | A bot is approved for one named task and "does not consume resources unnecessarily" | Floods of edits that change nothing a reader sees | An allowance names one exact task | It belongs to one computer and one folder |
| Atlas's recheck (`docs/features/automations.md:129-160`, decision 9a543b1b) | The program writes one line, lists every concept, undoes one at a time | Its commit rules hold it on the default branch | Its paging of the Git walk | No agent, no write |
| Harness › Improve's background check (`docs/specs/2026-11-27-harness-self-improvement.md:136-169`) | Starts without a press only at normal memory pressure and low load | A busy Mac is never checked; a 24-hour deadline answers that | Both gates and the deadline, applied to the start | The result is a delta, not a standing list |

## Problem and alternatives

**The problem.** A map stops matching the code between two agent sessions, and nothing looks unless a person or an agent asks. On `docs/ontology`, 54 of 84 concepts cite code that changed after their document. To recheck lists those, but cannot say which are new this morning, and two kinds of true finding appear nowhere.

**Cause or symptom?** "Fix it automatically" is a symptom. Atlas's writers already sort relation lists and rewrite links on a rename as they write, so a rule finds almost nothing left to fix. What remains needs reading, which is step 2.

### The rules, measured

Run on 2026-12-16 with the built server and a probe script, on `docs/ontology` (87 concepts, bound to this repository) and `samples/storefront` (125 concepts, no code). "Right" is my own reading of each item.

| Candidate | Rule | `docs/ontology` | storefront | Right | A false positive looks like | In step 1 |
|---|---|---|---|---|---|---|
| Text names a file that is gone | see below | 6, in 2 concepts | 0 | 6 of 6 | a sentence that says the file was removed | **Listed**, new group |
| Description behind its list of concepts | `summary_freshness`, `Behind` rows only | 3 | 0 | 2 clear (4 concepts joined that the text never names), 1 not confirmed | concepts only left, so the text is still true | **Listed**, new group |
| Code changed after the document | the dating walk, every row | 54 of 84 | no code to compare | true as a fact; whether the text is wrong is unknown | a change the text never depended on | **Counted**; To recheck already lists it |
| Cited file gone | `path:` not on disk | 0 | 0 | n/a | n/a | **Counted**; To recheck's "File gone" |
| Cited file moved (Git names the new place) | needs rename detection | 0 | 0 | history: 12 of 13 | a file split | **Not built**: every Git read disables rename detection, and neither vault has a row. Later, step 3 |
| Broken link, missing reverse relation, child and domain disagreeing, near-duplicate titles, list order | — | 0 each | 0 each | unmeasured | — | **Dropped**: never fired, or the meta-model derives it (`docs/ONTOLOGY-ATLAS-SPEC.md:420,478-481`) |
| Section missing from a concept | `boundary-missing`, `uncertainty-missing` | 0 | 63 and 121 | true by rule | — | **Not listed**: 184 items on 125 concepts is noise, and the answer is prose |

**The new rule, exactly.** A token is the text between spaces and backticks, or the target of a Markdown link (`[rules](src/a.ts)`). One in a document's body counts when all of these hold:

- it has at least two path segments and a file extension, after removing the marks around it (`(`, `[`, `<`, quotes and `*` before it; `)`, `]`, `>`, quotes, `*`, `.`, `,`, `:` and `;` after it) and a `:L12` or `:L12-L30` suffix;
- it is at most 256 bytes, does not start with `/`, and has no `..` or empty segment;
- no segment is a hidden or credential name (the two functions above): such a token is dropped before any Git call and appears in no result, record or log;
- no file is at that path under the repository root now, so a file deleted and added back is not gone;
- among the newest 3,000 commits that touch it, the newest one deleted it. A path Git never held, or one whose deletion lies outside that window or a shallow clone, is not a finding.

A file that a concept both cites and names in its text is one row, as a cited file that is gone.

Not counted on `docs/ontology` under this rule: 7 paths written relative to their module, 4 files Atlas creates at run time, 1 partial path.

**Tried on two unfamiliar repositories** (2026-12-17): 71 rows, none wrong. Neither map had a sentence that says a file was removed, so the false positive this rule expects is still untested.

### The case against building this

1. Nothing here improves the map. It only looks.
2. Most of what it counts (54 of 59 rows) is already in To recheck.
3. "Nothing to recheck" can read as "the map is right", and structural health is not accepted meaning (`AGENTS.md:10`).

It is still worth a release because "new since the last check" is what makes a 54-row list usable, because 9 true findings are shown nowhere, and because its records are the only way to learn how often a provable fix occurs on other people's maps.

### Alternatives

| Way | Value | Cost | Why it lost or won |
|---|---|---|---|
| Status quo: an agent runs `validate_vault`; To recheck on open | Works here | Someone must ask; no "new since"; two kinds unseen; the agent's list stops at 50 rows | Lost |
| The check plus an automatic fix | Atlas "does work" from day one | A narrowing of fd3d1a37 and 0e82da66, a write path and undo, for a fix measured at zero | Lost; kept as Later, step 3 |
| The two groups computed when To recheck opens, no schedule | Smallest | A second Git walk on every open; no "new since" | Lost |
| A new kind in `rounds.json` | One file | An older build on the same folder stops every schedule | Lost to the check's own file |
| **One Do block; the last finished check in one file; To recheck reads it (chosen)** | A true delta each morning | One rule, one paged walk, two small files | Chosen |

## Flow

1. When a person in a code folder opens Changes and no check has finished, To recheck shows `recheck.checkNone` with **Schedule the nightly check**. Pressing it opens Automations › Ontology on the chain *On a schedule → Check the map by fixed rules → Leave it for review*, every day at 03:00, with `builder.preview.checkMapReview`. New automation reaches the same chain.
2. When they press **Allow and schedule**, Atlas saves the schedule and records its whole definition as allowed on this computer for this folder.
3. When the time comes while Atlas is open, or at the first minute the Mac is awake after it, Atlas asks whether the computer is free: memory pressure normal, both load averages under half the cores, and Atlas open for 2 minutes. If not, the check does not start. It stays due, its row reads `mapCheck.waiting`, and other schedules, Run now and Undo go on. Once it has been due for 24 hours the load no longer holds it, but memory pressure above normal and the first 2 minutes after the app opens still do. Run now starts at once.
4. When it starts, the row reads `mapCheck.working` and the check runs to its end. One measure stops it: 5 minutes of wall time (`mapCheck.overTime`). Stop works as for every pass. Pausing or removing the schedule, taking back its permission and leaving the folder stop it too; a run stopped by leaving its folder stays due there and starts when that folder is next open.
5. When Git does not answer, when the run is stopped or over time, or when there are concepts and none could be compared, nothing is kept: the row says so (`failed.git`, `stopped`, `overTime`, `nothingCompared`) and the last finished check stays the one "new" is measured from.
6. When the run ends, Atlas replaces the last finished check's file, appends one ledger line, and the row reads `mapCheck.summary`, `nothingNew` or `nothingFound` with **Open Changes**. `mapCheck.notDated` follows when some concepts could not be compared, `partlyListed` when a folder was not read, `noCode` when no concept cites code, `otherBranch` when the last check ran on another branch. Outside a Git repository the row is `mapCheck.noGit` alone.
7. When the person opens Changes, To recheck reads the two new groups from the last finished check's file, under `recheck.checkFrom`. A finding new in that check carries *New since the last check*.
8. When they press Pause, runs stop and the allowance stays. Remove forgets it; Settings › Privacy lists it and forgets it there too. The two groups stay as the last finished check left them.

### What is counted, kept and compared

- **Compared.** A concept counts as compared only when its document and every file it cites were read and dated. The others are counted in `notDated` and named in `leftOut`, at most 5,000 slugs: no date in Git, a commit at which a shallow clone ends, an old text a partial clone does not have, a note that cannot be read, or a cited folder that changed after the document, since which of its files matter is not said. Such a concept keeps a finding that does not rest on what is missing. The walk is paged 512 paths at a time and every row is kept. Compared plus not dated equals the concepts with a kind the rules read and the notes that could not be read.
- **Partly listed.** `partlyListed` says a folder was not read that a person may have meant to be: too deep, past the walk's number of files, or refused by the system. A folder the walk skips on purpose (build output, dependencies, dot folders) does not set it.
- **New.** A finding is new when the last finished check compared its concept and did not list it, or when its change is dated after that check. A finding of a concept in that check's `leftOut` without a later date is not called new. On the first check every finding is new. When nothing can be called new for this reason, or the last check cannot be read, the row is `newUnknown`.
- **A finding's identity** is the concept's id, the rule and the path. The commit is not part of it, so a rebase or a new commit on the same file makes nothing new.
- **The last finished check** is one file, `.ontology-atlas/map-check-result.json`, replaced whole by a rename: when it ran, the branch, the counts, and each finding's identity, date and, for a description, days behind. At most 5,000 findings; past that it keeps the counts, the first 5,000 and a flag, the row adds `mapCheck.tooMany`, and nothing is marked new.
- **The ledger line** is written by the TypeScript runner, the ledger's one writer: the counts and the identities of at most 50 new findings. Rust returns the result and writes no file.
- **"In all"** is To recheck's own total, from the function its count line uses, with the two new groups added.
- **A branch switch** changes the findings, because the files differ. Findings the other branch did not have are marked new, which is true of "since the last check", and `otherBranch` names the branch so it is not read as overnight change.
- **The schedule** is saved in its own file, `.ontology-atlas/map-check-schedule.json`, in the shape of a schedule record with the kind `mapCheck`. `rounds.json` is never given a kind an older build cannot read.

### What a run may cost

| Resource | Budget | Measured (2026-12-16 and 12-17) | How it is measured |
|---|---|---|---|
| Time | stops at 5 minutes of wall time | 2.0 to 2.3 s for 87 concepts; one 512-path page of the walk 0.77 s; the new rule's own walk for 29 missing paths 0.14 s. About 47 pages, near 36 s, for 12,000 concepts by extrapolation | wall time in the ledger line; criterion 8 |
| CPU | no stop; reported | 6.6 to 6.7 CPU-seconds for the whole check without the new rule | process CPU time before and after, in the ledger line |
| Memory | 150 MB above the app's own, plus Git's own process | 94 to 97 MB for the server process; 48 to 50 MB for Git | peak footprint in criterion 8 |
| Energy | one run a night; wakes nothing, holds nothing awake | not measured | CPU-seconds as the proxy; Energy Impact during the installed-app walk |
| Disk | result file at most 2 MB; one ledger line under 8 KB | not built | file sizes in criteria 4 and 5 |

## States

| State | Web | macOS app |
|---|---|---|
| Never asked | Out of scope — the website opens no folder (`.claude/rules/surfaces.md`) | To recheck: `recheck.checkNone` with **Schedule the nightly check**. Automations: the existing first-automation stage |
| Off | Out of scope — same reason | Row *Paused*, or *Off on this computer* with **Allow on this computer** (existing `state.paused`, `allowHere.*`) |
| Waiting to start | Out of scope — same reason | `mapCheck.waiting`; Run now starts it; every other schedule runs |
| Working | Out of scope — same reason | Row *Running* with `mapCheck.working`; the existing Stop |
| Nothing found | Out of scope — same reason | `mapCheck.nothingFound`, only when at least one rule compared at least one concept |
| Nothing could be compared | Out of scope — same reason | `mapCheck.noGit` outside Git, `nothingCompared` inside it; never "nothing to recheck"; the earlier result stands |
| Done, something new | Out of scope — same reason | `mapCheck.summary` with **Open Changes**; the tile rings until read |
| Done, nothing new | Out of scope — same reason | `mapCheck.nothingNew`; the tile does not ring |
| Partial | Out of scope — same reason | the result row, then `mapCheck.notDated`, `partlyListed`, `noCode` or `tooMany`; To recheck adds `recheck.checkPartial` or `checkPartlyListed` |
| Stopped or over time | Out of scope — same reason | `mapCheck.stopped` or `overTime`; the earlier result stands |
| Failed | Out of scope — same reason | `mapCheck.failed.folder`, `.git` or `.record`; **Run now**. To recheck: `recheck.checkFailed` |
| Reading | Out of scope — same reason | To recheck: `recheck.checkReading` in place of the two groups |
| Largest measured vault | Out of scope — same reason | 12,000 concepts (`mcp/README.md:645`): the same row. How To recheck draws thousands of rows was not measured |

## Copy

Written into `automations.json` and `changeBriefing.json` under `messages/en/`, `ko/`, `ja/` and `zh/`. Existing keys (`allowAndSchedule`, `runNow`, `state.*`, `allowHere.*`, `builder.block.leaveForReview`) are reused unchanged.

| Key | Where it appears | English |
|---|---|---|
| `automations.builder.block.checkMap.name` / `.hint` | Do block | Check the map by fixed rules / No agent and no AI. Atlas compares each concept with your files and Git. |
| `automations.builder.preview.checkMapReview` | What will happen | {cadence}, while Atlas is open, Atlas compares every concept with your files and Git by fixed rules and lists what is new under Changes, To recheck. No agent and no AI run, and nothing leaves this computer. No document changes. |
| `automations.mapCheck.defaultName`, `.outcome` | schedule name, history column | Check the map every night / Checked |
| `automations.mapCheck.summary` | row | 84 concepts compared: 2 new things to recheck, 59 in all. |
| `automations.mapCheck.nothingNew` | row | 84 concepts compared. Nothing new since the last check; 59 still to recheck. |
| `automations.mapCheck.nothingFound` | row | 84 concepts compared. Nothing to recheck. |
| `automations.mapCheck.notDated` | under the row | 3 concepts could not be compared. |
| `automations.mapCheck.partlyListed` | under the row | Some folders were not read, so any concepts in them were not compared. |
| `automations.mapCheck.nothingCompared` | row | None of the concepts could be compared, so this check does not count. |
| `automations.mapCheck.newUnknown` | row | 84 concepts compared; this check found 59 to recheck. The last check could not be read or left something out, so Atlas cannot say which are new. |
| `automations.mapCheck.noCode` | under the row | This folder is not connected to code, so Atlas compared only each area's description with its list of concepts. |
| `automations.mapCheck.noGit` | row | This folder is not in a Git repository, so nothing could be compared. |
| `automations.mapCheck.otherBranch` | under the row | The last check ran on {branch}, so “new” compares that branch with this one. |
| `automations.mapCheck.tooMany` | under the row | More than 5,000 things were found, so Atlas counted them without marking which are new. |
| `automations.mapCheck.openChanges` | row action | Open Changes |
| `automations.mapCheck.waiting` | row | Waiting to start: this computer is busy right now. The check starts when it is free. |
| `automations.mapCheck.working` | row | Checking the map. This usually ends within a minute. You can keep working. |
| `automations.mapCheck.stopped` | row | Stopped before it finished, so this check does not count. No document was changed, and the last finished check still stands. |
| `automations.mapCheck.overTime` | row | Stopped after 5 minutes, before it finished, so this check does not count. No document was changed. Press Run now to try again. |
| `automations.mapCheck.failed.folder` | row | The folder could not be read, so nothing was checked. Check that the folder is where Atlas opened it, then press Run now. |
| `automations.mapCheck.failed.git` | row | Git did not answer ({detail}), so nothing was compared and this check does not count. Open Git to see what it reports, then press Run now. |
| `automations.mapCheck.failed.record` | row | The result could not be saved to {file}, so this check does not count. Check that the folder can be written, then press Run now. |
| `changeBriefing.recheck.namesGoneHeader`, `.namesGone` | group, its rows | Names a file that is gone · 2 / Its text names {path}, deleted on {date} |
| `changeBriefing.recheck.areaBehindHeader`, `.areaBehind` | group, its rows | Description is behind what it holds · 3 / Its list of concepts changed 19 days after its description was last written |
| `changeBriefing.recheck.newSinceCheck` | mark on a row | New since the last check |
| `changeBriefing.recheck.checkFrom` | above the two groups | From the check of {date} |
| `changeBriefing.recheck.checkNone`, `.scheduleCheck` | To recheck, no finished check | No check has finished in this folder yet, so files that are gone and descriptions that fell behind are not listed here. / Schedule the nightly check |
| `changeBriefing.recheck.checkReading` | To recheck | Reading the last check… |
| `changeBriefing.recheck.checkFailed` | To recheck | The last check's result could not be read. Open Automations and press Run now. |
| `changeBriefing.recheck.checkPartial` | To recheck | 3 concepts could not be compared in that check. |
| `changeBriefing.recheck.checkPartlyListed` | To recheck | Some folders were not read in that check, so any concepts in them were not compared. |

## Edge cases

- **Zero concepts, or one:** `nothingFound` with that count, only inside a Git repository; otherwise `noGit`. One concept that could not be compared is `nothingCompared`.
- **12,000 concepts:** every one is compared or counted as not compared, within 5 minutes, or the run stops and keeps nothing.
- **First run:** every finding is new once; the second run is the first real delta.
- **An older build of Atlas opens the folder:** it reads `rounds.json` as before, because the check lives in its own file. It never runs the check and does not show it. Its 500-line ledger keeps check lines it does not draw.
- **Two Atlas apps on one folder:** each needs its own allowance. Either may run the check; the result file is replaced whole, so the later finish wins and the other's "new" is measured from it. Both append their own ledger line.
- **A branch switch, a rebase, a pull:** see "A branch switch" above; identities hold no commit.
- **Hangul:** a concept is named by its `display_ko`; a path is compared byte for byte as Git records it.
- **Folder moved or unreadable:** `failed.folder`; the allowance is keyed by the old path, so the moved folder is *Off on this computer*.
- **A person edits during the check:** the check reads each file once and writes no document.
- **Offline:** no difference. **A shallow clone:** its oldest commit looks as if it had added every file, so that commit dates nothing. A concept, a cited file or a description that is no newer than it is not compared, and with one commit nothing is. `validate_vault`, the map and To recheck's own Git read follow the same rule.
- **A repository Git refuses**, as on a drive another account wrote: `failed.git` with Git's words, never `noGit`, whenever a `.git` lies at the folder or above it.
- **Quitting Atlas during a check:** the check stops and its Git with it; nothing is kept.
- **A mention that is meant** ("`src/old/thing.ts` was removed in March"): listed once as new, then only as a standing row.

## Out of scope

- **Any automatic change to a concept**, and **naming the file a missing one moved to:** `docs/specs/2026-12-17-map-improvement-later-steps.md`.
- **Dismissing a row for good:** a To recheck row offers only Open document and Show on map (`docs/features/change-briefing.md:55-56`), and five rows do not earn one more state.
- **A system notification:** the rail tile is the only signal, as for every schedule.
- **A step-by-step count while running:** a run of seconds does not need one, and a paused state no longer exists.

## Acceptance criteria

1. **The first real morning.** Given the installed app built from this branch, started where the owner does not see it, with the check scheduled on this repository's `docs/ontology`, when the Mac is next awake after 03:00, then Run history holds one check, To recheck shows *Names a file that is gone* with Companion memories and LLM provider adapter, `git status` shows no change under `docs/ontology`, and the owner says in one sentence what Atlas did. *Checked by:* an installed-app walk recorded in the pull request.
2. **The new rule says only true, safe things.** Given documents that name a deleted file, the same file with `:L12-L30` and a trailing full stop, a module-relative path, a file never in Git, an existing file, a file deleted and added back, `secrets/.env`, a path with `..`, one starting with `/`, and a 300-byte token, when the rule runs, then exactly the first two are findings, on one path, and `.env` appears nowhere in the result. *Checked by:* `src-tauri/crates/vault-validation/tests/named_file_gone.rs`.
3. **Counts are true.** Given 600 concepts citing 700 files, 120 of them changed after their document and 3 undatable, when the check runs, then it returns 120 rows, compared is 597 and not dated is 3. *Checked by:* `src-tauri/crates/vault-validation/tests/every_changed_concept.rs`.
4. **"New" means new.** Given a finished check and a second over the same findings at other commits, then nothing is new; given one more finding, exactly it is new; given a stopped run or one where Git failed, the result file is byte for byte unchanged; given 5,001 findings, the flag is set and nothing is new; given another branch, the result names it. *Checked by:* `src/features/library-rounds/model/map-check-delta.test.ts`.
5. **Nothing changes, nothing leaves, one ledger writer.** Given a run with the network denied and a marker planted in a document, then every file but the result file and the ledger has its earlier bytes, the Rust command wrote no file, no line was added to `.ontology-atlas/llm-audit.jsonl`, the ledger gained one line under 8 KB, and the marker is in neither. *Checked by:* `src-tauri/src/automations/map_check/tests.rs` and `src/views/library/lib/rounds/map-check-pass.test.ts`.
6. **It waits to start and never blocks.** Given a busy computer or an app opened under 2 minutes ago, when the check is due, then it is not started, stays due, and another due schedule runs; given 24 hours due, it starts under load but not under memory pressure; given a `map-check-schedule.json` that arrives with the folder, it is *Off on this computer*; and saving a check leaves `rounds.json` byte for byte unchanged. *Checked by:* `src/features/library-rounds/model/round-schedule.test.ts`, `src/views/library/lib/rounds/round-allowance.test.ts`, `src/entities/library-round/model/round-store.test.ts`.
7. **Every state says only what ran, in four languages.** Given the faked app runtime, when each row of the States table is driven, then the listed key shows in en, ko, ja and zh; outside Git the row is `noGit` and never `nothingFound`; a `ShortHistory` row is not listed; and "in all" equals the total To recheck shows. *Checked by:* `tests/e2e/automations-map-check.spec.ts` and `src/views/change-briefing/model/recheck.test.ts`.
8. **The largest vault, and recovery.** Given 12,000 generated concepts with history, when the check runs, then compared plus not dated is 12,000 and it ends within 5 minutes, or it stops with `overTime` and the result file is unchanged; and when the process is killed mid-run, the earlier result file is whole. *Checked by:* `src-tauri/src/automations/map_check/largest_vault.rs`, run by `pnpm test:desktop:runtime`.

## Risks

Assume it shipped and failed. The three likeliest reasons:

1. **The same list every morning, so the person stops looking.** *Action:* the row leads with what is new and the tile is quiet otherwise (criterion 4). *What shows failure:* after 30 nights on the owner's vault, Open Changes was pressed from the row on fewer than 3 mornings, or the owner cannot name one concept they reread because of it.
2. **A result is read as more than was compared.** *Action:* every result names what was not compared (`notDated`, `noCode`, `noGit`), and no sentence says correct, healthy or verified (criterion 7). *Probe:* after a week, ask the owner what "Nothing to recheck" promises.
3. **The rules are noisy on maps we never saw.** Both measured vaults were written through Atlas's own writers. *Action:* the new rule's ten cases in criterion 2. *Probe:* run the check on two unfamiliar repositories' maps before release (`/ontology-field-trial`) and read every row.

## Later

Detail, rules for writing, and sources: `docs/specs/2026-12-17-map-improvement-later-steps.md`.

1. **A small local model rereads what changed** — next once criterion 1 is observed.
2. **Screen off** — next once step 2 has more work than a morning catch-up finishes.
3. **Fix what has one right answer, and name where a file moved** — next when 30 nights of results hold 5 or more missing files that stayed unrepaired overnight.
4. **Possible duplicates by meaning** — next when a real vault shows two concepts for one thing.

## Owner question

None. The lead decided on 2026-12-17 that step 1 looks and lists and that the first automatic change arrives with step 2. To reverse: build Later item 3 inside step 1, which needs a decision record narrowing fd3d1a37 and 0e82da66.

## Revisions

<!-- One line per change, newest last: what changed and why. An owner decision after the draft is a revision. A reversal of the spec's core is a new spec that names this one in `supersedes`. -->

- 2026-12-16: first draft.
- 2026-12-17: after the independent review. The check counts only dated concepts and keeps every row; it waits to start under load instead of pausing; "moved" rows and the automatic fix left this step; the ledger keeps one writer and the last finished check lives in its own file; copy claims only what ran; To recheck reads the two groups from that file; the new rule's path handling and history window are stated; the schedule lives in its own file so an older build keeps running; Later moved to its own file.
- 2026-12-17: after a second independent review. What a shallow or partial clone, an unreadable note or a cited folder cannot say is counted as not compared; a repository Git refuses is a failure, not "no Git"; an overdue check still waits for memory and the app's first minutes; quitting ends the check; a folder that was not read is said. The concepts left out are named, so "new" is claimed only against a check that compared the concept; a check that compared nothing is kept as no check (`nothingCompared`); a run stopped by leaving its folder stays due there. The new rule reads brackets, quotes and link targets, and the trial on two unfamiliar repositories is recorded.
- 2026-12-19: status set to historical. Step 1 built: src-tauri/src/automations/map_check.rs and crates/vault-validation map_check.rs; later steps live in map-improvement-later-steps.
