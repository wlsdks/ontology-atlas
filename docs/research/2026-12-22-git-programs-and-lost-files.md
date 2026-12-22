---
title: How open Git programs commit, discard and abort without losing files
doc_type: research
status: current
area: process
date: 2026-12-22
---

# How open Git programs commit, discard and abort without losing files

**Question.** How do well-known, permissively licensed Git programs carry out
the acts that can lose or leak a person's files, and what should our own Git
screen do better or differently?

## Answer

Our plan already protects more than the ordinary path of any program read here.
Three things are worth changing while slices 3 and 4 are open: compare the commit
with one expected tree instead of file by file, hold back *and push* when a
commit contains something that was not shown, and treat a read made while another
Git is writing as temporary.

**How to read the evidence.** Program code was read, never run, at the commits in
the table, and most files in part. "Not seen" means not in the files read. What
follows for Atlas is our inference unless a source is named. Reaction counts are
from 2026-12-22 and show interest, not how often something happens.

## Ranked changes for slices 3 to 6

1. **Slice 4: compare one tree.** Before the commit, copy the person's index to a
   private file, set it to `HEAD`, add the ticked files and write its tree. Check
   the stamps once more, so the tree is what was shown. After the commit, compare
   its tree id with that one; list files only when they differ. Git's own
   conversion is then used on both sides. Desktop's newer engine checks each
   commit against a planned tree (S2); the private copy for building it is our own
   idea. A split index must be made whole in that copy: Desktop does so for the
   final index it builds after committing (S2). *Cost:* ticked files are converted
   twice, which matters for large-file filters. Not measured: the first checkpoint
   should time this version beside the file-by-file one.
2. **Slice 4, and the page's *and push*: hold the push** when the answer names
   files that also went in or whose text differs. The commit stays; the person
   presses Push after seeing the names. Desktop's engine refuses such a commit
   before it is published (S2). The plan reports it but does not stop the push,
   the only step here that sends the content off the computer. *Cost:* one more
   press in repositories whose hooks format files.
3. **Slice 3: a read during another Git's work is temporary.** Look for the index
   lock before and after the read. If it was there, keep the shown list and ticks
   and read again. This rule is our inference. VS Code goes less far: it sets
   aside only a result that met its limit on entries while the lock was there,
   noting that every file can look changed until the other Git is done (S4). It
   did so after a read during a clone froze its refreshing until a restart (S20).
   Also our inference: one read over 1 s
   should not end the 10 s timer for good: start it again on focus, arrival or an
   act. A failed read must be an error; one program shows it as an empty list,
   which looks like "nothing changed" (S7).
4. **Slices 3, 4 and 6: one reader of unfinished states.** Two of ours disagree
   today: one looks for a cherry-pick before a rebase, the other does not know
   cherry-picks. lazygit's rules (S5): a cherry-pick found inside a rebase belongs
   to the rebase; applying mailed patches shares a folder with rebase; a
   cherry-pick or revert of several commits can leave only its to-do list; a
   squash merge leaves a message but no merge head; a merge head can name several
   commits. Our inference: Abort must wait there, since our comparison takes two
   sides, and conflicts with no operation at all, as after a stash is put back,
   need a sentence too.
5. **Slice 6: hold the text on disk before a side, *Keep* or *Delete* is applied**
   when it is neither side, and offer *Put back*. SourceGit overwrites hand edits
   without a copy (S7); in Desktop a later hand edit wins over a chosen side (S3).
   This matters most when a choice is changed.
6. **Slice 6: read conflict marks as Git writes them.** Ask Git for the file's mark
   length. Judge "holds no mark" by the start and end marks only: lazygit does,
   because the others are ambiguous (S6). VS Code also counts a bare line of seven
   equals signs (S4), which a Markdown heading can contain (our inference).
7. **Slice 4: retry only our own small steps.** Making a new name known, undoing
   that, and updating the index may try again for about a second. The commit
   itself is never repeated by itself: lazygit found that repeating an act of
   several steps can skip a commit, so it first checks that nothing moved (S5).
   ungit repeats any command (S8). If our undo fails, say so.
8. **Slice 4: forbid a guessed identity on the commit itself**, as VS Code does
   (S4), so an email removed after our check cannot be replaced by an invented
   one. A search of our Rust found no such setting.
9. **Slice 5, a question for the planner: a text too large for the 8 MB store.**
   Today it is lost after a warning. Desktop moves edited files to the Trash too
   (S3), and its staff say that this saved several people; a comment there warns
   of secrets left behind (S15). Offering the Trash for that text, never for a
   secret name, would close the gap but breaks "held text never reaches disk".
10. **Slice 6: two abort tests.** Untracked and ignored files unrelated to the
    merge keep every byte: gitui's abort is set to remove untracked files, though
    not ignored ones (S9); testing ignored files too is our addition. After a
    refused abort, Git's own unfinished state still stands: SourceGit deletes the
    rebase folder whether or not the abort worked (S7).

## What we already do, and do better

- **Stamps before a commit.** In the ordinary commit paths read, none compares
  every chosen file with what was shown (S1, S4, S5, S7, S8, S9). lazygit,
  SourceGit and gitui commit the index as it stands at that moment; lazygit's
  signing step was not read.
- **The person's index.** Desktop's ordinary commit clears it, partly staged text
  included, even if a hook then refuses (S1). ungit commits files staged earlier
  that were not chosen (S8). `--only` avoids both.
- **Files in the way of a Pull.** Desktop, VS Code and lazygit act after Git refuses
  and read its error text (S3, S4, S6). We look first, ignored files included.
- **Abort.** lazygit names files that hold edits on top of staged text, then
  discards them without a copy (S6). We name and keep them.
- **Discard.** A Trash failure never deletes. In Desktop it does once its question
  is turned off (S3), and VS Code offers permanent deletion (S4).
- **Ending Git.** Ask, wait, then force. lazygit needed three years to trace
  leftover locks to processes it killed at once. Its fix did not end the reports:
  one from December 2026, in a very large repository, says acts still fail (S12);
  the maintainer points to lock contention there (S13). We set no limit on a
  commit; ungit stops every command after two minutes (S8).

**Needlessly heavy:** the file-by-file comparison, if item 1 measures well.
Copying Desktop's whole private transaction would be too: it brings its own locks,
rollback and many recovery states (S2). `--only` with checks around it is enough
for a commit a person asked for.

## The seven questions

**1. Committing chosen files.** Three routes: clear the real index and fill it
(S1); commit the real index as it stands (S4, S5, S7, S9), sometimes after adding
to it (S8); or build the commit privately and publish it only if it is exactly
the plan (S2). Only the third proves "holds what was shown". Path-limited with a
tree comparison comes close, but a hook's extra file is found after the commit
exists, which is why item 2 matters.

**2. A file changed after it was shown.** Only Desktop's engine checks this fully,
before and after (S2). jj compares time and size, and notes that a time may not
move between quick writes (S10); slice 3's brief already asks for that test.

**3. Discard.** Desktop uses the Trash for edited and new files (S3); VS Code for
new ones only (S4); lazygit, SourceGit, ungit and gitui for none that we saw (S6,
S7, S8, S9). lazygit asks first when a nested repository would lose history or
work (S6). Desktop's question promises the Trash for a submodule too, but its
changes are reset without it (S3, S16). jj avoids the problem by
recording the folder before almost every command, and any operation can be undone
(S10). We found nothing about links.

**4. Switching with changes.** Common offers are stash and return, bring along,
or force (S3, S4, S7). Three programs take the stash back by position, so another
stash made meanwhile could be taken instead (S3, S6, S7; the consequence is our
inference). For landing 2: find it by its id. SourceGit's users lost changes when
the last choice, discard, was remembered; it stopped doing so (S18). *Do this
every time* must never remember a choice that drops work.

**5. A stopped merge.** Items 4, 5, 6 and 10.

**6. Locks, watching, size.** VS Code retries for up to about 19 s (S4), lazygit for
about 1.3 s (S5). A status of 2 to 4 s in a huge repository outlasts lazygit's
retries (S13). SourceGit's slowness at 200,000 files led one commenter to measure
that listing every new file one by one bypasses Git's cache (S19). We list them
that way too, so a repository of that size deserves one measurement. VS Code
stops at 10,000 entries (S4), we draw 5,000.

**7. What hurt people most.**

| Report | Reactions, comments | What changed |
|---|---|---|
| Discard-all deleted new files (S11) | 52, 31 | Clearer question, later the Trash |
| Leftover locks in lazygit (S12) | 23, 112 | Retries did not cure it; letting Git end by itself helped, but reports went on |
| Lock already there in Desktop (S14) | 20, 43 | People were told to delete it by hand; reports continued |
| Discard without the Trash (S15) | 6, 13 | Still open |
| Discard-all in SourceGit (S17) | 0, 13 | New and ignored files are off by default |

## What stays unproven

- Item 1's speed: settled by slice 4's first checkpoint.
- gitui's abort: read only; no report confirms it. A run in a throwaway
  repository would settle it.
- Most claims rest on one program's code. We did not look for the opposite of
  each. Several issue searches returned nothing, which is not proof of absence.
- Not read: ungit's server commands, jj's working-copy code, and lazygit's pull.

## Sources

| Id | Source | Author, published | Read | Licence or terms | What we took | Words | Strength |
|---|---|---|---|---|---|---|---|
| S1 | [Desktop, ordinary commit, at 562197e: app/src/lib/git/{commit,update-index}.ts, app/src/lib/stores/{git-store,app-store}.ts](https://github.com/desktop/desktop/tree/562197e/app/src/lib/git) | GitHub and contributors, undated | 2026-12-22, part | MIT; ideas only | The index is cleared, then filled | ours | asserted |
| S2 | [Desktop, assisted commit, at 562197e: app/src/lib/git/assisted-commit/{execute,git,snapshot}.ts, app/src/lib/git/{owned-file-lock,repository-operation}.ts](https://github.com/desktop/desktop/tree/562197e/app/src/lib/git/assisted-commit) | GitHub and contributors, undated | 2026-12-22, part | MIT; ideas only | A planned tree checked before publishing | ours | asserted |
| S3 | [Desktop, discard, switch and merge, at 562197e: app/src/lib/git/{reset,checkout,merge,merge-tree,stash,stage,diff-check,rm}.ts, app/src/ui/dispatcher/error-handlers.ts, app/src/ui/lib/parse-files-to-be-overwritten.ts](https://github.com/desktop/desktop/tree/562197e/app/src) | GitHub and contributors, undated | 2026-12-22, part | MIT; ideas only | Edited files go to the Trash too | ours | asserted |
| S4 | [VS Code Git extension, at 1c91914: extensions/git/src/{git,repository,commands}.ts](https://github.com/microsoft/vscode/tree/1c91914/extensions/git/src) | Microsoft and contributors, undated | 2026-12-22, part | MIT; ideas only | A result over the limit under a lock is temporary | ours | asserted |
| S5 | [lazygit, commands, at 0e4fe54: pkg/commands/git_cmd_obj_runner.go, pkg/commands/git_commands/{lock_error_recovery,git_command_builder,file_loader,status,commit,working_tree}.go, pkg/gui/background.go](https://github.com/jesseduffield/lazygit/tree/0e4fe54/pkg/commands) | lazygit contributors, undated | 2026-12-22, part | MIT; ideas only | Every unfinished state; careful retries | ours | asserted |
| S6 | [lazygit, screens, at 0e4fe54: pkg/gui/controllers/files_controller.go, pkg/gui/controllers/helpers/{merge_and_rebase_helper,refs_helper,working_tree_helper}.go, pkg/gui/mergeconflicts/find_conflicts.go](https://github.com/jesseduffield/lazygit/tree/0e4fe54/pkg/gui) | lazygit contributors, undated | 2026-12-22, part | MIT; ideas only | Abort names files; marks by length | ours | asserted |
| S7 | [SourceGit, at 50d7101: src/Commands/{Commit,Discard,Restore,Clean,Command,QueryLocalChanges,QueryConflictFileState,Checkout,Pull,UpdateIndexInfo}.cs, src/Models/Watcher.cs, src/ViewModels/{WorkingCopy,Checkout,Discard,InProgressContexts}.cs](https://github.com/sourcegit-org/sourcegit/tree/50d7101/src) | SourceGit contributors, undated | 2026-12-22, part | MIT; ideas only | A failed read looks like no changes | ours | asserted |
| S8 | [ungit, at b1df1a1: source/git-promise.js](https://github.com/FredrikNoren/ungit/blob/b1df1a1/source/git-promise.js) | ungit contributors, undated | 2026-12-22, full | MIT; ideas only | Two-minute limit; commits the whole index | ours | asserted |
| S9 | [gitui, at d7214ec: asyncgit/src/sync/{commit,reset,merge,stash,state}.rs, src/popups/commit.rs](https://github.com/gitui-org/gitui/tree/d7214ec) | gitui contributors, undated | 2026-12-22, part | MIT; ideas only | Abort resets the whole folder | ours | asserted |
| S10 | [Jujutsu documentation, at fb95850: docs/{working-copy,operation-log,git-compatibility,conflicts,config}.md, docs/technical/concurrency.md, searches in lib/src](https://github.com/jj-vcs/jj/tree/fb95850/docs) | jj contributors, undated | 2026-12-22, part | Apache-2.0; ideas only | The folder is recorded before most commands | ours | asserted |
| S11 | [Discard deletes new files](https://github.com/microsoft/vscode/issues/32459) | an issue reporter, 2017-08-14 | 2026-12-22, part, api | no licence seen; ideas only | Harm, and the clearer question | ours | asserted |
| S12 | [Leftover index locks](https://github.com/jesseduffield/lazygit/issues/2050) | an issue reporter, 2022-07-22 | 2026-12-22, part, api | no licence seen; ideas only | Killing readers at once left locks; reports went on after the fix | ours | asserted |
| S13 | [Lock contention in huge repositories](https://github.com/jesseduffield/lazygit/issues/5906) | an issue reporter, 2026-08-07 | 2026-12-22, part, api | no licence seen; ideas only | Status outlasts the retries | ours | asserted |
| S14 | [Lock file already exists](https://github.com/desktop/desktop/issues/5475) | an issue reporter, 2018-08-26 | 2026-12-22, part, api | no licence seen; ideas only | Reports continued after closing | ours | asserted |
| S15 | [Discard without the Trash](https://github.com/desktop/desktop/issues/10445) | an issue reporter, 2020-08-25 | 2026-12-22, part, api | no licence seen; ideas only | The Trash saves people and keeps secrets | ours | asserted |
| S16 | [Submodule and the Trash](https://github.com/desktop/desktop/issues/10402) | an issue reporter, 2020-08-18 | 2026-12-22, part, api | no licence seen; ideas only | A promise that did not hold | ours | asserted |
| S17 | [Discard-all removes new files](https://github.com/sourcegit-org/sourcegit/issues/1586) | an issue reporter, 2025-07-16 | 2026-12-22, part, api | no licence seen; ideas only | Options were added | ours | asserted |
| S18 | [Discards in the Trash](https://github.com/sourcegit-org/sourcegit/issues/977) | an issue reporter, 2025-02-12 | 2026-12-22, part, api | no licence seen; ideas only | A remembered discard lost work | ours | asserted |
| S19 | [Slow at 200,000 files](https://github.com/sourcegit-org/sourcegit/issues/1998) | an issue reporter, 2025-12-20 | 2026-12-22, part, api | no licence seen; ideas only | Listing each new file skips Git's cache | ours | measured |
| S20 | [Refreshing frozen after a clone](https://github.com/microsoft/vscode/issues/322337) | an issue reporter, 2026-06-22 | 2026-12-22, part, api | no licence seen; ideas only | One wrong read lasted until restart | ours | asserted |
