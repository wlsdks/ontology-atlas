---
status: building
date: 2026-12-28
---

# Git: a sidebar, branches and stashes

Amends [Git: one screen, two jobs](2026-12-22-git-one-screen-two-jobs.md): its tabs become entries of a sidebar, and its landing 2 (create, switch,
stash) is built now. What that spec says about how each act keeps a person's files stands, unless a line here changes it.

## Person and moment

The owner, on 2026-12-28, beside another Git program: there is no way to pick a branch, no Branch and no Stash press, and no place that lists local changes,
all commits, worktrees, branches, remotes, tags, stashes and submodules. A developer comes to Git to answer *where am I, what is changed, what is on the
other branch*, and to go there. Today the first two are answered and the third needs a terminal.

The evidence is one person's words and four programs looked at that day (GitHub Desktop, VS Code, SourceGit, Zed): principles only, nothing taken.

## The screen

Three columns, each holding what the open row of the one before it names: **sidebar**, **list**, **page**. The open row of the sidebar runs into the list and
the open row of the list runs into the page. No lines stand between them; three grounds do.

The tabs *Repository* and *Ontology* go. The list and page of each entry are the ones built today.

### Sidebar

- **Places**, first and without a heading: *Changes* with the number of files, *History*, and *Ontology* (*Documents*), which stands where the tab stood.
  Git opens on Changes when a file is uncommitted, else on History; a return opens what was left, and the address names it.
- **Sections**, each folds: *Branches* (open at first), *Remotes*, *Tags*, *Stashes*, *Worktrees*, *Submodules*, with their number. *Stashes* always stands,
  with 0; unfolded at none it says where a stash will go. The others are absent at none.
- **Branches**: the checked-out one is the first line, ticked, under its full name and not in its folder, so it is in sight when every folder is closed.
  Then the default branch, then others without a `/`, then folders by the part before the first `/`. Folders start closed with their number; the branch
  looked at opens its own. What is ahead and behind stands at the right (`1↑ 5↓`), from the last fetch, and nothing at none.
- **A field** finds a branch or a tag by name, over all sections, folders and folds open while it holds words. It stands from nine names on; its row always
  does, so nothing moves.
- **Three levels by position**, 14 px apart. Sections wear the ink of the places; folders and branches are one step quieter; the checked-out one is primary.
- A press at the field's right folds the sidebar, and below a window of 1360 it starts folded. Folded, a press in the title bar opens it over the list.
  Its width changes at once.

### What an entry opens

| Entry | List | Page |
|---|---|---|
| Changes | the commit form and the changed files; a stopped merge as today | their lines |
| History | search and the commits of the checked-out branch | the commit |
| a branch, a remote's branch, a tag | its head, then its commits | the commit |
| a stash | its head, then its files | their lines |
| a worktree | its branch, as above; its folder is named in the head | the commit |
| a submodule | nothing opens: its path and the commit it is set to stand in the row | |

**One press on a branch reads and changes nothing on disk.** Its head names it, says how many of its commits the checked-out branch does not hold, and holds
*Switch*, one more press away and never in a menu. A branch another worktree has open says in which folder instead. Commits show no area beside their title,
only marks that always show: where the remote stands under its whole name (`origin/main`), a tag, another person. The title is cut, never a mark.

The new commit no longer appears under the form, since History is another place: the made line stays and its press opens the commit in History.

### Title bar

The branch's name opens a list of branches: a field, the checked-out one, those used last with their time, then those other folders use, with the folder; last
*New branch*. Typing narrows it and Enter switches. Then *Fetch*, *Pull*, *Push* with their number inside the press, in primary ink where there is something to
do, and in a group of their own *Branch* and *Stash*. "Commits to pull" and "Nothing to commit" leave the bar.

### Switch, Stash and Pop

- **Switch** with nothing uncommitted is one press. With changes it asks, once, naming the files: bring them, or stash them. A file in the way is named and
  only Stash is offered; a file Git ignores is named and nothing is offered.
- **They wait while an agent Atlas can see works or waits in this folder**, and say which. An open or idle session is named in the question, also at nothing
  uncommitted. The drawing let a person switch under a working agent with a warning. Refused: its next write would land on another branch than its first.
- **Stash** takes changed and new files under a name, the branch's by default. **Pop** returns them. **Delete** asks and names the files; the stash can be
  put back from the answer until Atlas closes, and the question says so.
- **Tag**: the press is *New branch*, from it, since switching to a tag would leave every branch.
- Atlas runs no hook of the repository; where there is a `post-checkout` hook the answer says that it did not run.

## Values

| Window | Sidebar | List | Page | Files of a commit |
|---|---|---|---|---|
| 1040 | folded | 348 | 628 | over the lines |
| 1512 | 256 | 376 | 816 | over the lines |
| 1728 | 288 | 376 | 1000 | beside, 300 |
| 1920 | 320 | 440 | 1096 | beside, 300 |
| 2400 | 320 | 440 | 1570 | beside, 300 |

- `--git-side-w: 216px` and `--git-side-w-wide: 248px`, each added to `--git-edge`; wide, with a list of 440, from a container of 1836. `--git-list-w` becomes
  376 with an inset of 24 at its left. The files stand beside the lines from a page of 960.
- Grounds: sidebar `--color-canvas`; list and the open sidebar row `--color-panel`; page and the open list row `--color-elevated`.
- Sidebar row: 28 high, `text-body`, `rounded-l-card`; the name at the edge + 0, 14 or 28, its chevron or tick of 12 in the 28 before it; 12 over a section;
  20 at the right. The open row is primary at `--font-weight-emphasis`. Numbers are `text-label`, tertiary, tabular, "99+" at most.
- A name over 26 characters is cut in the middle and keeps its last 10; the whole name is its title.
- Head of a branch or stash: the name `text-body` with emphasis, 14 from the top; facts in tertiary 2 under it; `Button sm` 10 under that; 12 below.
- Branch list: 420 wide, rows 32, `--color-elevated`, `--shadow-elevation-2`. Question: 480 wide, 20 inside, `--shadow-elevation-3`, five files of 22 and the
  rest as a number. New branch: 360 wide.

## Keyboard

The sidebar is one stop: Up and Down move, Right and Left unfold and fold, Enter opens and never switches. In the branch list Enter switches, and Escape returns
to the branch's name.

## Words

Git's own names stay in every locale's Korean copy (`ffbb602d`): Changes, History, Branches, Remotes, Tags, Stashes, Worktrees, Submodules, Switch, Stash, Pop.
Ontology keeps its Korean name. The Korean below lives in `messages/ko/`; this table is English only.

| Where | Words |
|---|---|
| fields | Find a branch or tag · Find a branch |
| Stashes at none | Stashed changes are kept here |
| head of a branch | {count} commits are not in {branch} |
| beside Switch, with changes | You will be asked about {count} uncommitted files first |
| held by a worktree | Open in {folder}, so you can't switch to it here · Open in Work, only where Work lists that folder |
| branch list | Branches used in other folders · New branch… |
| new branch | Create branch · Starts from this branch. {count} uncommitted files come along. |
| question | What about {count} uncommitted files? · Switching to {branch}. |
| its answers | Bring the files: Same content, still uncommitted. · Stash: Kept in Stashes. Pop brings them back. |
| head of a stash | {when}, from {branch} |
| Delete | Delete this stash of {count} files? You can put it back until you close Atlas. |

## Order

1. Rust reads every name of the repository (`repository_refs`), and a stash as a commit with its new files.
2. Rust makes, switches, stashes and returns (`branch-acts`). One independent review, since Atlas writes something new.
3. The sidebar and everything that only reads.
4. The presses: branch list, Branch, Switch, Stash, Pop, Delete.

1 to 4 join on one branch and land together: a branch that can be looked at but not switched to is what the owner complained of.

## Acceptance criteria

1. On this repository (17 branches, 129 tags, 17 worktrees) the checked-out branch, Changes and History are in sight on arrival at 1512x945 without a scroll.
   *Fails if* any is not.
2. A press on another branch shows its commits, and `git status`, `HEAD` and the files on disk are byte for byte as before. *Fails if* one differs.
3. From History to another branch's work takes two presses with nothing uncommitted and three with changes. *Fails if* it takes more.
4. Every case planted for landing 2 in the earlier spec keeps every uncommitted byte, in the files or in a stash the answer names.
5. With an agent working in the folder, Switch, Stash and Pop change nothing and name it.
6. At 1040, 1512, 1728 and 1920 no title bar press is cut and no name in the sidebar lies over its number.

## Not in this

Deleting, renaming and merging branches; making and pushing tags; a graph of the branches; opening a submodule; stashing only the ticked files.

## Revisions

- 2026-12-28: first draft, from the owner's words, a led designer's 22 pictures on this repository's own names, and the lead's reading of each.
