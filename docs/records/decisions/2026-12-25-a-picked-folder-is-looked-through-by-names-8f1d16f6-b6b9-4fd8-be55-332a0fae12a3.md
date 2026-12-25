---
id: 8f1d16f6-b6b9-4fd8-be55-332a0fae12a3
date: 2026-12-25
---
## 2026-12-25 — A picked folder is looked through by names and Git's small files, with no program and no grant

**Why**: the window that lets a person choose (`8706b03b`) has to say what a folder holds before anything of it is opened. That is a read outside every folder the person opened, of a folder that may be a wrong pick or made to do harm, so its limits are set here.
**Prior**: carries out `8706b03b`. Stands beside `picked_folder.rs`, which reads one picked folder only after it was granted. Changes nothing of what a grant is.
**Decision**: (1) only a folder the person picked in the system's own panel is looked through; the page names none, and home, a disk and a system folder stay refused. (2) A look lists names down to four folders and reads, of each repository, its `.git` line, both ends of `logs/HEAD` and of each worktree's, and `config`: regular files, 64 KB at most, through no link. (3) It starts no program, not even Git, because a repository's own settings can start one. (4) No text of those files leaves Rust: the page gets names, paths, a date, a language, and which project is a copy of which. An address or a name from a log is never told, logged or kept. (5) A look grants nothing. (6) No folder holds it longer than 2 seconds, eight that hang end it, and a folder only in the cloud is named and not listed.
**Dissent**: Git itself would answer more exactly, above all where a log was cleaned, and `hardened-git` turns most settings off. Reading `config` for an address touches a file that may hold a password.
**Falsifier**: a planted folder makes a look start a program, follow a link, wait past its limit or tell a text of a file; or, of the first ten folders opened by others, more than one project in ten is missing or told as another's copy.
**Owner**: the repository owner, 2026-12-25
