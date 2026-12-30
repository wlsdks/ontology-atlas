# Several sessions, one release

For when the owner wants what several sessions are doing now to go out together.
One session with one task does not use this: it checks and lands its own branch
(`/merge`). The [workflow](../workflow.md) holds here too, but for what this
guide changes: the number of branches, and when the checks run.

The aim is two full runs in all. The computer has one slot for heavy work
(`pnpm heavy:who`), so ten sessions that each run everything wait for each other
and check trees that nobody ships.

## Who does what

One session leads: the one the owner asked to prepare the release. It asks every
other session of the repository what it is doing, and keeps one list: the work,
its branch, its session, its state. Everything on the list goes in; only the
owner takes something off.

**A session with a branch**

1. Runs `pnpm checks:changed -- --run --slice` once, as the work is finished. No
   browser suite, MCP comparison, Windows lint or program size: it stops one
   that only waits for the slot, and lets one that already runs end.
2. Merges `origin/main` where the lead says that the two conflict.
3. Does not push and opens no pull request. It sends the lead the full SHA, the
   worktree, the ids of its change and decision records, a file with the pull
   request text, which checks passed on that SHA, and what it did not try.
4. Then commits no more to it, unless the owner or the lead asks for a change;
   it sends the new SHA.

**The lead**

1. `pnpm integration:start <release topic>`, once.
2. As each SHA arrives: checks that the branch stands at it, reads the diff, and
   has the review that is due (`/merge` §1) done, also of repairs made after a
   review. Then `git merge --no-ff <branch>` and `pnpm typecheck`, and nothing
   more: not `integration:add`, which runs a set of checks each time and stops
   at four. It resolves a conflict as the workflow says, and tells the session.
3. Waits until every branch is in. A full run before that is thrown away.
4. **First full run:** `pnpm integration:pr`. It goes on past a failure, so one
   run names them all, but a failed build, generator or type check ends it:
   repair that and run it again.
5. **Repairs all of them together,** each by the session that knows the code or
   by the lead, as commits on the integration branch. While repairing it runs
   only the test that failed.
6. **Second full run,** the same command; it skips what passed on the same
   inputs. Only a new failure is a reason for a third.
7. Uses the merged app as a person would, above all what the sessions said they
   did not try, then `pnpm pr:land`.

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
