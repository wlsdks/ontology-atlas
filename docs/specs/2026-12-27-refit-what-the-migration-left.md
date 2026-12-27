---
title: "Refit: what the architecture change left weak"
doc_type: spec
status: draft
area: architecture
date: 2026-12-27
decisions: []
---

# Refit: what the architecture change left weak

## Decision

**The migration is closed; four refits follow it, each shippable alone.**

The slices of
[migration.md](../architecture/migration.md) built the structure: crates with checked borders, one door
for acts, every conversation in the person's own program. On 2026-12-27 an engineer who had not built it
tried it out at commit `570f3d555f` and called it sound, with three weak points. This plan mends those
three, and takes over what four finished slices still owed. Its steps are named `Refit-1` to `Refit-4`;
no new step gets an S number. Nothing here starts before the owner says so.

| What was judged | Level of 5 | Why |
|---|---|---|
| Data stays right | 4 | undeclared, ungranted and unlisted access was refused |
| Honest documents | 4 | failed rows are reported; a few lines were stale |
| Adding and removing a feature | 3 | a trial feature left 11 lines behind |
| Fit for a coding agent | 3 | refusals name the fix; 329 old commands stand beside 81 operations |
| Build after an edit | 3 | 4 s to the app; memory and CPU of the running app were not measured |
| How far one change spreads | 2 | median of 66 `feat` changes: 47.5 files in 10.5 places |

The levels are one engineer's judgement. The counts come from commands on that commit.

## The refits, in order

| Refit | Weak point | Done when |
|---|---|---|
| **Refit-1: one shape for a conversation** | Rust sends typed steps; the page turns them back into the old protocol's shape | no file under `src/` declares `rawInput` or `rawOutput`, and R6 reads 0 |
| **Refit-2: one name for each agent program** | seven Rust enums and four spellings; the guard sees one spelling | a planted `'codex'` fails the check, and one enum is left |
| **Refit-3: seats where features go** | 1 line was added to the feature list in 66 `feat` changes | the menu bar and Work each seat one real feature from its own folder |
| **Refit-4: what the terminal conversation owes** | approvals live in the page; a removal does not reach a running turn | R-TURN-14 and R-TURN-15 are enforced |

Refit-1 goes first: it deletes most, its files have just been renamed, and a bot in Rust (S22) cannot use
permission rules that live in the page. The first step of Refit-2 is small and can go at any time.

### Refit-1: one shape for a conversation

- **Today.** `src/features/agent-talk/model/talk/rows-of-talk.ts` turns `TalkLine` and `Step` into events
  with `rawInput: unknown`, and `use-talk-session.ts` keeps and patches a list of them. 42 shipped files
  used that event type. Eleven page files under `permissions/`, `round-scope.ts` and
  `judge-page-write.ts` still decide which asks need no card.
- **Do.** Draw the rows from `TalkLine` and `Step`; delete the event type; move the page's permission
  rules into the crate `turn-judge`.
- **Holds.** Every row, card and count looks as before. No stored talk changes shape.
- **Would prove it wrong.** A row needs something `Step` cannot say. Then `Step` gains that field; the old
  shape does not return.

### Refit-2: one name for each agent program

- **Today.** `compares_an_id` in `src-tauri/crates/agent-programs/tests/no_name_outside.rs` looks for
  `claude-acp` and `codex-acp` alone, so the 12 files of R12 are too few. A text search found 94 shipped
  files that name a program, some because only Claude Code has the feature.
- **Do.** First let the guard see every spelling, and commit the true list. Then put one enum with one
  wire spelling in `agent-programs` in place of the seven in `harness_scopes/paths.rs`,
  `machine-facts`, `agents-at-work`, `agent-programs` and `task_asks` (three).
- **Holds.** The stored ids `claude-acp` and `codex-acp` stay readable: people's folders hold them.
- **Would prove it wrong.** Adding a third program after this still edits more than six files outside its
  adapter.

### Refit-3: seats where features go

- **Today.** `Feature` has seats in Settings, the shell and the map. Features went to the menu bar, Work
  and the talk panel, which have none. Undo of a file write is itself a feature
  (`manual-write-undo`), so no other feature may use it, and eight hooks carry their own.
- **Do.** Add one seat by moving one real feature onto it, the menu bar or Work first. Move
  `manual-write-undo` down to `shared` or `entities`. Give a feature a way to ask a fact about its folder
  without widening `granted-vault`. In `small-features.md` name `useLiveFact`, and say that a widened seam
  goes with the feature.
- **Would prove it wrong.** Of the next ten small features fewer than five use a seat. Then the feature
  list is given up, and the documents stop calling it the way features are added.

### Refit-4: what the terminal conversation owes

Taken over from S18, S49, S50 and S52, which are built.

- A person's approval of a connector is kept in Rust and given by a press; today the page says so.
- A key's place names its folder, and a connector's relative arguments are judged.
- What a person takes away reaches a turn that runs (R-TURN-14), and nothing is written for a folder off
  the list (R-TURN-15).
- Pictures of an earlier talk are drawn again; sending while Claude Code works is walked in the built app.

## Left out

- **Cutting `confined-files`.** 68 of 93 crates depend on it, but a changed function rebuilt in 10.5 s.
- **A campaign against the 329 old commands.** One moves when its code is touched; no new one passes.
- **S17a and S20 to S23**, which wait for a number or a person, as their entries say.

## Each refit

One branch, one pull request, its numbers before and after with the same command, and no two at once.
Before the first of them, measure the running app's memory and CPU at rest, which this review did not.

## Revisions

- 2026-12-27: written after the review of `570f3d555f`, as the migration closed.
