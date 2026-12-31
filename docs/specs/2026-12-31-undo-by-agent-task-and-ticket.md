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

**The rule under all of it.** Only what is shown to be the agent's is taken back. All else is named and left. A file is shown to be so where each of
these holds, and one that fails is not guessed at:

1. How it stood before is known: Atlas read it, or the commit has it and Git was not told to look past it. A file that came was not in the folder under that name, ignored or not.
2. It was written between the end of the look before and the end of the last call.
3. The calls that ran then ran for sure, and all of them were of one request.
4. It does not stand again as somebody else had left it, and no stash that held it is gone.

- **State.** The commit `HEAD` names, and the bytes of each file that differs from it. Git holds the rest. Read with the kept index
  (`hardened_git::KeptIndexes`), so a folder Git does not remember costs one slow look and no more.
- **Step.** The states right before and right after one call that may write, with its task, agent, conversation, request, ticket and time. What
  changed between two steps is nobody's: the person or another program did it.
- **Two calls at once in one folder.** A file that the tool names is its own. For any other nobody can tell, so it is shown as such and never taken back.
- **A call that waits for the person's answer** writes nothing yet, so what changes until then is not its own. An answer in Atlas waits for a new look. Of a key in the terminal nobody knows whether it was a yes, a no or nothing, until the call ends. Where it ended after one key, that key was the yes, and what followed the look is its own. After more keys than one, all since the first is named and left. A call that never ends may have been refused, so the next call takes a new look, and nothing of the open one is taken back.
- **Commits that were not made in this worktree during the call**, by the log of `HEAD` (a pull, a switch, a colleague's), brought files in. They are not its own.
- **A file new to the look that stood on the disk before** (Git ignored it, or it lay elsewhere) is the person's: named, not copied, never deleted. It is known by its times and, as `sed -i` writes a file anew, by the names that Git ignored at the looks. Of a folder that is ignored whole, or a repository inside, only the folder's name is known, so what shows there is named as unsure. Only where a file with the same bytes is gone did the agent move it.
- **Two names of one file on the disk** (`a.txt`, `A.txt` on a Mac) are never taken for a file that came and one that went.
- **Never copied:** a file whose name may hold a secret, a whole copy of such a file or one that shares half its lines, one Git ignores, one over 8 MB. A single value inside other text, or lines that were rewritten, are not known again. The step says that it left some out. The secret-named files are read for that, and only sums of their lines are held, in memory.
- The call waits for the state before it, two seconds at most; calls that come at once wait one after another. After that it goes. What it wrote is not known then, and the step says so. The same where Git did not answer. After three slow looks nobody waits for five minutes.

- **What an agent only brings back**, as `git stash pop` does, is of whoever wrote it. The files of a stash that went are named and left.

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
is left. The undo is a step of its own, written down before the first file, so it can be taken back too, also after a crash halfway. What is undone is read from the files of each
folder, not remembered. The index is left alone, and a file whose staged text is still the one from before is named.

## What it cannot keep apart

What the person saves in the folder while a command of the agent runs counts as the agent's: a file on the disk does not say who wrote it, and a command says nothing of what
it writes. A tool that names its files has no such gap but in those files. So an undo can take the person's lines out with the agent's. The page says so where the request is and
in the question, shows the lines before the press, and *Bring back* returns every one of them for 14 days. Closing the gap needs a folder that the agent has for itself.

One more: a file that Git ignores is not copied. Where the agent itself deletes or overwrites it, or moves it away and writes it whole anew, Atlas cannot give the old text back, and the new file under the new name is the agent's.

## Not in it

An agent opened in a tab: that is the person's own shell, and no hook tells Atlas of its calls. Today a task starts with Claude Code alone, so Codex is not seen at all.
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

Tried since in the app on macOS by another session: one request beside another's lines and the person's, a ticket after its merge, and back again. What went wrong there is in the
revisions. The repaired version was tried there again on 2026-12-31 with the real Claude Code: what held and what did not is in the last revision.

## Where it goes

- A rule crate for steps and taking back, on `hardened-git` and `confined-files`; copies in Atlas's own data folder with the store of `agent-undo`.
- `terminal-host`: `Opening` takes a judge for a talk. The one for tasks lets every call go as the program finds, and keeps steps.
- A place of its own on the Git screen, grouped by ticket, task and agent. Review and the list of Work stay as they are.

## Revisions

- 2026-12-31: first draft, with the trial on practice repositories.
- 2026-12-31: as built: `agent-steps`, the judge of tasks in `terminal-host`, `compositions/agent_changes` and *Agent changes* on the Git screen. The ticket is worked out as a step is read, from its branch and time, so one written later is found too. A step holds no words of the person. A call that Atlas could not look at in time still goes; what it wrote is named and not taken back.
- 2026-12-31: a review and a trial in the app found 14 faults, three of which could delete the person's own work; those that Linux can show were made to fail in a test first, and names of another case have a test that only a Mac runs. New: files that stood there before, calls that are asked about, two names of one file, secret text under another name, what is undone by the files themselves, the step before the files, the limits while the app is open, blame only for the same lines, and how the page names what it does not know. Left as they are: the person's saves during a command, which the page says, and agents in a tab.
- 2026-12-31: a second review and a second trial in the app. Held: an ignored file that Git came to show, edits while a question in Atlas waits (let go and refused), a rename that changes only the case, a ticket after its merge and without its worktree, and a repository of 19,471 files, where each of 26 commands that wrote was recorded (median 0.39 s a call against 0.12 s without Atlas). Three faults were left for the next revision: a key in the terminal that answers nothing, an ignored file that a call writes anew, and the copy that an undo makes. Repaired with this revision: a secret file more than one level down in an ignored folder, or over 1 MB, was copied under its new name.
- 2026-12-31: the three faults repaired, and the rule under them written down, as the same kind had come back by a new way each time. `by_chance.rs` plays a person and two agents in any order (ignored files, open questions, keys, stashes, forced adds, flags, a repository inside) and asks that no word of anybody else goes with an undo. The revision before lost words in 54 of 120 rounds. It found one way more, a popped stash. New: a file that holds secret text is not undone, as its copy could not be kept.
