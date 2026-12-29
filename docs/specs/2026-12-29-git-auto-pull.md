---
title: "Git: main is pulled by itself"
doc_type: spec
status: draft
area: git
date: 2026-12-29
decisions: []
---

# Git: main is pulled by itself

With one switch on, new commits of `origin/main` come into `main` by themselves, wherever `main` is open, and the bar always says whether `main` is up to date or what it waits for. *main* below means the default branch as the Git sidebar already finds it: the one `origin/HEAD` names, else `main` or `master`.

## Decision

Build, smaller than asked. The owner asked for automatic management as an on/off button that looks after Git in the best way. The switch is built as asked. What it does is one thing, because that is the one chore that could be counted. Other care is under Later and Out of scope.

| Open point | Decision | Reason |
|---|---|---|
| Undo | **None. The designer's version holds, and the first plan's Undo and rest are dropped.** | A move only adds commits `origin` already has, and happens only where no uncommitted file exists, so nothing of the person's is lost. An undone move would come in again 10 minutes later, unless the switch had a third state, on but resting, that nobody can see. *Undo merge* differs: nothing repeats that merge |
| Another branch is checked out | **main is still brought up to date**, in the folder that has it open, or by its name alone where none has. The checked-out branch never changes | The switch is about a branch, not about the folder on screen. "Only when on main" would do nothing from any other worktree: here 17 of 18 worktrees are not on `main` (measured, 2026-12-29) |
| Name | **"Auto-pull main"**, with the real branch name in it | "Automatic management" did not tell three simulated readers what it manages. Pull is the press it replaces, and Git's commands keep their names (`ffbb602d`) |

**Who did not want a move** turns the switch off, which stops the next one. In the panel each move is a row; a press opens the commit `main` was on before, and *New branch* in that commit's row menu (section 6 of the designer's sheet) gives the older state back to work on. `main` itself is not moved back in Atlas.

## Person and moment

A developer who hands changes to agents and keeps `main` in one folder, to read, run and start from.

- **Episode** (measured, 2026-12-22 to 12-29, reflog of `main` in this repository): 107 pulls in seven days with arguments Atlas does not use, 25 on the busiest day. All only moved `main` forward. The median pull brought 2 merged changes. In 97 of the 107 the commits had been fetched at least a minute before, 13 minutes at the median.
- **Belief**: a person pressed them, in Fork. The times are irregular and Fork was running, but the log does not name who pressed. So fetching by itself does not end the chore: the person has to notice.
- **Request** (owner, 2026-12-29, translated): automatic management as an on/off button.

## Today

- Fetch, Pull and Push wait for a press (`docs/features/git.md`). Pull fetches, looks for files a merge would write over, then merges (`src-tauri/crates/git-review/src/remote.rs`, `remote/in_way.rs`).
- One rule acts with nobody there: Cargo's build output (`src-tauri/crates/build-output-clearing/src/build_output/watch.rs`). The act door lets a rule begin only an act that removes output which is made again (`src-tauri/crates/act-door/src/door.rs`, `by_rule`).
- Only the update check leaves the computer unasked (`.claude/rules/local-first.md`). No policy brief was read; the records below were found with `pnpm decisions:find`.

## Problem and alternatives

Doing nothing keeps the chore. The other ways:

| Way | Gives | Why not |
|---|---|---|
| Fetch by itself, never move | The safest | The commits were already here in 97 of 107 pulls |
| Move `main` only where no folder has it open, as the research of 2026-12-29 advises | No file ever changes | `main` is open in the main folder here, so it would never act |
| **Move it forward, also where it is open, under the rules below** | Ends the chore | Chosen |

**The belief that would sink this:** the folder with `main` is quiet often enough. **Probe, before the build:** a read-only script in the scratchpad notes each minute of one working day whether rules 1 to 6 would hold a move back. **Pass:** `main` would have moved before at least 8 of 10 pulls of that day. **If it fails:** the switch only fetches, and a press on Pull is kept and carried out at the next quiet minute. This spec is then revised first.

## Flow

1. When the person presses the switch, Atlas checks at once, then every 10 minutes while Atlas runs, with its window open or closed.
2. When `origin/main` has commits `main` lacks and no rule holds, Atlas moves `main` forward to exactly the commit it looked at.
3. When a rule holds, Atlas moves nothing, says what it waits for, and looks again each minute without the network.
4. When the person presses Pull meanwhile, Pull works as today. A press never waits for an automatic check: the check is ended.
5. When `origin` refuses the sign-in, Atlas stops asking until a Fetch, Pull or Push of the person reaches it or they press Auto-pull's own ask, which works whatever branch is open. A row stands in Needs you.

### When it waits

Judged only when `origin/main` has commits `main` lacks, in this order; the first that holds is shown. *The folder* is the worktree that has `main` checked out, whichever Atlas shows.

| # | It waits while | Read from |
|---|---|---|
| 1 | a merge, rebase, cherry-pick, revert, `am` or bisect is unfinished in the folder, or any worktree is rebasing or bisecting `main` | Git's own files |
| 2 | `main` has a commit `origin/main` lacks | `rev-list` |
| 3 | `git status` names a file: changed, staged, new or in conflict. Ignored files do not count, nor a submodule that only stands on another commit | `git status` |
| 4 | a file no commit holds stands where a new commit writes, or Atlas cannot foresee the merge, as where a file that comes passes through a filter program such as Git LFS | the look Pull has today |
| 5 | a Claude Code session in the folder works or waits for an answer, as Switch and Stash judge it | the session list, under its own switch |
| 6 | the folder's `HEAD` moved less than 2 minutes ago, or a lock of its index, its `HEAD` or `main` is there. One of ten minutes was left by a Git that died: it stops Auto-pull before rule 3 and is named, never deleted | the time of the last entry of its reflog; the files |

- Rules 1 and 2 alone apply where no folder has `main` open.
- Rule 3 is what protects against an agent Atlas cannot see, such as Codex: its first saved file holds everything back. A session list that is switched off, cannot be read or does not exist, as outside macOS, holds nothing back; rules 3 and 6 still do.
- Right before the move all of it is read once more. Anything that differs from the first look means no move.

### What is fetched, and how often

- `git fetch --no-write-fetch-head --no-tags --no-prune --no-prune-tags --no-recurse-submodules --refmap= origin +refs/heads/main:refs/remotes/origin/main`, through the hardened network runner. Only that branch: a person's other branches of `origin` keep the commits they last saw, which `git push --force-with-lease` compares with, and a name that cannot be stored holds up nothing. So the time of the check speaks for `main` alone. Nothing is pruned: a name that goes away can be the last hold on somebody's commits, so that stays with the press. It never writes `FETCH_HEAD`, which a person's `git pull` reads. Atlas keeps the time of its own check in memory, and the bar shows the newer of the two beside `main` only.
- **Every 10 minutes** (guess, the pace Fork and SourceGit use), once for each repository however many worktrees or windows show it. A repository that waits for `origin` holds up no other. It is left out when `FETCH_HEAD` shows that another program fetched `main` less than 10 minutes ago. It is given up after 60 seconds, then after 5 and 10 minutes, and then a person is told (all guesses). A lost lock of a name is tried again after a minute.
- A repository whose `origin` writes over local branches (a mirror) is never fetched this way: it keeps none of `origin`'s branches apart that Auto-pull could go by.
- A refused SSH key must count as a refused sign-in. Today `classify.rs` calls it `remote-unreachable`, because it tests "could not read from remote" first.

### What is kept, and where

| What | Where |
|---|---|
| That the switch is on: the real path of the repository's shared Git folder, the folder open then, the branch, and a hash of `origin`'s address without its sign-in. Where the branch or the address is another, nothing is asked or moved until a new press | `<app data>/git-auto-pull.json`, read before each check; one that is missing, damaged or from a newer Atlas means off |
| Each move: a hash that names the repository, the branch, the commits before and after, `"by":"rule"` | `<app data>/acts.log`, written before the move; no line, no move |
| Last check, what it waits for, whether the newest move was seen | Memory only; a start checks at once |

The rows of the panel are read from `acts.log` and Git, so there is no second list. Turning the switch off removes the repository's entry. A folder taken off Atlas's list is not checked.

## States and copy

Website: none. The form is section 5 of the designer's sheet: two presses at the bar's right end, the state over the name, then the switch over On or Off. Namespace `atlasGit`, keys `autoPull.*`. `docs/` holds no Korean (`pnpm docs:language`), so the exact Korean goes into `messages/ko/atlasGit.json` with the build. The content-designer kept the name.

| State | Value over the name, `value.*` | Panel, `panel.*`: what is true, and what the person can do |
|---|---|---|
| Off, also at first run | `off`: Pulls every 10 min | Off. Pulls new commits into main every 10 minutes, and waits while it has uncommitted files. |
| Checking | `checking`: Checking origin | As the state before it; every press works |
| Nothing to bring in | `current`: Up to date | main is up to date. Last checked at 9:41. |
| Brought in, until the panel opens or it moves again | `brought`: 9:41 · 2 commits | As up to date, over the row `did.row`: 2 commits brought into main |
| Rule 1 | `unfinished`: Waiting: rebase | Waiting for an unfinished rebase. Finish or abort it, and 2 commits come in. |
| Rule 2 | `unsent`: Waiting: 1 to push | main has 1 commit that origin does not have. Press Pull to join both sides. Auto-pull makes no merge commit. |
| Rule 3; Pull stays due | `files`: Waiting: 3 uncommitted | Waiting for 3 uncommitted files. Commit or stash, and 2 commits come in. |
| Rule 4 | `inWay`: Waiting: file in the way | .env is in the way. Git does not track this file, and Pull would replace it. Move it first. Where Atlas cannot foresee the merge: Git could not foresee this merge. Press Pull to try it yourself. |
| Rule 5 | `agent`: Waiting: Claude Code | Waiting for Claude Code. When it is done, 2 commits come in. While it waits for the person: Claude Code is waiting for your answer. |
| Rule 6 | `moment`: Waiting: just changed | main changed a moment ago. New commits come in once nothing changes for 2 minutes. |
| No answer | `noAnswer`: No answer from origin | origin has not answered since 9:10. Atlas checks again every 10 minutes. |
| Sign-in refused, amber, also in Needs you | `signIn`: Sign in to origin | origin did not accept the sign-in. Not checked since 10:21. Sign in in a terminal, then press Fetch. (with Fetch) |
| The move failed or could not be logged, amber, also in Needs you | `stopped`: Pull failed | New commits could not be brought in. (the reason) Nothing changed. Press Pull to try it yourself. |
| No `origin`; the switch cannot act | `noOrigin`: No origin | This repository has no origin. Connect a remote first. |
| No local main that follows `origin`; the switch cannot act | `noBranch`: No local main | There is no local main that follows origin. Switch to main once, then turn this on. |

Always there: `name` Auto-pull main (`nameAlone` Auto-pull, without a default branch) · `on` On · `off` Off · `did.hint` Shows where main was before · `limits`, the panel's foot: Checks only this repository, while Atlas is open. Fast-forward only: never pushes or discards. Settings says that no file is sent.

**Another branch is checked out.** The values are the same, for they are about the branch in the name. The panel adds one line, `place.*`:

| Where main is | What happens | What the line says |
|---|---|---|
| In another worktree | It moves there, and all six rules are read there | `elsewhere`: main is open in oh-my-ontology. New commits go in there. The branch you are on stays as it is. |
| In no folder | Its name moves; no file changes | `nowhere`: main is open in no folder. Only the branch moves, and no file changes. |

In two worktrees, which Git allows by force, nothing moves: the state is `stopped`, with the two folders as the reason. The designer's sign-in press is replaced: Atlas has no sign-in for a Git remote, so the panel says where to sign in and offers Fetch.

## Rules and records that change with it

The build needs one decision record, merged with it. By the words of the records, it:

- **overturns in part `7367e8e8`**: "in code only an act whose output is made again can be begun by a rule". A second kind is let in: an act that only moves a branch forward to a commit its remote has. It is declared by name, every other act still does not compile, and its log line is never written afterwards;
- **ends "the single automatic request"** of `f741cf86`, kept by `e611919b`;
- **widens "on a press"** of `208cc002` and `7e2f7689` for this one act, and the When of `f251fdf5` and `610328cf`: the session list is also read with no screen open, only when there is something to bring in.

| File | Change |
|---|---|
| `src/widgets/app-settings-menu/model/outbound-paths.ts` | New row `git-auto-pull`: trigger `automatic`, host `your-git-remote`, carries `no-folder-content`, `recordedIn: null`. A fetch sends the sign-in Git holds and names of commits, no file. `git-remote` stays `press` |
| `.claude/rules/local-first.md` | "Only the update check runs unasked, and can be turned off" also names Auto-pull: off until a person turns it on for a repository. Promise 3 names the file above |
| `.claude/rules/surface-exceptions.md` | A section for the reads and the write in a worktree that is not the open one |
| `docs/architecture/acts.md`, `docs/features/git.md` | The second kind of rule; the switch, its rules and its words |

## Mistakes and edge cases

- **Turned on by accident**: one press turns it off, and only a move that has begun is finished. What came in is what `origin` has, and each move is a row with the way to the commit before.
- **A file saved between the second look and the move**: Git refuses to write over it, and it is told as rule 3.
- **`origin/main` was rewritten**: rule 2 holds. **The Mac slept, or Atlas was closed**: one check at the return, not one for each turn missed.
- **Largest real case** (measured, 2026-12-29): 18 worktrees and 17 branches; one `git status` in the main folder took 0.25 s. It runs each minute only while something waits.

## Out of scope

- **Push, force push, or anything on the remote**: it reaches other people.
- **Merging into or rebasing the branch a person works on**: it changes work under way.
- **Pruning, deleting branches, removing worktrees**: *Clean up merged* does it on a press.
- **Stashing files to make room**: a stash nobody asked for is a surprise.
- **Git's own maintenance**: in our stress test Git 2.54 lost objects with it on (measured, `docs/experiments/2026-12-25-git-maintenance-and-many-worktrees.md`).

## The first slice

The whole of the above for one switch: the drawn presses and panel with all values, the check, the six rules, the move in all three places, the row in Needs you, the record and the rule files. A slice that only fetches and reports would leave the chore as it is. The probe runs first. If time is short, the panel's list of moves waits, never a rule or a stop.

## Acceptance criteria

All are new, against real Git repositories with a local `origin`, a clock the test moves and app data of their own.

1. **It moves, once.** Given the switch on, `main` checked out and clean, and `origin/main` 2 commits ahead, when a check is due, then `main`, its index and its files equal `origin/main`, no merge commit exists, `acts.log` holds one pair of lines with `"by":"rule"`, and the value is "9:41 · 2 commits".
2. **It waits.** Given each of the six rules in turn, among them a new file, an ignored `.env` that a commit brings, and a file saved between the two looks, when a check is due, then every byte in the folder, the index and `main` are as before and the value names that rule. Once it ends, `main` moves within a minute without a second fetch.
3. **Another branch.** Given `feat/x` in the open folder, when a check is due, then with `main` in a second worktree the files there move, with `main` in none only `refs/heads/main` moves, and in both cases the open folder and `feat/x` do not change.
4. **The network.** Given two worktrees of one repository and an `origin` that counts connections, then in 60 minutes there are 0 with the switch off and at most 7 with it on, 0 in the 10 minutes after another program's fetch, `FETCH_HEAD` is never written, and Settings lists `git-auto-pull`.
5. **A refused sign-in.** Given an `origin` that refuses, over HTTPS and over SSH, when a check is due, then one attempt is made and no window opens, the value is "Sign in to origin", one row stands in Needs you, and no more attempts follow in 60 minutes, until the person's Fetch succeeds.

## Risks

- **It hardly ever moves**, because an agent sits in the main folder. So the probe comes before the build, and the value always names the cause.
- **It stops and nobody sees it.** So a refused sign-in and a failed move also stand in Needs you.
- **Files change under a program that runs from the main folder**, such as a development server. A Pull by hand does the same. The 2 minutes and rule 5 make it rarer, not impossible, and the panel tells when it happened.

## Forecast

60 % (guess) that the owner keeps it on. **Event:** in the second week after release, at most 20 pulls of `main` by hand, against 107 in the week measured here. **Date:** 2027-01-19, or 14 days after the release if that is later. **Read by the lead**, for the seven days before, in this repository: `git reflog show main --date=iso | grep "pull --rebase=false origin"`. More than 60, or the switch off, means the bet was wrong: ask what he does right after Pull.

## Later

1. Say in the sidebar which branches already lie whole inside another one: 9 of 12 did (measured, 2026-12-29). It needs no switch.
2. Offer the switch once, after the third Pull in a day that only moved `main` forward.
3. Fewer checks on battery, once somebody misses it. A second kind of care, only with a chore that was counted. The name then has to change too.

## Guesses

- That a press can end an automatic check at once is assumed from how a commit is stopped; the builder confirms it.
- That a credential helper opens no window was read in code, not tried. If one does, the switch turns that repository's state to `signIn`, and this needs a revision.
- That the longest values fit the 156 px of the press is estimated; the built page measures it in both languages.

## Owner question

None. The lead shows the name, which differs from the owner's words, with the first picture; `name` and `nameAlone` reverse it.

## Revisions

- 2026-12-29: first draft, before any code. Against the plan of the same day: no Undo and no rest after it; the wait for recently changed files became rules 3 and 6, because rule 3 holds longer and the file watcher may not run while Git is hidden; no pruning; the sign-in press became Fetch.
- 2026-12-29: words, after 21 answers of simulated readers in Korean. The name stands; the values name what is waited for and that commits are pulled, not only looked for; an agent that waits for the person has words of its own. All 15 readers shown the switch off said they would leave it off, for fear of files changing unseen: a simulated answer, and a warning for the forecast.
- 2026-12-29: as built. A repository without `origin` does not show the switch, unless it is on, because Connect a remote stands in the bar already. The state is 168 wide, so that every value stands whole in English and Korean. Added values: *Needs your Pull* where Atlas cannot foresee the merge, and *Could not read* where the state has no answer. Needs you shows only the open folder's repository, like its other rows.
- 2026-12-29: after four reviews, before anybody used it. The panel had sent people to Fetch, Pull, Commit and Stash, which act on the open folder and branch while `main` usually stands elsewhere: each way out now names the folder, and *Check again* asks `origin` itself in place of Fetch. "Commit or stash, and 2 commits come in" was false for the commit, which rule 2 then holds. The off value is *Every 10 min when on*. Added: *Waiting: your answer*, *Cannot check origin*, *Not following origin*, and a stop that names files Git left halfway as `origin`'s. The row in Needs you for a wait of a day, planned for later, is built, because most waits end only when a person acts.
- 2026-12-29: after four reviews of the Rust half. New stops name what holds Auto-pull: files a move left halfway, a left lock, an error of `origin` that is neither the network nor the sign-in, a fetch that is too slow, another address or default branch, a branch `origin` no longer has, and settings that keep Atlas from asking. The last needs no person. A refused move is made again only when a person asks. Rules 1 to 4, and an agent that waits for an answer, stand in Needs you once they held for an hour and the oldest commit that waits is a day old; this was under Later. A branch open in no folder is moved by `git fetch .` in place of `update-ref`, which moved it under a folder that opened it meanwhile.
- 2026-12-29: the form in the bar, after a fresh designer refused it as a caption beside a separate switch. Each press now has the bar's own form: a mark over the state, the switch over the name. Off is said by the switch alone, so *On*, *Off* and the off value went, and the panel of past moves opens only while it is on; the switch's hint says what it does.
- 2026-12-29: after a review of the repairs. Atlas fetches `main` alone; it had fetched all branches so that "last fetch" was true of all, which let a forced push with a lease pass over commits nobody saw and told a failure of another branch as one of `main`. "Couldn't find remote ref" now says that `origin` has no such branch, so `ls-remote` is gone. A folder on `Main`, where the disk takes that for `main`, has `main` open, and Auto-pull stops and names it. A program named in repository settings could start during an automatic merge: the move now stops there. While the switch is off, an `origin/main` that is not here is said quietly. After a start, a repository whose kept folder is gone is found by another of its folders on Atlas's list, and a row in Needs you names all of them.
- 2026-12-29: after a second review of the repairs. Git writes through a name that stands for another one, so a fetch into such an `origin/main` moved a local branch before any rule was read. Atlas now neither fetches nor moves where a name it would write stands for a branch, `ORIG_HEAD` of a merge included, and looks at `origin/main` again right before the fetch. Whether a folder on another spelling of `main` has it open is asked of the disk, so letters composed otherwise count as letters in other capitals do. A move is told as one only once `main` holds the commits.
- 2026-12-29: after a third review of the repairs. Git's answer of yes or no is read from its exit code: a warning beside it, as of the old `core.fsyncObjectFiles`, had kept Atlas from asking `origin` at all while the bar said that all was up to date. *Up to date* now stands only where `origin` answered when it was last due. A check that did not reach it, because a press is at the remote or Git did not say what a fetch would write, shows as *Checking origin* and is made again each minute; the third silence of Git in a row is told. A try that ran out of time counts as no answer from `origin` until the third, which stops.
- 2026-12-29: after a fourth review of the repairs. Only a lock that Git says exists is held by another Git. Where a branch of `origin`'s, or `main`, cannot be written, as `sudo git fetch` can leave it, Git names a lock as well: the state is now a stop with Git's words, where it had been tried again each minute and told to nobody. The news of commits brought in gives way to *Checking origin* where the next check did not reach `origin`, as *Up to date* does. A push that ends a refused sign-in has `origin` asked at once.
- 2026-12-29: what is proved where. On Windows the tests run a sign-in refused over the web, an `origin` that is not there, a held and an old lock of a name, Git's warnings beside its answer, and the rules of the wait. Not proved there are the tests of `network.rs` and `halfway.rs`, most of which put a shell script in Git's place or take the right to write away: among others a refused SSH key, a fetch that is too slow, a press that ends a check, files a move left halfway, a name that cannot be written, *Checking origin* where Git gave no answer, an `origin` that writes over local branches, a folder that leaves `main` right before the move, and a program the repository names that must not start. Those run on macOS and Linux.
