---
title: How Windows opens a file below a folder without being led out of it
doc_type: research
status: draft
area: architecture
date: 2027-01-02
---

# How Windows opens a file below a folder without being led out of it

**Question.** macOS and Linux open a repository's file one name at a time (`openat` with `O_NOFOLLOW`), so a link put in the way after the check is refused. What gives the same on Windows, and how much of it does Atlas have?

**Answer.** Windows has the same way: `NtCreateFile` takes an open folder and one name below it, and can open a link as the link itself (S1, S2). Atlas already writes notes that way (`src-tauri/crates/confined-files/src/held_folder.rs`); only the reads of a connected code folder were never joined to it.
**Chosen: that walk, one name at a time, for reads too, then a second look at where the open file is.** It adds no crate. Nothing here was run on Windows. A [probe of 140 lines](#the-probe) passes the type check for Windows and no more.

## What has to be held off

| On the disk | What it could do | Who can put it there |
|---|---|---|
| a symbolic link | lead out of the folder, also to another computer (S5), where looking signs the person in | an administrator, or anyone once Developer Mode is on (S6). Git then makes the links a repository holds (S6) |
| a junction | lead to a folder on a local disk, never to a network drive (S3) | any program of the person, without a question. Git carries none |
| a hard link | nothing leads anywhere: one file has two names, on one disk (S3) | a program that may already write there. Git carries none |
| a short name (`GIT~1` for `.git`) | pass a rule that looks at the name as typed (S4) | Windows makes it by itself on many disks |
| another letter case | the same | the person, or Git |
| `name:stream` | read a second stream of a file under the name of the first (S4) | any program |
| `nul`, `con.md`, a dot or space at the end | open a device or a neighbour, as Windows rewrites such a path (S4) | Git |
| a file kept in the cloud | reading it downloads it (S7) | OneDrive and others |

## The ways, compared

| Way | Safe against a swap after the check | Size and upkeep | Verdict |
|---|---|---|---|
| **A. Resolve, then open by path** (`File::open`) | no. Atlas's shared source reader does this on Windows today (`open_in_place` in `src-tauri/crates/confined-files/src/source_disk.rs`) | none | replaced |
| **B. Open by path, the last name as itself, then compare the handle's final path** (`open_at_real_path` in `src-tauri/crates/confined-files/src/plain_file.rs`) | the text is safe: what was opened is judged before a byte is read. But the open has by then gone where a planted link leads, another computer included | exists, about 10 lines | good for the vault's own files; not enough for a cloned repository |
| **C. Walk by handle**, one name at a time, every link opened as itself and refused (`open_relative` in `held_folder.rs`) | yes, and nothing outside is ever touched | the call exists; about 150 lines around it | **chosen** |
| **D. C with `OBJ_DONT_REPARSE`**, several names in one call | yes by Microsoft's page (S2) | fewer calls | not relied on: Go found Windows 10's first build without it and walks name by name there (S8), and Atlas supports Windows 10. What it does with cloud files is not documented. Rust's own library uses it and falls back (S9) |
| **E. `cap-std`** (`cap-primitives` 3.4.6) | yes, by the same walk | a new crate that names eleven more, some for other systems; it holds `windows-sys` at 0.59 or older while Atlas uses 0.101 (S10) | licence is fine (MIT or Apache-2.0); two ways to do one thing |
| **F. Rust's own `std::fs::Dir`** | its plain open follows a link (S9) | none once stable; not stable in 1.101 | look again when it is |

**Why C still looks at the final path.** The walk refuses links, yet a short name or another letter case reaches the same file under a name no rule saw. `GetFinalPathNameByHandleW` gives the disk's own spelling of the open file (S11), and the rules for secret names are asked again of that.
On a network drive it can fail where the person may not look into a folder above (S11): then the file is refused.

**How a link is told.** A reparse point whose tag has the "stands for another named thing" bit is a link or a junction (S12). OneDrive's files are reparse points without that bit, so they are not links.

**Listing.** `GetFileInformationByHandleEx` lists an open folder (S13), so no path is resolved a second time. Rust's own library removes folders that way (S9). It goes on from where the last listing of that handle stopped, so each listing starts with the class that begins anew.
This structure documents no tag, so the few entries with the reparse mark are opened as themselves and asked. A newer one has the tag (S15); its page names no supported Windows for apps, so it is only worth a try if the questions cost time.

**Cloud files are the least known part.** A file opened as itself may give the cloud client's placeholder and not its text. Reviewers of another project warned of that and had such a file opened again without the flag, then compared both (S14); nobody there measured it.
A second open by name would bring the race back, so it has to start from the first handle. Folders can carry the mark too. Windows may also hide the mark from a program it chose for compatibility (S16); then such a file looks like any other.
What was built: a file or folder with the mark is read where its text is on this disk, as Atlas already reads notes there, and left out and named where the file says that its text is not (`FILE_ATTRIBUTE_OFFLINE` and the two recall attributes). The open forbids a download as well. A person with OneDrive has still to try both. Marks that are neither a link's nor a cloud client's, as of a WSL pipe, are always left out.

**What a hard link means.** The final path is the name the file was opened by (S17), so a second name elsewhere does not get a file refused. The walk cannot see that a file has a second name, and macOS and Linux do not ask either. Whoever can make one could as well copy the text in. It stays as it is, the same on all three.

## The probe

Kept with the project's plan files, not in the repository: the walk, the link test and the listing, in Rust with `windows-sys` 0.101. `cargo check --target x86_64-pc-windows-msvc` passes on Linux. It was not run, so it proves that the calls exist and fit, not what they do. It leaves out the grant, the final path and the sizes, so it is no start for the real code.

## What stays unproven

Everything that needs a Windows disk: the walk itself, files of OneDrive, network drives, folders of WSL, ReFS, and how long a scan takes beside a virus scanner. That a planted link makes Windows call another computer is read from Microsoft's pages and from a test of Atlas (`src-tauri/crates/granted-vault/src/project_binding.rs`), not observed here.

## Sources

| Id | Source | Author, published | Read | Licence or terms | What we took | Words | Strength |
|---|---|---|---|---|---|---|---|
| S1 | [NtCreateFile](https://learn.microsoft.com/en-us/windows/win32/api/winternl/nf-winternl-ntcreatefile) | Microsoft, undated | 2027-01-02, part | no licence seen; ideas only | A name relative to an open folder; a reparse point opened as itself | ours | rule |
| S2 | [OBJECT_ATTRIBUTES](https://learn.microsoft.com/en-us/windows/win32/api/ntdef/ns-ntdef-_object_attributes) | Microsoft, undated | 2027-01-02, part | no licence seen; ideas only | What `OBJ_DONT_REPARSE` refuses | ours | rule |
| S3 | [Hard links and junctions](https://learn.microsoft.com/windows/win32/fileio/hard-links-and-junctions) | Microsoft, undated | 2027-01-02, part | no licence seen; ideas only | What each may point at | ours | rule |
| S4 | [Naming files, paths, and namespaces](https://learn.microsoft.com/en-us/windows/win32/fileio/naming-a-file) | Microsoft, undated | 2027-01-02, part | no licence seen; ideas only | Devices, endings, short names, streams | ours | rule |
| S5 | [fsutil behavior](https://github.com/MicrosoftDocs/windowsserverdocs/blob/main/WindowsServerDocs/administration/windows-commands/fsutil-behavior.md) | Microsoft, undated | 2027-01-02, part | no licence seen; ideas only | A local link may lead to a remote place; a setting can forbid it | ours | rule |
| S6 | [Symbolic links in Git for Windows](https://gitforwindows.org/symbolic-links) | Git for Windows, undated | 2027-01-02, part | no licence seen; ideas only | Off by default, on with Developer Mode | ours | asserted |
| S7 | [File attribute constants](https://learn.microsoft.com/en-us/windows/win32/FileIO/file-attribute-constants) | Microsoft, undated | 2027-01-02, part | no licence seen; ideas only | The marks of a file that is not here | ours | rule |
| S8 | [Go, at_windows.go](https://github.com/golang/go/blob/master/src/internal/syscall/windows/at_windows.go) | Go authors, undated | 2027-01-02, part | BSD-3-Clause; ideas only | Its fallback, and for which Windows | ours | asserted |
| S9 | [Rust 1.101.0, Windows file code](https://github.com/rust-lang/rust/tree/1.101.0/library/std/src/sys/fs/windows) | Rust contributors, 2026 | 2027-01-02, part | MIT or Apache-2.0 | The flag with a fallback; listing by handle; `Dir` follows a link | ours | rule |
| S10 | [cap-primitives 3.4.6](https://crates.io/crates/cap-primitives) | Bytecode Alliance, undated | 2027-01-02, part | Apache-2.0 with LLVM exception, Apache-2.0 or MIT | Its walk, licence and dependencies | ours | rule |
| S11 | [GetFinalPathNameByHandleW](https://learn.microsoft.com/windows/win32/api/fileapi/nf-fileapi-getfinalpathnamebyhandlew) | Microsoft, undated | 2027-01-02, part | no licence seen; ideas only | The normalized name, and its limit on SMB | ours | rule |
| S12 | [IsReparseTagNameSurrogate](https://learn.microsoft.com/en-us/windows/win32/api/winnt/nf-winnt-isreparsetagnamesurrogate) | Microsoft, undated | 2027-01-02, part | no licence seen; ideas only | The bit that tells a link | ours | rule |
| S13 | [FILE_ID_BOTH_DIR_INFO](https://learn.microsoft.com/windows/win32/api/winbase/ns-winbase-file_id_both_dir_info) | Microsoft, undated | 2027-01-02, part | no licence seen; ideas only | What a listing by handle tells | ours | rule |
| S14 | [Apache Maka, pull request 7924](https://github.com/apache/maka/pull/7924) | its contributors, 2026 | 2027-01-02, part | Apache-2.0 (repo-wide, not checked) | The warning and the second open | ours | asserted |
| S15 | [FILE_ID_EXTD_DIR_INFO](https://learn.microsoft.com/windows/win32/api/winbase/ns-winbase-file_id_extd_dir_info) | Microsoft, undated | 2027-01-02, part | no licence seen; ideas only | A listing that tells the tag | ours | rule |
| S16 | [RtlSetProcessPlaceholderCompatibilityMode](https://learn.microsoft.com/en-us/windows-hardware/drivers/ddi/ntifs/nf-ntifs-rtlsetprocessplaceholdercompatibilitymode) | Microsoft, undated | 2027-01-02, part | no licence seen; ideas only | Placeholders can be disguised | ours | rule |
| S17 | [How does GetFinalPathNameByHandle choose the name if there are multiple names due to hard links?](https://devblogs.microsoft.com/oldnewthing/20160406-00/?p=93271) | Raymond Chen, 2016-04-06 | 2027-01-02, part | no licence seen; ideas only | Which name of a hard link is told | ours | asserted |
