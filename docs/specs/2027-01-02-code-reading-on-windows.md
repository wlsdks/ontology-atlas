---
title: "Atlas reads the connected code on Windows too"
doc_type: spec
status: current
area: architecture
date: 2027-01-02
decisions: []
---

# Atlas reads the connected code on Windows too

**In one minute.** On Windows, Harness, the code behind a concept and the history of a connected repository say that they do not work. They share one cause:
nothing there opened a file of the code folder without being led out of it, so Atlas refused. The safe open exists already and is used when Atlas *writes* notes on Windows.
This plan uses the same way for reading, in four slices. The first two bring Harness and the code view; they belong in one bundle.

**Evidence marks.** *read*: seen in the code of main `275f02d4`. *source*: [the research file](../research/2027-01-02-opening-a-file-safely-on-windows.md). *ours*: judgement. Written before the code; what the build changed stands under [Revisions](#revisions). **Nothing was run on a person's Windows PC.**

## Person and moment

A developer on a Windows PC opens the same project as a colleague on a Mac. The map draws, tasks run, Git works. They press **Harness** and read that it is for macOS. They press the code line under a concept and read
"on macOS and Linux only". The owner asked on 2027-01-02 why, and then for this plan. Nobody on Windows has been observed.

## What does nothing on Windows, and why

### A. One shared cause: the connected code folder is never opened

| What the person meets | Where it stops (*read*) |
|---|---|
| **Harness**, every tab: Start here, Context, Guardrails, Hooks & CI, Experiments, and the settings that skip asking | the record of the connection: `read_text_without_links` in `granted-vault/src/read.rs` answers `unsupported_platform`; then `open_no_follow` and `unrecorded_root` in `connected-code/src/harness_source/` |
| **Harness › Conflicts** | nothing of its own: it asks Git, and by reading it is even asked on Windows today. It is not drawn, because the page shows Harness's refusal in place of all its tabs (`door` in `HarnessPage.tsx`) |
| **The code under a concept** on the map | the same record, then `open_checked` in `connected-code/src/code_reader/mod.rs` |
| **Review › Merged** of a connected code folder | the same record (`identity` in `git-history/src/briefing.rs`), told as "no source". A repository that lies around the open folder is read, by a weaker reader made for Windows (`read_binding_file` in `enclosing.rs`) |
| **Asking the code about a concept** (the gray-area check) | the record; then also a walk of the folder, a private folder and a file handed to the helper program, all Unix only (`gray-area/src/scope.rs`, `rpc.rs`) |
| A first-map round for a map that lies **outside** its code | `connected_code_folder` reads the same record and finds none, so the agent is not told where the code is. Nothing says so |
| The project a conversation is filed under | falls back to the map's own folder (`project_of` in `src-tauri/src/lib.rs`, through `connected_code_folder`) |
| The way from the map's start page to Harness | hidden on purpose (`harnessReadsHere` in `MapStartSurface.tsx`) |

(Crate paths are below `src-tauri/crates/`.)

### B. A second fault behind it, found while reading

**Opening the record would not be enough.** When a folder is connected, Atlas keeps a fingerprint of its path spelled `C:\code` (`inspect_project_source`, by `real_path`). The readers compare it with a fingerprint of `\\?\C:\code`
(`binding_from_value` in `granted-vault/src/project_binding.rs`, `verify_identity` in `git-calls/src/repo.rs`). The two never match, so every real connection would be told as "changed". The tests write the record themselves, in the second spelling, and would pass.
On macOS and Linux both spellings are one, so nothing changes there.

**The fix:** the readers hash `confined_files::real_path(root)`, the writer's own spelling, so records already on a disk stay valid. Not `plain_path`: for a share (`\\server\code`), a path past 260 characters or a part like `con.md` the writer keeps the long spelling, and `plain_path` does not.
`source-library/src/project_source/continuity.rs` writes the long spelling today and changes with them. `connected_code_folder` gives the long spelling to the helper program (`panel_run.rs`); it gives the plain one, as `opened_project` does.

### C. Other causes, not in this plan

| What | Cause |
|---|---|
| Harness › Improve | reads the load of a Mac (`agent-harness/src/harness_improve/runtime/`); Linux has none either |
| Rule versions laid into a task | the *writing* of a folder is not made (`confined-files/src/laid_folder_elsewhere.rs`) |
| Several Claude accounts, plan use | the sign-in inside Atlas (`terminal-host/src/sign_in.rs`); the folders of sessions are not looked up (`session-reading/src/agent_sessions.rs`) |
| Sessions outside Atlas, steps, last words, menu bar | macOS reads |
| This computer, clean-up of worktrees and build output | no list of programs and of the folder each works in (`machine-calls/src/processes.rs`) |
| Kept pull request texts in Merged | a private folder is checked by Unix owner and mode (`git-history/src/briefing/prs/cache/`) |
| Archive of changed meanings | a stable identity of the folder is asked for (`vault-archives/src/meaning_transition_archive.rs`) |
| Links put back by an undo; the Trash | not made (`agent-steps/src/files.rs`, `git-review/src/trash.rs`) |

### D. Where Windows is weaker today, though it works

Four Windows reads check a path and then open it by name, so a link put there in between is followed: `open_in_place` in `confined-files/src/source_disk.rs` (the reader behind the MCP server and the map's evidence), `open_below` in `agent-harness/src/harness_scopes/open.rs`,
`read_entry` in `workarounds/src/fix_check/staging.rs`, `open_no_follow` in `git-calls/src/worktree_places.rs`. Using that needs a program that already runs as the person and wins a race, so it is small, and it is older than this plan.
One exception: `open_below` reads files of the *connected repository* only once the record is read, so lifting the refusal would open it. Slice 2 mends it before it lifts. The first also resolves a repository's
own links by asking Windows where they lead, which for a link to another computer means calling it. By reading, not tried. Slice 3 closes the other three.

## The way

One reader in `confined-files`, Windows only. It goes **one name at a time**: each name is opened below the folder before it, a link as the link itself, and a link, a junction or a name with `\`, `/`, `:` or a NUL is refused. Only then is a byte read, and only from that handle. Why this way and not five others: *source*.

**The order of checks**, which no slice may change:

1. **No other computer first.** Whether the folder the record names is on this computer, by its text and by every link on it, is settled before Windows is asked to go there (*changed while building, see Revisions*). A page, an agent or a clone can write that record. Today `binding_from_value` resolves the folder first, and `may_look_at` judges only its drive: `C:\x\link\code` could lead to another computer. Harmless while nothing is read; not after slice 1.
2. **The root by the same walk**, from its drive or share, with the sharing that lets others rename and delete. Its final path has to be the granted one. `HeldFolder::open` is no model: it follows a link at the root and holds the folder fast.
3. **The name as asked**, by today's rules for secret names.
4. **The walk.** Every mark of a special file is refused, a link and any other. The mark is asked before the right to read data is.
5. **Where it really is.** The open file's final path, less the final path of the root's handle, both asked now, is the real name below the root; the rules are asked again of that. If the two do not fit, both are asked once more; then the file is told as changed. So a folder renamed during a scan is read on.
6. A regular file, within the size. Then the bytes.

- It shares `open_relative` with the notes' writer (`held_folder.rs`); that call moves to a module both use and learns to refuse `:` and NUL.
- No path of the code folder is resolved by Windows before the walk. `resolve_inside`, `list_directory`, `path_exists` and the listing of experiments do that on all systems; on Windows each gets a twin by the walk.
- **Listing by handle:** started anew each time, stopped at the caller's limit while it reads, and one entry that cannot be asked is passed over and named, as today.
- **What is left out is named.** Today a listing drops a link without a word on every system, and a code the scan does not know ends the *whole* scan. `SkipReason` gets `link` and `cloud`, with the page's type and four languages, and no new code may reach it unmapped.
- macOS and Linux keep their reads. The spelling of B and the line ends of slice 2 are shared, and for what they read today the result is the same.

## The slices

Size is new code without tests: small up to 150 lines, medium up to 500, large above (*ours*).

### Slice 1. The connection is understood, and the code opens (medium)

**The person gets:** a press on the code line under a concept shows the code. Merged reads the connected repository. An agent that draws the map is told where the code is.

Three changes, each reviewed for security by itself:

| | What | Crates |
|---|---|---|
| **a** | the walk, the root, the listing, with every planted case; nobody calls it yet | `confined-files` |
| **b** | the record and its fingerprint (B), the grant before the look, Merged, the plain spelling for programs; the weaker reader in `enclosing.rs` goes; the folder's identity is a real one and not `(0, 0)` | `granted-vault`, `git-calls`, `git-history`, `source-library`, the composition `task_asks` |
| **c** | the code reader | `connected-code` |

- **What must stay shut.** `authorized_source_root` is the one gate of a connected project, so reading the record would open Harness and the gray-area check too, through code that still goes by path. Until slice 2, `scan_agent_files`, `read_harness_experiments`, `read_harness_experiment_text` and `read_harness_scopes` refuse on Windows by themselves;
  until slice 4, `gray-area` says at the start that it does not work there, and not after the person has chosen. A Windows test holds each.
- **Tests that say "refused" today** and are replaced: one each in `code_reader/tests.rs`, `harness_source/tests.rs`, `git-history/src/briefing/tests.rs`, `gray-area/src/lib.rs`. Fixtures that write the record in the long spelling change as well.
- **Proved by:** the connect-then-read test in `source-library/src/project_source/screen_tests.rs`, Unix only today, run on Windows with what the app itself writes, for a plain folder, a share and a path of 300 characters; the 17 Unix-only tests of the code reader, with junctions and links; criteria 1 to 5.

### Slice 2. Harness (medium)

**The person gets:** Start here, Context, Guardrails, Hooks & CI, Experiments and Conflicts, and the way there from the map. Improve's tab appears too and says that it needs a Mac.

- **Touches:** `connected-code` (listing, `path_exists`, experiments, the gates), `agent-harness` (`open_below` by the walk), `agent-file-scan`, `HarnessPage.tsx`, `MapStartSurface.tsx`, `messages/` and the documents.
- **Line ends.** Git for Windows often writes them the Windows way. The reader of a workflow's `paths:` does not match them (`WORKFLOW_LIST` and `LIST_ITEM` in `agent-file-scan/src/declarations.rs`), so its path filters would vanish without a word. Rules and experiments read both already. Each reader gets the same sample with both.
- **A `CLAUDE.md` that is a link** in the repository arrives as a small file holding the other name where links are off, and is shown as what it is. Where links are on, it is named as left out until slice 3.
- **Waiting.** A dead network drive or a stuck cloud client can hold an open for long, and the scan has no limit. After 20 seconds without an answer the page says which folder does not answer and offers to read again (*ours*). A file another program holds shut is named as unreadable.
- **Proved by:** the Unix-only tests of the reads on Windows (21, and 7 of the experiments), all 8 of the scan; one that plants a pipe stays Unix only; criteria 6 to 9.

### Slice 3. One way to open everywhere on Windows (medium)

**The person gets:** a link to another file *of the same repository* is followed, as on a Mac; a file of OneDrive is read. And the other three weaker reads of D are gone.

- **Touches:** `confined-files`, `workarounds`, `git-calls`, and the two readers of slices 1 and 2.
- **How a link is followed:** its text is read from its own handle; a relative target inside the folder is walked anew, at most 40 times; every other target is refused without a look.
- **Cloud files:** only tags known to be a cloud client's. Folders carry the mark too. How the text is reached without opening by name again is settled by the trial on a real PC first. A file that is not on the disk stays left out (`is_only_in_the_cloud` exists), and the open forbids a recall.
- **Proved by:** the planted cases of each of the three readers; the evidence reader no slower than before (criterion 8).

### Slice 4. Ask the code about a concept (large)

**The person gets:** the check of a concept against the code, on the map, and the changed lines beside a finding.

- **Touches:** `gray-area` and the start of its helper program.
- **Needs beyond the walk:** the snapshot handed to the helper program by an inherited handle instead of descriptor 198; a folder only this account can open; an environment in which a Windows program starts.
- **Last**, because it is the most work for one panel and nobody on Windows asked for it.

## Proof without a Windows PC

| Where | What it shows | When |
|---|---|---|
| `pnpm rust:lint:windows` on a Mac | the Windows code compiles and lints | each change, seconds |
| Rust Checks on a pull request | the same on a real Windows machine; **no test runs there** | each pull request |
| `gh workflow run windows-beta-check.yml --ref <branch> -f systems=windows` | every Rust test on Windows Server 2022, NTFS, as administrator, so links and junctions can be made | before each slice merges, and on main every four hours |
| Release files | the installer is built, installed and opened on one page. Harness is added to that page list in slice 2 | each release |

**Only a person with Windows 10 or 11 can tell** (about half an hour, a list goes with slice 2): a normal account without Developer Mode; a user folder with a Korean name; OneDrive, a file on this disk and one in the cloud, and a whole project in it; a folder in WSL; a network drive, also pulled out during a scan, and a share whose upper folder the account may not open; whether the scan feels slow beside the virus scanner; Harness as it looks.
Until then the table "What works where" says *Yes, but not tried on a person's PC yet*, as it does for tasks.

## Acceptance criteria

1. **A made connection is read.** Given a folder connected through the app on Windows, then the code reader and Merged, and from slice 2 Harness, name it, and none says it changed.
2. **Nothing outside is read.** Given a link, a junction, a folder swapped for a junction after the check (at a pause point of `test-hooks`), a link above the root, or a record whose folder is not granted or runs through a link, then a read, a listing and a question whether something exists are all refused, and no answer holds a word of what lies there.
3. **No other computer is called.** Given a link and a record that lead to a share the test itself opened on this machine, then that share has seen no session and no open file afterwards. The test first shows that a plain open is seen.
4. **No second name gets past a rule.** `GIT~1/config`, `.ENV`, `.env.`, `.env::$DATA`, `a.ts:hidden` and a short name of `secrets.txt` are refused or are not there; `nul` and `con.md` open a file of that name or nothing, never a device. The test first shows that its disk makes short names, and fails where it does not.
5. **Long, Korean and doubled.** A path of 400 characters with Korean names is read. A file with a second name outside the folder is read by its own. The same folder listed twice gives the same names.
6. **Nothing is locked.** While a scan runs, the folder can be renamed and a worktree removed; the scan ends with what it has or says that it changed.
7. **The same harness.** One repository, scanned on Windows and Linux, with either line end, gives the same list but for links, which Windows names as left out until slice 3. On macOS and Linux every scan of files with `\n` gives what it gave before, and every test there passes.
8. **Not slower.** In one run on the Windows runner, the median of 20 scans of this repository's harness by the walk is at most one and a half times that by way B of the research (*ours*). On macOS and Linux the median before and after differs by less than the spread of the runs. The command is added to `docs/DEVELOPMENT-CHECKS.md`.
9. **The words are true.** Every sentence that says "not on Windows" for a slice's part changes in the same pull request, in four languages.

*Wrong if* the walk fails on a file system people use (WSL, a network drive, OneDrive) in a way that leaves a healthy repository half read without saying so.

## Risks

- **A hole opened by lifting a refusal.** Today Windows is safe because it reads nothing. So each slice has a security review by an agent that did not write it, with the planted cases above, before the merge.
- **An undocumented corner of Windows.** `NtCreateFile` is documented and already ships in Atlas for writing. What it gives for cloud files is not; until tried, every file with a cloud client's mark is named and left out, also one that lies on the disk. Windows can hide that mark from a program (*source*), so this is not a promise that nothing is ever downloaded.
- **Git itself goes where a repository sends it.** A `.git` file, an `alternates` file or a worktree's path in the connected folder may name a folder of another computer, and Git asks for it with the person's sign-in. A clone cannot carry one; an unpacked archive can. Criterion 3 covers Atlas's own reads and not this: to refuse it would also refuse a worktree whose main repository lies on a share, which people use. Atlas only runs Git in a folder the person chose.
- **Tests that agree with themselves**, as in B. Every slice has one test that goes through what the app itself writes.
- **Policy and licence:** no new crate, no new download, no permission asked of Windows, nothing sent. `windows-sys` is linked already (MIT or Apache-2.0).

## What stays out

Everything in C; changing what a hard link means; a build for Windows on Arm; signing. Improve, accounts and rule versions each need their own look at Windows.

## Beside other work

- **Start** from `main` at any time: the first bundle after 2.25.0 is in it since `275f02d4`.
- **Windows Moru** on the owner's other MacBook changes `src-tauri/src/lib.rs`. No slice here needs that file; `project_of` in it is mended through the function it calls.
- **The text about Windows** is being corrected now by another session: README and app will say that Harness does not work on Windows. Slices 1 and 2 change exactly those sentences back (criterion 9).
- Work on rule versions or Harness at the same time meets slice 2 in `connected-code` and `agent-harness`; one of them goes first.

## What the owner decides

| Question | Recommended | Why |
|---|---|---|
| Build it, and when? | yes, slices 1 and 2 in the next bundle, 3 in the one after, 4 when somebody asks | the base exists; 1 alone leaves the Harness question open |
| Links inside a repository before slice 3? | left out and named | Git for Windows makes none by default; following them safely is most of slice 3 |
| Files of OneDrive before slice 3? After it, those only in the cloud? | left out and named, both | a look at Harness should not start downloads, and nobody has tried what Windows gives for them. The price: a project that lies in OneDrive as a whole may be told as not readable until slice 3 |
| Who tries it on a real PC? | one person with Windows, half an hour, before the text says a plain *Yes* | no runner has OneDrive, WSL or a normal account |

## Revisions

- 2027-01-02, slices 1 and 2 built together, each reviewed by an agent that did not write it and the mends once more. What differs from the plan above:
  - **Files of OneDrive are read where they lie on this disk**, and only one that is in the cloud alone is left out and named. The app reads its notes there the same way already, and a map kept in OneDrive would otherwise have lost Merged, which worked. The mark leads nowhere else, so the file is the one of its name. What Windows gives for such a file is still to be seen on a real PC.
  - **No gate between the slices.** Harness, the experiments and the settings read by the walk from the same change on, so nothing had to refuse by itself meanwhile. The gray-area check says at its start that it does not work on Windows.
  - **Whether something exists** has a third answer for a link and for a file in the cloud: not asked. Harness tells a hook's script behind one as not checked, neither as missing nor as there.
  - **Check 1 asks less of the grant and more of the path.** To compare the recorded folder with the grants before anything else made Windows say other things than macOS of a folder nobody granted. So `may_look_at` itself now asks each name on a drive's path as itself and refuses one that a link leads to another computer, for every caller and not the code folder alone; then the folder is walked. What is granted is asked after that, as on the other systems, and no answer before it tells more than the record does.
  - **Every file left out has a word:** a link at the top of the repository, a hook of the repository, a special file, and a count of the files in `docs/experiments` that are only in the cloud, since their names may not leave. A guide that was left out keeps the page from saying that there is none.
  - **A folder that is there and does not open** is told apart from one that is gone.
  - **A folder that may be passed through and not opened** stands above many a folder on a company's share. The walk then asks Windows for the rest of the path at once with `OBJ_DONT_REPARSE`, which refuses a link anywhere on it and follows none.
  - **The `.git` a folder holds** is followed only where the same question allows it when a project is opened, since whoever wrote the repository wrote that path. Merged, and an act in a repository, go where Git goes, which is under Risks.
  - **A hook's path spelled as Windows spells one** (`C:`, `%NAME%`, a backslash) is told as not checked on every system.
  - **A later read that hangs** leaves the last report standing without a word; Read files again starts anew.
  - **A folder that gives no answer** is named after 20 seconds; the older read goes on behind, as nothing ends an open that hangs.
  - **The bound of criterion 8** is a test on the Windows runner (`a_read_name_by_name_costs_no_multiple_of_a_read_by_the_whole_path`): at most four times an open by the whole path, over 300 files, since both are short and share the machine with other tests. The figures belong in the pull request.
  - **Harness is not in the installer's page list.** Its check knows a page that drew nothing, not one that says it could not read, and nobody could try the step before a release runs it. It stands on the list for the person with a PC.
  - Found on the way and mended: the two weaker reads of a repository's `.git` file and of the record around it, a hard link in the place of the push times, `(0, 0)` as every folder's identity in Merged, a disk mounted in a folder told as a link, and a file that could not be opened told as one outside the folder.
- 2027-01-02, after a review by an agent that had not seen the work (15 findings, all worked in): the grant is asked before the disk, the root is opened by the walk, slice 1 keeps Harness and the gray-area check shut, left-out files get a word of their own, the workflow reader's line ends, criteria that could pass without proving anything.
- 2027-01-02: first version.
