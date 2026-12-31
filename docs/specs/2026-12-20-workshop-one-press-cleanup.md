---
title: "Workshop: clean up merged work in one press"
doc_type: spec
status: draft
area: git
date: 2026-12-20
decisions: [1607f967-22e7-4ab8-bed4-f093d20786b2]
---

# Workshop: clean up merged work in one press

**In one minute.** Workshop (`/work-status`) gets a **Clean up merged** button in its header. One
press fetches origin, removes every worktree and local branch whose head `origin/main` already
holds and from which nothing can be lost, and shows each removal in a dialog in the middle of the
screen. Anything it keeps stays listed, grouped by reason, and **Put back** restores what it
removed. Only the first press on a Mac asks first. This builds the controls spec's never-built
slice 3, and adds branches.

## Person and moment

The owner, 2026-12-20, translated: "I want Atlas itself to judge and remove merged branches and
worktrees in one click, without me telling an agent. A click finds the worktrees, shows in the
middle of the screen that something is being done, and cleans them up." His screenshot shows
Workshop with four live sessions on the stage, **Floors below · 14 worktrees** idle (last commits
12 to 14 hours ago), and the header **18 worktrees on this computer · 36 merged today**.

The scene: a developer who hands changes to Claude Code or Codex (decision `1c8b10e1`'s core
person) lands a batch of parallel slices, then has to ask an agent to prune. The prune costs an
agent turn and his attention, and until it runs the leftovers crowd the screen where he watches his
live agents. After the press he wants a Workshop that shows only work still in flight. **Atlas
should be remembered for this:** after a merge you press once, the leftovers go, and nothing you
could lose goes with them.

## Today

No repo-inspector policy brief was read. The lead's brief and `pnpm decisions:find worktree remove
prune branch delete` stand in for it.

- `ed30a160` allows unlocking a stale lock and `git worktree remove` without `--force`, only on a
  press, from a list Rust offered (10 minutes at most), logged first, after a confirm naming other
  ignored files; never automatic, never on Windows. `80f8a6cb` left it unbuilt: out of scope in
  `docs/specs/2026-12-09-workshop-tower.md:411`, Later 4 "next if the owner still removes them by
  hand" (`:493-494`), and under Never in the ninth exception
  (`.claude/rules/surface-exceptions-workshop.md:90`). No removal code exists in `src-tauri/src/work_status/`.
- Controls spec's Remove rule (`docs/specs/2026-11-27-workshop-control-tower-controls.md:114-122`):
  the worktree is merged, has no uncommitted change, no process works inside, and any lock is stale.
  Ignored files on a closed build-output list need no word; a confirm names any other ignored path;
  a secret name refuses the removal. Its census (`:52-60`) found this repository's own generated
  files ignored in every worktree.
- `9f2c7994`: a branch name goes only after main's history holds its head.
- Workshop's merged rule (`src-tauri/src/work_status/worktrees.rs:152-170`,
  `docs/features/work-status.md:50-57`): the branch has nothing beyond `origin/<base>`, its head is
  off the base's first-parent line, and it moved after it was created. Only an agent's own
  command tree has its working folder read (`docs/features/work-status.md:77`).
- The shelf opens a centred list of merged worktrees (`src/widgets/work-tracks/ui/RoomShelf.tsx:40`);
  **N to clean up** counts only stale locks and missing folders
  (`src/views/work-status/ui/WorkStatusPage.tsx:126`); the room panel offers commands to copy
  (`src/widgets/work-tracks/ui/RoomPanel.tsx:31-35`).
- The agents' rule (`scripts/landing/bundle-branches.mjs:115-122`, `:244-334`) keeps a worktree
  outside `.claude/worktrees`, one with uncommitted changes or a live lock, and a branch whose
  `origin/<branch>` has more; it prints each head sha, deletes the remote branch too, and fetches
  with `--prune` first (`scripts/landing/integration.mjs:260`).
- The outbound row `git-remote` runs on a press to the person's own remote
  (`src/widgets/app-settings-menu/model/outbound-paths.ts:101-105`, `docs/guide/trust.md:71`);
  `run_network_git` (`src-tauri/src/git/runner.rs:141`, 120 s deadline) already fetches with
  `--prune` for the Git screen (`src-tauri/src/git/remote.rs:94`).
- **Measured on the owner's Mac, 2026-12-20 16:40** (read-only Git, `du`, `lsof -d cwd`): 18
  worktrees, 23 local branches, 4 branches on origin, last fetch 16:28. **None of the 14 idle
  worktrees is in `origin/main`.** Eleven (`refactor/timers-4`, `docs/workarounds-lens-d`, nine
  `feat/workarounds-lens-*`) are inside `integration/workarounds-lens-2026-12-20`, which has not
  landed (116 commits ahead, 9 uncommitted changes); `docs/lens-experiment-posts` has 1 commit
  beyond main and 2 uncommitted changes. Two never-moved branches (`wlsdks/main`,
  `worktree-agent-a6d2…`) sit on main's first-parent line. Every ignored path in an idle worktree is
  also ignored at the same place in the main checkout. Idle worktrees take 4.8 and 14.3 GB (13.5 GB
  of it `src-tauri/target`). `zsh`, `node` and `claude` work in the live worktrees and in Orca's two
  workspaces, which lie outside the repository folder.

## Patterns that already worked

| Pattern | Mechanism, and why it worked | How it fails | Atlas borrows | New here |
|---|---|---|---|---|
| "Never use a warning when you mean undo" (Raskin, A List Apart, 2007, https://alistapart.com/article/neveruseawarning/) | act at once, offer a reliable undo; people click through "Are you sure?" out of habit | an undo that cannot restore everything | act on the press, Put back after | the undo works from shas that `origin/main` holds; only rebuildable files are not restored |
| GitHub's automatic deletion of head branches (https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/configuring-pull-request-merges/managing-the-automatic-deletion-of-branches) | deletion tied to the merge, with a restore beside it | remote only: local worktrees and branches stay, which is this problem | delete only on proof of merge | the local side, with process and file checks |
| This repository's `integration:prune` (`bundle-branches.mjs:244-334`) | dry run; one reason per kept branch; each head sha printed | squashed work never qualifies; needs an agent and a terminal | kept reasons, shas, caution outside `.claude/worktrees` | judged in the app, visible progress, holders found by working folder |
| Finder's copy progress (assumption, not cited) | items done of total, time left, keep working meanwhile | time left jumps on uneven items | count, time left once measured, hide | — |

## Problem and alternatives

The cause is not that pruning is slow. Workshop already knows which worktrees are merged, but it
can only tell the person to run a command, so the chore goes back to an agent. The step to remove
is the hand-off itself.

| Option | Value | Cost | Why it lost |
|---|---|---|---|
| Status quo: ask an agent to run `integration:prune` | complete inside `.claude/worktrees` | an agent turn and the owner's attention after every landing | the owner asked to end it |
| Commands to copy per room (today's panel) | no new act | one terminal paste per room | still the person's chore |
| Per-room Remove with a confirm naming ignored files (controls spec slice 3) | precise | here every confirm names the same 13+ generated paths: 14 presses of a confirm people learn to skip | alarm fatigue, and no branches |
| Automatic removal on merge | no press | breaks `ed30a160` "never automatic" | trust |
| Move folders to the Trash | full undo | keeps 5 to 14 GB each until emptied | under rule 3, what it would keep can be rebuilt |
| **Chosen: one press removes every safe item, Put back undoes it, and the plan shows only on the first press** | the whole chore in one press | a record widening `ed30a160` | — |

**Where this departs from the owner's idea.** The owner proposed one click that clears the 14 idle
worktrees in his screenshot. I recommend that press, but today it removes none of them. Eleven sit
in an integration branch that has not landed, and the others have unlanded commits or uncommitted
changes (Today). So the press must say why it kept each one, and it pays off right after a landing.
Falsifier: after `integration/workarounds-lens-2026-12-20` lands, one press removes at least 10
worktrees, and the owner asks no agent to prune for two weeks.

**Settled here.** The lead writes one record. It widens `ed30a160` and ends `80f8a6cb`'s deferral.
Its falsifier: a deleted head that `origin/main` lacked; any act without a press; a removal while a
program's working folder was inside; or Risk 2.

1. **Scope.** Worktrees, and local branches with or without a worktree, that pass Workshop's merged
   rule against `origin/<base>`. Remote-tracking refs change only through `fetch --prune`. **No
   branch on origin is deleted.** A push writes to a remote that other people and open pull
   requests share, it needs credentials, and origin already holds only 4 branches. Rejected:
   `git push --delete`, as `applyPrune` does.
2. **The press.** No confirm, except on the first press on a Mac, which shows the plan with
   **Remove N** and Cancel. The press removes only items in the safe set, so no confirm has to name
   risky files. Rejected: a confirm on every press.
3. **Never removed:** the main checkout, a worktree on the base branch, or a branch checked out in
   a kept worktree; a branch that never moved after it was created; a worktree with uncommitted or
   untracked changes or a live lock; a worktree that is any of the person's processes' working
   folder, an idle terminal shell included; a folder outside the chosen repository folder (Orca's,
   Codex's); a branch whose `origin/<branch>` has commits it lacks; another repository; a worktree
   holding a `.git` entry, a secret name (`path_refusal`, `src-tauri/src/code_reader/refusal.rs:166`,
   or `.claude/settings.local.json`), or an ignored path not also ignored at the same place in the
   main checkout. Rejected for the idle shell: removing the folder under it, since the next command
   typed in that tab fails and Atlas cannot tell a forgotten shell from one in use. Rejected for
   ignored files: the closed build-output list, under which no worktree here qualifies (measured).
4. **Fetch.** On the press, Atlas runs `git fetch --prune origin` through the hardened network
   runner, under the existing `git-remote` row, so no new outbound row. If the fetch fails, Atlas
   judges from the last fetched `origin/<base>` and says when that was. An older fetch holds less,
   so the fallback only keeps more. Rejected: judging only from the last fetch, which misses what
   just landed, the moment this button is for.

## Flow

1. When the repository has a worktree besides the main checkout, the header shows **Clean up
   merged** after its facts (none on Windows).
2. When the person presses it, the cleanup dialog opens in the centre and fetches.
3. When the fetch ends or fails, Rust builds the plan from one read: the merged rule, status, locks,
   ignored paths, and one listing of the working folders of the person's own processes. Each item is
   marked to remove, or to keep with one reason.
4. When this is the first press on this Mac (a preference in localStorage), the dialog shows the
   plan with **Remove N** and Cancel, and the plan id lasts 10 minutes. On any later press, step 5
   starts at once.
5. Atlas works one item at a time, oldest last commit first: it logs a line (time, action, branch,
   head sha, result; no path; the last 1,000 kept in app data), re-checks the item, unlocks a stale
   lock, removes the worktree without `--force`, and deletes the branch only if it still points at
   the checked sha. The row reads Waiting, Removing…, Removed; the removing row wears the run-stage
   pulse (`motion-work.css`), and the count and freed space count up. Nothing else moves.
6. When a re-check finds a change (a commit, a file, a process, a lock, `origin/<base>`), that row
   reads `kept.changed`, and the rest go on.
7. When Git stops on an item, the row reads `kept.gitStopped`, nothing is forced, and the rest go on.
8. While it runs, **Hide** closes the dialog, and the header reads `header.running`. Pressing that
   reopens the dialog.
9. At the end the dialog shows the free space gained on this disk and the kept groups, folded, each
   with its count (a press lists the group's branches). It offers **Put back** and **Close**.
10. When the person presses **Put back**, Atlas recreates each branch at its sha, then each worktree
    at its path, logging each one. An item whose name or path is now taken is skipped and reported.
    Put back lasts until Close; after that the log keeps each branch and sha.
11. When nothing qualifies, the dialog shows `title.nothing`, the kept groups, and Close.

## States

Keys are under `workStatus.cleanup`.

| State | Website | macOS app |
|---|---|---|
| No worktree besides the main checkout | Out of scope: the website opens no repository (`ce69837e`); its Workshop preview has no button | no button |
| Ready | same | `button`, with `buttonHint` as its description |
| Fetching | same | `title.running`, `fetch.running` with the pulse; Hide |
| Fetch failed or no origin | same | `fetch.failed` or `fetch.noRemote`; the plan continues |
| First press | same | `first.title`, `.body`, `.confirm`; Cancel is the default |
| Removing | same | `progress`, `remaining` after the first item ends, `meanwhile`, `row.*`; Hide |
| Hidden while removing | same | header `header.running`; a press reopens the dialog |
| Done | same | `title.done`, `freed`, `kept.heading` with its groups, `putBack.button`, `putBack.note`, `close` |
| Nothing to clean | same | `title.nothing`, the kept groups, Close |
| Putting back, partly | same | `row.puttingBack`, then `row.putBack`; `putBack.done`; `putBack.partly` on each skipped row |
| Atlas quit mid-run | same | the next read shows what is left; a half-removed folder reads as uncommitted and is kept; the log holds the shas |
| Windows app | same | Out of scope: `ed30a160`; Windows reads no processes |

## Copy

Namespace `workStatus.cleanup`. The English and Korean for every key are in
`/private/tmp/claude-501/s/274994076072/scratchpad/keep/workshop-cleanup-copy.json`, for the
builder to write into `messages/{en,ko}/workStatus.json`. This brief asked for the spec file alone.

| Key | Where | English |
|---|---|---|
| `button` / `buttonHint` | header | Clean up merged / Fetches origin, then removes worktrees and branches whose work is already in {base} |
| `first.title` / `.confirm` | first press | Remove what is already in {base}? / Remove {count} |
| `first.body` | first press | Atlas fetched origin and found {count, plural, one {# worktree or branch} other {# worktrees and branches}} whose last commit {base} already holds. It skips anything with uncommitted changes, a program open in its folder, or ignored files your main checkout does not have. Every commit stays in {base}, and Put back restores the branches and folders. |
| `title.running` / `.done` / `.nothing` | title | Cleaning up merged work / Cleaned up / Nothing to clean up yet |
| `fetch.running` / `.done` | dialog | Checking origin for what {base} holds… / {base} as of {time} |
| `fetch.failed` | dialog | Atlas could not reach origin, so it used {base} as last fetched at {time}. Work merged since then is kept. |
| `fetch.noRemote` | dialog | This repository has no origin, so Atlas used your local {base}. |
| `progress` / `remaining` | dialog | {done} of {total} removed / About {minutes} min left |
| `meanwhile` / `hide` / `close` | dialog | You can hide this and keep working. It finishes in the background. / Hide / Close |
| `row.waiting` / `.removing` / `.removed` / `.gone` / `.branchOnly` | row | Waiting / Removing… / Removed · {sha} / Already gone / Branch only |
| `freed` / `kept.heading` | done | About {size} of disk space freed / {count} kept |
| `kept.notSeenInBase` / `.asOtherCommits` / `.inOther` / `.uncommitted` | group | Not found in {base} / In {base} as other commits, so it stays / In {branch}, and not found in {base} / Uncommitted changes |
| `kept.agent` / `.program` / `.liveLock` | group | An agent is working in it / A program is running in its folder / A running session locked it |
| `kept.terminal` | group | A terminal is open in its folder. Close it, then press Clean up merged again. |
| `kept.originAhead` / `.outside` | group | origin has commits this branch lacks / Its folder is outside this repository's folder, so the app that made it manages it |
| `kept.files` / `.secret` / `.changed` | row | Holds ignored files your main checkout does not have: {paths} / Holds {paths}, which Atlas never deletes / Changed after Atlas checked it |
| `kept.gitStopped` | row | Git stopped before removing it. Running git worktree remove in a terminal shows why. |
| `putBack.button` / `.note` | done | Put back / Put back restores the branches and folders. Build folders such as node_modules and target return with your next install or build. |
| `row.puttingBack` / `row.putBack` / `putBack.done` | row, dialog | Putting back… / Put back / Put back {count} |
| `putBack.partly` | row | Not put back: a branch or folder named {name} exists now. |
| `header.running` | header | Cleaning up · {done} of {total} |

`{paths}` lists at most three names, then "and {more} more". A branch name is set in mono and cut in
the middle, never inside a Hangul syllable.

## Edge cases

- **Zero:** no button; nothing qualifying shows `title.nothing`. **One:** one row, no `remaining`.
- **Largest measured:** 18 worktrees, 23 branches, up to 14.3 GB each; rows scroll under a fixed
  progress line. **First run:** step 4. **Hangul names:** see Copy. **Offline:** `fetch.failed`.
- **Repository folder moved, renamed or unreadable mid-run:** the re-check fails, Atlas stops, and
  the remaining rows read `kept.changed`.
- **Two at once:** a second press reopens the dialog; an item `pr:land` pruned meanwhile reads
  `row.gone`.
- **Squashed or rebased merges** never qualify, and the row says so (`kept.asOtherCommits`); a never-moved review branch is
  not listed. This repository never squashes (`9f2c7994`).

## Out of scope

- Branches on origin (decision 1); squashed work, which needs a connected host (Later 2); worktrees
  outside the repository folder, which their app tracks (Later 3).
- Removing a kept worktree anyway (Later 1); missing-folder records and unmerged stale locks, whose
  commands stay in the room panel (Later 4); Put back after Close (Later 5).
- Stopping the program that holds a folder: `ed30a160` never signals a terminal's job.

## Acceptance criteria

Tests named "same file" live in `src-tauri/src/work_status/cleanup/tests.rs` (new).

1. **The owner's repository first.** Given a mirror of the owner's repository planted to match
   Today's census, when the plan runs without acting, then all 14 idle worktrees are kept, 11 with
   `kept.inOther` naming the integration branch, and the two never-moved branches are not listed;
   the printed plan goes on the pull request. Checked: same file.
2. **Rule 3 holds.** Given one planted item per case in rule 3 (a `sleep` and a `zsh` on a terminal
   with working folders inside, a live lock, `.env.local`, an ignored `notes/` the main checkout
   lacks, a nested `.git`, a folder outside, `origin/<branch>` ahead, a never-moved and a squashed
   branch) plus a merged worktree with a stale lock and a merged branch-only item, when the press
   runs, then only those two go, each kept item shows its reason, and each log line precedes its act.
   Dropping any one check turns the test red. Checked: same file.
3. **Re-check before each act.** When a commit, an untracked file or a process appears in item 2
   after the plan, then item 2 reads `kept.changed` and items 1 and 3 go. Checked: same file.
4. **Fetch, with a fallback that keeps.** Given branch X merged on the remote after the last fetch,
   online X goes; with the remote unreachable `fetch.failed` names the last fetch time and X stays.
   `outbound-inventory.contract.test.ts` stays green with no new row. Checked: same file, that contract.
5. **Recovery proof.** After a run, Put back leaves every branch at its logged sha and every worktree
   at its path with `git status` clean; a name taken meanwhile shows `putBack.partly` and the rest
   return. Checked: same file, and an installed-app walk on a test repository with three merged worktrees.
6. **The dialog shows the work.** `pnpm ui:look` captures of Fetching, First press, Removing (3 of
   11), Hidden, Done with kept groups, Nothing to clean and Fetch failed are on the pull request, and
   the planner reviews them against this spec.
7. **Motion is honest.** Under reduced motion no pulse plays and the state words still change; the
   pulse is listed in the `infinite-motion` contract and stops when the run ends or the dialog
   hides. Checked: that contract and criterion 6's captures.
8. **Never unasked.** No cleanup command runs without a plan id from a press, while Workshop is
   hidden, or on Windows. Checked: same file and a `cfg(windows)` test.

## Risks

1. **The first press removes nothing and the owner calls it broken** (today's measured state).
   Action: kept groups name the integration branch (`kept.inOther`); `title.nothing` says "yet".
   Probe: the owner's first press after the next landing.
2. **The main-checkout rule deletes a file someone made**, such as a note in an ignored `output/`
   the main checkout also has. Action: secret names and `.git` entries always stay, and criterion 1
   prints each removable worktree's ignored paths on the pull request. Probe: if one holds a file a
   person made, the rule narrows before the code merges.
3. **Removal is slow or blocks Workshop:** a 13.5 GB `target` holds many files. Action: one item at
   a time off the page's read thread, Hide, time left from finished items. Probe: time removing a
   copied `src-tauri/target` before the dialog is built; over a minute, the row shows its size too.

## Later

1. **Remove anyway** for a worktree kept only for ignored files, behind `ed30a160`'s confirm. Next when `kept.files` appears in three presses.
2. Squashed work and never-moved review branches, judged from the host's merged pull request. Next when a `kept.asOtherCommits` branch has a merged pull request three times.
3. Worktrees outside the repository folder: built on 2026-12-30, after the owner removed four by hand (`51fb331c`).
4. An ignored file that a worktree alone has, in a folder the main checkout has too: built on 2026-12-30. Git holds it under `refs/atlas/tidied/cleanup/` for 30 days, and Put back brings it.
5. Records whose folder is gone, and stale locks on unmerged work. Next when **to clean up** is still above zero after a press.
6. Put back from the log after Close. Next when the owner asks for a branch back after closing.

## Owner question

None. Showing the plan on the first press is the planner's call, because otherwise the first press
deletes folders before the person has seen Put back. An owner objection reverses it: step 4 goes,
and nothing else changes.

## Revisions

- 2026-12-20: first draft.
- 2026-12-20: built. Removing a worktree with a 5.1 GB `target` (15,180 files) took 1.6 s, so rows do not show sizes (Risk 3). Added copy: `cleanup.cancel`, `cleanup.failed`, `cleanup.kept.morePaths`.
- 2026-12-24: the cleanup and its Put back became acts of the door (`docs/architecture/acts.md`), with the log line in `acts.log`; `workshop-cleanup.log` stays on disk, untouched and unread. Also kept from then on: a worktree that holds another repository at any depth, one with a submodule, one with more ignored files than Atlas looks through, and a worktree and branch in an unfinished rebase, merge, pick, revert, `git am` or bisect. A row says when Atlas cannot tell what happened, and Put back is offered until everything is whole.
- 2026-12-30: worktrees outside the repository folder go too, as do those without work once unused for a day; a build folder that a build makes again keeps none; a task Atlas lists always stays (`51fb331c`).
- 2026-12-30: a removal can be stopped, which was out of scope: with worktrees of many gigabytes beside a clear that has a Stop, waiting was no answer. **Stop** names one removal (`work_status_cleanup_stop`). The one being removed is finished, folder and branch; those after it stay and say `cleanup-stopped`; Put back holds what went.
- 2026-12-31: a kept row tells squashed or rebased work from work that was not found in the base, by the rule the tickets use (`src-tauri/crates/main-line/src/in_main.rs`). It decides only the words: such a branch stays, as before. "Not in {base} yet" became "Not found in {base}", since only the newest commits are looked at.
