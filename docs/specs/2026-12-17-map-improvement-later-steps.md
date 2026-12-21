---
title: Map improvement, the steps after the nightly check
doc_type: spec
status: draft
area: automations
date: 2026-12-17
decisions: [9a543b1b-a4d2-460d-b1f6-f7839d5480cd, fd3d1a37-534b-43dc-a885-e9193918e096, 0e82da66-48d2-44f1-a923-82857d7a3710]
---

# Map improvement, the steps after the nightly check

**In one minute.** `docs/specs/2026-12-16-atlas-improves-by-itself.md` builds step 1, a nightly check that changes no document. This file keeps what was decided and measured for the steps after it, so step 1's spec stays short. Nothing here is built from this file: each step gets its own spec, decision record and review first.

## Person and moment

The person and moment of step 1's spec. What changes is what they find in the morning: in step 2, concepts Atlas reread and marked still accurate, each listed and undone in one press.

## Today

None beyond step 1's spec — its Today table lists the parts these steps reuse: the recheck's write, record and undo (`docs/features/automations.md:129-160`, decision 9a543b1b), the revision compare (`docs/specs/2026-12-16-mcp-write-revision.md:12-22`), the local model connection (`src-tauri/src/llm/local_endpoint.rs:7`) and the built-in bge-m3 index (`src-tauri/Cargo.toml:196-202`). Nothing in the app keeps the Mac awake (searched 2026-12-16).

## Patterns that already worked

None beyond step 1's spec — the same four patterns apply, and the linter's rule decides step 3: a fix is applied alone only when its rule was measured right on real maps.

## Problem and alternatives

### When Atlas starts to write, these hold for every step

- **The allowance** is this computer's approval of a schedule's exact definition for one folder. It is given once on **Allow and schedule**, asked again as **Allow and save** when an edit lets the schedule do more, kept on Pause, and forgotten on Remove or in Settings › Privacy.
- **A write is a new kind or a new field of the schedule**, so its definition differs from step 1's and an update of Atlas never turns an allowance already given into permission to write.
- **What is written down** per change: the concept, the rule, the proof, the one value before and after, and the file's revision before and after.
- **A person's edit always wins.** A change is written only if the file still has the revision Atlas read. Undo is written only if the file still has the revision the change left; otherwise the file is left and named. A document with uncommitted changes is not touched, and a change a person undid is not made again.
- **Still asked every time:** deleting anything, and anything that leaves the computer.

### Step 2: a small local model rereads what changed

- **Jobs, by measured need:** the 54 concepts of `docs/ontology` whose code changed, one at a time, answering "still accurate", "out of date" or "cannot tell"; then the 6 mentions of deleted files.
- **Rules that check it:** every sentence it quotes must be in the document and every code line in the diff, verbatim; an answer about a concept that was not sent is dropped; two passes must agree; a cut diff takes no "still accurate" (the recheck's rule).
- **What is written:** only `evidence_checked`, by Atlas, through decision 9a543b1b's path with its undo, and only after the model's answers matched the last 20 verdicts a person or their coding agent gave in this folder. That number is a first guess; no model has been measured on this task. Prose is never written unattended.
- **How work accumulates without a second truth:** answers wait in one file under `.ontology-atlas/`, each keyed to the document's revision and its cited files' contents. An answer whose key no longer matches is dropped, so the file can be thrown away and asked again and is never read as the map.
- **No model installed:** the block says so and links Agents › Models; the nightly check keeps running. Atlas downloads no model.
- **Models and licences** (each model's Hugging Face record, read 2026-12-16): Qwen3-4B and Qwen3.5-4B, Apache-2.0; SmolLM3-3B, Apache-2.0; Granite 4.0 Micro, Apache-2.0; Gemma 4 E2B, Apache-2.0; Phi-4-mini, MIT. Gemma 3 and 3n (Gemma terms, gated) and Llama 3.2 (its community licence, gated) are not named in copy. The model runs in the person's own runner over a loopback address, so Atlas ships no weights. The send needs a written exception shaped like the eleventh in `.claude/rules/surface-exceptions.md`.
- **Budget:** at most 25 concepts a night (the recheck's cap), only at normal memory pressure. The model's memory is the runner's, expected near 3 GB for a 4B model at 4 bits and not measured.

### Step 3: screen off

- **What macOS permits.** An app can hold `PreventUserIdleSystemSleep`, which keeps the system from idle sleep while the display sleeps; Apple's `IOPMLib.h` describes it as stopping only the sleep that follows a stretch without user activity. Holding it also makes the app ineligible for App Nap, which would slow its timers (Apple, *Energy Efficiency Guide for Mac Apps: Extend App Nap*, 2016, <https://developer.apple.com/library/archive/documentation/Performance/Conceptual/power_efficiency_guidelines_osx/AppNap.html>).
- **What is impossible.** Working with the lid closed: closing the lid is forced sleep, and Apple states that a forced sleep can be delayed but never prevented (Apple, *Technical Q&A QA1340*, 2014, <https://developer.apple.com/library/archive/qa/qa1340/_index.html>). The header adds that closing the lid, the Apple menu's sleep and a low battery still put the system to sleep. The one exception is Apple's closed-display mode, which needs power, an external display and an external keyboard and pointer (Apple Support article 117373, read only as a search excerpt). Working while Atlas is quit, or in Dark Wake, is also out: the header says the assertion does nothing in Dark Wake.
- **The mode.** On power only; at most 2 hours a night, enforced by the assertion's own timeout; released at once on battery, when macOS reports a thermal state of fair or above (Apple, *Respond to Thermal State Changes*, 2016, <https://developer.apple.com/library/archive/documentation/Performance/Conceptual/power_efficiency_guidelines_osx/RespondToThermalStateChanges.html>), or when the person touches the Mac. The schedule clock moves from TypeScript to Rust. Reading the power source and holding the assertion need a written exception.
- **Windows and Linux.** Not offered at first. Each says in one line that the screen-off mode works on a Mac and that the nightly check still runs while the app is open. Their keep-awake calls were not verified.

### Fix what has one right answer, and name where a file moved

Replayed over this repository's commits since 2026-05-01 with Git's rename detection on: 119 changes of a `path:` value, 54 of them repairs of a file already gone, all within 1.1 hours of the file going (39 in one day's port from JavaScript to Rust).

| Class | In the history | Right | Verdict |
|---|---|---|---|
| Moved unchanged (100% similarity, one new place) | 2 | 2 of 2 | could be fixed alone, when the concept's code had not changed since its document |
| Moved and changed | 11 | 10 of 11: `mcp/src/vault.mjs` went 99% to `doc-writes.mjs`, the writer chose `documents.mjs` | listed with the place Git names |
| Deleted, no move | 41 | 41 of 41 as a fact | listed as gone |

Two things must come first. Every Git read in the app disables rename detection (`src-tauri/crates/hardened-git/src/repository.rs:289,352,392,424`), so this needs a new, reviewed Git read. And a fix makes a document newer than its code (`docs/ONTOLOGY-ATLAS-SPEC.md:345`), so it is allowed only on a concept whose code had not changed, or "read this again" becomes "current" unread.

## Flow

None — each step's flow is written in its own spec before it is built.

## States

| State | Web | macOS app |
|---|---|---|
| Every state | Out of scope — the website opens no folder | Out of scope — written in each step's own spec |

## Copy

| Key | Where it appears | English |
|---|---|---|
| None — no string is added for these steps yet | | |

## Edge cases

None — each step's own spec lists them.

## Out of scope

- **Building any of this from this file:** it records decisions and measurements only.

## Acceptance criteria

None — nothing is built from this file. Each step's spec carries its own, and the first of step 2 is a measured agreement rate for one named model.

## Risks

1. **Step 2's model is wrong in a way its quotes cannot show.** Probe: compare its verdicts with a person's on 50 concepts before any write is allowed.
2. **The screen-off mode drains or heats a Mac.** Design: power only, a 2-hour timeout, release at a fair thermal state.
3. **An automatic fix is rarer than its cost.** Probe: step 1's results, read after 30 nights.

## Later

1. Step 2, a small local model — next once step 1's first real morning is observed.
2. Step 3, screen off — next once step 2 has more work than a morning catch-up finishes.
3. The fix and the "moved to" rows — next when 30 nights of step 1's results hold 5 or more missing files that stayed unrepaired overnight.
4. Possible duplicates by meaning, from the built-in bge-m3 index — next when a real vault shows two concepts for one thing; the two measured vaults show none.

## Owner question

None — nothing here is built yet; each step asks its own question when it is specified.

## Revisions

<!-- One line per change, newest last: what changed and why. An owner decision after the draft is a revision. A reversal of the spec's core is a new spec that names this one in `supersedes`. -->

- 2026-12-17: first draft, moved out of `docs/specs/2026-12-16-atlas-improves-by-itself.md` after its review.
