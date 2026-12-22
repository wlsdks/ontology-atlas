---
title: What open Git programs make easy, and what they leave for us
doc_type: research
status: current
area: process
date: 2026-12-22
---

# What open Git programs make easy, and what they leave for us

**Question.** How do well-known, permissively licensed Git programs make
everyday Git easy, where do their users still struggle, and what should our own
Git screen offer that they do not?

**Answer first.** They have solved the everyday loop: tick, write, commit, push,
undo. The moment after an agent has worked is partly solved. VS Code covers much
of it, but mainly for agent sessions it runs itself. Two gaps remain in what we
read: keeping uncommitted text safe in **every** folder, whoever made it, and
taking chosen files that an agent has **not** committed into one's own folder with
a way back. Those two are where our screen can be best. The rest of the list
catches up, or closes gaps that users have named for years.

**How to read the evidence.** We read parts of the source and documents of nine
programs, and their public trackers. Nothing was built or run, so "does" means
"the code or document says so". Counts are reactions, then comments, on
2026-12-22. They show who cared enough to press, not how often a thing happens.
For many requests only the title and counts were read; the table says which. "Our
step" marks our own reasoning. What the earlier file on pains in Git tools
already covers is not repeated.

**Claims that something is missing** were checked a second time on 2026-12-22.
"Not found" means not in the parts named in the table. For VS Code we had the
source of its Git extension, source control view and merge view, not of its agent
features; those we know only from its documents (S54 to S57).

## 1. The everyday loop

| Step | What the programs removed |
|---|---|
| See what changed | GitHub Desktop and VS Code list the changed files. VS Code can also list the changed symbols under a file (S1, S15) |
| Choose | Desktop ticks files. gitui takes files, blocks and lines by key (S1, S34). Jujutsu has no choosing step: the folder is always saved as a commit, and is split afterwards (S37) |
| Commit | VS Code offers to take everything when nothing is chosen, and has one main act that changes with the state of the repository (S15). Desktop can push after a commit by itself (S2) |
| Amend | lazygit finds which earlier commit a small fix belongs to; Jujutsu can move each fixed line there (S30, S37) |
| Undo a commit | Desktop keeps it beside the last commit; gitui asks first (S1, S34). VS Code gives the message back to be used again. It asks only for a merge commit, and does not check whether the commit was pushed (S15) |
| Push | Desktop, with nothing left to commit, proposes one next step: publish, pull, push or a pull request (S1) |

**Undo differs most.** Jujutsu records every act and can step the whole
repository back (S37). lazygit steps back through Git's own record, so it also
covers acts from a terminal, but not uncommitted text, stashes or pushes (S30).
Desktop only warns that uncommitted edits may be lost, and the warning can be
switched off for good (S1). ungit says a discard is final (S43).

**Still wanted:** stopping a slow commit or hook (S28: 73) and stepping through
changes from file to file (S27: 116). Our first landing already stops a hook and
reads all files in one run.

## 2. Branches, worktrees and stashes

**Switching with unsaved work.** Desktop leaves it on the old branch or brings
it along. It holds one stash of its own per branch: a new one is made first, then
the old one is dropped (S1). SourceGit can stash and bring back in one go (S41).
gitui offers keeping the changes or discarding all of them (S34). People want
several stashes (S7: 132) and a stash of chosen files only (S6: 205, 100
comments, open since 2021). SourceGit has the second (S41); VS Code can stash
what is staged (S57); ungit has been asked for it (S44).

**A branch open in another folder.** VS Code names the folder and opens it.
lazygit offers to remove or free the folder together with the branch (S15, S30).

**Committing on the wrong branch.** Desktop and VS Code notice a protected branch
at commit and offer another one (S1, S15).

**Cleaning up.** Desktop removes landed branches by itself, within limits. It does
so only in GitHub repositories and at most once a day. The branch must be a true
merge, its remote branch must be gone, and it must not have been checked out for
14 days or be open in a worktree. It says nothing on screen; the old position
stands only in its log file (S1). VS Code users ask for a removal of branches
whose remote is gone (S17: 172).

**What each one shows before a worktree goes:**

| Program | Before | When uncommitted files are there | A copy kept |
|---|---|---|---|
| Desktop | The folder's name. The question can be switched off (S1) | Git refuses; its message is shown, then a forced delete is offered (S1) | no |
| VS Code, any worktree | The path; no question when the folder is clean (S15) | It says that there are such files, does not list them, and offers force (S15, S57) | no |
| VS Code, folders its agent sessions made | A list with host, branch, path and size (S54) | They are committed to the branch first, new files included; ignored files are deleted (S54) | **yes** |
| lazygit | The name (S30) | It says that there may be such files, does not list them, and asks again (S30) | no |
| SourceGit | Name and path, with force as a tick from the start (S41) | Without the tick, Git refuses (S41) | no |
| Jujutsu | It is a command, with no question described (S37) | Tracked changes are saved first; ignored files are deleted (S37) | **yes** |

So a copy is a proven answer, but only Jujutsu gives it for every folder.

**An outdated Jujutsu workspace** confuses several people: after a refresh their
changes seem gone. Those who looked usually found them in its record of acts, and
the first reporter later called it a matter of design rather than lost data (S40).
The lesson for us is that a saved copy must be named where the person stands.

## 3. Resolving a conflict

- Desktop lists the files with a count, opens an editor or takes one side, and
  finishing waits. Since June it can let an assistant propose, with a summary of
  the commits it used (S1, S2).
- VS Code's merge view takes one side, or both in either order (S15). It was the
  default for a short time in 2022. Its team then proposed to return to the marks
  in the file, which drew 561 reactions, and did so (S25). People also ask to
  compare the two sides with each other (S26: 19).
- SourceGit names both sides after the act that stopped and counts what is open
  (S41). lazygit opens the commit behind a line of the conflict (S30).
- Jujutsu lets a conflict wait inside a commit and be settled later (S37).

**What a beginner is told** is mostly which files are left. In the parts we read we
found no plain sentence on why both sides changed; Desktop's assistant comes
nearest with its summary. An old Desktop report says that conflicts confuse people
(S14: 5, 17 comments). Our first landing already names the sides, marks what only
one side has and offers a way out. The commit behind a line is the piece worth
adding.

## 4. History

| Need | Who has it | Still missing |
|---|---|---|
| Find a commit | gitui searches subject, body, file names and author (S34) | Desktop: open since 2019 (S8: 97, 76 comments). lazygit: a search by Git itself (S32: 41) |
| A file's history | VS Code; SourceGit, which also puts an old version back (S15, S41) | Desktop: undoing one file of a commit (S12: 26) |
| Who changed a line | VS Code beside the line; lazygit from any line of a comparison to its commit. gitui and SourceGit have a view for it that we did not read (S15, S30, S34, S41) | |
| Compare branches | VS Code, also with the point where they parted (S15) | Comparing with any commit is still an open request (S29: 105) |
| Pull request state | Desktop shows checks beside a branch. lazygit reads state and checks per branch, through the login of GitHub's command line (S1, S30) | not looked for in the others |
| Graph | VS Code, lazygit, SourceGit and ungit (S15, S30, S41, S43) | VS Code's graph request is still its largest (S16: 766); Desktop's is open (S10: 295) |

ungit shows on the graph what an act would do before it is pressed (S43). That
idea fits our planned graph and any act that moves a branch.

## 5. Several accounts

This is the loudest settled complaint. Desktop's request ran from 2018 to
November 2026 (S3: 1,393, 468 comments). GitHub's command line still has its own
open (S49: 510, 113 comments).

| Program | One account per project | What still goes wrong |
|---|---|---|
| GitHub Desktop | Chosen per repository. Since 4.0.0 each account can carry its own name and email (S2) | Other programs follow only after an extra switch that writes the person's global Git settings. SSH keys do not appear in its account form, its author settings or that switch (S1). A user asks for the change on the mismatch warning itself (S4), which can blame the wrong setting (S5) |
| GitHub's command line | One active account per host, for every folder | Its helper gives Git nothing when the remote names another account (S48). People ask it to read the account from the repository's Git settings (S50: 49). In December a maintainer described work on binding accounts to folders and owners, and on saying which one applies and why; it was on a test branch (S49) |
| Git Credential Manager | A user name typed into the remote address or a settings line (S45) | Its document says that it leaves name and email alone (S45). Expired sign-ins are erased, not renewed (S46: 17), and windows keep asking (S47: 9, 32 comments) |
| SourceGit | Name and email per repository, a key per remote, and it can make a key (S41) | They are separate settings. A search of its whole source found a check that a branch exists on the remote, but none of whom the host sees (S41) |
| gitui | None found in a search of its whole source: it asks for a user name and password, or uses Git's helper or the SSH agent (S34) | Sign-in fails although the command line works (S36: 57, 91 comments) |

**Our step.** Our plan for landing 1d goes further: author and key together, in
the repository's own settings, with a check. One hole remains. An agent that
opens a pull request through GitHub's command line still acts as that tool's
active account, whatever the repository says. Commenters there describe agents
in parallel folders changing the account under each other (S49). Our form should
say this in one line.

## 6. Built for work by agents: the four moments

VS Code has built the most by far. For each moment, this is the closest we found:

| Moment | The closest program | Where it stops |
|---|---|---|
| **Keep uncommitted text when a folder goes** | VS Code commits it to the branch before it removes a session's folder, and can bring the folder back (S54). Jujutsu saves tracked changes in every workspace (S37) | VS Code does so only for folders its agent sessions made; in the normal editor window the clean-up is still in its preview version. Its ordinary worktree removal keeps nothing, and its document says so (S54, S57) |
| **Take only some of an agent's work** | lazygit puts one chosen file of a commit into the current folder, and refuses when that file has edits. It can also apply chosen parts of a commit (S30). SourceGit puts one file of a commit back (S41) | Both need a commit; we found no put back for this in either. VS Code moves *all* uncommitted changes of a worktree at once, refuses when a file changed on both sides, and calls the step irreversible (S15, S57). A user asked for chosen files and parts with one's own edits untouched (S20: 1) |
| **Try its branch where it stands** | VS Code opens a terminal, a task or a local web page in the session's own folder, and tells people to test there (S55) | For its own sessions. In May its own study found people who believed they had to merge first (S21) |
| **Tell its changes from one's own** | VS Code lets a person keep or undo each edit of its own assistant in the editor, and has separate views for a session's changes and for all uncommitted ones (S55, S56) | Only edits made with its edit tools; changes by terminal commands do not appear (S56). The Git extension's own marking, used for a credit line that is off by default, is cleared when the branch is switched there, after a commit and after a discard (S15) |

Other observations:

- **Many worktrees.** Desktop's list has name, branch and whether the folder is
  missing; neither the row nor its hover text has an uncommitted count or an agent
  (S1). VS Code can copy chosen ignored files into a new folder (S15). Some users
  want automatic folders to be optional (S52: 40) or the display gone (S53: 8).
- **Marking a file as reviewed.** VS Code has it for a session's branch, and clears
  it when the file changes again (S56).
- **What has gone wrong.** One person lost days of uncommitted work when folders
  were cleaned up (S22, one report in January, no reactions), before the clean-up
  described above was documented. Others met a wrong base (S51: 13) and folders
  left behind (S24: 9). A failure to bring changes over was reported by several
  people and closed after a user said it now works (S23: 12).
- **Several sets in one folder.** People want named groups of uncommitted changes
  (S18: 98), and a credit line that says an agent helped rather than wrote (S19:
  80).
- **Commit for me.** Desktop's assistant splits chosen changes into several
  commits. In all of its code for this we found one question, the consent to send
  the changes away, and none about the plan (S1). VS Code's commit in its agent
  window skips the hooks that run before a commit, and its document says so (S55).
- **Desktop's tracker.** Our searches there found no request about coding agents
  with more than a few reactions.

**Our step.** VS Code knows only its own sessions. A person whose agents run in a
terminal, in another program or in Atlas gets none of this for them. That is the
opening, more than any single act.

## 7. Wanted most, and longest

| Program | Most wanted | Longest or most telling |
|---|---|---|
| GitHub Desktop | Linux (S13: 4,866) | Signing since 2016 (S9: 340); several windows (S11: 228) |
| VS Code Git | Graph (S16: 766) | Named groups of changes (S18: 98) |
| lazygit | Its maintainer steps back (S31: 191) | A leftover lock file, now closed (S33: 23, 112 comments) |
| gitui | Interactive rebase (S35: 91) | Sign-in (S36: 57, 91 comments) |
| Jujutsu | Large files (S38: 386, 100 comments) | An outdated workspace (S39: 14, 23 comments) |
| SourceGit | Volunteers (S42: 51) | none stands out |
| ungit | Counts are too small to rank | Stash of chosen files since 2014 (S44: 3, 15 comments) |
| Credential Manager | Expired sign-ins (S46: 17, 30 comments) | Constant windows (S47: 9, 32 comments) |
| GitHub's command line | Accounts by folder (S49: 510, 113 comments) | The same, since 2020 |

## What we should build: twelve, ranked

"Best" marks the two where we found nobody who does it for every agent and every
folder. "Catch up" marks what VS Code already does for its own sessions. Small is
a part of a landing, medium a slice of its own, large a landing. The sizes and the
order are our judgement.

| # | What | Landing | Person and moment | Evidence | Size |
|---|---|---|---|---|---|
| 1 **Best** | Nothing uncommitted dies, in any folder: list and copy the text before a folder or branch goes, say where the copy is, and keep one list of acts with a way back | 2 and 4. Put back is already planned for discards and branches; the folder copy and the single list are not | Somebody cleaning up after five agents | S1, S15, S22, S30, S37, S40, S54, S57 | Medium |
| 2 **Best** | Take chosen files from an agent's branch or folder into mine, committed or not. My own edits stay untouched, and one press puts it back | Idea, after 3 | Somebody who wants two of an agent's nine files | S15, S18, S20, S30, S41, S57 | Large |
| 3 Catch up | Try it where it is: from one branch, open its folder, and say that nothing has to be merged first | 3. Opening is partly planned; the sentence and a run are new | Somebody who would merge only to look | S21, S55 | Small |
| 4 Catch up | Mark the files that a conversation inside Atlas wrote, and tick only those or only the rest. Other agents stay "not known" | Idea, near 5 | Somebody who edited beside an agent in one folder | S15, S18, S55, S56 | Medium |
| 5 | One account per project | 1d, already planned. Add: offer the change on the mismatch line itself, and say that GitHub's command line keeps its own account | A freelancer about to commit under the wrong name | S3, S4, S5, S49, S50 | Small additions |
| 6 | Undo the last commit: files and message come back. Refused, with the reason, once pushed or when the branch has moved | 2, before amend. New | Somebody who sees a wrong file a second after committing | S1, S15, S30, S34, S37 | Small |
| 7 | The commit behind a line, from a clash and from a branch's changes | 3, then the stopped merge. New | Somebody asking why the other side changed this | S15, S30 | Small to medium |
| 8 | Stash only the ticked files | 2. Named stashes are already planned, chosen files are not | Somebody clearing the way for one urgent fix | S6, S41, S44, S57 | Small |
| 9 | Commit on the main branch by mistake: offer a new branch that takes the ticks along | 2. New | Somebody who forgot to branch | S1, S15 | Small |
| 10 | Find commits by file name, and one file's history | Already planned as "later"; bring it to 3 | Somebody asking when this file broke | S8, S32, S34, S41 | Medium |
| 11 | A key for the next and previous change, across files | 1a now, if it costs nothing else; or 2 | A reader of forty changed files | S27 | Small |
| 12 | Show what an act will do to the branches before it is pressed | 3, with the graph's own spec. New | Somebody afraid of moving a branch | S43 | Medium |

**What moved on the second reading.** Safe uncommitted text rose from third to
first: the harm is the worst, the method is proven, and row 2 needs it. Taking
chosen files went from first to second. Trying a branch and marking an agent's
files lost the "best" mark, because VS Code has both for its own sessions. Rows 5
to 12 did not move.

**What changes for 1a.** Only the key in row 11. Nothing we found justifies
opening its settled drawings again.

**A condition on row 4.** Atlas keeps an agent turn's files only to restore them.
Using that record to mark files is a new use and needs a decision first.

## Leave out on purpose

- **The graph as the first screen.** It is a large wish (S16), but it answers
  where work came from. It stays in landing 3.
- **Silent clean-up of branches.** Desktop's is careful, but it says nothing on
  screen (S1).
- **A merge editor inside the Git screen.** VS Code took its own back as the
  default (S25). Keep the plain choice first.
- **An assistant that commits by itself, or writes messages by default** (S1).
- **An agent credit line nobody asked for.** The wording is still disputed (S19).
- **Our own sign-in or token store.** Expired and repeated sign-ins are the lasting
  complaints about the credential manager (S46, S47).
- **Pull request state, for now.** Desktop and lazygit have it (S1, S30), but it is
  a new way out of the computer and needs its own decision.
- **Interactive rebase and force push.** Rebase is wanted (S35), but both rewrite
  commits that others may already hold.

## Not proven

- Nobody was watched using our screen or theirs. Five people doing the moments in
  the table, once each, would settle the order better than any tracker.
- VS Code's agent features were read in its documents of 2026-12-15, not in code
  and not by use. An hour with its agent window would show whether it takes chosen
  files in a way the documents leave out. That would remove "best" from row 2.
- Row 2 rests on one direct request plus related ones. Asking the first users how
  they take over part of a branch today would settle its worth.
- Row 4 assumes that Atlas's record of a turn names every file written. VS Code
  admits that its own does not cover terminal commands. A test with one
  conversation that also runs a shell command would show our gap.
- That Desktop commits without showing its plan is read from code. A person
  pressing it once would settle it.
- Trackers favour people who use GitHub and write English.

## Sources

No source refused us. All were read from copies fetched for reading, or through
GitHub's interface. "Title and counts" means that nothing else was read. File
paths stand with what we took from them.

| Id | Source | Author, published | Read | Licence or terms | What we took | Words | Strength |
|---|---|---|---|---|---|---|---|
| S1 | [GitHub Desktop at 562197e](https://github.com/desktop/desktop/tree/562197e) | GitHub and contributors, undated | 2026-12-22, part | MIT; ideas only | Loop, worktrees, accounts, clean-up. In `app/src/ui`: `changes`, `undo`, `worktrees`, `repository-account`, `stash-changes`, `branches`, `preferences`, `multi-commit-operation`; in `app/src/lib`: `assisted-commit`, `managed-commit-identity.ts`, `external-authorship.ts`, `ssh/ssh.ts`, `git/stash.ts`, `stores/app-store.ts`, `stores/helpers/branch-pruner.ts` | ours | asserted |
| S2 | [Desktop releases 3.6.0, 3.7.0, 4.0.0](https://github.com/desktop/desktop/releases) | GitHub, 2026-12-11 | 2026-12-22, part, api | no licence seen for the notes; ideas only | What arrived when, from June to December | ours | asserted |
| S3 | [Several accounts](https://github.com/desktop/desktop/issues/3707) | an issue reporter, 2018-01-01 | 2026-12-22, part, api | no licence seen; ideas only | Eight years of demand, now closed | ours | asserted |
| S4 | [Account mismatch warning](https://github.com/desktop/desktop/issues/23314) | an issue reporter, 2026-12-07 | 2026-12-22, part, api | no licence seen; ideas only | Offer the change on the warning | ours | asserted |
| S5 | [Warning blames the wrong setting](https://github.com/desktop/desktop/issues/15795) | an issue reporter, 2022-12-16 | 2026-12-22, part, api | no licence seen; ideas only | Say which setting is at fault | ours | asserted |
| S6 | [Stash chosen files](https://github.com/desktop/desktop/issues/11531) | an issue reporter, 2021-02-04 | 2026-12-22, part, api | no licence seen; ideas only | Demand | ours | asserted |
| S7 | [Several stashes](https://github.com/desktop/desktop/issues/12699) | an issue reporter, undated | 2026-12-22, part, api | no licence seen; ideas only | Title and counts | ours | asserted |
| S8 | [Search commits](https://github.com/desktop/desktop/issues/7022) | an issue reporter, 2019-03-06 | 2026-12-22, part, api | no licence seen; ideas only | Same-named commits cannot be told apart | ours | asserted |
| S9 | [Commit signing](https://github.com/desktop/desktop/issues/78) | an issue reporter, undated | 2026-12-22, part, api | no licence seen; ideas only | Title and counts; opened in 2016 | ours | asserted |
| S10 | [Desktop graph](https://github.com/desktop/desktop/issues/9452) | an issue reporter, undated | 2026-12-22, part, api | no licence seen; ideas only | Title and counts | ours | asserted |
| S11 | [Several windows](https://github.com/desktop/desktop/issues/3606) | an issue reporter, 2017-12-14 | 2026-12-22, part, api | no licence seen; ideas only | Title and counts | ours | asserted |
| S12 | [Revert one file](https://github.com/desktop/desktop/issues/19207) | an issue reporter, undated | 2026-12-22, part, api | no licence seen; ideas only | Title and counts | ours | asserted |
| S13 | [Linux support](https://github.com/desktop/desktop/issues/1525) | an issue reporter, 2017-05-17 | 2026-12-22, part, api | no licence seen; ideas only | Title and counts | ours | asserted |
| S14 | [Conflicts cause confusion](https://github.com/desktop/desktop/issues/5400) | an issue reporter, 2018-08-14 | 2026-12-22, part, api | no licence seen; ideas only | Title and counts | ours | asserted |
| S15 | [VS Code at 1c91914](https://github.com/microsoft/vscode/tree/1c91914) | Microsoft and contributors, undated | 2026-12-22, part | MIT; ideas only | Loop, moving worktree changes, merge choices, marking of assistant edits. In `extensions/git`: `package.json`, `src/actionButton.ts`, `src/commands.ts`, `src/repository.ts`, `src/worktreeInclude.ts`, `src/timelineProvider.ts`, `src/blame.ts`; in `src/vs/workbench/contrib`: `mergeEditor/browser/view/conflictActions.ts`, `scm/common/scmStructuralDiff.ts` | ours | asserted |
| S16 | [VS Code graph](https://github.com/microsoft/vscode/issues/179053) | an issue reporter, undated | 2026-12-22, part, api | no licence seen; ideas only | Title and counts | ours | asserted |
| S17 | [Remove branches that are gone](https://github.com/microsoft/vscode/issues/183906) | an issue reporter, undated | 2026-12-22, part, api | no licence seen; ideas only | Title and counts | ours | asserted |
| S18 | [Named groups of changes](https://github.com/microsoft/vscode/issues/249974) | an issue reporter, 2025-05-28 | 2026-12-22, part, api | no licence seen; ideas only | Several sets in one folder | ours | asserted |
| S19 | [Credit line for agents](https://github.com/microsoft/vscode/issues/313962) | an issue reporter, 2026-05-03 | 2026-12-22, part, api | no licence seen; ideas only | Helped, not wrote | ours | asserted |
| S20 | [Bring agent changes back safely](https://github.com/microsoft/vscode/issues/316336) | an issue reporter, 2026-05-13 | 2026-12-22, part, api | no licence seen; ideas only | Chosen files, own edits untouched | ours | asserted |
| S21 | [Worktree study finding](https://github.com/microsoft/vscode/issues/316162) | VS Code team, 2026-05-13 | 2026-12-22, part, api | no licence seen; ideas only | People merge in order to try; one participant is quoted | ours | measured |
| S22 | [Work lost in clean-up](https://github.com/microsoft/vscode/issues/289973) | an issue reporter, 2026-01-23 | 2026-12-22, part, api | no licence seen; ideas only | Copy and list before removal | ours | asserted |
| S23 | [Agent changes cannot be applied](https://github.com/microsoft/vscode/issues/294162) | an issue reporter with later comments, 2026-02-10 | 2026-12-22, part, api | no licence seen; ideas only | Several people met it; closed in June as working | ours | asserted |
| S24 | [Folder stays after applying](https://github.com/microsoft/vscode/issues/284088) | an issue reporter, 2025-12-17 | 2026-12-22, part, api | no licence seen; ideas only | Leftover folders | ours | asserted |
| S25 | [Return to the plain merge view](https://github.com/microsoft/vscode/issues/160806) | VS Code team, 2022-09-13 | 2026-12-22, part, api | no licence seen; ideas only | The simpler default returned | ours | asserted |
| S26 | [Compare both sides](https://github.com/microsoft/vscode/issues/157496) | an issue reporter, 2022-08-08 | 2026-12-22, part, api | no licence seen; ideas only | Title and counts | ours | asserted |
| S27 | [Step through changes across files](https://github.com/microsoft/vscode/issues/24389) | an issue reporter, undated | 2026-12-22, part, api | no licence seen; ideas only | Title and counts | ours | asserted |
| S28 | [Stop a long commit](https://github.com/microsoft/vscode/issues/171353) | an issue reporter, undated | 2026-12-22, part, api | no licence seen; ideas only | Title and counts | ours | asserted |
| S29 | [Compare with any commit](https://github.com/microsoft/vscode/issues/36893) | an issue reporter, undated | 2026-12-22, part, api | no licence seen; ideas only | Title and counts | ours | asserted |
| S30 | [lazygit at 0e4fe54](https://github.com/jesseduffield/lazygit/tree/0e4fe54) | lazygit contributors, undated | 2026-12-22, part | MIT; ideas only | Undo, commit behind a line, one file of a commit, pull requests. `README.md`, `VISION.md`, `Undoing.md` in its docs folder, `Fixup_Commits.md` in its docs folder, `keybindings/Keybindings_en.md` in its docs folder, `pkg/i18n/english.go`, `pkg/commands/git_commands/github.go`, `pkg/gui/controllers/commits_files_controller.go`; in `pkg/gui/controllers/helpers`: `conflict_origin_helper.go`, `line_origin_helper.go`, `worktree_helper.go`, `branches_helper.go` | ours | asserted |
| S31 | [Maintainer steps back](https://github.com/jesseduffield/lazygit/issues/4655) | lazygit project, undated | 2026-12-22, part, api | no licence seen; ideas only | Title and counts | ours | asserted |
| S32 | [Search commits through Git](https://github.com/jesseduffield/lazygit/issues/3279) | an issue reporter, undated | 2026-12-22, part, api | no licence seen; ideas only | Title and counts | ours | asserted |
| S33 | [Leftover lock file](https://github.com/jesseduffield/lazygit/issues/2050) | an issue reporter, undated | 2026-12-22, part, api | no licence seen; ideas only | Title and counts; closed | ours | asserted |
| S34 | [gitui at d7214ec](https://github.com/gitui-org/gitui/tree/d7214ec) | gitui contributors, undated | 2026-12-22, part | MIT; ideas only | Search fields, switching, undo, sign-in. `README.md`, `src/tabs/status.rs`, `src/popups/checkout_option.rs`, `src/popups/log_search.rs`; a word search over `src` and `asyncgit/src` | ours | asserted |
| S35 | [Interactive rebase](https://github.com/gitui-org/gitui/issues/32) | an issue reporter, undated | 2026-12-22, part, api | no licence seen; ideas only | Title and counts | ours | asserted |
| S36 | [Sign-in fails](https://github.com/gitui-org/gitui/issues/495) | an issue reporter, undated | 2026-12-22, part, api | no licence seen; ideas only | Title and counts | ours | asserted |
| S37 | [Jujutsu at fb95850](https://github.com/jj-vcs/jj/tree/fb95850) | Jujutsu contributors, undated | 2026-12-22, part | Apache-2.0; ideas only | Save first, undo any act. In `docs`: `working-copy.md`, `operation-log.md`, `conflicts.md`, `git-experts.md` | ours | rule |
| S38 | [Large files](https://github.com/jj-vcs/jj/issues/80) | an issue reporter, undated | 2026-12-22, part, api | no licence seen; ideas only | Title and counts | ours | asserted |
| S39 | [Outdated working copy](https://github.com/jj-vcs/jj/issues/7538) | an issue reporter, 2025-09-17 | 2026-12-22, part, api | no licence seen; ideas only | Title and counts | ours | asserted |
| S40 | [Refresh of a workspace hides changes](https://github.com/jj-vcs/jj/issues/7229) | an issue reporter with later comments, 2025-08-13 | 2026-12-22, part, api | no licence seen; ideas only | Several people; the changes were usually still in the record | ours | asserted |
| S41 | [SourceGit at 50d7101](https://github.com/sourcegit-org/sourcegit/tree/50d7101) | SourceGit contributors, undated | 2026-12-22, part | MIT; ideas only | Chosen stash, keys, file versions, removal. `README.md`, `src/Views/RemoveWorktree.axaml`; in `src/ViewModels`: `Checkout.cs`, `StashChanges.cs`, `SSHKeyGenerator.cs`, `RepositoryConfigure.cs`, `RemoveWorktree.cs`, `DeleteBranch.cs`, `CommitDetail.cs`, `FileHistories.cs`, `MergeConflictEditor.cs`, `Discard.cs`; a word search over `src` | ours | asserted |
| S42 | [Volunteers wanted](https://github.com/sourcegit-org/sourcegit/issues/2722) | SourceGit project, undated | 2026-12-22, part, api | no licence seen; ideas only | Title and counts | ours | asserted |
| S43 | [ungit at b1df1a1](https://github.com/FredrikNoren/ungit/tree/b1df1a1) | ungit contributors, undated | 2026-12-22, part | MIT; ideas only | Show an act before it is pressed. `README.md`, `components/graph/hover-actions.js`, `components/staging/staging.js` | ours | asserted |
| S44 | [ungit, stash chosen files](https://github.com/FredrikNoren/ungit/issues/424) | an issue reporter, undated | 2026-12-22, part, api | no licence seen; ideas only | Title and counts; opened in 2014 | ours | asserted |
| S45 | [Git Credential Manager at bfddd82](https://github.com/git-ecosystem/git-credential-manager/tree/bfddd82) | its contributors, undated | 2026-12-22, part | MIT; ideas only | Account by typed user name. `multiple-users.md` in its docs folder, `faq.md` in its docs folder | ours | rule |
| S46 | [Expired sign-in erased](https://github.com/git-ecosystem/git-credential-manager/issues/1408) | an issue reporter, undated | 2026-12-22, part, api | no licence seen; ideas only | Title and counts | ours | asserted |
| S47 | [Constant sign-in windows](https://github.com/git-ecosystem/git-credential-manager/issues/1555) | an issue reporter, undated | 2026-12-22, part, api | no licence seen; ideas only | Title and counts | ours | asserted |
| S48 | [GitHub's command line at 6fa5b58](https://github.com/cli/cli/tree/6fa5b58) | GitHub and contributors, undated | 2026-12-22, part | MIT; ideas only | One active account per host. `multiple-accounts.md` in its docs folder, `pkg/cmd/auth/gitcredential/helper.go` | ours | rule |
| S49 | [Several accounts, command line](https://github.com/cli/cli/issues/326) | an issue reporter with later comments, 2020-02-07 | 2026-12-22, part, api | no licence seen; ideas only | Agents change each other's account; a maintainer's plan of 2026-12-12 | ours | asserted |
| S50 | [Account from Git settings](https://github.com/cli/cli/issues/12459) | an issue reporter, 2026-01-09 | 2026-12-22, part, api | no licence seen; ideas only | Follow the repository's settings | ours | asserted |
| S51 | [Wrong base for a worktree](https://github.com/microsoft/vscode/issues/337971) | an issue reporter, 2026-09-25 | 2026-12-22, part, api | no licence seen; ideas only | The branch is compared with the wrong one | ours | asserted |
| S52 | [Make automatic worktrees optional](https://github.com/microsoft/vscode/issues/292787) | an issue reporter, 2026-02-04 | 2026-12-22, part, api | no licence seen; ideas only | Title and counts; closed | ours | asserted |
| S53 | [Turn the worktree display off](https://github.com/microsoft/vscode/issues/324494) | an issue reporter, 2026-07-06 | 2026-12-22, part, api | no licence seen; ideas only | Title and counts | ours | asserted |
| S54 | [VS Code, agents in worktrees](https://github.com/microsoft/vscode-docs/blob/main/docs/agents/run/worktrees.md) | Microsoft, 2026-12-15 | 2026-12-22, full, api | CC BY 3.0 US; ideas only | Uncommitted text is committed before a session's folder goes | ours | rule |
| S55 | [VS Code, the agent window](https://github.com/microsoft/vscode-docs/blob/main/docs/agents/run/agents-window.md) | Microsoft, 2026-12-15 | 2026-12-22, part, api | CC BY 3.0 US; ideas only | Run in the session's folder; views of changes; commit without hooks | ours | rule |
| S56 | [VS Code, reviewing agent edits](https://github.com/microsoft/vscode-docs/blob/main/docs/agents/run/review-code-edits.md) | Microsoft, 2026-12-15 | 2026-12-22, full, api | CC BY 3.0 US; ideas only | Keep or undo each edit; what is not tracked | ours | rule |
| S57 | [VS Code, branches and worktrees](https://github.com/microsoft/vscode-docs/blob/main/docs/sourcecontrol/branches-worktrees.md) | Microsoft, 2026-12-15 | 2026-12-22, full, api | CC BY 3.0 US; ideas only | Moving all uncommitted changes; removal keeps nothing | ours | rule |
