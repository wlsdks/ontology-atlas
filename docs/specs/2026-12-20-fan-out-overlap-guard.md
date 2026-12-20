---
title: Overlapping branches are routed to one integration branch at their first push
doc_type: spec
status: draft
area: harness
date: 2026-12-20
decisions: []
---

# Overlapping branches are routed to one integration branch at their first push

## Person and moment

The lead agent session of the owner, a developer who hands changes to Claude Code or Codex
(decision 1c8b10e1's person, working on this repository), on 2026-12-19 between 15:39 and 16:01
UTC: three cleanup slices it fanned out have returned, each in its own worktree, and it pushes each
branch and opens three drafts. The only warning printed inside a slice agent's check log and said
`Nothing is blocked` (experiment `:120`); whether the lead read it is unknown (transcripts were not
read). The owner pays afterwards in runner minutes, two ejections and a release that waits. Who it is for: whoever runs parallel agent
sessions on one clone. What it should make the harness remembered for: a friction met once is
caught the next time, by the step the person cannot skip. No marketer brief applies; this page
introduces nothing.

## Today

- Three pull requests shared 17, 6 and 6 files, 286 files in all; one was ejected from the queue
  twice; 14 conflicted files were resolved by hand; 157.6 runner-minutes were spent before two of
  three landed (`docs/experiments/2026-12-20-overlapping-cleanup-prs-landed-separately.md:84-110`).
  It recurred after the measurement (same file, `:138`).
- The rule exists only in prose: "Parallel work reaches `main` through one integration branch"
  (`.agents/skills/delegate/workflow.md:13`), "Choose `--owns` so no file is in two slices and
  none is changed by an open pull request" (`:40-41`); decision 77b860b5 (2026-11-21). No check
  enforces it (experiment `:119`).
- The only automatic signal is `[worktrees] ... Nothing is blocked; whoever lands second merges
  them, so land the smaller change early` (`scripts/lib/landing/worktree-overlap.mjs:70`), printed
  by local `checks:changed` runs (`scripts/ci/suggest-focused-checks.mjs:733`), after the code is
  written (experiment `:120`). Its design says "nothing is blocked, because two edits of one file
  often merge" (`worktree-overlap.mjs:7`).
- That signal is mostly noise today. Measured 2026-12-20 on this clone: 17 worktrees, 13 branches
  not in `origin/main`. Run from the integration worktree, the warning names 11 overlapping
  branches; 10 are slices that integration branch already holds. Leaving out branches another live
  branch already contains leaves 3 tips and 1 real pair:
  `docs/harness-experiment-records` and `integration/workarounds-lens-2026-12-20`, 3 files. The read
  took 2.44 s; `gh pr list` with files 0.65 s (scratchpad inventory script, this session).
- `brief:new` takes `--owns` but compares it with nothing (`scripts/harness/brief-new.mjs:26`,
  `:108-120`); hand-written briefs skip it (experiment `:123`). It does not create the worktree; the
  lead does, by hand (`brief-new.mjs:69`).
- `pr:land` routes overlap to a train and refuses nothing for it (`scripts/landing/pr-land.mjs:3-8`;
  decision e7a052c4); `conflicts:scan` compares only when asked (`conflicts-scan.mjs:38-40`).
- `.githooks/pre-push` reads each pushed ref from stdin, requires the pushed commit to be HEAD, and
  runs checks (`.githooks/pre-push:23-53`). It runs for Claude, Codex and a person alike.
- Harness › Conflicts (app, macOS) already lists every pair of worktree branches that stops a trial
  merge, and pairs that share files and still merge as one closed line; a branch with no agent and
  no commit for seven days is listed apart and not counted (`docs/features/harness.md:374-391`,
  decision ded93434).
- Integration slices: `integration:add` already runs `--slice --keep-going` per merge
  (`scripts/landing/integration.mjs:203`); the A/B trial found 0 failures in 16 per-merge runs and
  rejected the 30% saving hypothesis (23.8%) (`docs/experiments/2026-12-20-test-each-merge-vs-test-once.md:58-60`,
  `:111`, `:133-141`). The lead reports a live integration where a slice's check stopped at an
  earlier lane before a broken unit test that only the final whole-tree run caught; that run's log
  was not read for this spec (unknown beyond the report).

## Patterns that already worked

1. **Control poka-yoke over warning poka-yoke** (Shigeo Shingo, *Zero Quality Control*, 1986):
   a mistake-proofing device either warns or stops the line at the step where the error happens;
   warnings rely on someone acting, stops do not. Fails when the stop fires on good parts and
   workers learn to bypass it. Borrowed: turn the existing warning into a stop at the one step every
   separate pull request crosses. New: the stop names the alternative route and its command.
2. **Alarm fatigue** (Sendelbach and Funk, "Alarm fatigue: a patient safety concern", *AACN Advanced
   Critical Care* 24(4), 2013: 72–99% of clinical alarms false): people stop answering signals that
   are mostly false. Today's warning is 10 of 11 false from the integration worktree. Borrowed: fire
   only on pairs that will really meet at `main` (carried branches and idle ones out).
3. **Single-line token working** (railway signalling, a token per block section; general knowledge,
   assumption): one train enters a shared section at a time, and the token is checked at entry,
   not on arrival. Fails as delay when the token is held by a stopped train. Borrowed: check at
   entry to the separate path; an idle holder (no commit for seven days) does not block.
4. **Exclusive checkout / file locks** (Perforce `+l`, Git LFS locking): ownership declared before
   editing; fails as stale locks. Not borrowed: no lock or store; Git holds every fact, read at push.

## Problem and alternatives

The cause is structural, not the agent: the separate pull-request path stays open when siblings
overlap, and the only signal says to take it. Count: two ejections in one round (experiment
`:104-110`, `:138`) and, by the lead's report, the same failure a round later; the third count makes
it a structure change, not a reminder. Ranked by value against cost:

| Option | Catches the 2026-12-19 path? | Cost | Verdict |
|---|---|---|---|
| Status quo: written rule plus warning | No (failed twice) | None | Lost: measured |
| `brief:new` compares `--owns` with live branches | No: those briefs were hand-written; slices from `brief:new` already never push | Small | Later 1: earliest, but partial |
| `git worktree add` hook (`post-checkout`) | No files exist yet; cannot undo the worktree | Small | Lost: nothing to compare |
| **First push of a branch (`pre-push`)** | **Yes: every separate pull request from this clone pushes first; files are known; before any draft, CI or queue** | ~3 s per first push | **Chosen** |
| `pr:land` preflight | Yes, but after the draft exists and `pr:ci` may have spent minutes | Small | Later 2: backstop for other clones |

**Escapes of the chosen point:** a branch pushed from another clone or the GitHub web editor (only
its open pull request is seen, by the other side's push); a push from a clone without
`core.hooksPath` (`scripts/prepare-worktree.mjs:11` sets it); `--no-verify`, which
`block-unsafe-git.sh` refuses for agents; and overlap that appears after both branches were pushed.

**Decided, with reversal:** refusal also applies when the other branch belongs to another session,
because the cost (train, ejection, hand merge) does not depend on who started it. Reverse to
warning-only for other sessions if 3 of the first 10 refusals end in the escape trailer.

**Open question, not decided here: should `integration:add` stop checking per merge?** The trial
rejected its hypothesis (23.8% against a 30% threshold, n = 2 per arm) and its arm A lacked the real
final whole-tree run. This spec does not change `integration:add`. Next: the follow-up trial the
post names, with arm A as today's real procedure (per-merge `--slice --keep-going` plus
`integration:pr`'s whole-tree run) against arm B (merge all, one whole-tree run, bisect on red),
on a live integration with at least one conflict; same pre-registered threshold.

## Flow

1. When the lead (or any session) runs the first push of a branch, the pre-push guard reads, before
   the hook's checks: this clone's worktrees, the branches not yet in `origin/main`, and the open
   pull requests with their files.
2. When the pushed branch is `integration/*` or `train/*`, the guard refuses nothing; for an
   integration branch it prints the unmerged branches it shares files with, and the push goes on.
3. When another branch is carried by a third live branch or by `origin/main`, or one head contains
   the other, that branch is not compared on its commits; its uncommitted edits still are.
4. When the pushed branch and another live branch or open pull request change the same tracked file
   (old path of a rename included; paths `.gitattributes` marks `linguist-generated` left out), the
   guard refuses the push before anything leaves the computer, names each branch with its folder or
   pull request number and up to three files, and prints the commands: `integration:add` into an
   existing integration branch that holds a partner, otherwise `integration:start` then
   `integration:add` for each branch.
5. When the only partner is idle (no commit for seven days and no uncommitted edit), the guard lists
   it and does not refuse.
6. When the pushed head's commit message carries `Overlap-accepted:` naming every partner and a
   reason, the guard prints the accepted line and the push goes on; the trailer is the record, in
   Git history and in the pull request's commits.
7. When `gh` fails or takes over 10 s, the guard compares this clone's worktrees only and says open
   pull requests were not compared; when a worktree cannot be read, it names that folder as not
   compared. Neither refuses by itself.
8. When the lead follows the printed commands and pushes the integration branch, step 2 applies and
   the push passes (recovery).
9. A later push of a branch already on GitHub is not refused; the rows print. The local
   `checks:changed` worktree line uses the same comparison (steps 3, 5) and names the refusal.

## States

| State | Terminal (pre-push, `checks:changed`) | Web | macOS app |
|---|---|---|---|
| No other live branch, or disjoint ones | No output; push continues | Out of scope — no website surface for the repository harness | Out of scope — Conflicts tab unchanged (`harness.md:374`) |
| Overlap, first push | `overlap.refused` rows, commands; exit 1, nothing pushed | Out of scope — as above | Out of scope — the tab already lists the pair; Later 3 |
| Overlap with an open PR | `overlap.refused` row with `#n`, plus `overlap.closeAfter` | Out of scope — as above | Out of scope — as above |
| Only idle partners | `overlap.idle` rows; push continues | Out of scope — as above | Out of scope — as above |
| Accepted by trailer | `overlap.accepted`; push continues | Out of scope — as above | Out of scope — as above |
| Integration branch push | `overlap.integration` rows when any; push continues | Out of scope — as above | Out of scope — as above |
| `gh` failed or timed out | `overlap.prsSkipped`; local comparison stands | Out of scope — as above | Out of scope — as above |
| Worktree unreadable | `overlap.notCompared`; others compared | Out of scope — as above | Out of scope — as above |
| Reading (up to ~3 s at 17 worktrees) | `overlap.reading` once, then the result | Out of scope — as above | Out of scope — as above |

## Copy

Terminal strings in the guard's source, not message catalogues (no screen changes, so no
`messages/` entry). `<...>` is filled in; rows use today's row format (`worktree-overlap.mjs:65-67`).

| Key | Where it appears | English |
|---|---|---|
| `overlap.reading` | pre-push, first push only | `[overlap] Comparing <branch> with <n> unmerged branches and open pull requests...` |
| `overlap.refused` | pre-push | `[overlap] <branch> was not pushed: it changes files that unmerged work also changes, and a separate pull request for each means hand-merging them in the landing queue.` then rows, then `Merge them through one integration branch:` and `  pnpm integration:start <topic>` / `  cd <integration folder> && pnpm integration:add <branch>` per branch |
| `overlap.refusedExisting` | pre-push, a partner is already in an integration branch | `  <integration branch> already holds <partner>; add this branch there: cd <folder> && pnpm integration:add <branch>` |
| `overlap.closeAfter` | pre-push, a partner has an open PR | `  #<n> is already open for <partner>; close it once the integration pull request holds that branch.` |
| `overlap.escape` | pre-push, last line of a refusal | `If this branch must land on its own, say why on its last commit and push again: git commit --amend --trailer "Overlap-accepted: <partners>; <why>"` |
| `overlap.trailerIncomplete` | pre-push | `[overlap] The Overlap-accepted trailer does not name <partner>, or gives no reason after ";". Name every branch above and why.` |
| `overlap.accepted` | pre-push | `[overlap] Pushing with overlap accepted on <short sha>: <partners>; "<why>".` |
| `overlap.idle` | pre-push | `[overlap] These branches change the same files but have had no commit for 7 days, so they do not stop this push:` then rows |
| `overlap.integration` | pre-push, `integration/*` | `[overlap] This integration branch shares files with work it does not hold yet. Add those branches here with pnpm integration:add <branch>, or let them land first:` then rows |
| `overlap.prsSkipped` | pre-push | `[overlap] Open pull requests were not compared (<first line of the gh error, or "no answer in 10 s">); only this computer's worktrees were.` |
| `overlap.notCompared` | pre-push | `[overlap] Not compared: <folder> (<reason>).` |
| `worktrees.overlap` | `checks:changed`, replaces `worktree-overlap.mjs:70` | `[worktrees] Another unmerged branch changes files this one changes. A first push for a separate pull request will be refused; merge them through one integration branch (pnpm integration:start <topic>):` |

## Edge cases

- **Zero / one**: no partner: no output. One partner sharing one file: refused, because decision
  e7a052c4 sends any shared file to the train.
- **Largest measured**: 17 worktrees, 2.44 s local read; 286-file union and a 17-file pair from the
  incident; `gh` file lists cap at 100 per PR (`conflicts-scan.mjs:14`), so a capped PR is compared
  on its first 100 files and the row says `100+ files`.
- **First run**: a clone whose hooks are not installed escapes (see escapes); nothing to migrate.
- **Hangul or other non-ASCII paths**: compared and printed unquoted (`core.quotePath=false`).
- **Moved, renamed or deleted worktree folder**: Git's `prunable` entries are skipped
  (`worktree-overlap.mjs:43`); an unreadable one prints `overlap.notCompared`.
- **Two pushes at once**: each sees the other's worktree regardless of push order, so both are
  refused; neither passes silently. One integrates or accepts.
- **Offline**: the push itself fails; if only `gh` fails, `overlap.prsSkipped`. **Stacked branches**:
  one head contains the other, not an overlap (step 3).
- **Tags and branch deletions**: not compared; deletions are skipped as today (`pre-push:28`), tag
  refs by the guard.

## Out of scope

- `brief:new` comparing planned `--owns` globs: catches only the path that already never pushes
  (Later 1).
- `pr:land` refusal: later and duplicate for this clone; needed only for other clones (Later 2).
- Harness › Conflicts changes: the tab already shows the pairs; the person meets the refusal in the
  terminal, and showing refusals would need a store Layer 1 does not keep (Later 3).
- A lock or ownership registry: Git already holds the facts; a store would go stale.
- Same-folder overlap: same folder rarely conflicts and would refuse most parallel work; the train
  rule counts files.
- Changing `integration:add`'s per-merge checks: open question above.

## Acceptance criteria

1. Given a fixture clone with worktrees `a` and `b` both changing `shared.txt`, when `b` is pushed
   for the first time, then the push exits non-zero, nothing reaches the remote, and the output
   names `a`, its folder, `shared.txt` and `pnpm integration:start`
   (`scripts/landing/fan-out-guard.test.mjs`; planted pair, `/gate-probe` §2).
2. Given `a` and `b` changing different files, when `b` is pushed, then it passes and the guard
   prints nothing (same test; disjoint pair).
3. Given `a` and `b` merged into `integration/x` and `c` changing a file `a` changed, when
   `integration/x` is pushed it passes and lists `c`; when `c` is pushed it is refused naming
   `integration/x` and printing `cd <folder> && pnpm integration:add c`; after that command, pushing
   `integration/x` passes (same test; carried branches, recovery).
4. Given both sides change only a path marked `linguist-generated` in `.gitattributes`, or the
   partner's last commit is eight days old with no edits, when pushed, then it passes (same test).
5. Given `Overlap-accepted: a; hotfix for release` on the head, the push passes and prints
   `overlap.accepted`; given a trailer naming no branch or no reason, it is refused with
   `overlap.trailerIncomplete` (same test).
6. Given a stub `gh` returning an open PR `#12` whose files include `shared.txt`, the push is refused
   naming `#12` and printing `overlap.closeAfter`; given a stub `gh` that fails or sleeps 11 s, the
   push passes with `overlap.prsSkipped` within 12 s (same test).
7. Given `.githooks/pre-push` without the guard call, a contract test turns red; and run on this
   clone in report mode, the guard compares more than 0 worktrees and prints its count
   (`scripts/landing/fan-out-guard.contract.test.mjs`; wiring and nonempty inventory, `/gate-probe`
   §3-4).
8. Given the 2026-12-20 clone state, `checks:changed` from the integration worktree names 1
   overlapping branch, not 11, with the `worktrees.overlap` text (`scripts/ci/suggest-focused-checks.test.mjs`
   fixture reproducing carried slices).

## Risks

1. **The escape becomes the habit** (alarm fatigue moved into a trailer). Action in slice 1: idle and
   carried branches never refuse, and the trailer must name each partner and a reason, which shows
   in the pull request. Probe: count trailers against integrations over the next 10 refusals; 3 or
   more trailers reverses cross-session refusal (decided above).
2. **It fires where nobody can act**: the partner is another session's branch in a train, so the only
   outs are waiting or the trailer. Action in slice 1: `overlap.closeAfter` and
   `overlap.refusedExisting` name the concrete route; probe: of the first 10 refusals, how many
   ended in an integration branch.
3. **Overlap comes from where the guard cannot see** (another clone, web edits, both already pushed).
   Probe: over two weeks, `pr:land` train routings caused by a sibling PR rather than `main`;
   above 2 makes Later 2 next.

## Later

1. `brief:new` compares `--owns` globs (a folder means every file under it) with live branches and
   open PRs and names them in the brief; next when a refused push came from a slice briefed by
   `brief:new`.
2. `pr:land` preflight refuses a head sharing files with another open PR not in a train; next when
   risk 3's probe exceeds 2.
3. Harness › Conflicts' closed overlap line names `pnpm integration:start`; next when the owner
   opens the tab during an overlap and still pushes separately.
4. The `integration:add` follow-up trial (open question above); next after two live integrations.

## Owner question

None — refusal covers other sessions' branches too, for the reason and with the reversal written
under Problem and alternatives.

## Revisions

- 2026-12-20: first draft.
