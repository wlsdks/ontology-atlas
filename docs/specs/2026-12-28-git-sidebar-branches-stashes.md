---
title: "Git: a sidebar, branches and stashes"
doc_type: spec
status: draft
area: git
date: 2026-12-28
decisions: [7e2f7689, 610328cf]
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
the open row of the list runs into the page. The list stands on a ground of its own with one line at each side.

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

The second revision below gave these; the pictures are on the pull request.

| Part | Value |
|---|---|
| Sidebar | 320 from a window of 1728, 288 under it; folded under 1360 |
| List | 348 under 1100, 360 under 1600, 376, then 440 from 1900 |
| Files of a commit | beside the code from a page of 1160; else one folded row over it |
| Rows | sidebar 28, list 32, the cut 40 |
| Lane | at 14, a tick 10 wide, a line of 1.5 in tertiary; it stands over the cut only and ends in the tick |
| Head | 20 at the top, 14 at the sides, 12 at the bottom; its press row at least 32 |
| Code | starts 12 inside the page; the heads of files wear the page's ground |
| Panels | question 480, branch list 420, New branch 360 |
| Type | `text-body` 13/20, `text-label` 11.5/16, `text-title` 16/24 |

- Grounds, by name and relation only: the sidebar and the page stand on `--color-canvas`; the list on a token of its own, halfway between
  `--color-elevated` and `--color-frame`, with 1 px of `--color-border-strong` at each side.
- Line numbers on tinted lines are tertiary; *Not in main* and the counts are secondary.
- Bold marks the open row, the tick alone the checked-out branch. `5↓` stands after the name of every branch that has it.
- A name is cut in its middle by the room there is, so its end survives. A file shows the last part of its folder after its name.
- The step between files, with its place (1/27), stands only on the head of the file that is pinned at the top.
- Motion: a section folds in 180 ms and its content fades in 120; an answer fades in over 180 in the head's words only; an opened row and its page
  change in one frame. Under reduced motion all of it is at once.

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
| head of a branch | {count} commits are not in {branch} · All its commits are in {branch} |
| the cut | Everything below is in {branch} |
| over the counts | Not in {branch} |
| an agent on a row | Waits · Working |
| beside Switch, with changes | First you choose what happens to your {count} files |
| held by a worktree | Can't switch: open in another worktree · Go and answer, where its agent waits |
| branch list | Branches used in other folders · New branch… |
| new branch | Create branch · Starts from this branch. {count} uncommitted files come along. |
| question | What about your {count} uncommitted files? · Switching to {branch}. |
| its answers | Bring them: Same content, still uncommitted. · Stash: Kept in Stashes. Going back takes them out again. |
| head of a stash | {count} stashed files · {when}, from {branch} |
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
- 2026-12-28, second: the final look, after a designer who had not drawn it tried to refuse it. It replaces the values above, the words, and what this plan
  says of an act's answer. Where a drawing and this text differ, this text holds.
  1. The answer to an act stays until the next Git act, and stands there again when the person comes back to that place. A deleted stash stays as a quiet row
     under Stashes, with its way back, until Atlas closes. A commit left behind that no branch holds stays as a quiet row under the checked-out branch until a
     branch holds it. All of it is state of the view, never a store of its own.
  2. A stash's head is titled by its files, *7 stashed files*, with the branch it came from and when under it. The name stands in the sidebar's row.
  3. Where the end of a switch is unclear, the page says first that all files are in the stash, and that the branch changed only where Rust says that HEAD
     moved. Pop is outlined there, with *See Changes* beside it.
  4. Changes keeps a tick for all files, in one row of 32 with their number and the sum of their lines. The commit press counts the ticked files.
  5. The question is *What about your 7 uncommitted files?*, with up to eight names and then a scroll. Under *Stash*, and in the answer after a switch, it says
     that going back takes the files out again.
  6. After a switch the sidebar scrolls until the checked-out branch is in sight. The row does not travel.
  7. After Pop the answer stands in the row of 4, so nothing under it moves.
  8. Files a stash would change: they have to come along; the press brings all and switches.
  9. Files saved meanwhile: they are named; *See the files*, or *Switch again*, which asks anew.
  10. In a window of 1040 the sidebar's press stands in the head's own line, without a row for it, and the search folds into an icon.

  A sentence about safety is shown only after Atlas has read the branch, the stash and the files back.
