---
title: "Git: one screen, two jobs"
doc_type: spec
status: draft
area: git
date: 2026-12-22
decisions: [304ae050]
---

# Git: one screen, two jobs

**In one minute.** `/git` does two jobs, told apart by two tabs. **Repository** is plain source control over every file, code included. **Ontology** reads the
same Git by meaning. Without an ontology there are no tabs, only Repository, and a person who wants nothing but Git can open one and is never asked for a map.
The owner also asked for a different Git account per project; that has [its own spec](2026-12-22-a-git-account-per-project.md). **The promise:** a commit
holds what you saw and chose, or it says at once what else went in.

**One place to look.** This spec governs the screen: tabs, bar, commit form, Repository, door, branches to act on, and the order of all work.
[The earlier spec](2026-12-22-git-unfinished-work-and-what-landed.md) (*U* below) is read only where the Order table sends you.

Evidence marks: **owner**; **Mac** (this repository, 2026-12-22); **bench** (scratch repositories, same day); **P n** (finding n of
[the pain research](../research/2026-12-22-git-pain-with-parallel-agents.md)); **ours** (judgement). No policy brief was read; records were found with
`pnpm decisions:find`.

## Person and moment

A developer returns to a checkout that they or an agent changed. They see what changed, commit part of it, sync, and move to the next branch. Two people share
this scene: the core person (`1c8b10e1`), whose repository holds an ontology, and one who wants only Git. The owner, 2026-12-22, in two messages: Git must
divide into what is for the ontology alone and what manages source code as a whole, and people must be able to use Atlas for Git alone; and the owner, among
others, wants each project to work under a different Git account.

**Nobody has yet been observed using Atlas for Git alone.** Criterion 7 observes it. Remembered for one thing: **a commit made here holds what you saw and
chose, or Atlas says at once what else went in, and it carries the name you meant.**

## Today

- Git commands run only in a folder granted for documents (`src-tauri/src/git/runner.rs:30`). Status, history, commit and Discard see only the open folder
  (`vault_pathspec`, `src-tauri/src/git/repo.rs`); Commit takes all of its changes (`src-tauri/src/git/snapshot.rs:285`).
- Push is refused while the folder has an uncommitted change (`snapshot.rs:70`). Every Git verb but the commit runs with the repository's hooks off
  (`src-tauri/crates/hardened-git/src/argv.rs:48-52`), so Push already skips `pre-push`, and says nothing of it.
- **Mac**: 77 of 5,438 commits in 30 days touched the map; 44 of the 77 also changed other files.
- A picked code folder is asked about a map (`0688d1ee`); *Open as it is* opens the whole repository as a document folder.
- Nothing shows the name a commit will carry. With no email set, Git made one up from the computer's name (**bench**).

**Three losses in the app today are fixed on their own branch, before landing 1a, which builds on them:** a deletion whose file is still on disk is refused;
*Stop* and the time limit end Git with `TERM`, wait, then `KILL` what is left; Pull stops before it replaces an ignored or untracked file, one an incoming
rename lands on included (`--no-renames`), and names it.

## Patterns that already worked

| Pattern | Why it worked, how it fails | Borrowed, and what is new |
|---|---|---|
| A tick per file (common in Git clients; general knowledge, an assumption) | The choice is visible without learning the index; fails when a late file joins unseen | The tick; new: a late file never joins, and a changed one stops the commit |
| Carry or leave the changes on a switch, answer remembered (P 8: 26 reactions, 38 comments) | One question at the moment it matters; an unrememberable one drove people away | Both; new: the result line always says which happened |
| The Trash | Everyone knows how to get a file back | For new files, which Git cannot return |

## Problem and alternatives

The first problem is reach: the screen sees one folder of a repository. The second is identity: nothing says who the commit is from until it is pushed.

| Way | Why not |
|---|---|
| Status quo: *Open as it is* plus today's screen | the whole repository becomes documents Atlas may write, and Commit takes everything |
| One mixed list | the owner asked for two functions; meaning and lines need different reading |
| Two rail destinations | two bars and two commit forms for one branch |
| **Two tabs, one bar, one form** | chosen |

**Where this departs from the owner's idea.** The owner asked for two functions. The *reading* is split; the *commit* is not, since 44 of 77 map commits here
also held other files. *Wrong if* people commit from Ontology and never take the offered rest.

## Order

| Landing | The person gets | Specified in |
|---|---|---|
| **1a** | Repository over today's opened folders: all changed files, chosen commit, all commits, sync, a stopped merge, the name on the next commit; beside them, who is in this folder | here |
| **1b** | Ontology tab | U Part 1, plus *The commit form* here |
| **1c** | the door | here; its own landing (see *The door*) |
| **1d** | Git accounts, one per project | [A Git account per project](2026-12-22-a-git-account-per-project.md) |
| **2** | the list of unfinished work; create, switch, stash | list: U Part 3; the rest here. Not before 1c |
| **3** | one branch as one change; the graph | U Part 4; the graph needs its own spec |
| **4** | amend, parts of a file, rename, push any branch; delete with put back | U Part 6 for delete; the rest unspecified |
| **5** | agents' state on other branches, collisions, what landed by concept | U Parts 5 and 2 |

1a to 1c reach `main` together only if 1c turns out small. By my reading it does not. **1d needs only 1a** (its line in the commit form) and waits for neither
1b nor 1c, so it is built beside them and lands as soon as it is ready: a commit under the wrong name is hard to take back once pushed, and the owner needs it
now.

**Between 1a and 1b** the second tab keeps today's reading of the documents, today's Discard and today's Restore, each with today's sentence. The sync track,
today's commit form and the command behind it (`git_snapshot`) go with 1a: that command would commit the whole folder without the new checks. Documents are
committed in Repository, where they stand first. The suggested subject for a commit of documents is missing until 1b; the lead accepts that.

**What moves landing 4 up.** *Amend*: **Mac**, 5 amends beside 351 commits, so it waits. It moves into landing 2 when the owner's own reflog passes 1 amend in
20 commits, or one of criterion 7's people leaves Atlas to amend. *Parts of a file*: it moves up when a partly staged file appears in 2 of those people's
repositories, or anyone splits a file elsewhere to commit it. *Running `pre-push` hooks* is there too, with its own decision.

**1a changes one public sentence.** The guide says "Your code is only read, never changed." (`docs/guide/from-your-repo.md:21-22`, and its translations). It
stays true of building a map and is narrowed to that, since Discard and *Abort merge* change code on a press.

## The screen

**Tabs** stand under the bar: *Repository*, first and the default, then a second one wherever the open folder holds a document Atlas reads (`doc_count` above
0, `src-tauri/crates/open-folder/src/rows/contents.rs:13`). It is *Ontology* when the folder holds one (`shape.map`, `:44`) and *Documents* when not: an
organization folder, a wiki without nodes, plain notes. Both are the same tab, U Part 1, under one address; only the name follows the files. An empty folder,
or a repository opened only for Git, has no tabs. The tab is in the address, so the last one returns with the screen. **Bar**: repository and folder, branch,
state, last check, and Fetch, Pull, Push as U Part 1 describes; it is the same on both tabs.

Push no longer waits for uncommitted files. Where the repository has a `pre-push` hook, one line beside Push, and beside *and push* in the form, says before the
press that Atlas skips it. The rail's count becomes the number of changed files in the repository, "99+" at most.

**Who is in this folder (1a, a slice of its own that the rest does not wait for).** Beside the branch, once: Claude Code *is working*, *is waiting for you*, or
*is open* in this folder; a press opens Running. It speaks of **an agent Atlas can see**: the line's hint says that others may be working here too. It never says
that the agent made these changes: Atlas knows the folder a session was **started** in, not who wrote a line or where the agent went since. None seen, switched
off or failed: nothing stands there, never "no agent", and the bar is whole without it. No *last seen*: Atlas keeps no past sessions.

It is the list Running and Needs you read, under their switch, and it runs for Git only while Git is visible. The owner allowed it on 2026-12-22 (record D3).
The read behind it also touches the sessions' own files, as it does for those screens; Rust cuts the answer, and **only a session's state and folder reach this
page**. The sentence in Settings and the rule change in the same slice. Codex needs another read, and a session's name more of this one; the owner was asked
about neither, so both wait for landing 2 and their own record.

### Changed files

One list, in this order: conflicts; the open folder's documents; other files by folder; files at the repository's root. A row has a
tick, name, folder, what happened, and lines added and removed. The heading carries no total: people subtracted it from the button's count. The button says how
many go in, and the press beside the heading how many do not.

**The lines stand beside the list, not in it.** The left column holds the form, the list and the past commits, with their search; the right pane is one
continuous read of every changed file in the list's order. A press on a row brings its file to the top, and the list follows the reading. The pane asks only
for the files near what is on screen. Each file's heading carries the same tick as its row, with the same warning, and *Discard*. A file of over 1,000 changed
lines starts folded, with its count, and a press shows 3,000 at most, then *Open the file in your editor*. Whatever is folded or cut says how much is not
shown. Folded, it is still ticked and committed. *Wrong if* someone commits a folded file they did not mean to.

**In Repository a document is drawn as code is**: old line, new line, changed words marked, with line numbers and the unchanged lines around them, every change
in it, front matter too. Before a commit the screen shows what Git will commit, in one form. The merged reading belongs to Ontology. Where every old line of a
block has its new one and a line is over 120 characters, each old line stands directly over its own new one, in any file; else Git's order stands. Rust
answers every file as lines, in the order they are drawn. *Wrong if* people who commit documents here open Ontology or a terminal first to read them.

**"Your editor" is the system's text editor** (`open -t` on macOS; elsewhere the press shows the file in its folder). Never a plain open, which could run a
script. Rust refuses a link, and any path Git does not list as changed or in conflict.

**What starts ticked.** If anything is staged, exactly the wholly staged files. Otherwise every file except those the table starts unticked. Ticks stay in
page memory, and **a file the person unticked stays unticked after their commit**: the next press would else take what they had just left out. Once the person
touches a tick or the message, **a file that appears later arrives unticked** and says so, and the button's count never rises by itself. *Select all* ticks
every file but those exceptions; each of them is ticked by hand, one at a time. While any file is unticked the heading's tick shows a dash, and one press
beside it lists only those files, each with its reason if Atlas left it out. A row ticked there stays until *Show all*; the view changes no tick. The
heading's tick selects all, or clears when nothing more would be selected.

| Kind of file | Starts | What the row says and does |
|---|---|---|
| Withheld, as *What is withheld* says | unticked | its name and that it may hold secrets; no text and **no line counts**, which would make "not read" look false. Ticked, it says who could read it after a push |
| Partly staged | unticked | ticked, the whole file goes in and the staged part is not kept apart |
| Staged, while others are not | ticked | one left unticked stays staged as it was |
| Over 50 MB | unticked | its size |
| Over 1,000 changed lines; over 2 MB of patch | ticked | folded, as above; the size alone |
| Binary, image; Git LFS | ticked | name and size; no lines, never the pointer's text |
| Submodule | ticked | its two short commits; changes inside it are named, and committed there |
| Link; only permissions changed | ticked | the target, or "permissions"; a link is never followed |
| In conflict | **no tick** | *A stopped merge* |
| **Removed from Git, kept on this computer** (`git rm --cached`) | **no tick** | one row for the two Git prints. Ticking the deletion would commit the text on disk, so Rust refuses it too; a terminal commits it |
| **A folder that is a repository of its own**, such as a worktree inside the project | **no tick, no Discard** | named; Git would record a pointer nobody else can follow |
| Its filter was replaced by Atlas (separate fix) | **no tick, no Discard** | why, and to use a terminal |
| A name changed only in letter case; a new file outside a sparse checkout; only line ends changed | **no tick** | Git refuses these by file; why, and to use a terminal |

**What is withheld.** A file's text is withheld when its present name, or the name it had before this same change, is secret (`path_refusal`). *This same
change* is what is being shown: the uncommitted work, one commit, or a branch as one change. It covers a staged rename, a move over another file, a merge that
brings the rename, and an uncommitted plain move with unchanged bytes. Such a row starts unticked, like any secret one. **Atlas promises no more than that**:
a file moved and edited before Git was told of it is not recognised, and in later commits the file is an ordinary one under an ordinary name, so both are
shown.

**Fresh.** Read on arrival, on focus, after each act, and every 10 s while the window is in front (**Mac** 68 ms, **bench** 61 ms at 5,000 files). A read over
1 s stops the timer; *Read again* stands instead. No new file watch.

### The commit form

One component for both tabs: subject, *Add description*, the count, *Commit*, *and push*.

- **From Ontology** it commits the changed documents. When other files are uncommitted it says how many and offers them: a press opens Repository with the
  message kept and ticks as *What starts ticked* says, so a secret, partly staged or very large file is never ticked by that press.
- **What was shown, before Git starts.** Rust receives each path with what its row was drawn from: size, time in nanoseconds, change time, inode, mode, and
  for a submodule its commit. If one differs, nothing is committed and the files are named.
- **The branch that was shown.** The press also carries the branch the page showed. When `HEAD` stands on another by then, moved by a terminal or an agent,
  Rust commits nothing and says so (`commit.branchMoved`); message and ticks stay, the list and the bar are read again, and the next press goes to the branch
  now shown. When `HEAD` is on no branch by then, nothing is committed either, and the detached state stands instead.
- **A file whose shown lines are out of date** is marked on its row and heading as soon as a read finds it, and its old lines stay until the person presses *Read
  again*. While one is ticked, Commit waits and names it; *Read again* or unticking it frees the press. Atlas never renews lines somebody has read: the next press
  would then commit text they had not. A file whose lines were not shown yet has nothing old on screen, so its row renews itself. The check in Rust stands
  either way, for a change between two reads; the files it names then follow the same two rules.
- **What went in, after Git ends.** Rust compares the commit's paths and contents with the ticked files as they stood at that check, through Git's own
  conversion, or every file with CRLF or in LFS would be named. A hook that formats or stages, or an agent that wrote meanwhile, shows here: the result names
  those files and offers their lines. Nothing is undone unasked.
- **The person's index is safe.** `git commit --only`, with paths on standard input. An untracked name is first made known with `git add -N`, which stages no
  text; its undo runs on a refusal, on *Stop* and when that `add` itself fails. After a commit **the ticked paths, and every other path it holds that was not
  staged before,** are set to it in the index. Otherwise a file a hook edited reads as partly staged, and one a hook added is deleted by the next plain commit
  anybody makes. A rename sends both names. In Repository, Atlas adds nothing to the message.
- **Repository requires a subject**; spaces alone are none. Commit does not wait for it: pressed without one, or with Enter in the subject field, it writes
  nothing and runs no hook, the cursor goes into the field and one sentence under it says what is needed, until the first character that is not a space.
  Ticks, description and *and push* stay. Where Commit already waits for another reason, that reason stands instead. Rust refuses an empty subject by itself
  too. Ontology is not touched by this: Atlas can write a subject there.
- **Hooks run.** Meanwhile the form says so, for how long, and offers *Stop*. There is no cut-off. After *Stop*, `HEAD` is read again, since a commit stopped in
  `post-commit` exists: the sentence says which it was. On Windows a job ends without `TERM`: a lock left there is named, never deleted. A refusal shows the
  last 12 lines of output under the button; message and ticks stay. Skipping hooks stays in the terminal.
- **While Git is stopped** in a rebase, cherry-pick or revert, Rust refuses the commit, which Git would take; the page's waiting button is not the guard.
- **The result** stands under the button until the next act. With nothing left uncommitted the form is gone, and the result stands above the past commits. *View
  commit* opens it in the pane.

### The name on the next commit

One line in the commit form, never in the bar: *As Kim · kim@work.example* and *Change*. It is drawn when no email is set, when none of the last 200 commits here
carries this email, or when this repository sets its own; so a person with one account sees it before their first commit in a repository and then not again.
With no email the line is two fields and Commit waits. *Change* opens the two fields, says that terminals and agents use them here too, and *Set for this
repository* writes `user.name` and `user.email` to the repository's own Git settings. The person's own settings are never written. If a setting that wins stands
elsewhere (`GIT_AUTHOR_EMAIL`, a worktree's own settings), the line names it. A signing key from another setting than the email is said: the host may show the
commit as unverified. [The accounts spec](2026-12-22-a-git-account-per-project.md) makes *Change* a short list in 1d.

**Before any write to a repository's settings**, the name in 1a and *Connect a remote* included: the file must be a plain file, not a link, inside the common Git
folder, and that folder must answer the listed one. Otherwise the write could land in `~/.gitconfig` or in another repository: it is refused and the file named.
**Undo puts values back**, one by one, so a line another program wrote meanwhile stays; whole bytes only while the file is as Atlas left it. A name that is set
twice is said, not guessed.

### Discard

It asks first (`019004eb`). *Changed* means the last commit has the file; *new* means it does not, staged or not.

- **A changed file** goes back to the last commit. Its text can be put back until Atlas closes: Rust holds 8 MB in memory and drops nothing held for a new
  one; the question says when a text does not fit and cannot be recovered. This is U's "Part 6, discard", moved here because lost work is the best-evidenced
  harm (P 1).
- **What can be put back stays reachable for as long as Atlas holds it.** The result with its *Put back* stands until the next act; from then on one line
  above the past commits says how many files can be put back, and a press lists them, each with *Put back*. **With each text Rust keeps which act took it,
  Discard or Abort, and when**; the files stand grouped under that act and its time, the latest act first, with the date when it was another day. A row has
  the file's name and folder. One sentence over the list says how long they are kept. No line when nothing is held. Put back writes only while the file is as
  the act left it, or when no file stands there; if it changed since, nothing is written, and *Copy the kept text* gives the held text. A withheld file's text
  is not copied: the sentence says to move the newer file away and press Put back again. The same holds for what an aborted merge keeps.
- **A new file** goes to the system's Trash, never deleted. If the Trash refuses, the file stays and the row says so. macOS first; elsewhere *Show in folder*.
- **A rename** is both: the old name comes back, the new file goes to the Trash.
- **A file whose staged text differs from the one on disk** is refused, whatever it is, as U refuses it for documents: one of the two texts would go.
- **Restore uses the same store from 1b**, when the Ontology tab brings it. Until then today's Restore keeps today's sentence, which is true of it.

### A stopped merge

Pull merges, never rebases, so a merge is the only stop Atlas can cause and the only one it finishes. **Ready means the person settled the file here or in an
editor**, not that no mark is found:

| Conflict | Ready when |
|---|---|
| Text with marks | it changed since the stop and holds no mark; it opens in the editor |
| Binary, image, or any conflict Git wrote no marks for | *Use this branch's file* or *Use the other side's file* was pressed. Our side stands on disk already, and would win unseen |
| Deleted on one side | *Keep the file* or *Delete the file* was pressed |

**Choosing a side, *Keep* or *Delete* stages that file** at once (`git add`, `git rm`), so the choice survives a restart. It is the one thing Atlas stages
outside a commit. The index then no longer says that the file was in conflict, so Rust takes the conflicted files and both their sides from the merge itself
(`git merge-tree`), not from the index: a settled file stays listed as settled, and its choice can be changed. Before Git 2.38 it leaves the list after a
restart, and a terminal changes the choice.

**An image in conflict shows both sides**, side by side with each size, 8 MB a side at most, since choosing unseen is a guess. A larger one, another binary, or
a file with a secret name shows its name and, unless secret, its size.

**Finish merge** waits until all are ready, says it commits every staged change, and cannot choose files: Git refuses that. **Abort merge** asks and names
every file whose edits go. `git merge --abort` alone drops whatever was staged during the stop, by the person or an agent, so Rust first compares each staged
path, the files the merge left in conflict aside, with what the merge itself made (`git merge-tree --write-tree HEAD MERGE_HEAD`):

| The staged path | Then |
|---|---|
| equals the merge's result | the merge brought it; it goes, unnamed |
| differs, and the merge left that path as `HEAD` has it | the person's: unstaged first, so its text stays |
| differs, and the merge changed that path | the person's edit on top: named in the question, its text kept as Discard keeps one |
| the same, edited but not staged | Git refuses to abort over it. Rust holds the text on disk, puts the file back to its staged text, then aborts; named and kept as above. If Git still refuses, the text is written back at once |
| a file that was in conflict, staged and then edited again | Git refuses to abort over it too. Its edits are already named as going; Rust puts the file back to its staged text first, and writes the text back if Git still refuses |
| any but the file in conflict, when the store has no room, or the staged text is neither the merge's nor the one on disk | Abort waits and names it: copy the edit elsewhere and undo it in an editor |

**Put back** after an abort returns each file as it stood, the merge's lines in it included, and says so. Before Git 2.38 there is no such comparison, so
Abort is not offered: the reason, what the terminal's own abort would drop, and the command to copy stand there. The sentence names 2.38, so Rust's check uses
that number. A rebase, cherry-pick, revert or bisect is named, with its files and its two commands to copy.

**The two sides of a conflict.** The lines Git wrote as marks are not drawn, and each side stands under its own heading, with the words only it has marked.
This is how it is drawn: the file on disk keeps its marks, and *Open the file in your editor* shows them. A part both sides started from
(`merge.conflictStyle` `diff3` or `zdiff3`) belongs to neither and is left out. When the marks do not pair up, half edited or one conflict inside another, the
file is drawn as it stands, marks included: a guess would put one side's words under the other's name.

| Stopped | *Already here* | *Being applied* |
|---|---|---|
| Rebase | the branch it goes onto, **and how many of the person's own commits are already on it**: from the second stop on, this side can be their own work | the branch being moved, the commit |
| Cherry-pick | the current branch | the commit |
| Revert | the current branch | the commit, said as being undone: this side is the text from before it |

Git keeps the moved branch's name but only the commit it goes onto. That commit is named by a branch whose tip it is, the followed branch first; when no
branch ends there any more, by its short hash and subject. The bar keeps the moved branch's name through a rebase.

### All commits

The current branch's history, newest first, 200 at a time: subject and time, and the author when the name is not the one this repository commits with. No
number of files, which the opened commit lists, and no line totals: **Mac**, 2.4 s for 200 merges against 37 ms for names. A commit opens to its message, its
author with the email, and its files, read as above against its first parent. Search answers from the whole history over subject, body, author and hash
(**Mac** 0.25 s of 19,353 commits), and says that it does not search file names, which took 5.7 s.

## Branches: create, switch, stash (landing 2)

They stand in the branch menu of the bar and on U Part 3's rows.

- **Create**: a name and a start (here, the base, or the commit that is open). From here, changes come along unasked, since no file moves. It follows no remote
  branch, so Push sends the same name. On a detached commit this is the way out.
- **Switch** with nothing uncommitted is one press. With changes it asks: *Bring them*, *Stash them on this branch*, *Cancel*. *Do this every time* keeps the
  answer on this computer, and the result line still says which happened. When Git refuses to bring them, the files are named and Stash is offered. It runs with
  `--no-overwrite-ignore`: otherwise a local `.env` is replaced by the other branch's, and no stash holds it. The file in the way is named.
- **A branch open in another worktree** offers *Open that folder*. A branch only on the remote is created here under the same name.
- **Stash** takes changed and new files, not ignored ones, under a name (the branch's by default). The list shows every stash of the repository with where it
  was made: all worktrees share them.
- **Pop** finds the stash by its commit. An untracked or ignored file in its way is looked for first and named, and nothing changes. On a clash the files are
  named and the stash stays. **It is dropped only after a return that also restored what was staged**; else it stays, and the line says why. Git drops by position
  only, and another worktree may have added one meanwhile: Git prints the commit it dropped, and a wrong one is put back at once with `git stash store`.
  *Delete* asks, and drops the same way.

**Switch, Stash and Pop** wait while an agent Atlas can see works or waits here, and name it. An open or idle session: Atlas asks. Where agents cannot be read,
the question says so.

## The door (landing 1c)

The door is for a picked Git repository with no map entry that **either has a build manifest**, where today's question is asked (`0688d1ee`), **or holds no
Markdown**. It opens Git at once, and **nothing is written in it.** Any other repository opens as documents, as today, with both tabs and its grant untouched.
That takes in notes kept in Git, and also code with only a README and no manifest Atlas knows; for that one *Open for Git only* stands in the folder menu.
Opened for Git, the rail shows Git, Running and Agents; Map, Harness, Domains, Wiki, Needs you and Review are hidden. A folder inside a repository opens the
repository, by name. A code folder without Git keeps today's question. A repository with an `atlas/` map opens it, with both tabs. One whose map lies
elsewhere, as this one's does in `docs/ontology`, opens for Git only unless Atlas has listed that folder; the folder menu then names it.

- **A third kind of grant, `repository`, made by the picker at this door, or by *Open for Git only* from a document grant on the same root.** The code-folder
  grant will not do: the person was told it is read-only (`.claude/rules/surfaces.md:52`), it covers each enclosing repository and all folders below, and it
  lasts across launches, so Commit, Discard and settings writes would answer in every folder ever connected as evidence.
- **One root, one kind.** Opening for Git takes back a document grant on exactly that root, which an earlier *Open as it is* left there and nothing removes
  today. *Open as it is* stands in the folder menu and gives it again. Under a granted parent folder it cannot be taken back alone, and the result says so.
- **Narrowing takes a press, widening the system's window.** *Open for Git only* works on a root that holds a document grant of its own, not a parent's, and
  is the top of its repository; the old grant goes in the same save that adds the new one. *Open as it is*, *Open its map* and *Make a map* give document
  access, so each opens the system's folder window at the folder, and Rust takes only that root, or its `atlas` folder for a map. The page's word alone grants
  nothing.
- **It stays opened for Git until the person presses *Open its map*.** A pull or an agent that adds `atlas/` decides no grant; the folder menu names the new map.
  The next launch returns to Git.
- **One line, once**, after such a pick: *Opened for Git* · *Make a map*. It covers the person who picked their code to get a map and whom `0688d1ee`'s question
  used to find. After it, Atlas's own words on Git do not mention a map.
- **Hooks are named before the first commit** in a repository opened here that has any: a folder received with its `.git` would run them on that press.

**How a new person finds it.** The door's existing *Open another folder…* does it with no new word, and Git joins the pages that open without a folder, so its
own *Open a repository* stands there. **Open point:** a line on the door such as *A Git repository opens on Git, no map needed* is first-contact copy
(`4ec978df`) and needs the marketer and the owner.

**Cost, by reading.** Landing 1a needs no second gate: the page sends the open folder and Rust finds the repository, as today. 1c needs:

| Where | What must change |
|---|---|
| `src-tauri/src/vault/location.rs:34`, `src-tauri/src/vault/grants.rs` | the picker grants document access before anyone knows what was picked: Rust looks first, then gives one kind; the new kind, its record, and taking a grant back |
| `src-tauri/src/git/runner.rs:18-34` | the Repository commands accept a document or a `repository` grant (12 callers: `status.rs:69`, `snapshot.rs:59`, `:230`, `remote.rs:49`, `:89`, `:174`, `commits.rs:94`, `:298`, `:327`, `document.rs:64`, `:300`, `setup.rs:36`); every other caller of today's gate keeps it |
| `src/app/providers/AppShell.tsx:191-201`, `:279-330`; `src/shared/config/destinations.ts`; `src/widgets/atlas-git-panel/model/use-atlas-git-context.ts:13-18` | without a document folder Git is sent back to `/`; the rail, its count and Git's root follow the open documents |
| `src/entities/vault-session/model/local-vault/use-vault-choice.ts:143`, `:246`, `:325-410` | pick, reopen and launch all end in a document load, which `open_vault_start` refuses (`src-tauri/src/open_vault/session.rs:490`) |
| `src/entities/local-fs-handle/`, `src/features/vault-switch/`, `src/views/first-run/ui/DoorStage.tsx:165-168` | records and rows expect concepts and a map picture; a repository shows its branch |
| `src/views/work-status/ui/WorkStatusPage.tsx:107-109` | takes the repository chosen at the door |

**Judgement: medium, so its own landing.** The session says "no document folder, this repository", so no page learns a second kind of folder. What makes it more
than small is the new grant, taking one back, and launch.

## Flow

1. When the person opens Git, Atlas shows the bar and the changed files as they arrive, then the commits.
2. When they press a file, the pane beside the list moves to it; Escape returns to the row. When they read on, the list follows.
3. When they write a subject and press Commit, Atlas commits the ticked files and says how many; or stops and names the file that changed since it was shown; or,
   when a hook or an agent added something, says what else went in and offers its lines.
4. When a hook refuses, its words stand under the button and nothing they typed or ticked is gone.
5. When a pull stops on a conflict, the files come first, each with what settles it, then Finish merge and Abort merge.
6. When they pick another branch with changes in the folder, Atlas asks what to do with them.
7. When the name on the commit may be the wrong one, the form says it before the press.
8. When Atlas cannot read or does not know, it names the missing fact, keeps the rest and offers *Read again*.

## States

Website, every row: `Out of scope — the website opens no folder; it shows today's header and the app stage`. Strings in quotes are Part 1's or below.

| State | Web | macOS app: what is seen · what can be done |
|---|---|---|
| No folder | Out of scope — as above | `door.*` · Open a repository |
| Git missing; not a repository; bare | Out of scope — as above | today's stages; bare: `stage.bare` · install; Start Git; open another |
| Reading; read failed | Out of scope — as above | frame at once, quiet rows; the last answer dimmed with its time · Read again |
| Nothing changed | Out of scope — as above | `calm.clean`, commits directly under it · sync, read commits |
| 1 to 5,000 changed files; more | Out of scope — as above | all rows, drawn as they scroll; past 5,000 the first 5,000, the true total, and `files.tooMany` · Commit takes the ticked; Select all leaves out those that start unticked |
| Changed since shown | Out of scope — as above | `files.changedSince` on the row and the file's heading, the lines read stay, and Commit waits while it is ticked (`commit.waitsStale`) · Read again; untick |
| Branch moved since shown | Out of scope — as above | `commit.branchMoved`; nothing committed, message and ticks kept · Commit again, to the branch now shown |
| The lines of a file, a document too; folded; cut at 3,000 | Out of scope — as above | old and new lines with their numbers; `files.showLines` or `files.showFirst`; `files.capped` · tick; show them; Open the file in your editor |
| New since the person started | Out of scope — as above | `files.newSince`, unticked · tick |
| Partly staged; staged unticked | Out of scope — as above | `files.partlyStaged`; `files.staged` · tick for the whole file, or commit the part in a terminal |
| Cannot be ticked: removed from Git but on disk, a repository of its own, a replaced filter, a name Git refuses | Out of scope — as above | the *Changed files* table · commit it in a terminal |
| Some files left out | Out of scope — as above | `files.showLeftOut` · only those; Show all |
| An agent in this folder; none seen, off, or failed | Out of scope — as above | `agent.*` beside the branch; nothing · Open Running |
| Secret, binary, image, large, submodule, LFS, link | Out of scope — as above | the *Changed files* table · as there |
| No name or email; the settings file is a link or lies elsewhere | Out of scope — as above | `identity.missing` and two fields, Commit waits; `identity.settingsElsewhere`, nothing written |
| Hooks running | Out of scope — as above | `commit.hooks` with the time · Stop; the rest can be read |
| Commit pressed with no subject, in Repository | Out of scope — as above | `commit.subjectNeeded` under the subject field, the cursor in it; nothing committed · type a subject |
| Refused by a hook, by signing | Out of scope — as above | `commitRefused.title` with the output · Commit again |
| Stopped: before the commit, or after it was made | Out of scope — as above | `commit.stopped`; `commit.stoppedAfter` · Commit again; Push |
| Committed; and something else went in | Out of scope — as above | `commit.done`, counting all the commit holds; `commit.alsoHeld`, named · View commit; See the lines |
| Push with a `pre-push` hook | Out of scope — as above | `bar.pushSkipsHook` before the press · Push |
| Pull would replace an ignored or new file | Out of scope — as above | the file, named; nothing pulled · move or rename it, Pull again |
| No commits yet | Out of scope — as above | every file as new, `empty.noCommits` · Commit; Pull and history wait |
| Detached commit | Out of scope — as above | `detached.title` · read; Commit and Push wait; landing 2: Create a branch here |
| Merge stopped: marks; no marks; deleted on a side; all settled | Out of scope — as above | the *A stopped merge* table; `merge.ready` · open; Use this branch's, Use the other side's; Keep, Delete; Finish. Abort in each |
| Rebase, cherry-pick, revert, bisect stopped | Out of scope — as above | `stopped.*`, files, two commands · copy; Commit, Pull, Push, Discard, Switch wait |
| Conflicts with nothing stopped (a stash returned) | Out of scope — as above | the files · open; Commit waits until no mark is left |
| One worktree of several | Out of scope — as above | the bar names folder and branch; only this folder's changes · the others stand in U Part 3's list |
| No remote; never pushed; offline; both sides ahead | Out of scope — as above | U Part 1 · as there |
| Discarded; too large to hold; moved to Trash; Trash refused | Out of scope — as above | the result; the question says it cannot be recovered; the result; the reason · Put back; Cancel; Show in Trash; nothing changed |
| Something held, after the next act; the file changed since | Out of scope — as above | `held.count` above the past commits, opened: `held.kept`, and over each group `held.discardedAt` or `held.abortedAt`; `held.changedSince`, or `held.changedSinceSecret` for a withheld file · Put back, one by one; Copy the kept text, or move the file and Put back |
| Switch asks; refused; an ignored file in the way; agent at work | Out of scope — as above | the question; the files; the file; the agent's name · as chosen; Open that folder |
| Stash returned; without what was staged; clashed | Out of scope — as above | what returned; `stash.keptStaged`; the files, stash kept · Delete the stash |
| Opened for Git at the door (1c); hooks not yet run here | Out of scope — as above | `door.openedForGit`, once; `commit.willRunHooks` · Make a map; Commit |

## Copy

The content-designer named the tabs and has the last word on the rest. English and Korean for every key stand in the task's `repository-strings.json` and
enter `messages/{en,ko,ja,zh}/atlasGit.json` with the slice that draws them, since an unused key would ship. Part 1's words are reused where they are true of
code: `secret`, `commitRefused.*`, `confirmButton`, `pushOptIn`, `track.*`, `bar.*`.

| Key | Where | English |
|---|---|---|
| `tabs.repository`, `tabs.ontology`, `tabs.documents` | tabs | Repository · Ontology · Documents |
| `files.tickAll`, `files.showLeftOut`, `files.showAll` | over the list | Select all · Show {count} {file/files} not included · Show all |
| `files.showLines`, `files.showFirst`; `files.capped` | a folded file; after the press, when it holds more | Show {count} changed lines · Show the first {shown} of {total} changed lines · Only the first {shown} of {total} changed lines are shown. |
| `agent.working`, `agent.waiting`, `agent.open`, `agent.several` | beside the branch | {agent} is working in this folder · {agent} is waiting for you in this folder · {agent} is open in this folder · {count} agent sessions in this folder |
| `agent.hint` | its hint | Atlas sees Claude Code sessions started in this folder. Others may be working here too. |
| `workStatus.sessions.status` | Settings, corrected; its first and last sentences stay | While Running, Needs you or Git is open it runs {command} every 10 seconds, … |
| `files.commit`, `files.newSince` | button; row | Commit {count} {file/files} · New while you were choosing |
| `files.changedSince`, `files.changedSinceBody` | row; the file's heading | Read again first · This file changed after it was shown. Read it again to commit. |
| `commit.subjectNeeded` | under the subject field | Enter a commit subject |
| `commit.branchMoved` | after a refusal, under the button | Not committed. This folder switched from {shown} to {branch}. Press again to commit to {branch}. |
| `commit.waitsStale`, `commit.changedSince` | under the waiting button; after a refusal | Changed after it was shown: {name} · Not committed. Changed after it was shown: {name} |
| `files.partlyStaged`, `files.staged`, `files.partlyStagedTicked` | row while unticked, both; once ticked | Left out · partly staged · Left out · staged · Commits the whole file |
| `files.secretLeftOut`, `files.secretTicked` | secret name, unticked; ticked | Left out · may hold secrets · Once pushed, everyone who can read this repository can read it. |
| `files.filter`, `files.removedKept`, `files.ownRepositoryBody`, `files.gitRefuses` | heading of a file without a tick | A Git filter changes this file on commit. Commit it in a terminal. · Removed from Git, still on this computer. Commit it in a terminal. · This is a repository of its own. Open that folder to commit in it. · Git cannot commit this file on its own. Commit it in a terminal. |
| `files.terminalShort`, `files.removedKeptShort`, `files.ownRepository`, `files.tooLarge` | their rows; a file over 50 MB | Commit in a terminal · Removed from Git only · A repository of its own · Left out · over {size} |
| `commit.others`; `commit.includeOthers`; `commit.chooseOthers` | form, from Ontology; its press with a subject typed; without one | {count} other uncommitted {file/files} · Keep this subject and choose more files in Repository · Choose more files in Repository |
| `commit.addBody`, `commit.hooks`, `commit.stopped`, `commit.stoppedAfter` | form | Add description · Running commit hooks · {time} · Stopped. Nothing was committed. · Stopped, but the commit was already made. |
| `commit.done`, `commit.donePushed`, `commit.view`, `commit.alsoHeld`, `commit.seeLines` | result | Committed {count} {file/files}. · … and pushed. · View commit · {count} of them {was/were} changed or added while committing: {names} · See the lines |
| `commit.willRunHooks` | form, once (1c only) | Committing runs this repository's hooks. |
| `bar.pushSkipsHookShort`, `bar.pushSkipsHook`, `bar.pullInWay` | beside Push; its hint; after Pull | Skips the pre-push hook · Atlas skips the pre-push hook. · Not pulled. First move the file Pull would replace: {name} |
| `merge.finish`, `merge.abort`, `merge.abortBody` | stopped merge | Finish merge · Abort merge · Your edits in {count} conflicted {file/files} go, and cannot be recovered. |
| `merge.conflicts`, `merge.places`, `merge.remaining`, `merge.clean` | stopped merge | {count} {file/files} in conflict · {count} {conflict/conflicts} · Resolve {count} more {file/files} to finish. · {count} {file/files} merged without conflicts |
| `merge.abortKept`, `merge.abortWaits`, `merge.abortInTerminal` | Abort's question; in place of its press; before Git 2.38 | Your later edits in {count} {file/files} merged without conflicts go too. Only these can be put back, until you close Atlas. · First copy your edits elsewhere, then undo them in your editor: {name} · Atlas needs Git 2.38 or later to abort a merge. In a terminal, aborting drops your edits in conflicted files and everything staged. |
| `merge.aborted`, `merge.putBackEdits`, `merge.putBackNote` | result | Merge aborted. · Put back your edits in {count} {file/files} · Each file comes back as it was just before the abort, the merge's changes included. |
| `merge.pickSide`, `merge.keepOurs`, `merge.takeTheirs` | conflict without marks | Choose a side · Use this branch's file · Use the other side's file |
| `merge.ready`, `merge.usesOurs`, `merge.usesTheirs`, `merge.fileKept`, `merge.fileDeleted` | a settled file | Resolved · This branch's file · Other side's file · File kept · File deleted |
| `stopped.body`, `stopped.bodyConflicts`, `stopped.sideHere`, `stopped.sideApplied` | rebase, cherry-pick, revert, bisect stopped | Finish it or abort it in a terminal. · Fix the conflicts and run git add in a terminal, then continue. Or abort. · Already here · Being applied |
| `stopped.sideHereMore`, `stopped.undoing` | beside the two sides | {name} and {count} {commit/commits} already rebased · The text before {commit} |
| `discard.toTrash` | after a new file's Discard | Moved {name} to the Trash. |
| `held.kept`, `held.discardedAt`, `held.abortedAt` | the opened list; over each group | Kept until you close Atlas. A file that has changed since is not overwritten. · Discarded {time} · Merge aborted {time} |
| `held.changedSinceSecret` | after a refused Put back of a withheld file, with no copy | Not put back. {name} has newer changes. Move that file somewhere else, then press Put back. |
| `held.count`, `held.changedSince`, `held.copyText` | above the past commits; after a refused Put back | {count} {file/files} you can put back · Not put back. {name} has newer changes. · Copy the kept text |
| `discard.body`, `discard.bodyNotHeld`, `discard.bodyUncounted`, `discard.bodyNotHeldUncounted` | question: held; no room; a binary, both | {count} uncommitted {change goes/changes go}. You can put it back until you close Atlas. · … and cannot be recovered: Atlas has no room to keep the text. |
| `restoreConfirmPendingHeld`, `restoreUndo`, `restoreUndone`; `restoreConfirmPending` | Restore from 1b; when there is no room | {count} uncommitted {change goes/changes go} too. You can put {it/them} back until you close Atlas. · Undo restore · Your uncommitted changes are back. · …, and cannot be recovered. |
| `history.title`, `history.search` | over the past commits | Commit history · Find by message, author or hash |
| `switch.bring`, `switch.stash`, `switch.remember` | question | Bring {count} {change/changes} to {branch} · Stash {count} {change/changes} · Do this every time |
| `switch.agentWorking`, `switch.ignoredInWay`, `stash.keptStaged` | in place of Switch; result of Pop | {agent} is working in this folder. Switching would change its files. · First move this file. Git ignores it, and switching would replace it: {name} · Your files are back, but not what was staged. The stash is kept. |
| `identity.line`, `identity.missing`, `identity.scope`, `identity.set` | form; before the press in 1a; its button | As {name} · {email} · Enter the name and email for your commits · Terminals and agents use them here too. Earlier commits stay as they are. · Set for this repository |
| `identity.settingsElsewhere` | in place of the result | Nothing was written. This repository's settings file is outside it: {path} |
| `identity.unsigned` | form | The signing key comes from another setting. The host may show this commit as unverified. |
| `stage.open`, `stage.bare` | Git without a folder; bare repository | Open a repository · This repository has no files checked out. Open a folder that has a working copy. |
| `door.openedForGit`, `door.makeMap`, `door.openMap`, `door.openForGit` | once after a pick; folder menu | Opened for Git · Make a map · Open its map · Open for Git only |

## Edge cases

- **Hangul** names arrive whole from Git's `-z` output; on macOS a name may be stored in two ways, so rows compare by the bytes Git printed.
- **An agent writes while the person commits**: a write after the check goes in, and the result names it.
- **Two windows, or a terminal holding the lock**: "Git is busy in another program"; nothing is deleted to get past it.
- **A repository moved, renamed, or on a drive not attached**: today's missing-folder state; its account lines travel with it.
- **Keyboard**: the list is one stop, arrows move, Space ticks, Enter goes to the file's lines and Escape back, Command-Enter commits from the form.

## Out of scope

- **Force push, rewriting pushed history, deleting a remote branch**: a wrong press reaches other people (`304ae050`).
- **Skipping a commit's hooks, turning signing off**: guards somebody put there. Push's hook is skipped today, is now said, and runs with landing 4.
- **Cloning, creating a repository on a host**: new ways out of the computer.
- **Agents pressing any of this**: every command is the person's press in the app; none joins MCP or ACP.
- **Calling Atlas a Git client in public words**: the owner's words cover the ability, not that sentence.

## Acceptance criteria

Rust tests run on planted repositories, against the built commands, never the page's promise; e2e specs in `tests/e2e/git/` prove what is drawn and pressed.
Paths are under `src-tauri/src/git/`.

1. **What was chosen, or what else went in (1a).** Checked: `repository_commit/tests.rs`, `repository_changes/tests.rs`, `commit-form.spec.ts`,
   `repository-list.spec.ts`.

   | Given | Then |
   |---|---|
   | edits, a new file, a rename with an edit, a Hangul name, a name `-rf`, one staged and one partly staged file; also with no commits yet, and with 5,000 files | a commit of three chosen paths holds those and no other; a staged entry left out is byte-identical in the index |
   | `git rm --cached .env`, new text on disk | one row, no tick; the command refuses the path; `HEAD` and the index are unchanged |
   | a file written after it was shown: other size; same size with the old time put back; only its mode; a submodule on another commit | no new commit; the file is named |
   | the branch switched in a terminal after the page was drawn; `HEAD` detached likewise | no new commit; message and ticks stay; the sentence names the branch now here and the next press commits there; detached, Commit waits |
   | a document changed in 7 lines, two of them front matter, with a list mark; two neighbouring lines of over 120 characters, both changed; a document and a code file, each of 1,001 changed lines, then of 3,001 | the first is answered and drawn as lines, with no press: the added and removed lines, their numbers and their order are those of `git diff`; each long line stands over its own new one; the others start folded with their count; a press shows all 1,001, and 3,000 of 3,001 with what is not shown |
   | a subject that is empty, or spaces, a tab and a full-width space, from the page and straight to the command; with a `pre-commit` that writes a marker | no new commit, no marker, index as before; on the page the cursor is in the subject field and ticks, description and *and push* stand |
   | two files unticked by hand, the rest committed | the two are still unticked |
   | a ticked file changed after its lines were shown; after only its row was | Commit waits and names it, and the old lines stay until *Read again*; the row renews itself, and Commit does not wait |
   | a `pre-commit` that edits and stages the ticked file; one that adds a file and updates another; a write during a sleeping hook | the commit exists; the result names exactly those files; the next status shows no file of the commit as staged, and a plain commit of one other file changes only that one; the same when the ticked file was staged before |
   | a ticked file with CRLF under `autocrlf`, one in LFS, no hook | nothing is named |
   | a worktree inside the project; a rename of letter case only; a new file outside a sparse checkout; only line ends changed | no tick; the command refuses each |
2. **Refused, stopped, thrown away, not lost (1a).** Checked: `repository_commit/tests.rs`, `discard/tests.rs`; words and ticks kept, `commit-form.spec.ts`.

   | Given | Then |
   |---|---|
   | a `pre-commit` that fails; one that sleeps and is stopped; an `add` that fails for one of two names | index as before, no `*.lock` in the Git folder, and `git commit` in a terminal works |
   | a commit stopped in `post-commit` | it exists, and the sentence says so |
   | a rebase, cherry-pick or revert in progress | the command refuses |
   | Discard of a new file, staged and unstaged; of a rename with an edit; with a Trash that fails | same bytes in the Trash, the old name back; on failure the file in place |
   | Discard of two texts that do not both fit in 8 MB | the second question says it cannot be recovered; the first can still be put back |
   | Discard, then a commit of other files; the same, with the discarded file edited meanwhile | Put back is still offered and returns the same bytes; nothing is written over the edit, and the held text can be copied |
   | a discarded `.env`, written anew since; then that file moved away | Put back refuses, offers no copy and says to move it; then it returns the same bytes, and the moved file stands |
   | one file discarded, another held by an aborted merge, two of one name in two folders; then the list is opened | each stands under its own act and time, the latest first, and the two of one name show their folders; after a restart no line stands |
   | Discard of a file, code too, whose staged text differs from the disk | refused; both texts stand |
3. **A merge loses nothing it did not name (1a).** Checked: `merge_stop/tests.rs`, `merge.spec.ts`.

   | Given | Then |
   |---|---|
   | a conflicting image, untouched | not ready; the command refuses Finish; *Use the other side's file* leaves their bytes in the commit |
   | a side chosen, a file kept, a file deleted; then Atlas starts again | each is staged and still listed as settled; the other side can still be chosen; Finish holds the last choice |
   | a conflict settled and staged, then edited again; then Abort | the question names it; Abort succeeds and the file equals `HEAD` |
   | during the stop a new file is staged, an untouched file is edited and staged, another edited only; then Abort | all three texts stand on disk; only the files the question named changed |
   | a rebase stopped at its first commit, and at its second; its target branch moved on since; a revert; marks in `diff3` style; one mark deleted by hand | the sides name the target; then the target and one commit; then a hash and subject; the undone commit; no common text under a side; the file as it stands |
   | our side renamed a file theirs edited; then Abort | the folder equals `HEAD`: none of their text is left |
   | a file the merge brought cleanly is edited: staged; not staged | named; Abort succeeds; Put back returns the bytes it had |
   | the same with the store full; with one text staged and another on disk; with Git older than 2.38 | nothing changes; the file is named; for Git 2.37 the sentence with the command, for 2.38 the button |
   | Pull, with an ignored and a new file where the incoming commits add, or rename a file to, those names | nothing is pulled; both are named; their bytes stand |
4. **Nothing leaks, nothing leaves the repository (1a, 1b).** Checked: `repository_changes/tests.rs`, `identity/tests.rs`,
   `src-tauri/src/work_status/agent_sessions/tests.rs`, `commit-form.spec.ts`.

   | Given | Then |
   |---|---|
   | a token in a committed or uncommitted `.env`, and behind a link; in one renamed to `settings.txt`: staged, moved over a tracked file, brought by a merge, or moved uncommitted with the same bytes; each also discarded and changed again | in no payload, *Copy the kept text* included; the row shows no counts and starts unticked |
   | the same `settings.txt`, edited in a later commit | shown, with counts, and starts ticked |
   | the press from Ontology that offers the other files, with `.env`, a partly staged and a 60 MB file among them | those three stay unticked |
   | `.git/config` a link to `~/.gitconfig`; a `.git` file naming another repository | setting a name writes nothing anywhere and names the file |
   | *Open the file in your editor* for an executable script, a link, a path through a linked folder, a file Git does not list | the script opens as text and does not run; the others are refused |
   | a conflicting image of 9 MB; one with a secret name | no picture in the payload; for the second no size either |
   | a file whose filter Atlas replaced | refused by commit, Discard, Stash and Switch |
   | a Claude Code session working, waiting, replied, ended; one with a name and steps; the switch off; Git hidden; Git, Running and Needs you all asking | the matching word, then none; the payload holds a state and a folder only; no program is started when off or hidden; one read in 10 s for all three |
   | a `pre-push` hook that writes a marker; none | the line stands before the press, and no marker appears; no line |
5. **The name on the commit (1a), and 5,000 files (1a).** With no email Commit waits. After choosing, a plain `git commit` by another program, in the main folder,
   a linked worktree and after a move, carries it; `~/.gitconfig` is byte-identical. Undo returns the values while a line added meanwhile stays. With one global
   email already in the history no line is drawn. 5,000 rows are listed within 1 s, at most 200 in the document, with lines requested only near the screen; a late
   file does not raise the button's count. Checked: `identity/tests.rs`, `commit-form.spec.ts`, `repository-list.spec.ts`; the 1 s by a recorded walk.
6. **Switch and stash lose nothing (2).** A remembered answer is still told. Checked: `switch/tests.rs`, `stash/tests.rs`, `switch.spec.ts`.

   | Given | Then |
   |---|---|
   | an ignored `.env` here, a tracked one on the other branch | Switch refuses and names it; its bytes stand |
   | changes that clash with the branch | no file changes; Stash is offered |
   | another worktree pushes a stash between the look-up and the drop | both the right return and the other stash are there |
   | a stash returned where one new file is in the way of three | no file changes; the one is named |
   | a stash with staged and unstaged text for one file, where the index cannot return | the stash is still listed, and the line says why |
   | a Claude Code session working, waiting, idle, of unknown state, ended | Switch waits, waits, asks, asks, goes |
7. **Only for Git (1c, then the person).** Checked: `door-git.spec.ts`, `src-tauri/src/vault/grants.rs` tests, and notes in the pull request.

   | Given | Then |
   |---|---|
   | a picked repository; the same after an earlier *Open as it is*; each with a relaunch | every file byte-identical, `.git` included; document commands answer `vault-root-not-granted`; Git returns; three destinations |
   | the same under a granted parent folder; a repository with hooks | the result says that Atlas may still write documents there; hooks are named before the first commit |
   | a repository with a README and no manifest; then *Open for Git only*; the same on a folder inside it, or one granted only through its parent | documents; then Git only, also after a kill during the save, and document commands refuse it; refused |
   | *Open as it is*, *Open its map*, *Make a map*, asked by the page with no window, or with another folder picked in it | no document grant is made |
   | a folder only connected as code evidence | Commit, Discard, Abort and settings writes refuse it |
   | `atlas/` added by a pull, then a relaunch | still Git, no document grant, and the folder menu names the map |
   | a repository of Markdown with no build manifest, never opened and opened before | documents, both tabs; its grant is unchanged |
   | the first look, and the second | *Opened for Git* once; then Atlas's own words hold neither "map" nor "ontology" |
   | three developers without a map, for a week: two told only "do your Git work in Atlas", one told to make a map of their code | which job sends the two to another program is written down; the one starts a map unaided |

## Risks

1. **An agent's half-finished work is committed because everything starts ticked.** In 1a: the count on the button, late files unticked, the check before and the
   comparison after. Probe: criterion 7's people are asked what their first commit held.
2. **It is a worse copy of free tools.** People return only for the unfinished work. Then stop after landing 2 and do not chase parity. Probe: criterion 7; if
   they leave for the graph, it moves before the branch page.
3. **The checks make a commit slow or noisy**: comparing before and after costs time at 5,000 files, and a formatting hook makes the result line appear on every
   commit. In 1a: both are measured on the owner's repository before the page is built; one line, never a question. Probe: how often it shows in the first week.

## Later

1. **What an organization folder's Documents tab needs of its own**, such as who said a changed sentence: when its first user asks who, not what.
2. **Search over file names; an image before and after; history of any file**: when one of criterion 7's people looks for it.
3. **Finishing a rebase; commit what is staged in part**: with landing 4's parts of a file.
4. **Finding a map anywhere in a picked repository**: when a second person's map lies outside `atlas/`.

## Owner question

None.

## Revisions

- 2026-12-22: first draft, from the framing the lead accepted and the owner's two messages of the same day. It takes the order of work, the bar, the commit form
  and Discard's put back over from the earlier spec.
- 2026-12-22: Accounts moved forward as landing 1d. The tabs are named; the second stands for any folder with documents.
- 2026-12-22, after the designer's drawing of uncommitted code: lines stand in a pane beside the list; a file over 1,000 changed lines starts folded; one press
  shows only what is unticked; the heading carries no total. A Restore's overwritten text can be put back from 1b.
- 2026-12-22, after an independent review with planted repositories, all 31 findings taken: the promise became "or says at once what else went in"; four kinds
  of file lose their tick; ready, Abort, Discard, Stop and Undo were redefined so that no unnamed text goes; Push says which hook it skips; the door has its
  own grant; every criterion became planted cases. Accounts became its own spec, since another builder builds it. The owner allowed Git to read which Claude
  Code sessions are in the folder: a slice of 1a. A second reading corrected Abort, the index after a commit, Pull and which repositories the door takes; a
  third, that widening a grant goes through the system's window. After the designer's panels, Commit waits while a ticked file's shown lines are out of date.
- 2026-12-22: Abort holds an unstaged edit itself instead of sending the person away, after the content-designer showed that the way out did not work.
- 2026-12-22, after the build sheet: a commit's row lost its number of files, and its author when it is the person; the result has a place when the form is
  gone; what can be put back no longer leaves with the next act; the sides of a stopped rebase name the person's own commits already applied. With the split
  into slices: a commit carries the branch shown; what "your editor" is; a chosen side is staged; both sides of an image are drawn; what stands between 1a and
  1b. After a review of the built reads, *What is withheld* says what a renamed secret file is and where that ends. **The 1a part is frozen here**: a change
  goes to the lead first, with its reason and the slices it touches.
- 2026-12-22, approved by the lead after the freeze: a held text keeps the act that took it and when, and the list shows both. With names alone, none of the
  designer's three simulated readers knew why a file was there or until when. Put back also writes where no file stands, and a withheld file that changed
  since has its own sentence. Slices 5, 6 and 9. The files stand grouped under the act: slice 9 only.
- 2026-12-22, approved by the lead after the freeze: Repository draws every changed place of a document, since the whole file is committed. Slices 3 and 8.
- 2026-12-22, approved by the lead: a document there is drawn as code is, no longer as merged words. **Three simulated readers did not decide this**: both forms
  let all three find every change, and on a 666-character paragraph two would still run `git diff` with the code form against one with the merged form. The
  reason is that the screen shows what Git will commit, in one form built and tested once. Slices 3 and 8. **1a is closed** unless a builder is blocked.
- 2026-12-22, ruled by the lead after 1a closed: what Commit does without a subject was missing. Slice 9; the refusal in Rust is slice 4.
