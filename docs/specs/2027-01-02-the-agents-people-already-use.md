---
title: "The agents people already use, inside Atlas"
doc_type: spec
status: draft
area: agents
date: 2027-01-02
decisions: []
---

# The agents people already use, inside Atlas

## Decision

**A person hands a task to any agent they already use in their terminal, and manages it in Work.**
Codex is the first after Claude Code; another one takes the same seat later. The owner asked for it on
2027-01-02, as far as no policy stands against it. The choice of Codex reaches `main` only once the owner
has said so, with what is known of OpenAI's terms
([research](../research/2027-01-02-may-atlas-open-the-persons-codex.md)).

**Who and when.** Somebody who works with Codex in a terminal and opens Work to hand over the next piece.
Today Atlas opens that terminal for them, but the task list, the questions, the end news, the checks that ran,
the undo and the ticket follow Claude Code alone. How many people want this was not measured.

## Rules

1. **Nothing of theirs changes.** Sign-in, settings, model and permissions are those of their terminal. Atlas
   never reads, keeps or sends a sign-in, and passes no option that skips approvals, the sandbox or Codex's
   question about hooks.
2. **Only what is installed is offered**, by its name in text. No new place shows its mark.
3. **A task remembers its program.** Each later step asks that program, never "is it Codex?". Where a program
   cannot do something, the screen says so; it does not show an empty place.
4. **A program whose conversation Atlas cannot follow still starts**, in its terminal, and the task says that
   questions and results are not known.
5. **A kept task of a program this build does not know stays** on the disk and is named as unknown.

## Left out, and why

| Left out | Why |
|---|---|
| Several Codex accounts, and changing between them | A task needs none, and their terms were not read |
| Skipping approvals or the sandbox | Less safe; the person's own settings decide |
| A kept version of the rules | Codex has no way to be given one |
| Its mark | The brand rules were not read |
| A third program | The seat is proven with a made-up one |
| A list of models in the new-task box | The person's settings name it. **But** a start names a model the account has where the settings name one it lacks, as in a panel: without it every message failed (2026-12-28) |

## Slices

| Slice | What | Seen by a person |
|---|---|---|
| 1 | The guard finds a program's name in every spelling; the true list is committed | no |
| 2 | `started-work` keeps the program of each task; start, continue, end and come back go by it | no |
| 3 | Questions, end news, checks seen, undo and the ticket go by it; "not Codex, so Claude Code" goes | no |
| 4 | The choice, names and states on the page, in four languages, with its documents | yes |

**First in slice 2:** whether Codex asks about trust anew in each new worktree. If it does, every task begins
with a question, and the owner hears of it before slice 4 is drawn.

## Done when

1. A made-up third program starts, ends and comes back after a restart, with at most six files edited outside
   its own.
2. The time to start a task and to read the list of tasks with Claude Code is no longer than before, in the same
   conditions.
3. With a stand-in for Codex: start, a question, continue, a restart of Atlas, undo, signed out, and not
   installed each end in a state that says what is so. Each main action is done twice in the app.
4. An independent review of what starts the program finds nothing open.
5. The owner's own Codex does one small task, with its own question about hooks answered by them. Only they can
   prove that.

## Revisions

- 2027-01-02: first written. The plan told to the owner was wrong about models: they were
  left out whole, though a start without it had already failed once.
- 2027-01-02, slice 2, trust: in Codex's source (`rust-v0.180.0`, read and not run) the trust of a folder is asked
  once for the repository a worktree belongs to (`config/src/loader/mod.rs`, `git-utils/src/trust.rs`), and the
  trust of hooks goes by the event, its place and the command, not by the folder. So a new task should ask nothing
  again. Only the owner's own Codex can prove it.
- 2027-01-02, slice 2, a limit: Codex tells the name of its conversation through its hooks alone. Where the person
  lets it run without trusting them, or starts it through a script of their own, which is handed none, Atlas never learns the name, and Continue begins a new conversation in the same
  folder. Slice 4 says so on the page before the press.
- 2027-01-02, slice 2, models: where the person's settings name a model their account lacks, a task begins with
  another one their Codex offers, as a chat does. Asking takes up to eight seconds, and End works meanwhile.
- 2027-01-02, slice 3, the limit of slice 2 is gone for most: where no hook told the name, Atlas finds the
  conversation in Codex's own files, by the task's folder and start, as the person continues the task or opens
  it. Orca finds its sessions that way too. A new conversation begins only where Codex kept none, or keeps them
  in a folder the person moved with `CODEX_HOME`. What stays unknown without hooks is what happens while it
  runs: its questions, its end and its tests.
- 2027-01-02, slice 4: the page asks each agent's own record (`AGENT_PROGRAMS`) what it may offer: an account of
  its own, a question about hooks, a mark. The owner let the choice go to `main` with the terms unread, under the
  conditions in `docs/research/2027-01-02-may-atlas-open-the-persons-codex.md`. Codex keeps one plain mark all over
  Work; the one of its maker that older screens draw is left for the owner. README says that tasks go to Claude Code alone and changes with the
  release that carries this.
