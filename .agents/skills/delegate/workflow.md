# Delegate to parallel agents

Concurrency is not the risk; uncoordinated shared state is.

## 1. Do not delegate small or entangled work

Keep work local when it needs a handful of tool calls, merely rechecks your own
result, or edits the same files. Delegate exhaustive inventories,
environment-isolated work, and reviews whose value is independence.

## 2. Decide how each slice lands, then generate the brief

A slice that works alone gets its own pull request (`/merge`). Slices that need
each other join one integration branch, at most four: run
`pnpm integration:start <topic>` before the first of them starts
([`/integrate`](../integrate/workflow.md)). Pushing it runs no CI.

```bash
pnpm conflicts:scan
pnpm brief:new -- --slug=<branch> --owns=<path,...> [--worktree=<path>] [--read=<path,...>] [--port] [--budget=<text>]
```

`brief:new` writes the six handoff headings of
[agent-team.md](../../../docs/engineering/agent-team.md) and fills their
mandatory lines: the writer's own worktree (a sibling of the shared checkout
unless `--worktree` names one; never the shared checkout) and its branch, with
the branch check before each commit; whether servers may run (Playwright
picks its own free port pair), owned and read-only files, no stash, no
`git add -A` and no worktree deletion, scratch in the session scratchpad, the
focused checks for the owned paths, primary sources, the merge rule, and the
budget. The merge rule: commit on the slice branch, do not push, open no pull
request. The check rule: a worker runs `pnpm checks:changed -- --run --slice` once, when
the work is finished. After a small fix it reruns only what failed, and after the
lead has merged the slice it does not run slice checks again. That command leaves
out the slow steps (browser specs, builds and the others it names); they run once, in the lead's `pnpm integration:pr`. A worker may run by
name a browser spec that proves its own behaviour.

Under its headings add only what a script cannot know: the intent and the
decisions already made, the acceptance command, the facts with their evidence
paths, what is uncertain, and the if-then lines. The receiver writes the
Restatement. Choose `--owns` so no
file is in two slices and none is changed by an open pull request.

## 3. Ownership a script cannot assign

- **Ratchet baselines:** only one agent edits a ratchet file. Two branches
  lowering one literal cannot be combined arithmetically; the merging owner
  recounts after integration and lowers it once.
- **Design values:** the slice that declares `design-contract` owns
  `control-class.ts`, the ramps in `app/styles/` and the design-system rules.
  An implementation agent that cannot express a needed value reports the gap;
  it does not add a parallel value.
- **Approval:** the author of a change does not approve it.

## 4. One procedure, many slices

For a sweep, rename or translation across areas, write the procedure once in a
scratchpad brief and give each agent that file plus its slice id:

- a manifest built by a script from `git ls-files` maps every path to exactly
  one slice;
- slices are sized by the work in them (files, cases, seconds), not by
  folder: one agent must read every owned item in one context, or it returns
  having judged the rest by name (a 130-spec slice came back so twice);
- one pilot slice runs first; its review becomes amendments at the top of the
  brief before the fan-out;
- every slice reports each owned path's outcome (changed, nothing to do, or
  skipped with a reason), so coverage is counted, not trusted.

As each slice returns, `/merge` reviews it and `pnpm integration:add` merges
it into the integration branch at once with `--no-ff`, so conflicts are
resolved one slice at a time; `/integrate` then carries the one pull request to
`main` and prunes every branch and worktree whose head `main` holds. The lead
runs `pnpm worktrees:clean -- --apply` each time a returned branch is merged.
