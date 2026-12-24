---
title: "On Windows, a stop reaches everything that was started, and a save stays in its folder"
doc_type: improvement
status: current
area: desktop
date: 2026-12-22
result: "not measured; on Windows a stop left helper programs running, and Monitor said nothing it could not see"
---

# On Windows, a stop reaches everything that was started, and a save stays in its folder

## The problem

Three promises Atlas keeps on macOS were not kept on Windows:

- A Git command that took too long was ended, but a program it had started ran on. The same held for an
  agent.
- A save checked its path and then wrote by that path, so the two could differ. This was a security
  fault of the class check, then use.
- Atlas cannot list running programs there. Monitor drew the empty answer as "No agent is running".

## What we did

- Each program starts paused inside a job, a Windows group that ends as a whole, and runs only once it
  is in it (`machine-calls/src/job.rs`).
- A save opens the folder once, checks the open folder, and creates and renames inside it
  (`confined-files/src/held_folder.rs`).
- "Cannot see" became an answer of its own, and Monitor says it once.

## What it saved

Not measured. The tests start a program that starts another, and swap a folder during a save.

## What we compared it with

Windows has a command that ends a program and its children. It finds none once the parent is gone, which
is the case that matters.

## What it can miss, and when to go back

The review of the first version found the most here: an agent install that Stop could no longer end,
folders on a network share and long paths refused at every save, and a rename that failed while anyone
had the note open. All were fixed before the merge.

These tests cannot run on the Macs we work on. Their first run was the pull request's own CI. The
installed app was not tried on Windows.

## Where the idea came from

Our own reading of the code. Each part uses what Windows offers for the purpose.

## Commits or pull requests

Pull request #4888 (`4684fadd80`, `f67e619bd7`, `d815cffb3d`, `dd71cdc7c6`, `4672ddf5b2`, `8a60684214`).
Slices S27 and S26.
