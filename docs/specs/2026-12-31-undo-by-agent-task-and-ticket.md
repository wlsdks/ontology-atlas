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
2. It was written after the look before had ended and the call had gone on, not while the call waited for that look, and before the end of the last call.
3. The end of a call that may have written it was heard, and it was written before that end. The calls that may have run then were all of one request. A call that began and was not heard to end proves nothing.
4. It does not stand again as somebody else had left it, under this name or uncommitted under another, unless an undo would only add lines. And no stash or branch that held it is gone.

- **State.** The commit `HEAD` names, and the bytes of each file that differs from it. Git holds the rest. Read with the kept index
  (`hardened_git::KeptIndexes`), so a folder Git does not remember costs one slow look and no more.
- **Step.** The states right before and right after one call that may write, with its task, agent, conversation, request, ticket and time. What
  changed between two steps is nobody's: the person or another program did it.
- **Two calls at once in one folder.** A file that the tool names is its own. For any other nobody can tell, so it is shown as such and never taken back.
- **A call that waits for the person's answer** writes nothing yet, so what changes until then is not its own. An answer in Atlas waits for a new look. Of a key in the terminal nobody knows whether it was a yes, a no or nothing, until the call ends. A key that may be the answer waits for a look, 250 ms at most, before the program has it. Once the call ends, what follows the last key is its own; what changed between two such keys is named and left. Where a look came late, all since the first key is named and left.
- **Commits that were not made in this worktree during the call**, by the log of `HEAD` (a pull, a switch, a colleague's), brought files in. They are not its own.
- **A file new to the look that stood on the disk before** (Git ignored it, or it lay elsewhere) is the person's: named, not copied, never deleted. It is known by its times and, as `sed -i` writes a file anew, by the names that Git ignored at the looks. Of a folder that is ignored whole, or a repository inside, only the folder's name is known, so what shows there is named as unsure. Only where a file with the same bytes is gone did the agent move it.
- **Two names of one file on the disk** (`a.txt`, `A.txt` on a Mac) are never taken for a file that came and one that went.
- **Never copied:** a file whose name may hold a secret, a whole copy of such a file or one that shares half its lines, one Git ignores, one over 8 MB. A single value inside other text, or lines that were rewritten, are not known again. The step says that it left some out. The secret-named files are read for that, and only sums of their lines are held, in memory.
- The call waits for the state before it, two seconds at most; calls that come at once wait one after another. After that it goes. What it wrote is not known then, and the step says so. The same where Git did not answer. After three slow looks nobody waits for five minutes.

- **What an agent only brings back**, as `git stash pop` does, is of whoever wrote it. The files of a stash that went are named and left.

- **A whole copy** of uncommitted text with words of somebody else in it (`cp a.txt a.bak`, or over a file that was there) is named and left, as it may be the last place of those words. It is known by the sum of its bytes among those that the looks found. A copy of text that is all the agent's own, or as a commit has it, and an empty file are the agent's. So is a file that it moved: both places go back in one undo. However often it was moved, an undo follows it step by step through every place it had, and where one of them stays as it is, the last one stays too. Each goes only once the places before it were written. A new file in a step that version 2.23 or older wrote down does not prove that the agent wrote its text, as they did not tell copies apart.

- **What another program wrote last** is not the agent's. macOS leaves a mark (`com.apple.provenance`) on a file for whoever wrote, moved or changed it last, and a program hands its mark on to all that it starts. So what an agent writes in a terminal of Atlas has the mark of Atlas, and a file with another mark, or with none, is named and left, also one that a tool named. Programs that were installed the same way can share a mark, so the mark of Atlas proves nothing. Apple does not document it. Where Atlas gets no mark itself, on a disk that keeps none, for a file without a mark on another disk than the data of Atlas, and on Windows and Linux, all is as without this rule. In a folder that the agent moved, the files keep the marks they had, and go back: a file with the text of one that went in the same call is not asked for its mark. The mark is compared in memory, and never kept or sent.

- **What changed while a call waited for the look** was not written by the call. It is known by the time of the file, or as the file is not as it was read. Named and left. Where no other call ran meanwhile, its text is read before the call goes, so it is known also where the call then moves or copies the file whole.

- **Text with another home.** What an agent fetches with `git stash apply`, `git checkout mine -- .` or `git merge --squash mine` counts as its change while the stash or the branch is there, since an undo loses nothing then. Once the stash is dropped or the branch is deleted, by whomever, and no other branch of this computer leads to it, the steps since it was made name its files and leave them. The stashes and branches of the last look are kept beside the steps, so one that goes while Atlas is closed is missed at the next start. Two kinds of steps keep their undo: one that ran on the branch that went, as a task's branch does after a squash merge, and one whose undo only puts lines back. Where Git has nothing left of what went, where more than six went at once, or where the kept list cannot be read, nobody can say which files it held, so those of every step it may be in are named.

### Every way a call begins and ends

A program tells Atlas before a call, and mostly after it. Between the two Atlas knows only that the call was announced. So Atlas looks at each beginning and each end, and writes down what changed in between: of a call whose end was heard as its change, and of one that is still open as unsure. Once the end is heard, that becomes its change too. So calls that run side by side keep their undo, and an Atlas that ends in between leaves no claim it cannot prove.

| The call | What Atlas hears | What is recorded |
|---|---|---|
| Runs and ends, well or not | Beginning and end | Its change, with a way back |
| Runs beside others of its request | The same, in any order | Theirs, each once an end that covers it is heard |
| Runs beside one of another request | The same | Only a file that a tool named. The rest is named |
| Refused by the program or in Atlas, and Atlas is told | Beginning, then the refusal | Nothing |
| Stopped by a deny rule or by another hook | Beginning alone | What changes until the turn ends is named, but for what a call that did end wrote |
| Asked about: let go in Atlas | Beginning, question, answer | What follows the answer |
| Asked about: a key in the terminal | Beginning, question, a key | What follows the last key, once its end is heard. What changed between two keys is named |
| Refused in the terminal | Beginning, question, perhaps a key | Named from the key on, else nothing |
| Interrupted, or the agent crashed or left | Beginning, and the end of the turn | Named |
| Its end is lost | The same | Named |
| Its end is heard late, or before its neighbour's | The time at which Atlas heard it | What was written after that time is not its own, but for a file that its tool names, until the look that follows |
| A tool that names its files and fails | Beginning, and that it failed | Named, as it mostly wrote nothing |
| A command that goes on in the background | An end at once | What it writes later is nobody's, or of the call that runs then |
| Of a helper, also after the turn | Its own beginning and end | As any other |
| Begins with no word, or before Atlas had looked | Nothing, or too late | Named, or counted as not seen |
| Atlas ends while it runs | Beginning alone | What was written down stays as unsure. What changed since the last look is not recorded |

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

What a command has written by a program that Atlas did not start, as a container (`docker run -v`) or a helper that already ran, has the mark of that program on a Mac. It is named as not told apart and stays, and so does what the agent writes in that file afterwards: the mark does not tell a container from an editor. Where the command had written over what the person had not committed, that text has no way back on the screen: the undo leaves the file and names it. Its copy is kept with the step, for 14 days within the same 1 GiB, so that a later version can offer it.

What the person saves in the folder while a command of the agent runs counts as the agent's where no mark tells of another program (above), or where the command wrote, moved or touched that file once more after them, `chmod` too: a file on the disk does not say who wrote it, and a command says nothing of what
it writes. A tool that names its files has no such gap but in those files. So an undo can take the person's lines out with the agent's. The page says so where the request is and
in the question, shows the lines before the press, and *Bring back* returns every one of them for 14 days. Closing the gap needs a folder that the agent has for itself.

One more: where an agent changed a line, the person added another, and the agent then threw both away with `git checkout -- file`, the undo names the file and does not bring the person's line back, since that would take out the line that came back. Where the agent had only added lines, it does.

Another home is known for a stash and for a branch of this computer that is deleted. Text that came from a commit, a tag, a branch that was moved or one of a remote counts as the agent's.

One more: a file that Git ignores is not copied. Where the agent itself deletes or overwrites it, or moves it away and writes it whole anew, Atlas cannot give the old text back, and the new file under the new name is the agent's.

One more: a copy of a file that Git ignores (`cp out/plan.txt plan.bak`) is the agent's, so an undo takes it out also where the original was overwritten since. A look reads no ignored file but those with a secret name, so it does not know the text. To find it, each look would have to go through every ignored folder, packages and builds as well. And nobody can say who wrote an ignored file: most are what a build made, and a copy of one of those, an ordinary thing to ask for, would lose its way back.

One more: an ignored file, or one of a repository inside, that an agent moves over another one (`mv notes.log b.txt`) counts as what the agent wrote there. An undo puts the old text of `b.txt` back over it, and the words that were in `notes.log` stand nowhere in the folder then; *Bring back* returns them for 14 days. Old times are no proof of such a move. `cp -p`, `rsync -a`, `tar -x` and `unzip -o` write them too, and a look that took them as proof named the file and kept no copy of what it covered, so neither the undo nor *Bring back* had the person's uncommitted text of `b.txt`. Proposed for later: take as proof that an ignored file which was known before is gone, and always keep a copy of the text that was covered.

One more: a copy is known whole alone. Where an agent put lines of the person's into another file (`cat a.txt b.txt > c.txt`), that file is the agent's, and an undo takes it out also where those lines stand nowhere else by then.

One more: a call waits about a tenth of a second between the reading of a file and its start. Where the person saves in that moment in a file that stood as the commit has it, or in a new one, and the command then writes in that same file, moves it or copies it, nothing tells of the save. A file that differed from the commit before has the gap only where the command changes what it moved or copied, as with any partial copy. A tool that names its file has no such gap. On Linux and Windows the times of a disk may lie 20 ms behind the clock, so a new file of the last 20 ms counts as the command's there.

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
- 2026-12-31: a third review and trial in the app. Held: the three repairs and the speed. One fault that blocked: a call that a deny rule or a hook stopped counted as running until the turn ended, so what the person saved then was deleted by an undo. A change is now an agent's only once the end of its call was heard, and the table of every way a call begins and ends says what is recorded for each. Also new: a dropped stash or a deleted branch takes the way back along, and a line that an agent threw away comes back where the undo takes none out. The random trial now stops calls, loses and delays their ends, runs them side by side and in the background, applies and drops stashes, and fetches from a branch and deletes it.
- 2026-12-31: a fourth review, and a third trial in the app that held. New: the stashes and branches are kept on the disk, as one that went while Atlas was closed let an undo take the last copy; work done on a branch that was squash merged and deleted keeps its undo; a line that somebody added and an agent stashed and dropped comes back, while one they changed is named; an answer in Atlas after a key in the terminal leaves what came between to the person. The random trial closes Atlas too, and does not count the branch that is checked out as another home.
- 2027-01-01: an answer typed in the terminal can be undone too. The look and the key had gone out together, and the agent wrote 0 to 1 ms after the key, before the look had ended, so all ten of ten such answers were left as unsure; now none of twelve. The key waits for the look, at most 250 ms, off the main thread (106 ms at the median on this repository of 19,867 files, debug build). The accepted gap of what the person saves while an approved command runs now also covers the calls that were answered with several keys, as what follows the last key is the call's.
- 2027-01-01: a review of that change, and the random trial with a person who saves while a call waits. Repaired: an older fault, in which an agent's whole copy of the person's uncommitted text was undone after the original had been overwritten, so that their last words in the folder went; such a copy is named and left now. What was saved between the look and the key counted as the call's. A tool that names its file waits for the look too, as the time of a file did not tell a save in the same tick from the look: such a key had waited for nothing, and now waits as any other. Measured anew on this repository of 19,874 files, debug build, three times 60 keys each: 67 to 74 ms at the median for a command and 67 to 70 ms for a tool, 124 ms at most, none too late. Each of the three was seen failing first. Rounds 400 to 700 of both trials lost no word, where five of the first 40 did with the second fault put back.
- 2027-01-01: three older ways repaired in which an undo took a word of the person, each with a test that failed before. A file that the agent moved twice (`mv own.txt a.txt`, `mv a.txt b.txt`) went although its first place had been written anew. A file that an editor replaced while a call waited for the look counted as the agent's once it was moved. A step that version 2.23 wrote still vouched for a whole copy. The random trial had skipped the first two; it has a game of moves now and no longer leaves out the second. The same rounds before and after: of 100 games of moves 5 lost a word, now none, and 71 files were undone, now 64; of 80 games with keys none and none, 49 and 51; of 80 others 1 and none, 28 and 27. That one is a way that stays open, an ignored file moved over another one, and the trial now leaves this order out. Two runs of the same rounds differ by a few files. Nine files that had been moved on stay now: five held the lost words, and the first place of the other four holds another text by now. A repair of the open way was taken back before it reached anybody: it took old times as proof of a move, and so lost what the person had written under a `cp -p`. Left open too: a copy of an ignored file.
- 2027-01-02: what an editor saves while a command runs is known on a Mac by the mark of its last writer. Measured on one Mac, macOS 27.2: Visual Studio Code has another mark than Atlas, and Orca has the same. In 300 random rounds in which such an editor saved after the command had written and before it ended, 1 lost words with the rule and 26 without; that one is the file of a repository inside that was moved over another, named above. A mark costs 0.02 ms a changed file. A review found that a left file's earlier text was in no step, so that a sweep of the copies took it; a step names it now, and the test that showed it lost failed before.
