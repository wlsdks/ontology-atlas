# Integrate parallel work

Slices that need each other reach `main` through one integration branch: they
merge into it as they return, with no CI, and the one integration pull request
runs CI once. A single task, or a slice that works without the others, does not
use this; it is one branch, one draft and one `pnpm pr:land` (`/merge`). Where
several sessions work for one release, read
[several sessions](guides/several-sessions.md) first.

## Rules that hold at every step

- **History survives.** Every commit of every slice reaches `main` as it was
  made. A slice enters the integration branch only by `git merge --no-ff`
  (`pnpm integration:add` refuses anything but a merge commit whose second
  parent is the slice head), and the integration branch enters `main` only by
  `pnpm pr:land`, which makes a merge commit. Never squash, rebase-merge,
  `git merge --squash`, `git rebase` a slice onto the integration branch, or
  cherry-pick a slice's commits in place of merging it.
- **Slow checks run once.** A worker runs `pnpm checks:changed -- --run --slice`
  once, when the work is finished: static checks, the unit tests nearest to the change, every
  contract test, and the tests and clippy of the crates it touched, for what the slice changed since this
  branch. It lists every failure of one run. After a small fix it reruns only what
  failed. The slow steps (browser specs, builds, the
  Windows Rust lint, the MCP comparison, program size, desktop readiness),
  `pnpm knip` and the `test:mcp` suites run once, in step 3. A worker may run by
  name a browser spec that proves its own behaviour. Once its slice is merged it
  does not run slice checks again.
- **At most four slices, landed the day it opened.** `pnpm integration:add`
  refuses a fifth. A larger feature lands in several integration branches one
  after another, each leaving `main` working: what a person cannot use yet stays
  out of the menus. `--over="<why>"` joins a slice that cannot work apart, and
  the pull request shows the reason.
- **Merge as each returns.** Do not hold slices for the end; a conflict is
  cheapest while that slice is fresh.
- **Delete only what `main` holds.** A branch name goes only after
  `git merge-base --is-ancestor <head> origin/main` succeeds. A branch that
  fails it is reported, never deleted by hand.

## 1. Start, before the fan-out

    pnpm integration:start <topic>

It creates `integration/<topic>-<yyyy-mm-dd>` from `origin/main` in
`.claude/worktrees/integration-<topic>`, pushes it, and runs
`pnpm install --frozen-lockfile --offline` and `pnpm messages:build` there so
the first slice's checks can run. Pushing starts no CI:
every workflow's `push` trigger is limited to `main`, and the `pull_request`
triggers need a pull request. Then brief each slice with `pnpm brief:new`
(`/delegate`): its own branch and worktree, `--slice` checks, no push, no pull
request.

## 2. Add each slice as it returns

Review it first (`/merge` §1-2: the review when one is due, one fix round). Then, in
the integration worktree:

    pnpm integration:add <slice branch>

It merges with `--no-ff` and runs the same light `--slice` checks on the merged
tree, no slow step among them. It does not push: the branch is pushed once, in step 3. On a conflict it stops with the files listed and the merge in
progress. Resolve each by intent, never with a blanket `--ours` or `--theirs`:
a hunk one side only reworded takes the other side's code and re-applies the
wording; a hunk where both sides changed behaviour goes back to an author.
Keep both sides' keys in `messages/<locale>/<Namespace>.json` and recount a
ratchet on the merged tree. Then
`git add`, run `pnpm conflicts:resolve -- --check`, which names any line either
side wrote that the result lacks, `git commit --no-edit`, and run `pnpm integration:add <slice branch>`
again: it continues with the checks. After a fix commit for a red check, run
it again too; it re-checks every path changed since that slice's merge.

`pnpm bundle:plan -- --no-fetch <slice branch>` previews a slice's trial merge
against `origin/main` and the files it shares with the other slices named.
`--base=<ref>` works for `plan` only; `bundle:prune` deletes against
`origin/main` alone.

## 3. Open the one pull request

After the last slice, in the integration worktree:

    pnpm integration:pr -- --title="<type>: <what it does>" [--notes=<file>]

It merges `origin/main` (stopping on a conflict the same way; resolve, commit,
run it again), runs every check the whole change selects, once:
`pnpm checks:changed -- --run` on every path changed since `origin/main`, deleted
ones included, with `pnpm knip` and `pnpm typecheck` added. This
is the only local run of the slow steps. Unit tests further along the imports and
the Rust tests of untouched modules run in the one CI run of step 4. Then it pushes, and opens one draft into `main`
(or updates the open one). The body lists each component as branch @ head sha,
a `### Conflicts` section naming each file that conflicted and the merge commit
that resolved it, and the lanes that passed. `--notes` adds your summary and
how each conflict was resolved. Read every file two slices both touched before
you continue, even without a textual conflict. Rendered slices attach their
local spec runs. One `code-reviewer` reads the pull
request when the `AGENTS.md` workflow table requires one.

## 4. Merge it

    pnpm pr:land <number>

This is the one CI run. It marks the draft ready, waits for the checks of that
head alone, and merges green with a merge commit. Start no whole run on the
branch: `pr:land` starts `main`'s right after the merge, and a red one is
repaired or reverted as `/merge` §3 says. Red returns: fix it on the integration branch with a new
commit, push, and run `pnpm pr:land <number>` again.

## 5. Clean up

`pnpm pr:land` ends by removing the integration branch, its slices and their
worktrees here, or names why it kept one; the lead then runs
`pnpm worktrees:clean -- --apply`. For what it kept, and for drafts and origin
branches of the slices, only after `pnpm pr:land` exited 0:

    pnpm integration:prune -- <integration branch>            # dry run
    pnpm integration:prune -- <integration branch> --apply

It reads the components from the integration branch's own merge commits and
hands them, with the integration branch, to `pnpm bundle:prune`. For each head
in `origin/main`'s history it removes the worktree (integration and slices),
closes an open draft, and deletes the local branch, its `worktree-agent-*`
twin and the origin branch; then it runs `git worktree prune` and
`git fetch --prune`. It refuses while the integration head is not in `main`,
and exits 1 naming every branch it kept, such as a slice that moved after it
was merged, and stops if `git fetch --prune` fails. Report those; never
delete them by hand. Run it from the main checkout, since it removes the
integration worktree; `git status` is clean at the end.
