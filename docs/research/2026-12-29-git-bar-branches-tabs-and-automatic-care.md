---
title: Git bar, new branch, project tabs and automatic care in thirteen Git programs
doc_type: research
status: current
area: git
date: 2026-12-29
---

# Git bar, new branch, project tabs and automatic care in thirteen Git programs

**Question.** How do well-known Git programs show their main actions, make a
branch, hold several repositories open and look after Git unasked, and what should
our Git screen take from it?

**Answer.** Give the main actions fixed places with an icon, a word and their
count. Make a branch from one field that also finds branches. Let automatic care
do one thing without asking, a quiet fetch run once per repository, and let it move
or remove nothing a person made without a record and a way back.

**How to read the evidence.** Program code was read in part, never run. "Does"
means the code or document says so. Counts are reactions, then comments, on
2026-12-29; they show interest, not frequency. "Our step" marks inference.
gitui, Jujutsu and earlier findings on switching, discarding and clean-up are in
the two files of 2026-12-22 on Git programs and are not repeated.

## 1. The action bar

| Program | Always in sight | Words | Counts | Last fetch |
|---|---|---|---|---|
| GitHub Desktop | One button that becomes Publish, Fetch, Pull, Push or Force push | Icon, title and a second line | Inside it, with arrows | Second line, as relative time (S1) |
| Zed | One button by the same idea, other acts in its menu | Word | Inside it | Not seen (S2) |
| VS Code | One button: Commit, Publish or Sync | Icon and word | Inside it | Not seen (S3) |
| Fork | Fetch, Pull, Push, Stash, new branch | Icon and word | On Pull and Push since January 2026 | Not seen (S4) |
| SourceGit | Fetch, Pull, Push, Stash, new branch and more | Icon only, name on hover | On Pull and Push | Not seen (S5) |
| GitKraken | Undo, Redo, Pull, Push, Branch, Stash, Pop | Words are a setting | Not stated | Not stated (S6) |
| Sublime Merge | Pull and Push, with a menu beside them | Not stated | Not stated | Not stated (S7) |

- **Words are missed when they go.** Fork lost its labels on macOS 13 for a
  technical reason. Users asked for them until they returned half a year later; then
  one person asked for icons only (S8: 10, 18 comments). SourceGit refused the same
  wish to save height, and says that icons are easy to understand (S9).
- **New branch belongs in the bar.** SourceGit had moved it to its sidebar. One user
  could not find it, and the team put it back because several had asked (S10). Fork
  added it in 2018 and called it one of the most frequent acts (S11).
- **One changing button saves room and has two costs.** After a refused push,
  Desktop's button still said Push. The reporter knew Pull from the Repository menu
  and argued that somebody who does not know it would be stuck (S12).
  VS Code's Sync joins pull and push. On a branch that follows another one it sent
  work there, and several people report pushing to the wrong branch (S13: 16, 12
  comments).

*Our step:* the changing button is good at naming the next act and bad at staying
findable. Keep the places fixed and move only the emphasis.

## 2. A new branch

| Program | Steps | Starts from | Name | Uncommitted files |
|---|---|---|---|---|
| Zed | Open the branch list, type, Enter | Current branch; a second key takes the default branch | Cleaned | Not read (S14) |
| VS Code | Command, type, Enter | Current commit; a second command asks first | Bad characters become a dash, and the result is shown while typing | Not read for this act (S15) |
| lazygit | Key, type, Enter | The selected branch, named in the title | Spaces become dashes | Come along; if Git refuses, it offers to stash and return them (S16) |
| GitKraken | Button or commit menu, type, Enter | Current commit, or the one pressed | Not stated | Not stated (S6, S17) |
| GitHub Desktop | Branch menu, New Branch, name, base, Create | Default branch or the current one, asked only when they differ | Runs of bad characters become one dash | Its guide describes a question, leave or bring (S18, S19) |
| JetBrains | Dialog: name, tick to check out, tick to overwrite | Current, by menu another | Cleaned | Not read (S20) |
| SourceGit | Dialog: name, tick to check out, what happens to changes, tick to overwrite | What was pressed | Refused when invalid | Left as they are by default; stash and return, or discard (S21) |
| Tower | Dialog: name, start, follow, check out | Defaults not stated | Must be valid | Not stated (S22) |

- **Fewest steps:** the first two and lazygit, with one field and no dialog of
  choices. Zed is shortest to learn, since finding and making share one field.
- **ungit** makes the branch without going to it, unless a setting says otherwise
  (S23). The dialogs of JetBrains start with going to it (S20).
- **Following the start is a trap.** Git by default makes a branch from
  `origin/main` follow `main` (S24). That is the ground of the wrong pushes above
  (S13). lazygit makes a newly named branch follow nothing, and SourceGit lets it
  follow only a remote branch of the same name (S16, S21).
- **Changes lost?** One person reports three lost days after bringing changes to a
  new branch in Desktop, whose start was not the branch they stood on. Others add
  similar reports up to 2025, one says it always worked, and no cause was found
  (S25: 5, 9 comments). *Our step:* the start must be in sight before Enter.
- **Worktrees.** Fork needed two steps, a branch and then a folder. A user asked for
  one step with the folder named after the branch (S26), and a dialog came in the
  next release (S4). Zed starts each new worktree on no branch, so that none is
  open twice (S27).

## 3. Several repositories

| Program | Form | What it shows | Order and return |
|---|---|---|---|
| Fork | Tabs across, or down since September 2026; windows; named workspaces | Mark for uncommitted files; a telling path for equal names; the parent's name on a worktree | Dragged; closed ones come back by a key (S4, S28) |
| SourceGit | Tabs in workspaces | Marks for changes and for commits to pull or push | Moved; workspace returns at start, by default (S29) |
| GitKraken | Tabs, and a menu that lists all | Own name if given, path on hover; tabs of one repository are grouped | Dragged; a setting remembers them (S6, S30) |
| GitHub Desktop | A list behind one button | Arrows for ahead and behind, a mark for changes | One repository at a time (S31) |
| VS Code, Zed | Follow the folders open in the editor | Not looked at | Not looked at |

- Desktop's request for several windows, where it also collects the wish for tabs,
  is open since 2017 (S32: 229, 129 comments; S33).
- **Complaints with many tabs.** Closing the window lost all of them in Fork, until
  it handled windows itself (S34). Repositories of the same name could not be told
  apart in Gitnuro's tab view (S35, title only, unconfirmed). SourceGit users
  dislike a bar that scrolls and widths that are fixed (S36, S37). A new tab is
  reported to freeze the whole program while a listed repository on a network share
  is out of reach (S38, one person).
- **Too much of it.** With tabs down the side, Fork still shows those on top, and
  users ask to hide one (S39: 4, 7 comments).
- **Tabs multiply the work behind them.** See the Fork report in the next part.

## 4. Automatic care

| Program | Fetch by itself | Every | Prune | Moves other branches |
|---|---|---|---|---|
| GitHub Desktop | On, for GitHub repositories | The server says, at least 5 min, else 1 h | Always | After every fetch, forward only (S40, S41, S67) |
| lazygit | On | 1 min | Not in its arguments | Main branches only, on by default (S16, S42) |
| Fork | On since 2018, off per remote or for all | 10 min, before 20 | Yes, in the reported command | By an act (S4, S11, S43) |
| GitKraken | On | 1 min; 0 turns it off | A setting | Not stated (S17, S30) |
| GitButler | On | 15 min | Not looked at | Not looked at (S44) |
| ungit | On, when entering and at activity | Not timed | On | Not found (S23) |
| Tower | A setting, off per remote | Not stated | By choice | Not stated (S45) |
| Gittyup | A setting | Set in minutes | A setting | Not looked at (S46) |
| SourceGit | **Off** | 10 min once on | Not in its arguments | By an act (S29) |
| VS Code | **Off**, offered once after the first success | 3 min once on | Off | Not found (S47, S48) |
| JetBrains | **Off**, offered three times at most | Not read | Not read | Not read; it asks the remote for news without fetching (S20) |

**Why VS Code has it off.** It was on at first. In 2017 a maintainer announced the
intention to turn it off: sign-in windows appeared from nowhere, about ten reports in
each cycle had to be answered, and no way was known to tell beforehand whether a
fetch will ask (S49). That page does not show the change itself; today the setting is
off (S47).
Today it also waits until the window is in front and nothing runs, stops after a
failed sign-in, and pauses on a metered connection (S48).

**Harm that was reported**

- **Lost objects.** With one repository open in several Fork tabs, worktrees among
  them, automatic fetches ended with names that point to missing commits. Each later
  fetch failed and left partial files, 50 GB in seven days in the reporter's test.
  The reporter suspects that Git's own repacking ran beside another tab's fetch, and
  has no trace of it. The maintainer could not reproduce it in 150 runs and doubts
  that Git is the cause. A second user's local branches and worktrees stayed whole.
  Since 2.73 Fork fetches a repository once, however many tabs show it (S43, S4).
  Our own experiment of 2026-12-25 saw objects go missing too, with ten worktrees
  and Git 2.54, and none with automatic maintenance off. Git has corrected related
  faults in 2.55 and 2.56 (S50), yet Fork's report names 2.56.0.
- **A race with Pull.** VS Code's own fetch can rewrite the file that the pull inside
  its *Sync Changes* reads next, so that act fails. In December 2026 a maintainer
  reproduced this, with Git set to fast-forward only (`pull.ff only`). That a
  `git pull` typed in a terminal fails too is told by users only. Open since 2022
  (S51: 82, 17 comments). lazygit avoids it by telling Git not to
  write that file (S16).
- **Sign-in questions.** Passphrase windows with no sender (S52), a hardware key
  asked every few minutes (S53, S54). lazygit's quiet fetch now fails instead of
  asking (S16).
- **Heat and battery.** Many repositories at once drained a laptop (S55: 31). An
  unreachable remote kept lazygit's spinner turning at 60 % of a processor (S56: 8,
  14 comments); on another laptop a better redraw brought 60 % down to 5 %.
- **A lost place.** A fetch cleared the two selected commits in Fork and in
  SourceGit (S57, S58).
- **Locks.** One Fork user met `index.lock` in about a quarter of the switches until
  the program looked several times before giving up; it came back once (S59).
  SourceGit skips its fetch while that file is there (S29).

**Clean-up.** Desktop deletes landed branches in silence, within narrow limits
(S60); its team tested that long because it can destroy work (S61: 47, 89
comments). Fork refused a bulk clean-up, then in 2.62 added a press that selects the
branches whose remote is gone and leaves the deletion to the person (S62: 7, 7
comments). GitKraken can remove a worktree together with an unmerged branch, and its
guide says this cannot be undone (S63).

**Git's own switches**

- `git maintenance start` writes the person's global settings and installs an hourly
  job. Its *incremental* plan deletes no data (S64). The plan Git uses when a person
  runs maintenance by hand drops old entries of the reflog, which is a person's way
  back, and forgets worktrees it cannot find (S65).
- `rerere` is off unless it was used before, and does not stage what it resolves
  (S65). *Our step:* it repeats an old answer in a new conflict, so it needs a mark.
- `push.autoSetupRemote` makes the first push set the remote branch (S65). *Our
  step:* a program can do that inside its own Push, without any setting.
- Stashing around a pull can end in conflicts, and Git's text advises care (S66).
- Pruning removes remote names, not tags, unless told to; the option for tags also
  removes tags a person made (S65).

## What may run by itself

This ranking is our step, drawn from the reports above.

**Safe with no question, once the person has turned it on**

1. *Fetch*, once per repository and never per tab or worktree, without that shared
   file, without automatic maintenance, never asking for a sign-in. It waits while a
   Git act runs and stops after a failed sign-in until the person fetches. It slows
   down on battery and pauses offline.
2. *Pruning remote names* with that fetch, tags excluded. A pruned name can be the
   last hold on a colleague's commits, so the name and commit go to the act log.
3. *Counting*: ahead, behind, landed, and worktrees whose folder is gone.

**Only with a visible record and an undo**

4. *Moving a branch no folder has open* straight forward to its remote. Desktop does
   so for every such branch (S41, S67). lazygit does it for main branches, and looks
   at the worktrees again right before (S16).
5. *Removing a landed branch* that is truly merged, whose remote is gone and that no
   worktree has open. Offer the list first; keep name and commit for *Put back*.
6. *Stash around a person's own Pull or Switch*, named in the question.
7. *Forgetting worktrees whose folder is gone.* A folder on a disk that is not
   connected looks the same.
8. *Maintenance and `rerere`*, each as its own choice, never while agents write.

**Never by itself**

9. Push, force push, publishing, or deleting on a remote.
10. Pull, merge or switch in any folder that is open, above all one with an agent or
    uncommitted files.
11. Commit, rebase, amend, reset.
12. Discard, clean, dropping a stash, removing a worktree's folder, deleting an
    unmerged branch.
13. Deleting a lock file, expiring the reflog, changing global settings.

## For Atlas

1. **Bar.** Pull, Push, Fetch, New branch and Stash as real buttons with icon and
   word, always in that order. The count stands in the button. Only the act that is
   due wears the strong colour. "Checked 4 min ago" is a quiet text beside Fetch and
   turns into the reason when a check fails. *Cost:* width; under it the present
   *Remote* menu stays.
2. **New branch.** The list of branches is also the way to make one: a name nobody
   has offers *Create*, with its start in the same row. The button opens that list
   with the field ready. Spaces turn into dashes in sight. The branch follows
   nothing. Beside *Create* stands *In a new worktree*, because New branch waits
   while an agent works in the folder. *Cost:* one field with two jobs; a typing
   error must not make a branch, so Enter takes a match first.
3. **Projects.** One tab per repository, never per worktree: name, a mark for
   uncommitted files, commits to pull, and an agent that waits. Equal names show
   their folder. Tabs drag, return after a restart, reopen by a key, and a list
   finds any of them. *Cost:* each tab needs a cheap reading while hidden, so only
   the front one is read often.
4. **Automatic care.** One switch, off at first and offered once after the first
   Fetch that worked. On, it does 1 to 3, and 4 with a line that says what moved and
   *Undo*. It lists 5 and 7 as things to tidy. Its panel says what it did and what it
   never does. Start at 10 minutes, as Fork and SourceGit do, and on return to the
   window. *Cost:* our age of the last fetch is read from the file the quiet fetch
   must not write, so Atlas has to keep that time itself.

Our Git calls already switch automatic maintenance off. Agents and terminals use the
person's own settings, so the loss above can still begin there.

## What stays unproven

- The cause of the lost objects. A traced run with Fork 2.73 or our loops on Git
  2.56 would settle it.
- Whether one button or several is found faster. We saw complaints, no measurement;
  five people and our own bar would tell.
- Prune, moves and maintenance where a table says *not read*, *not found* or *not
  looked at*. A search that finds nothing is no proof.
- What Fork's create dialog looks like today: its notes say that it was reworked in
  2024, not how. The owner has the program and can look.
- How often automatic fetching annoys people. Trackers hold only those who wrote.

## Sources

| Id | Source | Author, published | Read | Licence or terms | What we took | Words | Strength |
|---|---|---|---|---|---|---|---|
| S1 | [Desktop: push and pull button](https://github.com/desktop/desktop/blob/60785249/app/src/ui/toolbar/push-pull-button.tsx) | GitHub and contributors, undated | 2026-12-29, part | MIT; ideas only | One button and the order of its meanings | ours | asserted |
| S2 | [Zed: Git buttons](https://github.com/zed-industries/zed/blob/a83ce671/crates/git_ui/src/git_ui.rs) | Zed Industries, undated | 2026-12-29, part, api | GPL and Apache-2.0 files; ideas only | The same idea, with counts | ours | asserted |
| S3 | [VS Code: action button](https://github.com/microsoft/vscode/blob/5a56265b/extensions/git/src/actionButton.ts) | Microsoft and contributors, undated | 2026-12-29, part, api | MIT; ideas only | Commit, Publish or Sync | ours | asserted |
| S4 | [Fork release notes](https://fork.dev/releasenotes) | Fork, 2026-12-18 | 2026-12-29, part | No site terms or robots file seen; software is commercial; ideas only | Dates of counts, tabs, fetch and worktrees | ours | asserted |
| S5 | [SourceGit: toolbar](https://github.com/sourcegit-org/sourcegit/blob/50d7101/src/Views/RepositoryToolbar.axaml) | SourceGit contributors, undated | 2026-12-29, part, api | MIT; ideas only | Icons with names on hover | ours | asserted |
| S6 | [GitKraken: interface](https://help.gitkraken.com/gitkraken-desktop/interface/) | GitKraken, 2026-12 | 2026-12-29, part | No site terms found; robots allows the page; ideas only | Buttons, optional labels, tabs | ours | asserted |
| S7 | [Sublime Merge: getting started](https://www.sublimemerge.com/docs/getting_started) | Sublime HQ, undated | 2026-12-29, part | No site terms found; robots allows the page; ideas only | Pull and Push with a menu | ours | asserted |
| S8 | [Fork: labels gone](https://github.com/fork-dev/Tracker/issues/1735) | an issue reporter, 2022-10-31 | 2026-12-29, part, api | no licence seen; ideas only | Labels are missed | ours | asserted |
| S9 | [SourceGit: labels asked](https://github.com/sourcegit-org/sourcegit/issues/2025) | an issue reporter, 2026-01-02 | 2026-12-29, full, api | no licence seen; ideas only | Refused for height | ours | asserted |
| S10 | [SourceGit: branch in the toolbar](https://github.com/sourcegit-org/sourcegit/issues/2693) | an issue reporter, 2026-09-10 | 2026-12-29, part, api | no licence seen; ideas only | Not found in the sidebar, moved back | ours | asserted |
| S11 | [Fork 1.0.67](https://fork.dev/blog/posts/fork-1.0.67/) | Fork, 2018-05-28 | 2026-12-29, part | No site terms seen; ideas only | Automatic fetch; branch button | ours | asserted |
| S12 | [Desktop: button stays Push](https://github.com/desktop/desktop/issues/6767) | an issue reporter, 2019-02-04 | 2026-12-29, part, api | no licence seen; ideas only | The button does not turn to Pull | ours | asserted |
| S13 | [VS Code: Sync pushes elsewhere](https://github.com/microsoft/vscode/issues/137686) | an issue reporter, 2021-11-23 | 2026-12-29, part, api | no licence seen; ideas only | Wrong branch reached | ours | asserted |
| S14 | [Zed: branch picker](https://github.com/zed-industries/zed/blob/a83ce671/crates/git_ui/src/branch_picker.rs) | Zed Industries, undated | 2026-12-29, part, api | GPL and Apache-2.0 files; ideas only | Find or make in one field | ours | asserted |
| S15 | [VS Code: commands](https://github.com/microsoft/vscode/blob/5a56265b/extensions/git/src/commands.ts) and [guide](https://code.visualstudio.com/docs/sourcecontrol/branches-worktrees) | Microsoft and contributors, undated | 2026-12-29, part, api | MIT for the code, guide without a licence seen; ideas only | The cleaned name in sight | ours | asserted |
| S16 | [lazygit: background, sync, branches and names](https://github.com/jesseduffield/lazygit/tree/83fcbc5b/pkg) | lazygit contributors, undated | 2026-12-29, part, api | MIT; ideas only | Quiet fetch and careful forwarding | ours | asserted |
| S17 | [GitKraken: branches](https://help.gitkraken.com/gitkraken-desktop/branching-and-merging/) and [pull](https://help.gitkraken.com/gitkraken-desktop/pushing-and-pulling/) | GitKraken, undated | 2026-12-29, part | No site terms found; robots allows the page; ideas only | Branch at a commit; fetch each minute | ours | asserted |
| S18 | [Desktop: branch dialog](https://github.com/desktop/desktop/blob/60785249/app/src/ui/create-branch/create-branch-dialog.tsx) and [name cleaning](https://github.com/desktop/desktop/blob/60785249/app/src/lib/sanitize-ref-name.ts) | GitHub and contributors, undated | 2026-12-29, part, api | MIT; ideas only | When it asks for the start | ours | asserted |
| S19 | [Desktop guide: branches](https://docs.github.com/en/desktop/making-changes-in-a-branch/managing-branches-in-github-desktop) | GitHub, undated | 2026-12-29, part | CC BY 4.0 | Steps, and leave or bring | ours | asserted |
| S20 | [IntelliJ: Git options, branch dialog, fetch offer](https://github.com/JetBrains/intellij-community/tree/c120d456/plugins/git4idea) | JetBrains and contributors, undated | 2026-12-29, part, api | Apache-2.0; ideas only | Asks the remote without fetching | ours | asserted |
| S21 | [SourceGit: create branch](https://github.com/sourcegit-org/sourcegit/blob/50d7101/src/ViewModels/CreateBranch.cs) | SourceGit contributors, undated | 2026-12-29, full, api | MIT; ideas only | Four choices in one dialog | ours | asserted |
| S22 | [Tower: create a branch](https://www.git-tower.com/help/guides/branches-and-tags/create-local-branch/mac) | Tower, undated | 2026-12-29, part | Site terms not opened; robots allows search and AI input, not training; ideas only | Fields of the dialog | ours | asserted |
| S23 | [ungit: settings](https://github.com/FredrikNoren/ungit/blob/b1df1a1/source/config.js) | ungit contributors, undated | 2026-12-29, part, api | MIT; ideas only | Fetch and prune on, no checkout | ours | asserted |
| S24 | [Git: branch settings](https://github.com/git/git/blob/b8df996a/Documentation/config/branch.adoc) | Git project, undated | 2026-12-29, part, api | GPL-2.0; facts only | A branch follows a remote start | ours | rule |
| S25 | [Desktop: lost on a new branch](https://github.com/desktop/desktop/issues/9670) | an issue reporter, 2020-04-30 | 2026-12-29, part, api | no licence seen; ideas only | Harm without a found cause | ours | asserted |
| S26 | [Fork: worktree in one step](https://github.com/fork-dev/Tracker/issues/2544) | an issue reporter, 2026-02-10 | 2026-12-29, full, api | no licence seen; ideas only | Two steps are too many | ours | asserted |
| S27 | [Zed: Git guide](https://github.com/zed-industries/zed/blob/a83ce671/docs/src/git.md) | Zed Industries, undated | 2026-12-29, part, api | GPL and Apache-2.0 files; ideas only | A worktree starts on no branch | ours | asserted |
| S28 | [Fork 1.0.79](https://fork.dev/blog/tags/mac/) | Fork, 2019-06-12 | 2026-12-29, part | No site terms seen; ideas only | A mark in the tab | ours | asserted |
| S29 | [SourceGit: fetch, tabs and preferences](https://github.com/sourcegit-org/sourcegit/tree/50d7101/src) | SourceGit contributors, undated | 2026-12-29, part, api | MIT; ideas only | Off by default; tab marks | ours | asserted |
| S30 | [GitKraken: preferences](https://help.gitkraken.com/gitkraken-desktop/preferences/) | GitKraken, undated | 2026-12-29, part | No site terms found; robots allows the page; ideas only | Interval, prune and tabs are settings | ours | asserted |
| S31 | [Desktop: repository row](https://github.com/desktop/desktop/blob/60785249/app/src/ui/repositories-list/repository-list-item.tsx) | GitHub and contributors, undated | 2026-12-29, part, api | MIT; ideas only | Arrows and a mark per row | ours | asserted |
| S32 | [Desktop: several windows](https://github.com/desktop/desktop/issues/3606) | an issue reporter, 2017-12-14 | 2026-12-29, part, api | no licence seen; ideas only | Title and counts | ours | asserted |
| S33 | [Desktop: tabs](https://github.com/desktop/desktop/issues/20026) | an issue reporter, 2025-02-14 | 2026-12-29, part, api | no licence seen; ideas only | Joined to the wish for windows | ours | asserted |
| S34 | [Fork: tabs lost](https://github.com/fork-dev/Tracker/issues/622) | an issue reporter, 2019-05-14 | 2026-12-29, part, api | no licence seen; ideas only | Closing a window lost them | ours | asserted |
| S35 | [Gitnuro: equal names](https://github.com/JetpackDuba/Gitnuro/issues/306) | an issue reporter, 2025-07-04 | 2026-12-29, search result, api | GPL-3.0 project, issue without licence; ideas only | Title only | ours | asserted |
| S36 | [SourceGit: tabs](https://github.com/sourcegit-org/sourcegit/issues/2736) | an issue reporter, 2026-09-22 | 2026-12-29, part, api | no licence seen; ideas only | A bar that scrolls | ours | asserted |
| S37 | [SourceGit: tab width](https://github.com/sourcegit-org/sourcegit/issues/1910) | an issue reporter, 2025-11-10 | 2026-12-29, part, api | no licence seen; ideas only | Fixed widths waste room | ours | asserted |
| S38 | [SourceGit: frozen by a share](https://github.com/sourcegit-org/sourcegit/issues/2847) | an issue reporter, 2026-10-31 | 2026-12-29, part, api | no licence seen; ideas only | An unreachable folder stops all | ours | asserted |
| S39 | [Fork: two rows of tabs](https://github.com/fork-dev/Tracker/issues/2703) | an issue reporter, 2026-09-08 | 2026-12-29, part, api | no licence seen; ideas only | Both directions at once | ours | asserted |
| S40 | [Desktop: background fetch](https://github.com/desktop/desktop/blob/60785249/app/src/lib/stores/helpers/background-fetcher.ts) | GitHub and contributors, undated | 2026-12-29, part | MIT; ideas only | The server sets the pace | ours | asserted |
| S41 | [Desktop: fetch and forwarding](https://github.com/desktop/desktop/blob/60785249/app/src/lib/git/fetch.ts) | GitHub and contributors, undated | 2026-12-29, part, api | MIT; ideas only | Prunes; moves other branches | ours | asserted |
| S42 | [lazygit: settings](https://github.com/jesseduffield/lazygit/blob/83fcbc5b/docs/Config.md) | lazygit contributors, undated | 2026-12-29, part, api | MIT; ideas only | Defaults | ours | asserted |
| S43 | [Fork: lost objects](https://github.com/fork-dev/Tracker/issues/2761) | an issue reporter, 2026-12-08 | 2026-12-29, full, api | no licence seen; ideas only | Many tabs, one store, loss | ours | measured |
| S44 | [GitButler: defaults](https://github.com/gitbutlerapp/gitbutler/blob/f712390c/crates/but-settings/assets/defaults.jsonc) | GitButler, undated | 2026-12-29, full, api | FSL-1.1-MIT; facts only | 15 minutes | ours | asserted |
| S45 | [Tower: fetch](https://www.git-tower.com/help/guides/remote-repositories/fetch/mac) | Tower, undated | 2026-12-29, part | Site terms not opened; robots allows search and AI input, not training; ideas only | Off per remote | ours | asserted |
| S46 | [Gittyup: automatic fetch](https://github.com/Murmele/Gittyup/blob/master/src/ui/RepoView.cpp) | Gittyup contributors, undated | 2026-12-29, part, api | MIT; ideas only | Settings exist, default not found | ours | asserted |
| S47 | [VS Code: Git settings](https://github.com/microsoft/vscode/blob/5a56265b/extensions/git/package.json) | Microsoft and contributors, undated | 2026-12-29, part, api | MIT; ideas only | Defaults | ours | asserted |
| S48 | [VS Code: automatic fetch](https://github.com/microsoft/vscode/blob/5a56265b/extensions/git/src/autofetch.ts) | Microsoft and contributors, undated | 2026-12-29, full, api | MIT; ideas only | When it waits and stops | ours | asserted |
| S49 | [VS Code: off by default](https://github.com/microsoft/vscode/issues/34684) | a maintainer, 2017-09-20 | 2026-12-29, part, api | no licence seen; ideas only | The intention to turn it off, and why | ours | asserted |
| S50 | [Git 2.55 notes](https://github.com/git/git/blob/b8df996a/Documentation/RelNotes/2.55.0.adoc) and [2.56 notes](https://github.com/git/git/blob/b8df996a/Documentation/RelNotes/2.56.0.adoc) | Git project, undated | 2026-12-29, part, api | GPL-2.0; facts only | Lock and repacking corrected | ours | asserted |
| S51 | [VS Code: fetch against pull](https://github.com/microsoft/vscode/issues/158309) | an issue reporter, 2022-08-16; a maintainer, 2026-12-14 | 2026-12-29, part, api | no licence seen; ideas only | The race inside Sync Changes and its cause | ours | measured |
| S52 | [VS Code: passphrase window](https://github.com/microsoft/vscode/issues/32506) | an issue reporter, 2017-08-14 | 2026-12-29, part, api | no licence seen; ideas only | A window with no sender | ours | asserted |
| S53 | [lazygit: hardware key](https://github.com/jesseduffield/lazygit/issues/482) | an issue reporter, 2019-07-15 | 2026-12-29, part, api | no licence seen; ideas only | Each fetch wants a press | ours | asserted |
| S54 | [VS Code: fetches though off](https://github.com/microsoft/vscode/issues/242740) | an issue reporter, 2025-03-05 | 2026-12-29, part, api | no licence seen; ideas only | Another part fetched; keys asked | ours | asserted |
| S55 | [VS Code: battery](https://github.com/microsoft/vscode/issues/85194) | an issue reporter, 2019-11-20 | 2026-12-29, part, api | no licence seen; ideas only | Many repositories at once | ours | asserted |
| S56 | [lazygit: spinner](https://github.com/jesseduffield/lazygit/issues/4734) | an issue reporter, 2025-07-13 | 2026-12-29, part, api | no licence seen; ideas only | Load from an unreachable remote | ours | measured |
| S57 | [Fork: selection lost](https://github.com/fork-dev/Tracker/issues/1529) | an issue reporter, 2021-12-15 | 2026-12-29, part, api | no licence seen; ideas only | Fetch clears a selection | ours | asserted |
| S58 | [SourceGit: selection lost](https://github.com/sourcegit-org/sourcegit/issues/2297) | an issue reporter, 2026-04-24 | 2026-12-29, part, api | no licence seen; ideas only | The same | ours | asserted |
| S59 | [Fork: lock file](https://github.com/fork-dev/Tracker/issues/1303) | an issue reporter, 2021-03-04 | 2026-12-29, part, api | no licence seen; ideas only | Looking again helped | ours | asserted |
| S60 | [Desktop: branch pruner](https://github.com/desktop/desktop/blob/60785249/app/src/lib/stores/helpers/branch-pruner.ts) | GitHub and contributors, undated | 2026-12-29, part | MIT; ideas only | Its limits, and its silence | ours | asserted |
| S61 | [Desktop: deleted branches stay](https://github.com/desktop/desktop/issues/5893) | an issue reporter, 2018-10-13 | 2026-12-29, part, api | no licence seen; ideas only | Why it was tested long | ours | asserted |
| S62 | [Fork: clean-up](https://github.com/fork-dev/Tracker/issues/2200) | an issue reporter, 2024-09-06 | 2026-12-29, part, api | no licence seen; ideas only | Select by rule, delete by hand | ours | asserted |
| S63 | [GitKraken: worktrees](https://help.gitkraken.com/gitkraken-desktop/worktrees/) | GitKraken, 2026-11 | 2026-12-29, part | No site terms found; robots allows the page; ideas only | Removal with the branch | ours | asserted |
| S64 | [Git: maintenance](https://git-scm.com/docs/git-maintenance) | Git project, undated | 2026-12-29, part | GPL-2.0; facts only | What *start* writes | ours | rule |
| S65 | [Git: settings](https://github.com/git/git/tree/b8df996a/Documentation/config) and [fetch options](https://github.com/git/git/blob/b8df996a/Documentation/fetch-options.adoc) | Git project, undated | 2026-12-29, part, api | GPL-2.0; facts only | Defaults and their effect | ours | rule |
| S66 | [Git: merge options](https://github.com/git/git/blob/b8df996a/Documentation/merge-options.adoc) | Git project, undated | 2026-12-29, part, api | GPL-2.0; facts only | Stash around a merge | ours | rule |
| S67 | [Desktop: after a fetch](https://github.com/desktop/desktop/blob/60785249/app/src/lib/stores/app-store.ts) and [eligible branches](https://github.com/desktop/desktop/blob/60785249/app/src/lib/git/for-each-ref.ts) | GitHub and contributors, undated | 2026-12-29, part, api | MIT; ideas only | Every fetch moves other branches | ours | asserted |

## Left out

- **jetbrains.com:** its terms forbid robots. Two help pages were opened before we
  read them; nothing from them is used. The facts come from the public source.
- **feedback.gitkraken.com:** refused our reader. Not tried again.
