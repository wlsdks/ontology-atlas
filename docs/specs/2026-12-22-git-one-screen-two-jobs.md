---
title: "Git: one screen, two jobs"
doc_type: spec
status: draft
area: git
date: 2026-12-22
decisions: [304ae050]
---

# Git: one screen, two jobs

**In one minute.** `/git` does two jobs, told apart by two tabs. **Repository** is plain source control over every file, code included. **Ontology** reads the
same Git by meaning. Without an ontology there are no tabs, only Repository, and a person who wants nothing but Git can open one and is never asked for a map.
The owner also asked for a different Git account per project; that is its own part here.

**One place to look.** This spec governs the screen: tabs, bar, commit form, Repository, door, branches to act on, accounts, and the order of all work.
[The earlier spec](2026-12-22-git-unfinished-work-and-what-landed.md) (*U* below) is read only where the Order table sends you.

Evidence marks: **owner**; **Mac** (this repository, 2026-12-22); **bench** (scratch repositories, same day); **P n** (finding n of
[the pain research](../research/2026-12-22-git-pain-with-parallel-agents.md)); **ours** (judgement). No policy brief was read; records were found with
`pnpm decisions:find`.

## Person and moment

A developer returns to a checkout that they or an agent changed. They see what changed, commit part of it, sync, and move to the next branch. Two people share
this scene: the core person (`1c8b10e1`), whose repository holds an ontology, and one who wants only Git. The owner, 2026-12-22, in two messages: Git must
divide into what is for the ontology alone and what manages source code as a whole, and people must be able to use Atlas for Git alone; and the owner, among
others, wants each project to work under a different Git account.

**Nobody has yet been observed using Atlas for Git alone.** Criterion 8 observes it. Remembered for one thing: **the commit you make here holds
exactly what you saw and chose, under the name you meant.**

## Today

- Git commands run only in a folder granted for documents (`src-tauri/src/git/runner.rs:30`). Status, history, commit and Discard see only the open folder
  (`vault_pathspec`, `src-tauri/src/git/repo.rs`); Commit takes all of its changes (`src-tauri/src/git/snapshot.rs:285`).
- An untracked file is staged before the commit (`snapshot.rs:274`) and, **bench**, stays staged when a hook refuses.
- Push is refused while the folder has an uncommitted change (`snapshot.rs:70`). A commit is cut off after 300 s (`snapshot.rs:24`).
- **Bench**: during a stopped rebase Git itself accepts `git commit --only`, so nothing but Atlas would stop that press.
- **Mac**: 77 of 5,438 commits in 30 days touched the map; 44 of the 77 also changed other files.
- A picked code folder is asked about a map (`0688d1ee`); *Open as it is* opens the whole repository as a document folder.
- Nothing shows the name a commit will carry. With no email set, Git made one up from the computer's name (**bench**).
- Atlas refuses Fetch, Pull and Push when the repository's own settings name a program (`runner.rs:176-181`), so an account set per project by
  `core.sshCommand` works in a terminal and not here.
- A refused SSH key reads as "could not reach the remote": its text holds both phrases, and `src-tauri/src/git/classify.rs:104` is asked before `:115`.

## Patterns that already worked

| Pattern | Why it worked, how it fails | Borrowed, and what is new |
|---|---|---|
| A tick per file (common in Git clients; general knowledge, an assumption) | The choice is visible without learning the index; fails when a late file joins unseen | The tick; new: a late file never joins, and a changed one stops the commit |
| Carry or leave the changes on a switch, answer remembered (P 8: 26 reactions, 38 comments) | One question at the moment it matters; an unrememberable one drove people away | Both; new: the result line always says which happened |
| The Trash | Everyone knows how to get a file back | For new files, which Git cannot return |
| Settings per repository (Git's own `config`) | Every program obeys them; hard to see and to undo | The place; new: exact lines shown first, Undo after |

## Problem and alternatives

The first problem is reach: the screen sees one folder of a repository. The second is identity: nothing says who the commit is from until it is pushed.

| Way | Why not |
|---|---|
| Status quo: *Open as it is* plus today's screen | the whole repository becomes documents Atlas may write, and Commit takes everything |
| One mixed list | the owner asked for two functions; meaning and lines need different reading |
| Two rail destinations | two bars and two commit forms for one branch |
| **Two tabs, one bar, one form** | chosen |

**Where this departs from the owner's idea.** The owner asked for two functions. The *reading* is split; the *commit* is not, since 44 of 77 map commits here
also held other files. *Wrong if* people commit from Ontology and never take the offered rest.

## Order

| Landing | The person gets | Specified in |
|---|---|---|
| **1a** | Repository over today's opened folders: all changed files, chosen commit, all commits, sync, a stopped merge, the name on the next commit | here |
| **1b** | Ontology tab | U Part 1, plus *The commit form* here |
| **1c** | the door | here; its own landing (see *The door*) |
| **2** | the list of unfinished work; create, switch, stash; accounts | list: U Part 3; the rest here. Not before 1c |
| **3** | one branch as one change; the graph | U Part 4; the graph needs its own spec |
| **4** | amend, parts of a file, rename, push any branch; delete with put back | U Part 6 for delete; the rest unspecified |
| **5** | agents' state, collisions, what landed by concept | U Parts 5 and 2 |

1a to 1c reach `main` together only if 1c turns out small. By my reading it does not.

**What moves landing 4 up.** *Amend*: **Mac**, reflogs of all worktrees hold 5 amends beside 351 commits and 153 switches, so it waits. It moves into landing
2 when the owner's own reflog passes 1 amend in 20 commits, or one of criterion 8's people leaves Atlas to amend. *Parts of a file*: it moves up when a partly
staged file appears in 2 of those people's repositories, or anyone splits a file elsewhere to commit it.

## The screen

**Tabs** stand under the bar: Repository, then Ontology (working names). Repository is first and the default. The tab is in the address, so the last one
returns with the screen. **Bar**: repository and folder, branch, state, last check, and Fetch, Pull, Push as U Part 1 describes; it is the same on both tabs.
Push no longer waits for uncommitted files. The rail's count becomes the number of changed files in the repository, "99+" at most.

### Changed files

One list, in this order: conflicts; concept documents, drawn as changed words, only with an ontology; other files by folder. A row has a tick, name, folder,
what happened, and lines added and removed. A press opens its lines in place, 3,000 at most, then *Open the file in your editor*.

**What starts ticked.** If anything is staged, exactly the wholly staged files. Otherwise every file except: secret-named, over 50 MB, partly staged, in
conflict, or refused below. Ticks stay in page memory; Atlas does not stage. Once the person touches a tick or the message, **a file that appears later
arrives unticked** and says so, and the button's count never rises by itself.

| Kind of file | What the row says and does |
|---|---|
| Secret-named (`path_refusal`, either name) | its name and `secret`; no text and **no line counts**, which would make "not read" look false. Ticking it says what a push would show others |
| Binary, image | name and size; no lines |
| Over 3,000 changed lines, or 2 MB of patch | the first 3,000, or the size alone; still can be committed |
| Submodule | its two short commits. Changes inside it are named, and committed there |
| Kept by Git LFS | size, never the pointer's text |
| Its filter was replaced by Atlas (given: separate fix) | cannot be ticked or discarded; the row says why and to use a terminal |
| Link, or only permissions changed | the target, or "permissions"; a link is never followed |
| Partly staged | starts unticked. Ticked, the row says the whole file goes in and the staged part is not kept apart |
| Staged, and not ticked | stays staged as it was |

**Fresh.** Read on arrival, on focus, after each act, and every 10 s while the window is in front (**Mac** 68 ms, **bench** 61 ms at 5,000 files). A read over
1 s stops the timer; *Read again* stands instead. No new file watch.

### The commit form

One component for both tabs: subject, optional body, the count, *Commit*, *and push*.

- **From Ontology** it commits the changed documents. When other files are uncommitted it says how many and offers them: a press opens Repository with the
  message kept and those files ticked.
- **Exactly what was shown.** Rust receives the paths with the size and time each row was drawn from, compares, and starts Git only if all match; else it
  commits nothing and names the files. Rows are read again and the next press commits.
- **The person's index is safe.** `git commit --only` with paths sent on standard input (**bench**: 5,000 files, 7.3 s). A refused or stopped commit leaves the
  index as it was, new files included. A rename sends both names. The message is what was typed; in Repository, Atlas adds nothing and requires a subject.
- **Hooks run.** While they do, the form shows that this repository's hooks are running, for how long, and *Stop*. There is no cut-off. Stop ends Git and its
  children and leaves no lock. A refusal shows the last 12 lines of output under the button; message and ticks stay. Skipping hooks stays in the terminal.
- **While Git is stopped** in a rebase, cherry-pick or revert, Rust refuses the commit; the page's waiting button is not the guard.

### Discard

A **changed** file goes back to the last commit after U Part 1's question, and its text can be put back until Atlas closes: U's "Part 6, discard" moves here,
because code makes discards common and lost work is the best-evidenced harm (P 1). A **new** file is moved to the system's Trash, never deleted (P 1: 52
reactions to a discard that deleted new files). If the Trash refuses, the file stays and the row says so. macOS first; elsewhere *Show in folder* stands there.

### A stopped merge

Pull merges, never rebases, so a merge is the only stop Atlas can cause and the only one it finishes. Each conflicting file opens in the editor. One without
conflict marks left is ready; one side deleted offers *Keep the file* and *Delete the file*. **Finish merge** waits until all are ready, says it commits every
staged change, and cannot choose files: Git refuses that. **Abort merge** asks, names the files whose edits go, and runs `git merge --abort`; edits in files
the merge did not touch stay (**bench**). A rebase, cherry-pick, revert or bisect is named, with its files and its two commands to copy.

### All commits

The current branch's history, newest first, 200 at a time: subject, author, time, number of files. No line totals: **Mac**, 2.4 s for 200 merges against 37 ms
for names. A commit opens to its message and its files, read as above against its first parent. Search answers from the whole history over subject, body,
author and hash (**Mac** 0.25 s of 19,353 commits), and says that it does not search file names, which took 5.7 s.

## Branches: create, switch, stash (landing 2)

They stand in the branch menu of the bar and on U Part 3's rows.

- **Create**: a name and a start (here, the base, or the commit that is open). From here, changes come along unasked, since no file moves. It follows no remote
  branch, so Push sends the same name. On a detached commit this is the way out.
- **Switch** with nothing uncommitted is one press. With changes it asks: *Bring them*, *Stash them on this branch*, *Cancel*. *Do this every time* keeps the
  answer on this computer, and the result line still says which happened. When Git refuses to bring them, the files are named and Stash is offered.
- **An agent in this folder.** Known to be working or waiting for the person: Switch waits and names it. An open session whose state is not known, or an idle
  one: Atlas asks. Where agents cannot be read, the question says that. The same rule holds for Stash.
- **A branch open in another worktree** offers *Open that folder*. A branch only on the remote is created here under the same name.
- **Stash** takes changed and new files, not ignored ones, under a name (the branch's by default). The list shows every stash of the repository with where it
  was made: they are shared by all worktrees. *Put back* names its commit, never its position, tries to keep what was staged, and **drops the stash only after
  a clean return**; on a clash it names the files and keeps the stash. *Delete* asks.

## Accounts

An account is the name and email on a commit, and the way Push, Pull and Fetch sign in. The host decides who that is; Atlas knows only what it sends.

**Where it stands: the repository's own Git settings.** Agents, terminals and every linked worktree read them.

| Place | Moved repository | Linked worktrees | Cost |
|---|---|---|---|
| **The repository's own config** (chosen) | the account moves along (**bench**) | shared (**bench**) | Atlas must accept one kind of `core.sshCommand` |
| `includeIf "gitdir:<repo>/"` in the person's settings | **silently falls back to the default account** (**bench**) | covered; so is any unrelated clone inside the folder (**bench**) | writes to a file every project depends on |
| Kept by Atlas | — | — | agents and terminals never see it |

So **Atlas writes nothing to the person's own Git settings**; an account they already set there through `includeIf` is shown with its file and left alone. *Wrong
if* the owner sets the same account by hand in three new clones; then a rule for a whole folder is worth its preview, its press and its own record.

**Landing 1a: the name on the next commit.** One line in the commit form, never in the bar: *As Kim <kim@work.example>* · *Change*. It is drawn only when no
email is set, when none of the last 200 commits here carries this email, or when this repository sets its own. A person with one account sees it before their
first commit in a repository and then not again. With no name or email the line is two fields and Commit waits. *Change* shows the lines exactly and *Set for
this repository* writes them:

```
[user]
	name = Kim
	email = kim@work.example
```

Undo stands beside the result and puts the earlier values back, or removes the lines. Where another setting still wins (`GIT_AUTHOR_EMAIL`, a worktree's own
config), the line names its source. Pushed commits are not changed by it, and it says so.

**Landing 2: saved accounts and signing in.** Settings keeps a list: a label, name, email, and optionally how it signs in and what it signs with. It is a
preference on this computer. The form's line then always stands, and *Change* lists the accounts. Choosing one writes, beside `[user]`:

| Sign in with | Line written | Note |
|---|---|---|
| An SSH key, picked in the system's file window | `core.sshCommand = ssh -i '<path>' -o IdentitiesOnly=yes` | the picked key is offered before those of `~/.ssh/config` (**bench**). Atlas keeps the path and never opens the file |
| A user name at an HTTPS host | `credential.https://<host>.username = <name>` | no program. Git asks the person's own helper for that name (**bench**); a helper that ignores it was not tested |
| Neither | none | the person's default stays |

Two repositories on one host with two accounts are two such repositories. Atlas adds no login, and never reads, copies or keeps a key, token or password.

**A repository that already names a program.** The person sees the setting and that Atlas does not start it, instead of a failed Push. If its value is exactly
the line above, for a file that exists, and it is the only program named, *Sign in with this key* accepts it. Atlas then builds the command itself from the path; the repository's text never
reaches a shell. The press holds for that repository and that exact value; any change asks again. Everything else (`credential.helper`, a proxy, any other
word in the command) stays refused, with the command that moves the setting to the person's own settings to copy.

**Which account does this repository really use?** Atlas can say the name and email and which setting they come from (`git config --show-origin`), and the key's
path or the user name it sends. It cannot say which account the host sees. *Fetch* is the check: nothing is asked of the host unasked.

| The remote answers | What is true | Shown |
|---|---|---|
| `Permission to a/b denied to kim` ([GitHub](https://docs.github.com/en/authentication/troubleshooting-ssh/error-permission-to-userrepo-denied-to-other-user)) | the host names the account it saw | its sentence, quoted, and *Change account* |
| `Repository not found` | missing, or hidden from this account; [the host does not say which](https://docs.github.com/en/repositories/creating-and-managing-repositories/troubleshooting-cloning-errors) | both, and what was sent |
| `Permission denied (publickey)` | no key was accepted, or it is locked by a passphrase | both; never "could not reach" |
| `could not read Password` | the helper holds nothing for that name | sign in once in a terminal, with the command to copy |

**Signed commits.** An account may name its signing key by path or id. If signing is on and the key comes from another setting than the email, the form says the
host may show the commit as unverified. A signing program that fails is a refused commit; Atlas never turns signing off.

**An account removed from the list** changes no repository: each keeps its own lines. The question says how to clear one, and Atlas does not claim to know which
repositories use it.

## The door (landing 1c)

Picking a Git repository without an ontology opens Git at once. **Nothing is written in it.** Atlas keeps its folder record, marked as a repository, and a
code-folder grant, **not** a document-folder grant. The rail shows Git, Running and Agents. Map, Harness, Domains, Wiki, Needs you and Review are hidden, and
nothing on Git mentions a map; building one stays under New › Code and in the folder menu. The next launch returns to Git. A folder inside a repository opens
the repository, by name. A code folder without Git keeps today's question. A repository with an `atlas/` map opens it, with both tabs. One whose map lies
elsewhere, as this one's does in `docs/ontology`, opens as Git only unless Atlas has listed that folder; the folder menu then names it.

**How a new person finds it.** The door's existing *Open another folder…* button does it with no new word, and Git joins the pages that open without a folder,
so its own *Open a repository* stands there. **Open point, not decided here:** the door's text names three things to make or open and not this one. A line such
as *A Git repository opens on Git, no map needed* would be first-contact copy (`4ec978df`) and needs the marketer and the owner.

**Cost, by reading.** What assumes a document-folder grant:

| Where | What must change |
|---|---|
| `src-tauri/src/vault/location.rs:34` | the picker grants document access *before* anyone knows what was picked. Rust must look first, then grant one or the other |
| `src-tauri/src/git/runner.rs:18-34` | the gate of 12 commands: `status.rs:69`, `snapshot.rs:59`, `:230`, `remote.rs:49`, `:89`, `:174`, `commits.rs:94`, `:298`, `:327`, `document.rs:64`, `:300`, `setup.rs:36`. Repository's commands take a second gate, on `canonical_source_root`; the document ones keep theirs |
| `src/app/providers/AppShell.tsx:191-201`, `:279`, `:287`, `:299`, `:327-330` | without a document folder Git is sent back to `/`; the rail and its count follow the open documents |
| `src/shared/config/destinations.ts` (`FOLDER_OPTIONAL_DESTINATIONS`, `destinationsForVaultShape`) | Git joins the first; a repository is a new shape |
| `src/widgets/atlas-git-panel/model/use-atlas-git-context.ts:13-18` | reads the root from the document folder |
| `src/entities/vault-session/model/local-vault/use-vault-choice.ts:143`, `:246`, `:325-410` | pick, reopen and launch all end in a document load; `open_vault_start` refuses it (`src-tauri/src/open_vault/session.rs:490`) |
| `src/entities/local-fs-handle/`, `src/features/vault-switch/lib/recent-vault-row.ts`, `src/views/first-run/ui/DoorStage.tsx:165-168`, `src/features/vault-switch/ui/VaultSwitchChip.tsx:267-273` | records and rows expect concepts and a map picture; a repository shows its branch |
| `src/views/work-status/ui/WorkStatusPage.tsx:109` | takes the repository chosen at the door |

**Judgement: medium, so its own landing.** Running, Review and Agents already live without a document folder, and Running already holds a chosen repository
(`WorkStatusPage.tsx:107`). If the session says "no document folder, this repository" no page learns a second kind of folder, and the work is one Rust slice
and one page slice. What makes it more than small is the grant given at picking, and launch.

## Flow

1. When the person opens Git, Atlas shows the bar and the changed files as they arrive, then the commits.
2. When they press a file, its lines open in place; Escape closes them and returns to the row.
3. When they write a subject and press Commit, Atlas commits the ticked files and says how many, or names the file that changed since it was shown.
4. When a hook refuses, its words stand under the button and nothing they typed or ticked is gone.
5. When a pull stops on a conflict, the files come first, then Finish merge and Abort merge.
6. When they pick another branch with changes in the folder, Atlas asks what to do with them.
7. When the name on the commit may be the wrong one, the form says it before the press.
8. When Atlas cannot read or does not know, it names the missing fact, keeps the rest and offers *Read again*.

## States

Website, every row: `Out of scope — the website opens no folder; it shows today's header and the app stage`. Strings in quotes are Part 1's or below.

| State | Web | macOS app: what is seen · what can be done |
|---|---|---|
| No folder | Out of scope — as above | `door.*` · Open a repository |
| Git missing; not a repository; bare | Out of scope — as above | today's stages; bare: `stage.bare` · install; Start Git; open another |
| Reading; read failed | Out of scope — as above | frame at once, quiet rows; the last answer dimmed with its time · Read again |
| Nothing changed | Out of scope — as above | `calm.clean`, commits directly under it · sync, read commits |
| 1 to 5,000 changed files; more | Out of scope — as above | all rows, drawn as they scroll; past 5,000 the first 5,000, the true total, and `files.tooMany` · Commit takes the ticked, tick all takes all listed |
| Changed since shown | Out of scope — as above | `files.changedSince` on the row, open lines stay until pressed · Read again; Commit once more |
| New since the person started | Out of scope — as above | `files.newSince`, unticked · tick |
| Partly staged; staged unticked | Out of scope — as above | `files.partlyStaged`; "staged" · tick for the whole file, or commit the part in a terminal |
| Secret, binary, image, large, submodule, LFS, link, replaced filter | Out of scope — as above | *Changed files* table · as there |
| No name or email | Out of scope — as above | `identity.missing` and two fields · Commit waits |
| Hooks running | Out of scope — as above | `commit.hooks` with the time · Stop; the rest can be read |
| Refused by a hook, by signing, or stopped | Out of scope — as above | `commitRefused.title` with the output, or `commit.stopped` · Commit again |
| No commits yet | Out of scope — as above | every file as new, `empty.noCommits` · Commit; Pull and history wait |
| Detached commit | Out of scope — as above | `detached.title` · read; Commit and Push wait; landing 2: Create a branch here |
| Merge stopped | Out of scope — as above | *A stopped merge* · Finish, Abort, open files |
| Rebase, cherry-pick, revert, bisect stopped | Out of scope — as above | `stopped.*`, files, two commands · copy; Commit, Pull, Push, Discard, Switch wait |
| Conflicts with nothing stopped (a stash returned) | Out of scope — as above | the files · open; Commit waits until no mark is left |
| One worktree of several | Out of scope — as above | the bar names folder and branch; only this folder's changes · the others stand in U Part 3's list |
| No remote; never pushed; offline; both sides ahead | Out of scope — as above | U Part 1 · as there |
| Sign-in refused; settings name a program | Out of scope — as above | *Accounts* tables · Change account; Sign in with this key; copy the command |
| Discarded; moved to Trash; Trash refused | Out of scope — as above | the result · Put back; Show in Trash; nothing changed |
| Switch asks; refused; agent at work | Out of scope — as above | the question; the files; the agent's name · as chosen; Open that folder |
| Stash returned, or clashed | Out of scope — as above | what returned; the files, stash kept · Delete the stash |

## Copy

The content-designer names the tabs and has the last word on all of these. English and Korean for every key stand in the task's `repository-strings.json` and
enter `messages/{en,ko,ja,zh}/atlasGit.json` with the slice that draws them, since an unused key would ship. Part 1's words are reused where they are true of
code: `secret`, `commitRefused.*`, `confirmButton`, `pushOptIn`, `track.*`, `bar.*`.

| Key | Where | English |
|---|---|---|
| `tabs.repository`, `tabs.ontology` | tabs (working) | Repository · Ontology |
| `files.commit`, `files.newSince` | button; row | Commit {count} {file/files} · New since you started |
| `files.changedSince`, `commit.changedSince` | row; under the button | Changed since you opened it · Not committed: {name} changed after it was shown. Check it, then commit again. |
| `files.partlyStaged` | row | Part of this file is staged. Ticking it commits the whole file. |
| `files.secretTicked` | under a ticked secret name | {name} may hold secrets. After a push, everyone who can read the repository can read it. |
| `files.filter` | row | This repository's own settings change this file on commit, and Atlas does not run them. Commit it in a terminal. |
| `commit.others` | form, from Ontology | {count} other {file is/files are} not committed · Include them |
| `commit.hooks`, `commit.stopped` | form | Running this repository's commit hooks · {time} · Stopped. Nothing was committed. |
| `merge.finish`, `merge.abort`, `merge.abortBody` | stopped merge | Finish merge · Abort merge · Your edits in {count} conflicted {file/files} go, and cannot be recovered. |
| `discard.toTrash` | after a new file's Discard | Moved {name} to the Trash. |
| `history.searchScope` | under search | Searches messages, authors and hashes, not file names. |
| `switch.bring`, `switch.stash`, `switch.remember` | question | Bring {count} {change/changes} to {branch} · Stash on {branch} · Do this every time |
| `switch.agentWorking` | in place of Switch | {agent} is working in this folder. Switching would change its files. |
| `identity.line`, `identity.missing`, `identity.set` | form | As {name} <{email}> · Git does not know who you are here. · Set for this repository |
| `identity.unsigned` | form | This commit is signed with another key than this email's. The host may show it as unverified. |
| `account.program` | bar's Push, Pull, Fetch | This repository's settings name a program to sign in with ({setting}). Atlas does not start it. |
| `account.useKey` | beside it | Sign in with this key |
| `account.denied`, `account.notFound`, `account.keyRefused` | result | {host} answered: "{sentence}" · {repository} does not exist, or this account cannot see it. · {host} accepted no key. The key may be the wrong one, or locked by a passphrase. |
| `stage.open`, `stage.bare` | Git without a folder; bare repository | Open a repository · This repository has no files checked out. Open a folder that has a working copy. |

## Edge cases

- **Hangul** names arrive whole from Git's `-z` output; on macOS a name may be stored in two ways, so rows compare by the bytes Git printed.
- **An agent writes while the person commits**: the check runs directly before Git starts. A write in the moment between is not excluded, only made small.
- **Two windows, or a terminal holding the lock**: "Git is busy in another program"; nothing is deleted to get past it.
- **A repository moved, renamed, or on a drive not attached**: today's missing-folder state; its account lines travel with it.
- **A submodule** has its own settings: the account set here does not reach it, and *Change* says so when one exists.
- **An alias host** in the address (`git@github-work:`) is the other common way to keep two accounts. It names no program and already works.
- **`GIT_SSH_COMMAND` in Atlas's environment** beats every setting; the form names it as the source.
- **Keyboard**: the list is one stop, arrows move, Space ticks, Enter opens lines, Command-Enter commits from the form.

## Out of scope

- **Force push, rewriting pushed history, deleting a remote branch**: a wrong press reaches other people (`304ae050`).
- **Skipping hooks, turning signing off**: guards somebody put there.
- **Cloning, creating a repository on a host, reading a host's API**: new ways out of the computer.
- **Making keys, logging in, storing secrets**: the person's own tools do it, and Atlas must stay unable to leak one.
- **Agents pressing any of this**: every command is the person's press in the app; none joins MCP or ACP.
- **Calling Atlas a Git client in public words**: the owner's words cover the ability, not that sentence.

## Acceptance criteria

Rust tests run on planted repositories; e2e specs in `tests/e2e/git/` prove what is drawn and pressed.

1. **Exactly what was chosen (1a).** Given edits, a new file, a rename with an edit, a deletion, a Hangul name, a name `-rf`, one staged and one partly staged
   file, a commit of three chosen paths holds those and no other, and the staged entry left out is byte-identical in the index. A file written after it was
   shown stops it: no new commit, the file named. Holds with no commits yet and with 5,000 files. Checked: `src-tauri/src/git/repository_commit/tests.rs`.
2. **Refused, stopped, not lost (1a).** A `pre-commit` that fails, one that sleeps and is stopped, and one that edits a file each leave index entries as before
   and no lock, and the next commit works. In a rebase, cherry-pick and revert Rust refuses. A discarded new file is in the Trash with the same bytes; when the
   Trash fails it is still in place. Checked: the same file, `src-tauri/src/git/discard/tests.rs`; words and ticks kept, `commit-form.spec.ts`.
3. **Nothing leaks (1a).** No payload holds the planted token of a committed, uncommitted or renamed `.env`, or of a file behind a link; its row shows no
   counts and starts unticked. A file with a replaced filter cannot be committed, discarded, stashed or switched over. Checked:
   `src-tauri/src/git/repository_changes/tests.rs`.
4. **5,000 files (1a).** Rows are listed within 1 s of the page and at most 200 are in the document; a file that appears after the first tick does not raise the
   button's count; focus and place hold through a refresh. Checked: `repository-list.spec.ts`; the 1 s on the installed app, by a recorded walk.
5. **The name on the commit (1a).** With no email Commit waits. After *Set*, a plain `git commit` by another program, in the main folder and in a linked
   worktree, carries it; `~/.gitconfig` is byte-identical; Undo returns the repository's config byte for byte; after the folder moves it still holds. With one
   global email already in the history the line is not drawn. Checked: `src-tauri/src/git/identity/tests.rs`, `commit-form.spec.ts`.
6. **Two accounts, and no planted program (2).** Two repositories on one host start `ssh` with two keys, seen by a stand-in `ssh`. `core.sshCommand` with an
   added word, `;`, `$( )`, a newline, a `ProxyCommand`, a missing file, or an accepted value later changed, starts nothing: the planted marker file never
   appears. Each answer in the *remote answers* table is classified as there; a refused key is never "could not reach". Checked:
   `src-tauri/src/git/accounts/tests.rs`, `src-tauri/src/git/classify/tests.rs`.
7. **Switch and stash lose nothing (2).** With a clash, no file changes. A stash put back after another worktree pushed its own returns the right one; after a
   clash it is still listed. With a Claude Code session working there Switch waits; with one of unknown state it asks. A remembered answer is still told.
   Checked: `src-tauri/src/git/switch/tests.rs`, `src-tauri/src/git/stash/tests.rs`, `switch.spec.ts`.
8. **Only for Git (1c, then the person).** Picking a repository leaves every file in it byte-identical, `.git` included; a document read or write there (`open_vault_start`, every command on `canonical_root`) answers
   `vault-root-not-granted`; the rail has three destinations; no text on Git holds "map" or "ontology"; a relaunch returns there. Then three developers without
   a map, who are told only "do your Git work in Atlas", work a week: which job sends each to another program is written down. Checked: `door-git.spec.ts`,
   `src-tauri/src/vault/grants.rs` tests, and notes in the pull request.

## Risks

1. **An agent's half-finished work is committed because everything starts ticked.** In 1a: the count on the button, late files unticked, and the check against
   what was shown. Probe: criterion 8's people are asked what their first commit held.
2. **It is a worse copy of free tools.** People return only for the unfinished work. Then stop after landing 2 and do not chase parity. Probe: criterion 8; if
   they leave for the graph, it moves before the branch page.
3. **An account is set and the wrong one still signs in**, because a helper or an environment variable wins. In landing 2: the form names the source, and the
   host's own sentence is quoted. Probe: the owner's two real accounts, in the first week.

## Later

1. **An account for a whole folder of projects** (`includeIf`): on the falsifier in *Accounts*.
2. **Search over file names; an image before and after; history of any file**: when one of criterion 8's people looks for it.
3. **Finishing a rebase; commit what is staged in part**: with landing 4's parts of a file.
4. **Finding a map anywhere in a picked repository**: when a second person's map lies outside `atlas/`.

## Owner question

None. The door's line for a new person is an open point for the marketer's brief.

## Revisions

- 2026-12-22: first draft, from the framing the lead accepted and the owner's two messages of the same day. It takes the order of work, the bar, the commit form
  and Discard's put back over from the earlier spec.
