---
title: "Build output nothing uses goes, by command or on one press"
doc_type: improvement
status: current
area: process
date: 2026-12-25
result: "one press gave back 68.7 GB in 25 s; the next build is slower, once"
---

# Build output nothing uses goes, by command or on one press

## The problem

Cargo, Rust's build tool, keeps every piece it built in a folder named `target`, one per worktree. On
2026-12-24 several agents filled the disk: no command started, and 14 of 65 checks failed for that alone.

Adding up file sizes misleads: 26 such folders added up to 571 GB but held 201. New worktrees start
with copies that share their disk blocks. Reading what each file holds alone showed it.

## What we did

- **By command** (2026-12-19): `pnpm worktrees:prune-builds` keeps what was built in the last seven days
  and all it was built against.
- **On a press** (2026-12-25), in Monitor › Resources, for every worktree. Step one takes `incremental`,
  the compiler's saved work, where nothing was compiled for 10 minutes. Step two takes the other build
  parts too, after an hour.

Atlas holds Cargo's locks while it deletes, and Cargo's notes go first. Cargo trusts a piece only with its
note, so a clear cut off halfway costs time and never a wrong program: real builds were right after stops at
274 points. With the notes last, 7 of 157 went wrong. The delete is in
`src-tauri/crates/confined-files/src/held_profile.rs`.

## What it saved

One try in the built app, 2026-12-25, 18-core Mac, 21 worktrees, 994 GB disk:

| | Measured | Why, and what shows it |
|---|---|---|
| Step one | Said about 65 GB; free space grew 68.7 GB (330.5 to 399.2) in 25 s | 13 `incremental` folders went, by the app's log; the amount is rounded down to 5 GB |
| Other build files | None of 1,259,611 missing | Step one touches only `incremental`; file lists before and after |
| Step two, stopped on purpose | 3.9 GB, one folder | Stop ends it after the folder being cleared; the log |
| First amount on screen | About 70 s, then 14 s | On 14 folders, four readers in place of one took 60 s to 22 s, and a higher priority took that to 8 s |

The app's test build after one edit, load 28 to 39, 3 runs each: 18 to 33 s with `incremental` kept, 103 to
116 s just after a clear, once. Processor time rose from 20 to 22 s to 100 to 110 s: the compiler does the
work again. From an empty profile it took 371 s (1 run).

The command removed 1,504 of 1,671 old pieces on one worktree, and the next build compiled nothing
(2026-12-19).

## What we compared it with

- `incremental` switched off: 117 and 232 s (load 32 and 52) on every edit, not once.
- Deleting only what stood idle for three hours: 9 GB, because agents build all the time.
- The Trash, which frees nothing until it is emptied, and `cargo clean`, which empties everything.

[Clearing finished worktrees](../ways-of-working/finished-work-leaves-the-disk.md) leaves work in progress
alone.

## What it can miss, and when to go back

- One Mac, one repository, one try, Cargo on macOS only. Step two never ran to its end, by choice: other
  sessions' next builds would have started over.
- Since 2026-12-25 it is automatic where a person picks an amount. In the built app, with three worktrees of a
  made-up project (2.0 GB of `incremental` each, unused for 3, 6 and 9 hours), 297.5 GB free and an amount of 300, the
  two longest unused went within 20 seconds, one at a time; at 301.1 GB it ended and the third stayed, because each folder
  is asked for again only while space is short. All three built again. One Mac and one try: whether space stays free
  over weeks is unknown. The plan's forecast, that the owner keeps the rule on, is read on 2027-01-31.
- "Unused" means "not compiled in". A review with real Cargo found builds that change only `deps` (1.95) or
  one `fingerprint` folder (1.100), so a folder just built in looked unused. Both now count; a new Cargo
  version can move this again.
- The command empties a worktree nobody built in for a week.

Go back if a clear takes a file Cargo does not make again or a folder in use, or if a build beside it gives a
wrong program.

## Where the idea came from

The project owner asked for a button after the disk filled. Cargo describes its
[build cache](https://doc.rust-lang.org/cargo/reference/build-cache.html). No code was taken.

## Commits or pull requests

- Command: branch `feat/seeded-worktrees`, up to `f33b5489eb`.
- Press: `1742b2a8e0` (delete), `a3da7f6118` (last use), `8d59a1a6ad` (reading). Tried in an app built from
  `94594f7d12`.
- Reasons: [the plan](../../specs/2026-12-25-build-output.md) and decision `031362b2`. The commit of this text
  lists the figures measured by hand.
