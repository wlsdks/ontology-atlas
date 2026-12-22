---
title: "Git: what is unfinished, what a branch changed, and what landed while you were away"
doc_type: spec
status: draft
area: git
date: 2026-12-22
decisions: [304ae050]
---

# Git: what is unfinished, what a branch changed, and what landed while you were away

**In one minute.** `/git` is rebuilt. The commits that changed the open folder are read in place, as changed words with
their reason. Beside them stands one list of unfinished work in the repository, ordered, with the reason for the order on
each row. A branch opens as one change against the branch it started from: concepts, then every file once, each opening to
its lines. The screen never lets silence read as calm: where the folder was quiet and `main` was not, one line says so.

It replaces **Part 2** of [the 2026-12-05 spec](2026-12-05-git-for-organization-folders-and-a-git-workbench.md); its Part 1
stands and waits, by the owner's direction of 2026-12-22. Evidence marks: **owner**; **Mac** (measured in this repository on
2026-12-22); **bench** (a scratch repository with 200 worktrees and 400 files, same day); **UX n** (finding n of an expert
review by one agent of the drawn prototype, not a test with people); **P n** (finding n of [the pain research](../research/2026-12-22-git-pain-with-parallel-agents.md)); **ours** (judgement). No policy brief was read: the records below were found with
`pnpm decisions:find`.

## Person and moment

A developer hands work to several Claude Code or Codex sessions, each on its own branch and most in their own worktree. They
come back to Atlas after an hour or a weekend. The owner, 2026-12-22: rebuild the screen from the beginning, and let it manage
the repository as a general Git client does. The questions, in the order they are asked:

1. **What did I miss?** What landed on `main`, what moved, since I last looked.
2. **What is unfinished, and which first?** Whose is it, and would it be lost if a folder went?
3. **What did this branch change, and may it land?**
4. **What changed in this folder's meaning, and why?** And how do I get the text from before a bad change?
5. **Is this folder in step with the remote?**

Remembered for one thing: **you can judge an agent's branch without reading its commits one by one.**

## Today

- History is the commits that touch the open folder (`src-tauri/src/git/commits.rs:88-104`), with a subject and no body or
  author (`:23-36`). Nothing on the screen says what else landed. **Mac**: since the folder's newest commit, 20 December,
  `origin/main` took 72 first-parent commits.
- The screen names one branch, the folder's own. **Mac**: 15 local branches, 9 with commits `main` lacks; three of them hold
  commits that are on no remote (4, 4 and 3 commits).
- Restore takes any version and refuses text that changed since it was shown (`src-tauri/src/git/document.rs:275-325`); Restore
  and Discard stopped losing text silently in #4890. Push goes only to the remote branch of the same name (#4891).
- Rust already answers, for other screens: each worktree's branch, commits past the base, last commit, lock and agent program
  (`src-tauri/src/work_status/worktrees.rs:58-77`); the base branch (`src-tauri/src/git/base_line.rs:19`); trial merges of every
  two branches open in worktrees and of each with the base (`src-tauri/crates/worktree-conflicts/src/read.rs:241`); which
  capabilities cite a path (`src-tauri/crates/folder-answers/src/evidence/cited_by.rs:9`); a session's state
  (`src-tauri/src/work_status/agent_sessions/parse.rs:59-65`).
- The page at `/work-status` is being redesigned in another session (`docs/work-monitor-spec`, record `e2222feb` on that
  branch): it becomes Monitor, with a Worktrees tab that keeps Clean up merged.

## Patterns that already worked

| Pattern | Why it worked, how it fails | Borrowed, and what is new |
|---|---|---|
| A pull request's Files tab: one change, each file once (code review tools; general knowledge, an assumption) | The unit judged is the unit shown; fails on 131 files | The unit; new: concepts first, and files with the same change in one row |
| Trying the merge to see what is left ([worktrunk](https://github.com/max-sixty/worktrunk/blob/main/docs/public/remove.md), P 5) | Sees squashed work with no network; misses lines edited again | The check; new: it says "nothing to add", never "merged" |
| An operation can be taken back ([Jujutsu](https://github.com/jj-vcs/jj/blob/main/docs/operation-log.md), P 1) | Undo replaces the question; fails if it promises more than it keeps | Put back in the row, with its real lifetime |
| Unread mark in a mail list (general knowledge, an assumption) | The eye starts at the line; fails when a glance clears it | One mark on the strip; it moves only on leaving |

## Problem and alternatives

The cause is not missing Git commands. It is that the unit of work is now a branch somebody else wrote, and no screen shows
that unit. Commands come after understanding.

| Way | Gives | Why not |
|---|---|---|
| Keep today's screen, add a branch list | cheap | questions 1 and 3 stay unanswered; "quiet since 20 December" stays false |
| A general client: tree of branches, stashes, remotes; a graph in the middle | every command | the graph is the strongest wish found (766 reactions, P 10), but it answers "where did this come from", not "what is unfinished"; most kinds are empty here (0 stashes, 1 remote) |
| **Folder commits, one list of work, a branch as one change** | all five questions | chosen |

**Where this departs from the owner's idea.** The owner asked to manage branches, worktrees, stashes and remotes here. This
slice shows and judges all unfinished work and removes what is finished; creating, switching, stashing and changing remotes
come next. Evidence: the highest-ranked harms are lost work, wrong comparisons and unseen branches (P 1 to 3, UX 1 to 4), and
none is cured by a create button. *Wrong if*, in the owner's first week, they open another Git program to create or switch a
branch more often than they open a branch here.

**Two parts of the lead's ruling this spec changes.** Checks are not a row: Atlas holds no result tied to a commit, so the row
would read "none found" on every branch of every repository; one line beside the pull request link says where they are.
"Stopped" is not a state: see Facts.

## The parts

Each ships and is judged alone. A part removes what it replaces. No part waits for the Monitor redesign.

| Part | The person gets | Reads: exists → new | Writes |
|---|---|---|---|
| **1 This folder** | the frame, commits as changed words with their reason, incoming commits by name, the way back from a bad change, Discard that shows all it removes | `git_history`, `git_document_diff`, `git_status`, `git_restore_file` → body, co-authors and changed words per commit; names of incoming commits | none new |
| **2 What landed** | the quiet line, `main`'s own line, the last-opened mark | `base_line` → first-parent commits of the base, 200 at most | one small place per folder, in app data |
| **3 Unfinished work** | the list, its order and reasons, where the only copy is, the base by name | `work_status_read`, `work_status_activity` → all branches in one read; on a remote or not; nothing to add | none |
| **4 One branch** | concepts, files once, lines in place, uncommitted text, facts, one next step | `cited_by`, `merge-tree` code → numstat and one file's lines against the base; one worktree's uncommitted text | none |
| **5 Who and collisions** | the agent's state on rows, clashes with both names and the shared concepts | `work_status_agent_sessions`, `harness_conflicts_read` → none | none |
| **6 Remove, put back** | deleting one branch that adds nothing; Put back for it and for a discarded change | cleanup's guards and Put back → "nothing to add" as a ground | a branch, a private ref; discarded text in memory |

**Part 1.** The strip shows the folder's commits as bars of words added and removed, one stated scale (`strip.scale`). A commit
shows its subject, the start of its body, its time and co-authors, then each changed passage under its nearest heading or
property. Fetch, Pull and Push stand in one bordered group with the time of the last check, and nowhere else. Restore has two
doors: beside a drawn change, *the text before this change*, read from **that commit's first parent**, never from the next row, since
parallel branches can put another text there; beside a whole version's text, *this version*. One card never holds both. Both
open the same confirm, which shows the text that returns. A change whose parent has no such document offers no first door.

**Part 2.** Where first-parent commits of the base lie between two rows, or after the newest one, and changed nothing in the
folder, one row counts them and opens the base's own line. A base commit that did change the folder is never counted there: it is
a row, or an incoming commit. An entry of the base's line opens as Part 4's reading, from its first parent to it. The mark:
Rust keeps the base commit and the time when the person leaves the screen after at least 10 seconds on it (ours). Strip and rows
after the mark are bright, older ones dim. Above it stand up to three facts: landed since, branches with a commit since, and,
from Part 5, how many wait. If the kept commit is no longer in the base, there is no mark.

**Part 3.** *Work* is a local branch, or a branch only on the remote, with commits its base lacks, or a worktree with uncommitted files. A
detached worktree with uncommitted files is a row named by its folder. The first reason that holds orders the row and is written on it:

| Order | Reason on the row | From | Part |
|---|---|---|---|
| 1 | Waiting for you | session state | 5 |
| 2 | Failed | session state | 5 |
| 3 | Only copy: uncommitted files in this folder, or commits only on this computer, and no open session seen | Git; processes | 3 |
| 4 | Finished its turn, not in the base | session state | 5 |
| 5 | Not in the base, no open session seen | Git | 3 |
| 6 | Working; before Part 5: a session is open | session state | 3, 5 |
| 7 | No commit or edit for 2 weeks, even if it is the only copy, which the row still says | Git | 3 |
| 8 | Nothing to add to the base | trial merge | 3 |

Within a reason, newest first. The order settles once per arrival and holds while the pointer or focus is in the list. A group
never says "without an agent". Rows carry counts of commits and files and no bars. One quiet line under the list opens the page
at `/work-status` for merged worktrees; it takes that page's name from `navRail.workStatus`, so the rename breaks nothing.

**The base.** (a) If the branch's first reflog line names a branch that exists, still has commits the integration branch lacks and does
not already hold this branch, that branch (where it does hold it, the row says "already in" with its name); (b) else the integration branch that holds most of its history, by `merged_line`'s rule applied to each branch; (c)
else unknown: the row says so, its commits are listed without a file total, and it is never "nothing to add". **Mac**: 10 of 15
branches name their start in the reflog. The base is named on the row whenever it is not the one in the list's heading. A
branch that contains other unfinished branches names them.

**Part 4.** Left, staying in view: branch in full, who, the facts, one next step. Right: concepts whose documents or cited code changed,
each with its first sentence, marked when its document did not change; then each file once, largest group first; the same change in
paths that differ in one segment is one row that unfolds. Commits are the second tab. Next step, by state:

| State | One step |
|---|---|
| A session is open there | open it in Monitor (today Running) |
| On GitHub, no session | open the comparison page in the browser, which leads to its pull request; beside it: Atlas does not read check results |
| On another remote, no session | none; the page says where the branch is |
| Only on this computer, another folder's branch | Copy the push command |
| This folder's branch | none here; the bar's Push says why it waits |
| Clash found (Part 5) | open Harness › Conflicts, which has Copy note |
| Nothing to add (Part 6) | Delete branch |

Pushing another folder's branch waits (Later 2): Atlas's Push skips the repository's `pre-push` hook, and code branches are what it guards.

**Part 6.** Delete is offered on a branch with no worktree, no `origin` branch holding more, and nothing to add to the integration branch itself,
never only to another unfinished branch. The sentence says "adds
nothing", since a change undone on `main` reads the same. Rust first writes `refs/atlas/removed/<commit>`, then deletes at the
checked commit. Without that ref Git's own clean-up can drop the commits: **bench**, after `git gc` a deleted branch's commit was
gone, and with the ref it stayed. **Both ways back last until Atlas quits**: refs go at quit, and at the next start after a
crash. Put back restores name, commit and followed branch; a name taken since is refused by name. **Text removed by Discard, and uncommitted text a Restore
overwrites, is kept in Rust memory**, up to 20 documents and 8 MB, oldest out first, whose row then loses Put back. It is not put in the agent undo store,
which belongs to conversations: a person who throws text away has not asked for a copy on disk. Put back writes only while the
document still equals what Discard left; else it offers the text to copy. With Put back built, Discard asks no question, and its button counts the
changes. Until then the question stands, unfolded, Cancel focused.

## Facts on a row and on a branch

| Fact | Source | Fresh | Cost | When unknown |
|---|---|---|---|---|
| Commits not in base, last commit | one `for-each-ref` with ahead-behind | repository fingerprint | **Mac** 22 ms; **bench** 33 ms at 200 | "commits not counted" |
| Uncommitted files | `git status` per worktree | its stamp; "read N min ago" when older | **Mac** 68 ms each; **bench** 2.6 s and 7.2 s of CPU for 200 | "changes not read yet"; never "none" |
| On no remote | one `git log --branches --not --remotes` | last fetch: the newest non-empty `FETCH_HEAD` of any worktree, its time in the bar | **Mac** 23 ms | no remote: every row would say it, so the bar says it once |
| Base, behind by N | reflog; ahead-behind | fingerprint | with the first row | "base not found" |
| Nothing to add; clash with base | `merge-tree`, kept per pair of commits | either commit moves | **Mac** 16 ms; **bench** 200 in 0.7 s, 2.4 s of CPU; after first paint | Git older than 2.38, or it failed: said nowhere as clean |
| Clash with other work | Harness's trial merges, 200 a read, worktree branches only | its fingerprint, at most once in 10 s | none new while kept | "not compared"; only then "changed the same files" as a hint: in 79 of 167 measured clashes no file was shared (P 6) |
| Concepts touched | `cited_by` over the open folder | folder watch | in memory | no citation: files only, no word about concepts |
| An agent is there | the third exception's process listing | 90 s of credit after its last sign | shared | "no open session seen"; Windows: the row names no agent |
| Its state | `claude agents --json` | up to 10 s late | one call per 10 s, shared | the agent's name and "open" |
| Who wrote it | author and `Co-authored-by` of the last commit | fingerprint | with commits | author only |

**Can the read tell working, waiting and stopped apart?** *Working* and *waiting*: yes, for Claude Code on macOS. The tool states them
itself, in closed word lists (`parse.rs:12-20`); **Mac**, one read: 4 busy, 1 waiting for permission, 1 with a question open.
*Stopped*: **no**. An idle session has finished its turn, which is not a stop; a stopped or closed one leaves the list
(`parse.rs:148-164`), as does one whose words Atlas does not know. So the words are Working, Waiting for you, Finished its turn, Failed,
and else what is seen. Three limits stand on the design: Codex and others give only "open"; Anthropic promises the format to no
one, so an update can empty it; and the state belongs to the folder a session was **started** in, not to the branch it works on
through `cd` or a subagent. The row therefore says the session is open *in this folder*. Idle and failed were not seen in this read.

**One read per repository.** One app opened 190 folders with about 250 identical Git reads (P 9). Git, Monitor and Harness ask one
holder in Rust, keyed by the common Git folder: one read in flight, later askers get its answer, kept while the fingerprint
stands. Harness already takes Monitor's snapshot this way (`src-tauri/src/harness_conflicts/agents.rs`). The branch list never
starts a process per branch: **bench**, that costs 5.1 s of CPU instead of 28 ms. Status reads run 4 at once, visible rows first.

## Flow

1. When the developer opens Git, Atlas shows the bar, the folder's commits and the list as each arrives; the list is never empty without a word.
2. When `main` moved and the folder did not, they press the line that says so and read what landed.
3. When they press a row, the branch opens as one change; Escape or Back returns to the same row and scroll place.
4. When they press a file, its lines open in place, 3,000 lines at most, then "Show the rest in your editor". A secret-named file (`.env`, keys) is
   named and never opened; a binary is named with its size.
5. When a branch has uncommitted files, it opens on their text, and says that text is only in that folder.
6. When they press *Restore the text before this change*, the confirm shows the returning text, what leaves, and Cancel focused.
7. When Pull would bring a document this folder also changed, the bar names it before the press. A clash that follows names its documents.
8. When Atlas is wrong or does not know, it says which fact is missing and why, keeps the rest, and offers Read again.
9. When an act runs, a second press or a held key does nothing until its result is drawn and the key or pointer is released; Put back
   stands apart from where the press was.

## States

Website: every cell is `Out of scope — the website opens no folder; it shows today's header and the app stage`.

| State | Web | macOS app: what is seen · what can be done |
|---|---|---|
| No folder; Git missing; not a repository | Out of scope — as above | today's stages · Open folder; install line; Start Git |
| Reading | Out of scope — as above | bar and frame at once, quiet rows · Back works |
| Empty repository | Out of scope — as above | `empty.noCommits`: nothing committed yet, N files wait · Commit; no strip, no list, Push waits with its reason |
| No remote | Out of scope — as above | "Commits stay on this computer" once in the bar · Connect a remote; no Fetch or Pull |
| Remote never checked, or offline | Out of scope — as above | "not checked yet" or the last time, "could not reach the remote" · Fetch again; nothing else waits |
| Detached commit | Out of scope — as above | "On commit abc1234, no branch" · read and Restore; Commit and Push wait: commits here belong to no branch |
| Merge or rebase stopped on a conflict | Out of scope — as above | documents in conflict, both texts · Commit, Pull, Push, Restore, Discard wait; finish or abort in a terminal or ask an agent |
| One branch, no worktree | Out of scope — as above | no list; the folder's commits take the width |
| 60 branches | Out of scope — as above | five rows and "Show all branches · 55 more", then all with a search over names |
| 200 worktrees | Out of scope — as above | list from Git at once; "changes not read yet" until each is |
| Base not found | Out of scope — as above | "Compared with nothing: no main branch found" · commits still open |
| A read failed | Out of scope — as above | the last answer dimmed with its time, and which read failed · Read again |
| Session list off; not macOS | Out of scope — as above | rows without a state, order by Git facts · Turn on, macOS only |
| Quiet folder, busy `main` | Out of scope — as above | the counted line · open `main`'s line |
| First visit | Out of scope — as above | no mark |
| Branch with only uncommitted files; missing folder | Out of scope — as above | its text; "its folder is gone" · open in Monitor |
| Branch gone while open | Out of scope — as above | "This branch no longer exists", last picture kept · Back |
| Remote only | Out of scope — as above | "Only on the remote", no agent · read, comparison page |
| Discarded or deleted; Put back refused | Out of scope — as above | the row says what went · Put back until quit; the reason, Copy text |

## Copy

The content-designer's strings go into `messages/{en,ko,ja,zh}/atlasGit.json` with each part. This spec settles two open points and
changes four rows. Korean for new rows comes from the content-designer.

| Key | Where | English |
|---|---|---|
| `putBack.until` | under a deleted branch and a discarded change | Can be put back until Atlas is closed. |
| `discard.button` (Part 6) | document foot | Discard {count} {change/changes} |
| `discardConfirmBody`, `restoreConfirmPending` | "cannot be recovered" leaves both in Part 6; Restore keeps what it overwrites the same way | {count} uncommitted {change/changes} go. |
| `branch.checksElsewhere` replaces "No check record found" | beside the link | Atlas does not read check results. See them on GitHub. |
| `state.finishedTurn` replaces "Finished, not looked at" | row | Finished its turn |
| `list.changesUnread`, `list.notCompared` | row; branch | Changes not read yet · Not compared with other branches |
| `next.copyPush` | branch | Copy the push command |
| `strip.scale` | strip | Tallest bar: {count} words |

## Edge cases

- **Zero, one, most**: the States table; largest measured commit 49 documents, branch 131 files, `main` 70 merges in a weekend.
- **Hangul** subjects, paths and branch names are cut whole; a long branch name keeps its end in the list and is shown whole on its page.
- **A renamed document** is followed; its older versions restore only while its uid agrees, as today.
- **Two sessions in one folder**: both are named; the row takes the more urgent state. Uncommitted text belongs to neither.
- **A file changes while its lines are open**: "changed since", read again on a press, never under the reader.
- **Focus** goes to what opened, and back to its row; the list is one stop with arrows; a waiting button can be reached and says why.
- **A worktree whose folder does not point back to this repository** is named and never read.

## Out of scope

- **Worktrees as things to manage, and Clean up merged**: they stay in the page at `/work-status`. Its new spec keeps a Worktrees tab the owner approved,
  and two homes for one act is the fault this rebuild removes. Git owns branches; that page owns folders. This order depends on neither.
- **Force push, deleting a remote branch, rewriting history**: a wrong press reaches other people (P 10).
- **Reading GitHub**: a new way out of the computer, for facts one press shows there.
- **Our own merge editor**: Harness › Conflicts and its note exist.

## Acceptance criteria

New e2e specs stand in `tests/e2e/git/` on a stubbed bridge; Rust tests run on planted repositories.

1. **Back from the bad change (UX task d, f).** Given a document changed on two merged branches, when *Restore the text before this change* is pressed on one, then the
   confirm and the file hold that commit's parent's text, not the next row's; no card holds both doors. Given 7 changed places, Discard draws all 7
   before it can be confirmed. Checked: `src-tauri/src/git/document/tests.rs`, `tests/e2e/git/way-back.spec.ts`.
2. **In step with the remote (c).** Given 3 incoming and 2 outgoing commits, one document in both, then the 3 open by name, the shared document is named before Pull, Push waits with its
   reason and is reachable by keyboard; after Pull, Push 2 is ready and nothing was sent. Checked: `tests/e2e/git/remote.spec.ts`.
3. **No false calm (g).** Given 70 base merges after the folder's newest commit, one touching the folder, then the line says 69, the other is named, and the line opens 70 entries. The mark is
   unmoved by a refresh or a 5 s visit, moves after 10 s and leaving, and survives a restart. Checked: `src-tauri/src/git/landed/tests.rs`, `tests/e2e/git/landed.spec.ts`.
4. **Which first (a).** Given one planted branch per reason, the rows stand in the table's order, each with its reason; one more state or an unread fact never shows as "none"; the heading's count equals rows plus
   "N more"; no row moves under the pointer. With the session list off, order and words need no state. Checked: `tests/e2e/git/work-list.spec.ts`.
5. **A branch can be judged (b).** Given a branch made from another unfinished branch, its files are compared with that branch, each file stands once, and totals equal `git diff --numstat`; an unknown base gives no total. A planted `.env`
   line reaches no payload; a branch with only uncommitted files opens on their text. Checked: `src-tauri/src/git/branch_change/tests.rs`, and three developers who, shown one real branch for two minutes, say what it does and whether they would land it.
6. **Removed, and back (e, f).** Given a squashed branch, one undone on `main` and an unmerged one, only the first two say "nothing to add" and none says merged. Delete then `git gc` then Put back gives the same
   commit; a double press deletes once; a changed document refuses Put back and offers its text; after a crash the next start leaves no `refs/atlas/removed`. Checked: `src-tauri/src/git/remove_branch/tests.rs`, `tests/e2e/git/put-back.spec.ts`.
7. **200 folders.** Given 200 worktrees and Git, Monitor and Harness asking at once, the branch list takes at most 12 Git runs in all and no more than with 20 branches, never the same read twice at once, at most 4 status reads run together, and rows stand within 1 s. Unchanged for a
   minute, no Git run starts. Checked: `src-tauri/src/git/work/tests.rs`, counting runs.
8. **The owner's Monday.** In the installed app on this repository, after a weekend, the owner says within a minute what landed, what is unfinished and what comes first, opens one branch and decides on it, all by keyboard once. Checked: a walk recorded in the pull request.

## Risks

1. **The order is wrong and trusted.** A reason built on the folder a session started in can point at the wrong branch. In Part 5: the row says where the session is open; the state never stands without its folder. Probe: in the
   first week, count rows the owner opens that are not the top three.
2. **The branch page is read as approval.** "No conflicts" is not "correct". In Part 4: facts sit beside the change, never as a verdict or a green light; the last step leaves Atlas. Probe: criterion 5's three developers.
3. **The base is guessed wrong**, and everything on the page with it (P 3). In Part 3: the base is named, and unknown is said. Probe: the base of every branch here, checked by hand in the pull request.

## Later

1. **Create, switch with the changes named, rename, stash**: next. The drawn switch question leads with its consequence and is kept; the answer can be remembered (P 8).
2. **Run `pre-push` hooks, then push any branch**: together, with a decision; until then Push says a hook is skipped where one exists.
3. **Ask the agent whether a concept's sentence still holds** after its code changed: Part 4 already shows the sentence.
4. **Hand a clash to the session that wrote it; go back to before a pull.**
5. **A graph.** It moves up when the owner, or two other people, opens another program to see where a branch came from after Part 3 names the base.
6. **Remotes, tags, creating worktrees, submodules**; **a weekend read by task**, which needs the request each session was given.

## Owner question

None.

## Revisions

- 2026-12-22: first draft, after four drawn rounds, one expert review and the pain research.
