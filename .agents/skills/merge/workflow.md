# Review and merge

The author never approves its own slice, and nothing is deleted until `main`
provably has it. This is the order that keeps both promises cheap.

## 1. Read the slice; brief the review when one is due

A single branch with its own draft starts its CI first, so the run is done or
nearly done when you merge: `pnpm pr:ci <number>`. A slice that joins an
integration branch has no pull request and runs no CI until that branch's.

Read a returned slice yourself against its brief. A review is due, even
for a change you wrote, when the change is one-way (the `AGENTS.md` workflow
table), adds or removes a primary surface or changes navigation or grouping,
touches a path `pnpm checks:changed` calls a security surface, or makes Atlas
write, commit, delete or send something it did not before. Token and
primitive changes get the rendered inventory (`/ui-proof`), not a `code-reviewer`.

A review is done by places: three `code-reviewer` contexts that never see each
other, whose reports you join without dropping a finding, and a fourth on top for
a one-way change, or one that decides what is read, sent or written without the
person's consent ([how, and what it was worth](guides/review-by-places.md)). None
of them wrote the change. Use the current host's `code-reviewer` brief. The brief carries:

- **Kind**: returned slice, with its branch, its head SHA
  (`git rev-parse <branch>`), worktree path (read-only), the pull request
  number when it has one, and the diff to read:
  `git diff origin/main...<branch>`. The reviewer first checks that the
  branch's head equals that SHA.
- **Intent and spec**: the brief's Intent, and the spec path when one was
  written. Never the author's report or reasoning: a reviewer that reads the
  author's account shares its mistakes (`docs/engineering/agent-team.md`,
  Charter).
- **Lenses** from the table below, and the files in this diff that most need
  each one. Run `pnpm checks:changed` without `--run` in the branch worktree
  and add every lens its reasons name.
- **Output**: the verdict first (`land` or `fix`), then numbered findings, each
  with file:line, the defect in one sentence, and the exact replacement.

| The diff | Lenses |
|---|---|
| any returned slice | the returned-slice checks in the `code-reviewer` brief |
| hygiene, refactor, or structure | `self-explaining` and `lean`; `algorithm` for layout, search and matching, diffing, parsing, or graph traversal |
| a new or removed primary surface | `attention`, `reversibility`, `responsive-bands`, and `motion`, `map-marks`, `installed-app` or `agent-action` where the surface has them, with the `/ui-build` captures |
| a one-way change | `moment`, `evidence`, `boundaries`, `smallest-slice`; `spec` when a spec was written |
| a path `pnpm checks:changed` calls a security surface, or a `security-raw-sinks` raise record | `security`; comment-only hunks skip it |

In a campaign of many slices the pilot slice goes first; its findings become
lettered amendments at the top of the shared brief before the rest start
(`/delegate`). Review each slice as it returns, then land it, or add it to its
integration branch, at once (`/integrate`); do not hold slices for the end.

## 2. One fix round

- `land`: go to §3.
- `fix`: send the numbered list unchanged to the same
  agent, in the same worktree. It answers each number with a commit, or with one
  line when a finding conflicts with its brief; you decide those.
- Send the fixes back to the `code-reviewer` only when a fix changed behaviour or
  answered a `security` or `algorithm` finding; otherwise check each number
  against the fix commit's diff yourself.
- A finding that comes back a second time means the slice needed judgment:
  re-plan the slice before sending it out again.

## 3. Merge

**One branch** (a single task). The landing may start in the branch's
worktree, which it then clears unless another process, such as the shell that
started it, stands there.

    pnpm conflicts:scan -- --head=<branch>
    pnpm pr:land <number>    # in the background; exit 0 merged, 1 handed back

`pnpm pr:land` marks the draft ready, waits for its CI run and merges it green.
For a head behind `main` it first runs every contract and the tests that reach
both sides on the trial merge, here. No pull request waits for another. It always
makes a merge commit. Do not poll GitHub in a loop: every merge shares one API
quota.

- **Refused on a conflict**: in the branch worktree run
  `pnpm conflicts:resolve`. It merges `origin/main` uncommitted, settles what a
  machine can without losing a line, and prints the packet that holds the rest:
  both sides of each hunk and the commits that say why. Resolve those by
  intent, never with a blanket `--ours` or `--theirs`: a hunk the slice only
  reworded (comments, test titles, messages) takes `main`'s code and re-applies
  the wording where it still fits; a hunk where both sides changed behaviour
  goes back to the author. `git add` each file, then
  `pnpm conflicts:resolve -- --check` names every line either side wrote that
  the result lacks: put it back, or accept it with
  `"--dropped=<file>:<reason>"` and paste the printed line into the commit
  body. Commit, rerun the slice's acceptance and `pnpm checks:changed -- --run`,
  push, and run `pnpm pr:land <number>` again.
- **Red**: `pnpm pr:land` already reran only the failed jobs once on the same
  head, so this is red twice. Read the failing context and its run. A context
  known to flake gets one more attempt with `--flaky=<context>`; any other
  failure goes to a debugging agent with the run URL and what `pnpm pr:land`
  printed.

- **Red only together with `main`**: a shared test failed on the trial merge.
  Merge `origin/main` in the branch, run the command it printed, repair, push,
  and land again.
- **`main` is red**: repair `main` first, in a pull request landed with
  `--repairs-main`; every other one waits for that.
- **A whole run of `main` is red** (Windows, the app on Linux, the browser
  suite): merges go on, but its repair goes before other work, by the session
  that merged the cause or else the one that reads it. Two hours after the run
  ended without a repair on `main`, revert the merge that broke it:
  `git revert -m 1 <merge>` on a branch of its own, landed like any other. A
  flaky browser spec is quarantined instead, and a job no runner took is rerun.
  No release is cut meanwhile. `pnpm main:health` names the run, what merged
  since the last green one, and the time.

**Parallel slices** land here one by one when each works alone. Slices that need
each other go into one integration branch, at most four (`/integrate`).

## 4. Clean up after the proof

`pnpm pr:land` ends by removing the local branch it landed and its worktree, or
names why it kept them. The lead then runs `pnpm worktrees:clean -- --apply`, which
clears every other finished worktree, branch and idle build folder.

For a branch it kept, or one left on origin, only after it merged and from the
main checkout:

    pnpm bundle:prune -- <branch>            # dry run: the merging commit, or why it keeps
    pnpm bundle:prune -- <branch> --apply

It deletes a branch only when `git merge-base --is-ancestor <head> origin/main`
holds, so a squashed, rebased or cherry-picked copy never costs the original
commits their name. The apply step removes the worktree, closes an open draft,
deletes the local branch, its `worktree-agent-*` twin and the origin branch
(also when only the origin copy is left), then runs `git worktree prune` and
`git fetch --prune`. It lifts a worktree lock only when the locking process has
exited, or when the lock is your own session's (the prune process or one of its
ancestors) on a branch proven merged with a clean worktree; a lock held by any
other live process stays. `not provably landed` means the head is not in
`main`'s history: report it. A branch kept for a lock or uncommitted changes
merged and waits for its holder. Never delete either by hand, and never select
a branch another session created.
