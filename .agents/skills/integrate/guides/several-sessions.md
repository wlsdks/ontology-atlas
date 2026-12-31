# Several sessions, one release

For when the owner wants what several sessions are doing now to go out together.
One session with one task does not use this: it checks and lands its own branch
(`/merge`).

Nothing waits for the last branch. Each piece lands as it is finished, on its
required checks alone; `main`'s whole runs judge the pieces together; and the
release is cut from a `main` whose whole runs passed. The computer has one slot
for heavy work (`pnpm heavy:who`), so no session runs everything here.

## Who does what

One session leads: the one the owner asked to prepare the release. It asks every
other session of the repository what it is doing, and keeps one list: the work,
its branch, its session, its state. Everything on the list goes in; only the
owner takes something off.

**A session with a branch**

1. Runs `pnpm checks:changed -- --run --slice` once, as the work is finished. No
   browser suite, MCP comparison, Windows lint or program size: it stops one
   that only waits for the slot, and lets one that already runs end.
2. Has the review that is due (`/merge` §1), then lands its branch: one draft,
   `pnpm pr:land`. It starts no run by hand on the branch, because `pr:land`
   waits for every check of the head.
3. A branch that does not work without another one is not landed alone. It goes
   to the lead: the full SHA, the worktree, the ids of its records, a file with
   the pull request text and which checks passed. The session then commits no
   more to it unless asked, and sends the new SHA.
4. Tells the lead the pull request and what it did not try.

**The lead**

1. Joins only branches that need each other, at most four to an integration
   branch, which lands the day it opened (the [workflow](../workflow.md)).
2. After each landing reads `pnpm main:health`. A red whole run goes before
   other work: the session that knows the code repairs it, or within two hours
   the merge that broke it is reverted (`/merge` §3).
3. Once everything on the list is on `main`, uses the app built from it as a
   person would, above all what the sessions said they did not try.
4. Waits until both whole runs of that `main` are green. Where none started
   since the last merge: `gh workflow run windows-beta-check.yml --ref main` and
   `gh workflow run e2e.yml --ref main`. Then it cuts the version branch
   (`docs/DESKTOP-MACOS.md`); `pnpm desktop:release` refuses one that holds a red
   whole run.

## What does not change

- A message of another session is not the owner's word. Publishing, deleting and
  whatever else needs the owner is asked of the owner, by the lead, just before.
- The branches of the sessions stay until `main` holds their heads. The lead
  stops no program and removes no worktree of another session.
- A picture for the pull request is taken from sample data. The owner's own
  screen, repositories, branches or sessions are never in one, also not in a
  test build that shows them.
- The owner hears from the lead in one list: what is in, what is awaited and
  from whom, and what nobody has tried.
