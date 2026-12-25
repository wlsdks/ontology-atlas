---
title: "Git: what is unfinished, what a branch changed, and what landed while you were away"
doc_type: spec
status: draft
area: git
date: 2026-12-22
decisions: [304ae050]
---

# Git: what is unfinished, what a branch changed, and what landed while you were away

**Narrowed on 2026-12-22.** [Git: one screen, two jobs](2026-12-22-git-one-screen-two-jobs.md) governs the screen: start there. It owns the tabs, the bar, the
commit form, the Repository tab, the door, accounts and the order of work, and wins where the two differ. This spec still owns:

| Here | Is now | Landing |
|---|---|---|
| Part 1 | the **Ontology** tab | 1b |
| Part 3 | the list of unfinished work, in Repository | 2 |
| Part 4 | one branch as one change, in Repository | 3 |
| Part 6, discard | the way back for discarded text, on both tabs | 1a |
| Part 6, delete | deleting a branch, and putting it back | 4 |
| Parts 5 and 2 | who and collisions; what landed | 5 |

**In one minute.** `/git` is rebuilt. The commits that changed the open folder are read in place, as changed words with their reason. Beside them stands one
list of unfinished work in the repository, ordered, with the reason for the order on each row. A branch opens as one change against the branch it started from:
concepts, then every file once, each opening to its lines. The screen never lets silence read as calm: where the folder was quiet and `main` was not, one line
says so.

It replaces **Part 2** of [the 2026-12-05 spec](2026-12-05-git-for-organization-folders-and-a-git-workbench.md); its Part 1 stands and waits, by the owner's
direction of 2026-12-22. Evidence marks: **owner**; **Mac** (measured in this repository on 2026-12-22); **bench** (a scratch repository with 200 worktrees and
400 files, same day); **UX n** (finding n of an expert review by one agent of the drawn prototype, not a test with people); **P n** (finding n of [the pain
research](../research/2026-12-22-git-pain-with-parallel-agents.md)); **ours** (judgement). No policy brief was read: the records below were found with `pnpm
decisions:find`.

## Person and moment

A developer hands work to several Claude Code or Codex sessions, each on its own branch and most in their own worktree. They come back to Atlas after an hour or
a weekend. The owner, 2026-12-22: rebuild the screen from the beginning, and let it manage the repository as a general Git client does. The questions, in order:

1. **What did I miss?** What landed on `main`, what moved, since I last looked.
2. **What is unfinished, and which first?** Whose is it, and would it be lost if a folder went?
3. **What did this branch change, and may it land?**
4. **What changed in this folder's meaning, and why?** And how do I get the text from before a bad change?
5. **Is this folder in step with the remote?**

Remembered for one thing: **you can judge an agent's branch without reading its commits one by one.**

## Today

- History is the commits that touch the open folder (`src-tauri/src/git/commits.rs:88-104`), with a subject and no body or author (`:23-36`). Nothing on the
  screen says what else landed. **Mac**: since the folder's newest commit, 20 December, `origin/main` took 72 first-parent commits.
- The screen names one branch, the folder's own. **Mac**: 15 local branches, 9 with commits `main` lacks; three of them hold commits that are on no remote (4, 4
  and 3 commits).
- Restore takes any version and refuses text that changed since it was shown (`src-tauri/src/git/document.rs:349-356`), after a question (`019004eb`). It writes
  file and index together, so staged text that differs from the file is lost unsaid.
- Push, also after a commit, goes only to the remote branch of the same name (`ddd0ea38`, #4891).
- `git_commit_diff` and `git_diff` return the text of a `.env`, and `git_document_diff` follows an untracked link out of the folder.
- Rust already answers, for other screens: each worktree's branch, commits past the base, last commit, lock and agent program
  (`src-tauri/src/work_status/worktrees.rs:58-77`); the base branch (`src-tauri/src/git/base_line.rs:19`); trial merges of every two branches open in worktrees
  and of each with the base (`src-tauri/crates/worktree-conflicts/src/read.rs:241`); which capabilities cite a path
  (`src-tauri/crates/folder-answers/src/evidence/file_concepts.rs`); a session's state (`src-tauri/src/work_status/agent_sessions/parse.rs:59-65`). A worktree
  outside the root that does not point back is dropped (`worktrees.rs:221-227`); Harness keeps its own copy of the worktree snapshot, and no read in flight is
  shared.

## Patterns that already worked

| Pattern | Why it worked, how it fails | Borrowed, and what is new |
|---|---|---|
| A pull request's Files tab: one change, each file once (code review tools; general knowledge, an assumption) | The unit judged is the unit shown; fails on 131 files | The unit; new: concepts first, and files with the same change in one row |
| Trying the merge to see what is left ([worktrunk](https://github.com/max-sixty/worktrunk/blob/main/docs/public/remove.md), P 5) | Sees squashed work with no network; misses lines edited again | The check; new: it says "nothing to add", never "merged" |
| An operation can be taken back ([Jujutsu](https://github.com/jj-vcs/jj/blob/main/docs/operation-log.md), P 1) | Undo replaces the question; fails if it promises more than it keeps | Put back in the row, with its real lifetime |

## Problem and alternatives

The cause is not missing Git commands. It is that the unit of work is now a branch somebody else wrote, and no screen shows that unit. Commands come after
understanding.

| Way | Gives | Why not |
|---|---|---|
| Keep today's screen, add a branch list | cheap | questions 1 and 3 stay unanswered; "quiet since 20 December" stays false |
| A general client: tree of branches, stashes, remotes; a graph in the middle | every command | the graph is the strongest wish found (766 reactions, P 10), but it answers "where did this come from", not "what is unfinished"; most kinds are empty here (0 stashes, 1 remote) |
| **Folder commits, one list of work, a branch as one change** | all five questions | chosen |

Creating, switching and stashing, once named here as next, are specified in [the governing spec](2026-12-22-git-one-screen-two-jobs.md).

## The parts

Each is judged alone, in the order the governing spec gives. A part removes what it replaces. None waits for the Monitor redesign.

| Part | The person gets | Reads: exists → new | Writes |
|---|---|---|---|
| **1 This folder** | the frame, commits as changed words with their reason, incoming commits by name, the way back from a bad change, Discard that shows all it removes | `git_history`, `git_document_diff`, `git_status`, `git_restore_file` → body, co-authors and changed words per commit; incoming commits; the time of the last check | none new |
| **2 What landed** | the quiet line, `main`'s own line, the last-opened mark | `base_line` → first-parent commits of the base, 200 at most | one small place per folder, in app data |
| **3 Unfinished work** | the list, its order and reasons, where the only copy is, the base by name | `work_status_read` → all branches in one read; uncommitted names per worktree; on a remote or not; nothing to add | none |
| **4 One branch** | concepts, files once, lines in place, uncommitted text, facts, one next step | `file_concepts`, `merge-tree` code → numstat and one file's lines against the base; one worktree's uncommitted text | none |
| **5 Who and collisions** | the agent's state on rows, clashes with both names and the shared concepts | `work_status_agent_sessions`, `harness_conflicts_read` → none | none |
| **6 Remove, put back** | deleting one branch that adds nothing; Put back for it and for a discarded change | cleanup's guards → "nothing to add" as a ground | a branch, a private ref; discarded text in memory |

**Part 1.** The strip shows the folder's commits as bars of words added and removed, one stated scale (`strip.scale`). A commit shows its subject, the start of
its body, its time and co-authors, then each changed passage under its nearest heading or property. Fetch, Pull and Push stand in one bordered group with the
time of the last check, and nowhere else. Restore has two doors: beside a drawn change, *the text before this change*, read from **that commit's first parent**,
never from the next row, since parallel branches can put another text there; beside a whole version's text, *this version*. One card never holds both. Both open
the same confirm, which shows the text that returns and every change that leaves, later commits' included. A change whose parent has no such document offers no
first door. Discard keeps its question, unfolded. **Discard and Restore refuse a document whose staged text differs from its file**, and say so: one of the two
texts would go unseen.

*For every payload of this screen, old commands included*: a file withheld under the governing spec's *What is withheld* is named and its text never shown; an
untracked file is read without following a link. *Last check* counts a `FETCH_HEAD`, of any worktree, only when it names the branch the bar speaks about: `git
fetch origin other` also renews the file. No such record reads "not checked yet". Until D1's section stands, an incoming commit that touches nothing in the
folder is counted, not named.

**Part 2.** Where first-parent commits of the base lie between two rows, or after the newest one, and changed nothing in the folder, one row counts them and
opens the base's own line. A base commit that did change the folder is never counted there: it is a row, or an incoming commit. An entry shows subject, body and
time; it opens only once Part 4 is in, as that reading, from its first parent to it. The mark: Rust keeps the base commit and the time when the person leaves
the screen after at least 10 seconds on it (ours), in a list of its own, 64 folders, that a map visit does not rewrite. Strip and rows after the mark are
bright, older ones dim. Above it stand up to three facts: landed since, branches with a commit since, and, from Part 5, how many wait. If the kept commit is no
longer in the base, there is no mark.

**Part 3.** *Work* is a local branch, or a branch only on the remote, with commits its base lacks, or a worktree with uncommitted files. A detached worktree
with uncommitted files is a row named by its folder; one stopped in a rebase belongs to the branch in its `head-name`. Rust decides each row's one reason, then
the order.

*Deciding.* An open session seen: waiting is 1, failed 2, its turn finished 4, else 6. No open session seen: 8 when the branch adds nothing and has no
uncommitted file; else 7 when the last commit and edit are over 2 weeks old; else 3 when it is an only copy; else 5.

| Row order | Reason on the row | From | Part |
|---|---|---|---|
| 1 | Waiting for you | session state | 5 |
| 2 | Failed | session state | 5 |
| 3 | Only copy: uncommitted files in this folder, or commits only on this computer | Git; processes | 3 |
| 4 | Idle | session state | 5 |
| 5 | *Pushed*, or *only on the remote* without a local branch: not in the base, and no open session seen, which only the branch page says | Git | 3 |
| 6 | Working; before Part 5, and for Codex: a session is open | processes; session state | 3, 5 |
| 7 | No commit or edit for 2 weeks | Git | 3 |
| 8 | Nothing to add to the base | trial merge | 3 |

Whatever the reason, the row still says when it is the only copy. Within a reason, newest first; a branch whose commits another unfinished branch holds stands
under that one. The order settles once per arrival and holds while the pointer or focus is in the list. A group never says "without an agent". Rows carry counts
of commits and files and no bars. One quiet line under the list opens the page at `/work-status` for merged worktrees, by its name in `navRail.workStatus`, so
the rename breaks nothing.

**Counting without a newer Git.** One `git rev-list --parents --branches --remotes --not <integration branch>` gives the unfinished commits, and Rust walks them
from each branch. **Mac**: 22 ms, equal to `ahead-behind` on all 26 branches, which needs a newer Git. Worktrees are read by line where Git is older than 2.36.
Only the trial merge needs 2.38, and below it the row says "Finding what is already in `main` needs Git 2.38".

**The base.** (a) The branch its first reflog line names, when that branch exists, does not hold this one, and the two **share a commit the integration branch
lacks**. After a rebase onto `main` they share none, and (b) applies; the same walk answers it. (b) The integration branch that holds most of its history, by
`merged_line`'s rule. (c) Unknown: said on the row, commits without a file total, never "nothing to add". **Mac**: 10 of 15 branches name their start. A base
that is not the heading's is named on the row. **"Against the base" always means from their merge base**; tip against tip would list `main`'s own files
reversed.

**Part 4.** Left, staying in view: branch in full, who, the facts, one next step. Right: concepts whose documents or cited code changed, each with its first
sentence, marked when its document did not change; then each file once, largest group first; the same change in paths that differ in one segment is one row that
unfolds. Commits are the second tab.

*What may be read.* Before any read in a worktree, the main checkout included, `git rev-parse --show-toplevel` run there must answer the listed folder;
`core.worktree` can point Git elsewhere even when both records agree. Else the row is named and never read; so is a worktree that does not point back. A file's
lines are the two **blobs** of the listing, renames found, never a path: a path that became a folder would print what is in it. A withheld file has no lines.
Uncommitted text is `HEAD`'s blob against the file, opened without following a link.

*Try it where it stands.* A branch that is open in a worktree offers *Open that folder*, with one sentence: nothing has to be merged first. Uncommitted files
there are counted beside it, since what runs there is more than the branch's commits. A branch in no folder offers landing 2's *Switch*; making a folder for
it waits (Later 5). Atlas starts nothing in it: running an agent's code stays the person's own act. Evidence: in a study by one large editor's own team,
people believed they had to merge an agent's folder before they could run it; its public note quotes one participant. That editor now sends people to test in
the folder of its own sessions, so this catches up; here it holds for any branch open in a folder, whoever made it. *Dropped if* criterion 5's three
developers open the folder without the sentence.

Next step, by state:

| State | One step |
|---|---|
| A session is open there | open it in Monitor (today Running) |
| On GitHub, no session | open the comparison page in the browser, which leads to its pull request; beside it `branch.checksElsewhere`: Atlas holds no result tied to a commit, so a row would read "none" everywhere |
| On another remote, no session | none; the page says where the branch is |
| Only on this computer, another folder's branch | Copy the push command, folder, remote and branch each through `shellQuote`: Git allows `;` and `$` in a branch name |
| This folder's branch | none here; the bar's Push says why it waits |
| Clash found (Part 5) | open Harness › Conflicts, which has Copy note |
| Nothing to add (Part 6) | Delete branch |

Pushing another folder's branch waits: Push skips the repository's `pre-push` hook, which guards code (Later 2).

**Part 6, delete.** Offered on a local branch when all hold: no worktree; no `origin` branch holding more; the trial merge with the integration branch gives the
integration branch's tree **in both orders**, since a merge program the repository names can hide a change in one; and every path its commits touched is in its
net change, or work parked by undoing it would look finished. The sentence says "adds nothing", never merged, and how many commits exist only on this computer.
Text parked inside a file that did change is not seen; that count and the 30 days answer it.

Rust writes a private ref `refs/atlas/removed/<id>`, one per deletion, to a tag object holding branch name, commit, followed branch, first reflog line and time.
Then it runs **`git branch -D`**, not `update-ref`: **bench**, it refused a branch in a rebase and in a bisect, and of a symbolic branch it removes only the
link; Atlas refuses that one first. If the commit Git names differs from the checked one, the ref is made again for it. A deleted branch **can be put back for
30 days**, after a quit or a crash too: a line under the list, "Removed branches", is read from the refs. Put back restores name, commit, followed branch and
first reflog line; a name taken since is refused by name. A ref past 30 days goes when Git next shows that repository, never at quit or start.

**Part 6, the copy before a removal.** Landing 2's *A copy before a folder or a branch goes*, in the governing spec, keeps uncommitted files in the same kind
of private ref, for the same 30 days, under the same line, so the person finds one list of what was removed. It names what it does not hold: a file that may
be secret is named before the folder goes.

**Part 6, discard.** The question stays (`019004eb`), and Put back stands beside the result. Text removed by Discard, and uncommitted text a Restore
overwrites, is kept in Rust memory, 8 MB in all, on no disk: a person who throws text away has not asked for a copy. Nothing held is dropped for a new one. A
text that does not fit is not held: the governing spec's *Discard* sends the file to the Trash and says so, never one with a secret name; otherwise the
question says "until you close Atlas". Put back writes only while the document still equals what Discard left; else it offers the text to copy.

## Facts on a row and on a branch

| Fact | Source | Fresh | Cost | When unknown |
|---|---|---|---|---|
| Commits not in base, last commit | one `for-each-ref`, one `rev-list --parents` | repository fingerprint | **Mac** 22 ms each | "commits not counted" |
| Uncommitted files | `git status` per worktree | its stamp; "read N min ago" when older | **Mac** 68 ms each; **bench** 2.6 s and 7.2 s of CPU for 200, without the folder check | "changes not read yet"; never "none" |
| On no remote | one `git log --branches --not --remotes` | last check (Part 1), its time in the bar | **Mac** 23 ms | no remote: every row would say it, so the bar says it once |
| Base; behind by N on the opened branch | reflog; one `rev-list --count` | fingerprint | with the first row; one run | "base not found" |
| Nothing to add; clash with base | `merge-tree`, kept per pair of commits | either commit moves | **Mac** 16 ms; **bench** 200 in 0.7 s, 2.4 s of CPU; after first paint | needs Git 2.38, or it failed: said, never as clean |
| Clash with other work | Harness's trial merges, 200 a read, worktree branches only | its fingerprint, at most once in 10 s | none new while kept | "not compared"; only then "changed the same files" as a hint: in 79 of 167 measured clashes no file was shared (P 6) |
| Concepts touched | `file_concepts` over the open folder | folder watch | in memory | no citation: files only, no word about concepts |
| An agent is there | the third exception's process listing | 90 s of credit after its last sign | shared | nothing on the row; "no open session seen" on the branch page; Windows: the row names no agent |
| Its state | `claude agents --json` | up to 10 s late | one call per 10 s, shared | the agent's name and "open" |
| Who wrote it | author and `Co-authored-by` of the last commit | fingerprint | with commits | author only |

**Can the read tell working, waiting and stopped apart?** *Working* and *waiting*: yes, for Claude Code on macOS. The tool states them itself, in closed word
lists (`parse.rs:12-20`); **Mac**, one read: 4 busy, 1 waiting for permission, 1 with a question open. *Stopped*: **no**. An idle session has finished its turn;
a stopped or closed one, or one whose words Atlas does not know, leaves the list (`parse.rs:148-164`). Limits: Codex gives only "open"; the format is promised
to no one, so an update can empty it; and the state belongs to the folder a session was **started** in, not to the branch it works on through `cd` or a
subagent, so the row says *open in this folder*. Idle and failed were not seen in this read.

**One read per repository.** One app opened 190 folders with about 250 identical Git reads (P 9). Git, Monitor and Harness ask one holder in Rust, keyed by the
common Git folder: one read in flight, later askers get its answer, kept while the fingerprint stands. Part 3 builds that holder; today nothing shares a read in
flight, and `work_status_activity` refuses a second ask, so Git's status read is its own. The branch list never starts a process per branch: **bench**, 5.1 s of
CPU instead of 28 ms. Status reads run 4 at once, visible rows first.

## Flow

1. When the developer opens Git, Atlas shows the bar, the folder's commits and the list as each arrives; the list is never empty without a word.
2. When `main` moved and the folder did not, they press the line that says so and read what landed.
3. When they press a row, the branch opens as one change; Escape or Back returns to the same row and scroll place.
4. When they press a file, its lines open in place, 3,000 lines at most, then "Show the rest in your editor". A secret-named file (`.env`, keys) is named and
   never opened; a binary is named with its size.
5. When a branch has uncommitted files, it opens on their text, and says that text is only in that folder.
6. When they press either Restore door or Discard, the question shows what returns and all that leaves, with Cancel focused.
7. When Pull would bring a document this folder also changed, the bar names it before the press. A clash that follows names its documents.
8. When Atlas is wrong or does not know, it says which fact is missing and why, keeps the rest, and offers Read again.
9. When an act runs, a second press or a held key does nothing until its result is drawn and the key or pointer is released; Put back stands apart from where
   the press was.

## States

Website: every cell is `Out of scope — the website opens no folder; it shows today's header and the app stage`.

| State | Web | macOS app: what is seen · what can be done |
|---|---|---|
| No folder; Git missing; not a repository | Out of scope — as above | today's stages · Open folder; install line; Start Git |
| Empty repository | Out of scope — as above | `empty.noCommits`: nothing committed yet, N files wait · Commit; no strip, no list, Push waits with its reason |
| No remote | Out of scope — as above | "Commits stay on this computer" once in the bar · Connect a remote; no Fetch or Pull |
| Remote never checked, or offline | Out of scope — as above | "not checked yet" or the last time, "could not reach the remote" · Fetch again; nothing else waits |
| Detached commit | Out of scope — as above | "On commit abc1234, no branch" · read and Restore; Commit and Push wait: commits here belong to no branch |
| Merge or rebase stopped on a conflict | Out of scope — as above | documents in conflict, by name · Commit, Pull, Push, Restore, Discard wait; a merge is finished or aborted in Repository |
| One branch, no worktree | Out of scope — as above | no list; the folder's commits take the width |
| 60 branches; 200 worktrees | Out of scope — as above | five rows and "Show all branches · 55 more", then all with a search over names; "changes not read yet" until each folder is |
| Reading; base not found | Out of scope — as above | frame at once, quiet rows; "Compared with nothing: no main branch found" · commits still open |
| A read failed | Out of scope — as above | the last answer dimmed with its time, and which read failed · Read again |
| Session list off; not macOS | Out of scope — as above | rows without a state, order by Git facts · Turn on, macOS only |
| Branch with only uncommitted files; missing folder | Out of scope — as above | its text; "its folder is gone" · open in Monitor |
| Remote only; branch gone while open | Out of scope — as above | "Only on the remote", no agent · read, comparison page; "no longer exists", last picture kept · Back |
| Discarded | Out of scope — as above | what went · Put back while Atlas stays open; refused: the reason, Copy text |
| Deleted; after a restart | Out of scope — as above | the row with the last day it can be put back; then `putBack.list` under the list · Put back; name taken: the reason |
| Commit refused | Out of scope — as above | Git's own words under the pressed button, the last 12 lines at most; the title stays and has the focus · Commit again |
| Staged text differs from the file | Out of scope — as above | `stagedDiffers` · Discard and Restore wait; Commit's confirm says it takes the file's text |
| Git older than 2.38 | Out of scope — as above | the list, without "nothing to add"; one line says which Git it needs |
| Worktree Git reads elsewhere | Out of scope — as above | its name and "Git reads another folder here" · nothing opens |

## Copy

The content-designer's strings go into `messages/{en,ko,ja,zh}/atlasGit.json` with each part. This spec adds or changes these. Korean for new rows comes from
the content-designer.

| Key | Where | English |
|---|---|---|
| `putBack.branch`, `putBack.list` | deleted branch, the date being 30 days on; line under the list | Deleted · can be put back until {date} · Show {count} deleted {branch/branches} |
| `putBack.text` | beside a discarded change, and in its question | You can put it back until you close Atlas. |
| `discardConfirmBody`, `restoreConfirmPending` | question, when the text cannot be held, and before Part 6 | {count} uncommitted {change/changes} go, and cannot be recovered. |
| `stagedDiffers` | in place of Discard and Restore | This document has staged text that differs from its file. Choose which to keep in a terminal. |
| `branch.onlyHere` | beside Delete | {count} {commit/commits} exist only on this computer. |
| `git.needs`, `work.readsElsewhere` | list; row | Finding what is already in {base} needs Git 2.38 or newer. · Git reads another folder here, so Atlas does not open it. |
| `branch.checksElsewhere` | beside the link | Atlas does not read check results. See them on GitHub. |
| `state.idle`, `list.changesUnread`, `list.notCompared` | row; branch | Idle, the word Monitor uses (such a session may never have been asked anything) · Changes not read yet · Not compared with other branches |
| `next.copyPush`, `strip.scale` | branch; strip | Copy the push command · {count} words, on a line at 100 words: the bars are compressed, so the tallest alone would misstate the rest |

## Edge cases

- **Zero, one, most**: the States table; largest measured: commit 49 documents, branch 131 files, `main` 70 merges in a weekend. A first visit has no mark.
- **Hangul** subjects, paths and branch names are cut whole; a long branch name keeps its end in the list and is shown whole on its page.
- **A renamed document's** list of versions begins at its present name, since the log does not follow renames. The commit that renamed it still gives the text
  before, under the old name, or says why not.
- **Two sessions in one folder**: both are named; the row takes the more urgent state. Uncommitted text belongs to neither.
- **A file changes while its lines are open**: "changed since", read again on a press, never under the reader.
- **Focus** goes to what opened, and back to its row; the list is one stop with arrows; a waiting button can be reached and says why.

## Out of scope

- **Worktrees as things to manage, and Clean up merged**: they stay in the page at `/work-status`, whose redesign as Monitor (`docs/work-monitor-spec`, record
  `e2222feb`, another session) keeps a Worktrees tab the owner approved. Git owns branches; that page owns folders.
- **Force push, deleting a remote branch, rewriting history**: a wrong press reaches other people (P 10).
- **Reading GitHub**: a new way out of the computer, for facts one press shows there.
- **A concept's facts, neighbours and amber mark**: a commit reads as its changed words; *Show on the map* opens the concept where those facts stand.
- **Our own merge editor**: Harness › Conflicts and its note exist.

## Acceptance criteria

Rust tests run on planted repositories and prove what Git did; e2e specs in `tests/e2e/git/`, on a stubbed bridge, prove only what is drawn and pressed.

1. **Back from the bad change (Part 1; UX d, f).** Given a document changed on two merged branches and again later, *the text before this change* returns the
   first parent's text, the confirm lists the later commits' passages among what leaves, and after it no other file differs. After a rename the text is found
   under the old name or refused by code. Given `MM`, Discard and Restore refuse and both texts stand. Discard acts only after a question that drew all 7
   places. Checked: `src-tauri/src/git/document/tests.rs`, `way-back.spec.ts`.
2. **In step with the remote (Part 1; c).** Given a bare remote 3 ahead and a clone 2 ahead, one document in both, the remote's refs are byte-identical after
   opening, Fetch and Pull, and one Push moves only the same name; the 3 are named, one that touches nothing here only counted until D1; `git fetch origin
   other` leaves the last check of `main` as it was. Checked: `src-tauri/src/git/remote/tests.rs`; keys and waiting Push in `remote.spec.ts`.
3. **No false calm (Part 2; g).** Given 70 base merges after the folder's newest commit, one touching the folder, the line says 69, the other is named, 70 stand
   in the base's line. The mark stays on a refresh, a 5 s visit, **a map move after it was set**, 9 folders and a restart; it moves after 10 s and leaving.
   Checked: `src-tauri/src/git/landed/tests.rs`, `src-tauri/src/vault/last_place/tests.rs`, `landed.spec.ts`.
4. **Which first (Parts 3, 5; a).** Rust orders one planted row per reason as the table says. A squashed branch reads 8 alone, 6 with a busy session, never 8
   with an uncommitted file; one unpushed for 3 weeks reads 7 and "only on this computer". A fact not read never shows as none; rows drawn plus "N more" equal
   the work found. With Git answering 2.35 the list stands and says what it lacks. Checked: `src-tauri/src/git/work/tests.rs`; no row moves under the pointer,
   `work-list.spec.ts`.
5. **A branch can be judged, and leaks nothing (Part 4; b).** Totals equal `git diff --numstat <merge base> <tip>`; `b`, begun on unfinished `a` and rebased
   onto `main` after `main` moved, lists its 1 file, not 4. No payload of any Git command holds the planted token from: `.env` committed, uncommitted, inside
   a folder that was the file `config`, renamed to `settings.txt` within the change shown (the governing spec's *What is withheld*); an untracked link; a
   linked worktree and a main checkout whose `core.worktree` is elsewhere. The copied command for a branch named `x;touch${IFS}f;#` run by a shell makes no
   file. Checked: `src-tauri/src/git/branch_change/tests.rs`, a unit test of the command; and three developers who say after two minutes what one real branch
   does, against its author's answer written before.
6. **Removed, and back (Part 6; e, f).** "Nothing to add": squashed, undone on `main`; not: unmerged, a real change under `merge=ours` or a driver that takes
   the other side. Delete is not offered for a file added then removed on the branch; for text parked inside a kept file it is offered with the count of commits
   only here, and Put back returns it. A branch in a rebase, in a bisect, or symbolic is refused and every ref stands. After Delete, a killed app, `git reflog
   expire --expire=now --all` and `git gc --prune=now`, Put back gives the same commit, followed branch and base; two branches on one commit both come back; a
   ref of 31 days is gone at the next visit. A text over the limit is asked about with the Trash named, and the first text held is still held. Checked:
   `src-tauri/src/git/remove_branch/tests.rs`, `src-tauri/src/git/discarded/tests.rs`; a double press, `put-back.spec.ts`.
7. **200 folders (Part 3).** Given 200 worktrees and Git, Monitor and Harness asking at once, the list takes at most 12 Git runs, the same as with 20; each
   worktree adds at most 2, 4 at a time; each branch at most 2 trial merges per pair of commits, 2 at a time; no run repeats another in flight; branch rows are
   answered within 1 s, before any status. Unchanged for a minute: no run. Checked: `src-tauri/src/git/work/tests.rs`, which logs every run.
8. **The owner's Monday (all).** After a weekend, in the installed app, the owner says within a minute what landed, what is unfinished and what comes first,
   then decides on one branch, by keyboard. The right answers are written down from plain Git before; a wrong or missing one fails. Checked: a walk recorded in
   the pull request.

## Risks

1. **The order is wrong and trusted.** A reason built on the folder a session started in can point at the wrong branch. In Part 5: the row says where the
   session is open; the state never stands without its folder. Probe: in the first week, count rows the owner opens that are not the top three.
2. **The branch page is read as approval.** "No conflicts" is not "correct". In Part 4: facts sit beside the change, never as a verdict or a green light; the
   last step leaves Atlas. Probe: criterion 5's developers.
3. **The base is guessed wrong**, and everything on the page with it (P 3). In Part 3: the base is named, and unknown is said. Probe: the base of every branch
   here, checked by hand in the pull request.

## Later

1. **Create, switch, stash, the graph, and taking files from a branch**: moved to the governing spec.
2. **Run `pre-push` hooks, then push any branch**: together, with a decision; until then Push says a hook is skipped where one exists.
3. **Ask the agent whether a concept's sentence still holds** after its code changed: Part 4 already shows the sentence.
4. **Hand a clash to the session that wrote it; go back to before a pull.**
5. **Remotes, tags, creating worktrees, submodules**; **a weekend read by task**, which needs the request each session was given.

## Owner question

None.

## Revisions

- 2026-12-25: the mark and the *landed since* line of Part 2 are replaced by the period Since you last looked in Review › Merged
  ([spec](2026-12-25-merged-since-you-last-looked.md)); the rest of Part 2 stands.
- 2026-12-22: first draft, after four drawn rounds, one expert review and the pain research.
- 2026-12-22: revised after an independent review (15 faults). Discard keeps its question; deleted branches come back for 30 days from one ref each; reason 8
  and 7 are decided before 3 and 5; the base needs a shared unfinished commit; reads check the folder, both names and links; counting no longer needs a newer
  Git; criteria carry the planted cases; seven claims about today corrected.
- 2026-12-22: round 5 of the drawing: a refused commit's state, the put-back date, the words of `copy.md` sections 15 and 16; the list's heading carries no
  count. The lead settled the state words: *needs my answer*, *needs my approval*, *idle*. A branch on a remote and here says no place: a place stands only
  where work could be lost or is missing here.
- 2026-12-22: split into slices. A concept's facts and neighbours leave the screen, and Rust answers a version's whole text, what a Restore takes away with its
  commits, and the files a commit changed outside the folder, so the page takes no patch apart.
- 2026-12-22: the branch page is drawn. Its one button answers the first that holds: a session is there (*Show in Monitor*), commits only on this computer
  (copy the push command: a clash can wait, the only copy cannot), a clash with another branch, a page on GitHub. A pushed branch says so on its row, as of
  the last check.
- 2026-12-22: narrowed. The owner divided Git into the ontology's own and plain source control, and wants people to be able to use Atlas for Git alone. The
  governing spec takes the frame, the order, creating, switching, stashing and the graph; Discard's put back comes forward to the first landing.
- 2026-12-22: what is withheld of a renamed secret file is said once, in the governing spec; Part 4 and criterion 5 refer to it.
- 2026-12-22, from two studies of other Git programs, decided by the lead: Part 4 says that a branch can be tried where it stands; Part 6 shares its private refs
  with the copy before a folder goes; a discarded text that does not fit goes to the Trash. The governing spec holds the rest.
