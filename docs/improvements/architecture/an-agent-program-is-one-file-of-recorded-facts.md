---
title: "What an agent program does its own way is one file of recorded facts"
doc_type: improvement
status: current
area: agents
date: 2026-12-25
result: "not measured in time; Codex ran in 31 cases, and what differs is a fact in its file, not a change of the design"
---

# What an agent program does its own way is one file of recorded facts

## The problem

Claude Code and Codex speak the same protocol and behave differently. In the page, 21 files name one of them for
that reason, so a third program would mean finding them all. And what we knew of Codex came from reading:
[only Claude had been tried](../ways-of-working/a-real-agent-shows-what-a-stand-in-hides.md).

## What we did

Codex ran in 31 cases. Three questions decide what Atlas must do:

- **Does a change of mode hold for the running turn?** Not for Codex: it went on without asking until the turn
  ended, in 5 of 5 runs. Atlas now stops such a turn.
- **Does a refusal end the turn?** With Codex, yes. The conversation now says so.
- **Does it say when it rests?** Codex does.

The answers are facts in one file for each program, `claude.rs` and `codex.rs` in
`src-tauri/crates/agent-programs`. The conversation and the rule on writes ask for the fact and name no program;
a test fails if one does. A program nobody recorded gets the careful answer everywhere.

## What it saved

Not measured: no third program was added yet. The page's 21 files are still there.

## What we compared it with

Our own documents. They said, from the source of the program that connects Codex, that it may write in its
read-only mode without a card. In 14 runs that tried seven ways, nothing was written.

The 67 questions in the 53 recordings are read as the page reads them. Four differences lie where no recording
reaches; `migration.md` lists them.

## What it can miss, and when to go back

- Most cases ran once, with `codex-acp` 2.18.0, on one Mac. A new version needs new recordings.
- The new path is off by default, and a signed-in Claude was not tried through it.

Look again if a third program needs a rule and not only a fact.

## Where the idea came from

The plan asked for recordings of both programs before the move.

## Commits or pull requests

#5215 (the runs), #5255 (`d3f35b8aa8`: the files, the 67 questions). The tables:
`docs/architecture/turn-engine.md`, section 2.6. The 31 cases: `docs/architecture/migration.md`. Slice S16.
