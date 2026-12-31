---
title: "Take back what an agent changed, by request, agent, task or ticket"
doc_type: spec
status: current
area: git
date: 2026-12-31
decisions: [d5f9a9e0]
---

# Take back what an agent changed, by request, agent, task or ticket

**One sentence.** Pick a request, an agent, a task or a ticket, see every file it changed, commands included, and take exactly that back while
everything others wrote since stays.

## What the owner asked for

Said on 2026-12-31, translated: changes by agent, by task and by ticket, solved close to perfectly; design it, check that it is possible, build
all of it. It takes the place of [one turn at a time](../ideas/put-back-one-turn.md).

## Today

Only the conversation of the map undoes a turn, and a code file that a command alone changed is not in it. The agent of a task runs with no judge
(`terminal-host`, `OfWhat { judge: None }`), so nothing of its calls is kept.

## How a change gets its owner

- **State.** The commit `HEAD` names, and the bytes of each file that differs from it. Git holds the rest. Read with the kept index
  (`hardened_git::KeptIndexes`), so a folder Git does not remember costs one slow look and no more.
- **Step.** The states right before and right after one call that may write, with its task, agent, conversation, request, ticket and time. What
  changed between two steps is nobody's: the person or another program did it.
- **Two calls at once in one folder.** A file that the tool names is its own. For any other nobody can tell, so it is shown as such and never taken back.
- **A call that moved `HEAD` to commits older than itself** (a pull, a switch) brought files in. They are not its own.
- **Never copied:** a file whose name may hold a secret, one Git ignores, one over 8 MB. The step says that it left some out.
- The call waits for the state before it, two seconds at most. After that it goes, and its step has no undo.

## How it is taken back

For each file, the picked steps from the newest to the oldest, each a three-way merge: base is what the step left, ours is what stands, theirs is
what stood before the step. A text that is not there any more, or never came to this folder, changes nothing.

| Where it stands | What happens |
|---|---|
| Others changed other lines since | Those stay, the picked change goes |
| Others changed the same lines since | The whole file is left as it is and named, with whose change is in the way; picking that one too takes both back |
| Committed | History is not rewritten. The reversal is an uncommitted change |
| Merged, squashed, the worktree gone | The same steps are taken back in the project's own folder |
| Pushed | The same. The screen says that the way back is not committed |
| Binary, link | Taken back only where it stands as the step left it |

It shows first what goes, what stays and why, and then waits for a press. Just before it writes, each file is looked at again, and one that moved
is left. The undo is a step of its own, so it can be taken back too.

## Not in it

Anything outside the folder: a message sent, a database, a deploy, an installed program. Agents started outside Atlas. Work from before this version.
That the code still builds once the lines are out: the tests say that.

## The bar, set before building

| Must be true | Trial with real Git and scripts in the place of agents, 2026-12-31 |
|---|---|
| Files changed by a command come back like those of an edit | 6 of 6 files in the case for it |
| Nobody else's line is lost | 0 lost; 268 random rounds with two agents and a person, 685 files, 606 taken back, 79 left and named |
| A file that is left is left byte for byte | 0 changed of 79 |
| No secret-named file is copied | 0 of 2 |
| A state takes under a second | median 0.14 s in this repository (19,484 files), 0.32 s in one of 100,000. Where Git remembers nothing of the folder: 3 to 9 s, once |

The twelve set cases passed: half by shell, two agents on one file, the same line, both picked, two calls at once, committed, a merge inside the
call, one ticket over two agents and two squash-merged worktrees that are gone, pushed, secret names, binary and large files, an undo undone.

Not tried yet: a real agent, macOS, the app.

## Where it goes

- A rule crate for steps and taking back, on `hardened-git` and `confined-files`; copies in Atlas's own data folder with the store of `agent-undo`.
- `terminal-host`: `Opening` takes a judge for a talk. The one for tasks lets every call go as the program finds, and keeps steps.
- A place of its own on the Git screen, grouped by ticket, task and agent. Review and the list of Work stay as they are.

## Revisions

- 2026-12-31: first draft, with the trial on practice repositories.
- 2026-12-31: as built: `agent-steps`, the judge of tasks in `terminal-host`, `compositions/agent_changes` and *Agent changes* on the Git screen. The ticket is worked out as a step is read, from its branch and time, so one written later is found too. A step holds no words of the person. A call that Atlas could not look at in time still goes; what it wrote is named and not taken back.
