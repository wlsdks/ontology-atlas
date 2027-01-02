---
uid: a002e2c8-3507-4475-8856-850743f9ec1b
slug: capabilities/repository-source-control
kind: capability
title: Repository source control
display_en: Repository source control
display_ko: 저장소 변경과 커밋
domain: domains/human-workbench
elements: []
path: src/widgets/git-repository/ui/Repository.tsx
created_by: "agent:ontology-atlas-scripts"
---

Shows every changed file of the whole Git repository around the open folder, and commits the files a person ticked.

A commit takes each file as it was shown or none: a file that changed since then stops it (`src-tauri/crates/git-review/src/repository_commit.rs:L270-L272`), and what else is staged stays staged (`src-tauri/crates/git-review/src/repository_commit.rs:L284-L299`).

## Includes
- Changed files and their lines.
- The commit history of the current branch, and of any other branch, remote's branch, tag or worktree, and the files of a stash, read without changing anything on disk.
- Discarding one file's change, with a way to put it back.
- What GitHub says of a commit's CI runs and of which commits of the default branch each environment still lacks, asked over the public API without a sign-in, on a press or, once switched on, every few minutes, and drawn on the commits Git already shows (`src-tauri/crates/git-history/src/github_checks.rs`).
- Several Git accounts, each a name, an email and a way to sign in, and one given to a repository with a way back; a commit form says when the next commit would carry another name or sign-in. Atlas keeps no password and no key, only where a key lies (`src-tauri/crates/git-accounts/src/choosing.rs`).

## Includes, of branches
- The open branches as a tree over the commit history: the current one, the default one, and each other over the commit it leaves from (`src/widgets/git-repository/ui/tree/BranchTree.tsx`).
- Fetch, Pull and Push for the current branch.
- Bringing new commits of `origin`'s default branch into the local one every 10 minutes, by fast-forward only, once a person switched it on for the repository; it waits while a rule holds it (`src-tauri/crates/git-auto-pull/src/rules.rs`).
- Making a branch and switching to one, with the uncommitted files brought along or put in a stash first, or making one in a new worktree; making, bringing back, deleting and restoring a stash (`src/widgets/git-repository/model/use-branch-acts.ts`).
- Merging a branch into the checked-out one after a look at what it brings, and taking that merge back while nothing came after it (`src/widgets/git-repository/model/use-merge.ts`).
- Deleting the local branches whose every commit the default branch has, with a way to put them back (`src-tauri/crates/branch-acts/src/deleting.rs`).
- Giving a local branch another name, with a way back; it stops following the remote's branch of its old name (`src-tauri/crates/branch-acts/src/renaming.rs`).
- Telling a branch that the default branch has as commits of its own, as a squash or a rebase on a server leaves them, from one not merged yet (`src-tauri/crates/git-history/src/repository_refs/landed.rs`).
- Finishing or aborting a merge that stopped on a conflict; it is not finished while a file still holds conflict marks (`src-tauri/crates/stopped-merge/src/merge_stop/finish.rs:L25-L34`).

## Taking back what agents changed
What each request to an agent of a started task changed is kept for a while, listed by ticket, task or agent, and taken back alone by a merge of each file (`src-tauri/crates/agent-steps/src/take_back.rs`). A file whose lines changed again since then stays and is named, and so does one that nobody can say the agent wrote. The person's own saves during a command of the agent count as its change. Nothing is committed.

## Excludes
- Reading the changes by concept: `capabilities/vault-git-history`.
- Commits by an agent, which uses its own Git command.
- A private repository's runs, starting a run or approving a deployment: Atlas holds no GitHub sign-in.
- Rebasing, renaming a remote's branch, and deleting a branch that is a remote's or whose own commits the default branch lacks.

## Uncertainty
- Read from `src/views/git/`, `src/widgets/git-repository/` and the `src-tauri/crates/git-review/src/` modules for changes, commit, discard, push and pull. Of a stopped merge only the check before finishing was read here.
