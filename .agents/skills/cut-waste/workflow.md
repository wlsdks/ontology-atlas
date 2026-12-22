# Cut waste

Waste is cost that left nothing behind: work built and undone, a cause fixed
again, a run nobody could use, a check that could not have said no. The owner
asked for this on 2026-12-22: small gains compound only when each one holds, and
repeating a fix that did not hold makes things worse.

Four jobs, no new roles. One agent never holds two of them for the same waste.

| Job | Who | Gives |
|---|---|---|
| Find | `repo-inspector` | at most five wastes: cost, cause with its evidence, whether it was fixed before |
| Choose | the lead | one cause |
| Remove | `bug-fixer` for a cause, `implementer` for a known change, `principal-engineer` when it came back | the smallest change |
| Judge | an agent that did neither of the two before | kept or reverted, from the number |

## 1. Measure

Run `pnpm waste:scan` and keep its output in the session scratchpad. It sets the
last seven days beside the seven before. Add what this session itself wasted:
a tool that refused its own command, a brief misread, a run repeated.

## 2. Find the cause

Give `repo-inspector` the output. For each waste it returns the command that
prints the number, the cause at a `file:line` or a pull request, and earlier
attempts from `pnpm improvements:index`, `pnpm decisions:find` and
`git log -S`. A waste with no command to measure it is a hypothesis; it waits.

## 3. Choose one

Take the largest cost whose cause is known. One cause per change, so its number
can be read. Two causes run side by side only when their files and numbers do
not touch. Before the fix, write three lines: the number today, the number that
counts as better, and the day to look again.

**A cause that came back is not fixed the same way again.** When the scan lists a
folder under "Causes that came back", or an earlier improvement names the same
cause, stop patching. `principal-engineer` reads the last fixes together and
answers one question: which one property, were it impossible to break, would have
made all of them unnecessary? The change is that property, or nothing.

## 4. Remove it

Prefer, in this order:

1. delete the step, file, rule or check;
2. make the wrong thing impossible in code or types;
3. a script that says no early, proven by `/gate-probe`;
4. one line in a brief, only when 1 to 3 cannot hold it, and it replaces a line.

A fix that adds a document, a role or a gate and removes nothing has to say what
it costs each week and why the cause cannot simply go.

## 5. Judge

After the change has landed and enough work has passed (three days, or ten uses
of the thing), the judge runs the same command. Better: keep it, and update its
file in `docs/improvements/` with both numbers. Not better: revert it and write
the file as `historical`, so nobody tries it a third time. Not enough use to tell:
say so and set one more date; after two dates, revert.

## 6. Stop

Stop when the round's own tokens exceed what the waste costs in two weeks, or
when the largest waste left is under one percent of the week. Report in ten
lines: the number before and after, what was removed, what was reverted, and the
one cause for next time. The workflow leaves no plan or log in the repository.
