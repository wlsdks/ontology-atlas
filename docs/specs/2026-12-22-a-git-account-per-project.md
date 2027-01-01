---
title: A Git account per project
doc_type: spec
status: draft
area: git
date: 2026-12-22
decisions: [304ae050, 6127df66]
---

# A Git account per project

**The bar, set by the owner:** type an account in once, choose it for a project, done. No setting name, config line or command stands in the main path.

An account is the name and email on a commit, and the way Push, Pull and Fetch sign in. The host decides who that is; Atlas knows only what it sends.

This is landing **1d** of [Git: one screen, two jobs](2026-12-22-git-one-screen-two-jobs.md), whose screen, evidence marks and *The name on the next commit* it
uses. It needs landing 1a only.

## Person and moment

The owner, who works on several projects under different Git accounts, 2026-12-22: they want to manage more than one account, have each project work under its
own, and set it by typing it in and choosing, very simply, in the app. The moment: a commit is about to go out of a new project under the wrong name.

**From nothing to a first Push under a second account**, for a GitHub repository cloned over HTTPS, the browser signed in to that account:

| | Typed | Presses |
|---|---|---|
| **Today** | 7 terminal commands holding 7 values: the email twice, the name, the key's path three times, the remote's address | 2 empty passphrases and 1 host question answered; then Atlas still refuses Push |
| **New, first time** | **1 field**, the email | **6 in Atlas**: Change, Add account, Save, Copy key and open GitHub, Check, Push. 2 at GitHub: paste, Add key |
| **New, the next repository of that owner** | **0** | **2**: Use Work here, Push |

Counted from the steps, not observed. Writing the commit is left out of all three rows, and so is finding GitHub's page for keys today. GitHub may ask for a
password. Choosing a key one already has adds the system's file window.

## Today

- Nothing shows the name a commit will carry, or which account a Push uses.
- Atlas refuses Fetch, Pull and Push when the repository's own settings name a program (`src-tauri/src/git/runner.rs:176-181`), so an account set per project by
  `core.sshCommand` works in a terminal and not here.
- A refused SSH key reads as "could not reach the remote": its text holds both phrases, and `src-tauri/src/git/classify.rs:104` is asked before `:115`.

## Patterns that already worked

| Pattern | Why it worked, how it fails | Borrowed, and what is new |
|---|---|---|
| Settings per repository (Git's own `config`) | every program obeys them; hard to see and to undo | the place; new: one press, a sentence before it, Undo after |
| Several users at one host ([Git Credential Manager](https://github.com/git-ecosystem/git-credential-manager/blob/main/docs/multiple-users.md)) | a user name per address picks the sign-in; fails with a helper that keeps one active account | the user name per repository; new: *Check* says who the host saw |

## Problem and alternatives

A person without a key or a saved sign-in must be served too, or the bar is met only for those who need it least.

| Way | Presses, typing | Trust | Rules and records |
|---|---|---|---|
| **Atlas makes a new key** with the system's `ssh-keygen` (chosen) | as counted above; works at every host that takes SSH keys | a secret file comes to exist because of a press here. It has no passphrase, since asking for one would pass a secret through Atlas; any person or program that can open the person's files, an agent too, can use it, and the form says so | writes two files and one `known_hosts` line in `~/.ssh`; a new exception and record **R5** |
| The host's own tool, where installed | GitHub's `gh` signs in through the browser | none in Atlas | GitHub only, and it hands Git [only the account active in `gh`](https://github.com/cli/cli/blob/trunk/pkg/cmd/auth/gitcredential/helper.go): two projects cannot use two accounts at once, which is the whole wish |
| Stay out: say to use a terminal | 7 commands | none | none; fails the owner's bar |

**Atlas making a key went beyond the owner's first words, so they were asked**, told that the key has no passphrase and that other programs and agents on this
computer can use it, and said yes on 2026-12-22. The form states that cost every time, before *Save*.

*Save* makes `~/.ssh/atlas_<label>_ed25519` and its `.pub`, readable only by the person; the label is cut to letters, digits and hyphens for it. It never
writes over a file: a taken name gets a number. Atlas reads **only a `.pub` it made itself**, and only on the press *Copy key and open GitHub*, which copies
it and opens the host's page for adding a key. *Save* leaves the clipboard alone. The press stays, after a refusal and a restart too. Where Atlas does not
know the host's page it is *Copy public key*; for a key the person picked it is *Open GitHub*, since Atlas does not read that key's files. In Settings no
repository names a host, so an account with a key Atlas made offers *Copy public key* there, right after *Save* and later too. Removing the account leaves
both files and says where. With Git Credential Manager as the person's helper, *A sign-in already saved* may open that program's own browser sign-in; this was
not tested.

### Register once

**Settings › Git accounts** holds the list and one short form; *Add account* in the commit form opens the same form, and there *Save* also chooses the account
for this repository.

| Field | Filled in with |
|---|---|
| Email | nothing |
| Name | the name Git already uses |
| Label | from the email: the first word of its domain (*Work*), or the part before the @ at a shared mail host |
| Signs in with | *Make a new key*; *As this computer does now* when Git has no email on this computer; else *A key I have* or *A sign-in already saved* (a user name at a host) |

**The first account is not saved.** *This computer's default* stands first in every list, with the name and email Git has now, marked as found in Git: saving
it again would make two rows that do the same. Where Git has no email on this computer, that row is not there. A repository that already has its own name,
email or key offers those the same way. The list is a preference on this computer and holds no secret.

### Choose for a project

The commit form's line of landing 1a stands always once one account is saved beside this computer's default, and then says which account commits and pushes
here: label and email, since with the label alone beside a name none of three simulated readers could tell who pushes. It stands only while the next commit
carries that account's name and email and the account signs in here. Otherwise landing 1a's line stands, with the name, the email and the setting that wins.
**When the account chosen here no longer matches**, since a terminal or an agent changed the repository's name, email or sign-in after the choice, the line
says which account is chosen here and which name and email the next commit would carry, and *Use {label} again* on that same line sets it again in one press;
*Change* stays beside it. Nothing is put back unasked: the other value may be the wanted one. *Change* opens the short list, this computer's default first.
**One press chooses.** So what will be true stands **above the rows**, where a long list cannot push it out of sight: the chosen email goes on commits here,
Push, Pull and Fetch try that account first, and terminals and agents here do the same; and unpushed commits, counted, keep the email they have. *Try first*
and not *sign in as*, since a key set for the host may sign in after it. Each row holds only its own facts: label, email, how it signs in, the default's too,
and that the remote's address changes when it does. Where the sign-in stays as it is whichever row is pressed (an address with a password, a `pushurl`), the
sentence says that instead, with the reason.

The add form and the proposal speak of one account, so they carry its full sentence (`account.effect`, `effectKey` or `effectNameOnly`), **and the changed
address and the unpushed commits whenever those are true**. In the form these lines stand with the press and never scroll away from it; the fields scroll.
*Show what changes* holds the exact lines. Undo (*Use the earlier account here*) stands beside the result, restores every value and deletes no file. The
result says before that press that the key stays. For a remote at GitHub the result adds one line: GitHub's command line keeps an active account of its own,
for every folder, so a pull request an agent opens with it may come from another account. Atlas neither reads nor changes that account.

**A new repository.** Atlas remembers which account was chosen for a remote's host and owner. In another repository of that owner the line reads *You use Work
for github.com/acme* · *Use it here*. Another owner at that host is proposed only while every choice at the host was one account. Nothing is written unasked,
and *Not here* ends it for that repository. This computer's default is never proposed, since an untouched repository has it already; choosing it makes Atlas
forget the account it remembered for that owner. This makes a rule for a whole folder (`includeIf`) unnecessary for repositories opened in Atlas: it would
save one press. It does not cover commits an agent makes in a fresh clone before Atlas has opened it. *Wrong if* that happens to the owner once.

### Check

One press, *Check*, runs up to three things against this remote and sends no commit: over SSH the host's greeting, where it gives one (GitHub's names [the
user](https://docs.github.com/en/authentication/connecting-to-github-with-ssh/testing-your-ssh-connection)); a Fetch; then `git push --dry-run`. A Fetch alone
cannot answer: any account can fetch a public repository. A dry run asks for the right to push and left the other side unchanged (**bench**). A refusal only
for being behind still means the account may push; a protected branch can refuse the real one. No hook runs, as in every Git command here but the commit.

| What came back | Shown | The one next thing |
|---|---|---|
| All worked | *GitHub knows you as kim-work. You can fetch and push here.* | Push |
| The greeting names another user than before, or than the person expects | the name GitHub gave | *Open GitHub*: the key was added to that account |
| `Permission to a/b denied to kim` ([GitHub](https://docs.github.com/en/authentication/troubleshooting-ssh/error-permission-to-userrepo-denied-to-other-user)) | *kim can read acme/app but not push to it.* | Ask for push access, or choose another account |
| `Repository not found` ([means either](https://docs.github.com/en/repositories/creating-and-managing-repositories/troubleshooting-cloning-errors)) | *acme/app does not exist, or this account cannot see it.* | Choose another account |
| `Permission denied (publickey)` | *GitHub did not accept this key.* | *Copy key and open GitHub*; for a picked key, *Open GitHub* and that it may be locked by a passphrase |
| `Host key verification failed` | first contact, below | *Trust and check* |
| The host's key differs from the known one | that this can be an attack | none here; Atlas never replaces a known key |
| `could not read Password` | *No sign-in is saved for kim at github.com.* | *Make a new key* |
| No answer | the remote could not be reached | Check again |

**First contact.** `ssh` refuses a host it has never met, and Atlas shows no prompt. *Check* then asks that host for its key. For GitHub, GitLab and Bitbucket
Atlas ships the published keys ([GitHub's](https://docs.github.com/en/authentication/keeping-your-account-and-data-secure/githubs-ssh-key-fingerprints)) and
adds the line to `~/.ssh/known_hosts` **only when the key presented equals the shipped one**, and says so; if not, it adds nothing and tells it as a changed
key. For any other host it shows the fingerprint and asks: one press more. A host is letters, digits, dots and hyphens and starts with no hyphen; anything
else is refused before a program starts, since `127.0.0.1,github.com` would put one server's key under another's name. Only a line for exactly the host asked
is written.

### What is written, and what is refused

All of it stands in **the repository's own Git settings**, which agents, terminals and every linked worktree read and which move with the folder (**bench**). A
rule in the person's own settings (`includeIf "gitdir:"`) falls back to the default account without a word when a repository moves, and catches any clone inside
the folder; an account kept by Atlas is unseen by agents.

The checks before a write, and Undo by value, are those of *The name on the next commit* in the screen's spec.

| Choice | Lines, shown behind *Show what changes* |
|---|---|
| Every account | `user.name`, `user.email`; a signing key's name if the account has one |
| A key | `core.sshCommand = ssh -i '<path>' -o IdentityFile=none -o IdentitiesOnly=yes -o ControlPath=none`: no default key and no shared connection stands in for it. A key `~/.ssh/config` sets for that host is still offered after it, so the sentence promises only that this one goes **first**. When the chosen file is gone, `ssh` skips it and that other key signs in without a word (**bench**), so Atlas looks for the file before every Fetch, Pull, Push and *Check*, and starts none without it. A terminal does not look. The path is absolute, without `%`, `$`, `'`, a backslash or a control character, or it is refused with the reason, a picked file's too: `ssh` rewrites some of these, and would open another key than the one shown |
| `origin`, with a key | an HTTPS address of GitHub, GitLab or Bitbucket becomes the SSH one; another host's form asks for that address. **An address that holds a password is left as it is**, whichever way of signing in was chosen; only name and email change, and Atlas says why: it may neither keep nor lose that text |
| A saved sign-in | `credential.https://<host>.username`: Git asks the person's own helper for that name (**bench**) |
| This computer's default | removes the lines Atlas wrote and gives `origin` its earlier address back |

Atlas writes nothing to the person's own Git settings; what they set there through `includeIf` is shown with its file and left alone. It adds no login, never
opens a private key, and never reads, copies or keeps a token or password.

**A repository that already names a program.** The person sees that this repository names its own way to sign in and that Atlas has not started it. If the
value is exactly the line above, for a file that exists, and it is the **only** program named, *Use this key* accepts it, with the key's path and the host beside
it. The reader keeps only the first program it finds today (`named_programs.rs`), so it must return all. Rust builds the command from the path; the
repository's text never reaches a shell. **Rust keeps the acceptance**, as repository and exact value, where it keeps its grants, not the page; any change asks
again. Everything else stays refused, and *Choose an account* replaces it. Atlas never offers a command built from a repository's own value to copy.

**Which account does this repository really use?** The line and *Show what changes* give the name, email and sign-in, and the file that sets each. An
environment variable that wins (`GIT_AUTHOR_EMAIL`, `GIT_SSH_COMMAND`) is named. Who the host sees is known only from *Check*, with its time.

**Signed commits.** If signing is on and its key comes from another setting than the email, the form says the host may show the commit as unverified. A signing
program that fails is a refused commit; Atlas never turns signing off.

**An account removed from the list** changes no repository: each keeps its lines and goes on working. The question says so.

## Flow

1. When the person opens *Change* and has saved no account, Atlas shows this computer's default and *Add account*, a form with only the email empty.
2. When they press Save, Atlas keeps the account, sets it for this repository and says so, with Undo.
3. When they made a key, Atlas offers *Copy key and open GitHub*; after that press it says the key is copied, and *Check* is the next thing.
4. When they press *Check*, Atlas says who the host saw and whether this account can push, or the one next thing to do.
5. When they open another repository of that owner, Atlas proposes the account; one press sets it.
6. When Atlas cannot tell who the host saw, it says only what worked.

## States

Website, every row: `Out of scope — the website opens no folder`.

| State | Web | macOS app: what is seen · what can be done |
|---|---|---|
| No account saved; one; several | Out of scope — as above | this computer's default, and the line follows its rule; from the first saved account on, always the line · Add account; Change; one press to choose |
| The chosen account no longer matches the repository's settings | Out of scope — as above | `account.mismatch` · Use it again; Change |
| Account proposed for this owner | Out of scope — as above | `account.proposed` · Use it here; Not here |
| Key made; copied, not yet at the host | Out of scope — as above | `account.addKeyThere`; `account.keyCopied` · Copy key and open the host; Check |
| Checking; checked; refused; first contact | Out of scope — as above | what runs; the *Check* table, with its time · the one next thing |
| Key file gone; its name taken | Out of scope — as above | `account.keyGoneHere`, and `account.keyGone` in Settings; a number is added · Make a new key; Choose another account |
| Settings name a program | Out of scope — as above | `account.program` · Use this key; Choose an account |
| The address holds a password; the key's path is refused | Out of scope — as above | `account.addressPassword`; `account.pathRefused` · the name still changes; Choose another file |

## Copy

English and Korean stand in the task's `repository-strings.json` and enter `messages/` with the slice that draws them. The content-designer has the last word.

| Key | Where | English |
|---|---|---|
| `account.line`, `account.defaultShort` | the commit form's line; its {label} for this computer's default | Commit/push: {label} · {email} · Default |
| `account.effectList`, `account.effectListNameOnly` | above the rows of *Change*; where the sign-in stays, with its reason | Choose an account and commits here will carry its name and email. Push, Pull and Fetch will first try the sign-in shown at its right. Terminals and agents here do the same. Other repositories stay as they are. · The same without the sentence on Push, Pull and Fetch |
| `account.effect`, `account.effectKey`, `account.effectNameOnly` | add form and proposal: a saved sign-in; a key; an account that signs in as this computer does | With {label}, commits here will carry {email}, and Push, Pull and Fetch will try this account first. Terminals and agents here do the same. · With {label}, commits here will carry {email}, and Push, Pull and Fetch will try this account's key first. Terminals and agents here do the same. · With {label}, commits here will carry {email}, and Push, Pull and Fetch will sign in the way this computer does by default. Terminals and agents here do the same. |
| `account.addressChanges`, `account.unpushed` | with either, only when true | The remote's address changes from {from} to {to}. · {count} {unpushed commit keeps its email/unpushed commits keep their email}. |
| `account.wayKey`, `account.waySaved`, `account.wayDefault` | every row of *Change* | SSH key · Saved sign-in · Default sign-in |
| `account.showLines`, `account.hideLines` | under the rows | Show what changes · Hide what changes |
| `account.saveHere`, `account.keyWarning` | add form; under *Make a new key* | Save and use here · This key has no passphrase. Any person or program that can open your files on this computer can use it. |
| `account.undone`, `account.stillListed` | after Undo; where the choice had added an account | This repository is back on the earlier account. · {label} stays in the list. |
| `account.personFromRepository` | the second line of a row whose name a repository had, until it is edited | {name}, {email} · from a repository |
| `account.done`; `account.doneKey`; `account.doneDefault`; `account.undo` | after choosing; with a key whose file is there; the default; its Undo | This repository now uses {label}. · This repository now uses {label}. If you go back to the earlier account, the key stays. · This repository now uses this computer's default. · Use the earlier account here |
| `account.earlierKept`; `account.earlierName`, `account.earlierSignIn`, `account.earlierBoth` | in that result, for a repository that had a name of its own; where only Undo brings back the name, the sign-in, or both | The name used here before stays in the list as {label}. · Only “{undo}” brings back the name or email this repository had before. · Only “{undo}” brings back how this repository signed in before. · Only “{undo}” brings back the name or email and the sign-in this repository had before. |
| `account.wrongAccount` | the bar's press, in the warning ink, while the chosen account is not in use | Wrong account |
| `account.proposed`, `account.useHere`, `account.notHere` | commit form | You use {label} for {owner}. · Use it here · Not here |
| `account.mismatch`, `account.useAgain` | commit form, in place of `account.line`; its press, beside *Change* | {label} is chosen here, but the next commit would be by {name} · {email}. Where only the sign-in differs: {label} is chosen here, but Push, Pull and Fetch would sign in another way. · Use {label} again |
| `account.cliOwn` | in the result after choosing, for a remote at GitHub | The gh command has its own active account. A pull request an agent opens with it may come from another account. |
| `account.addKeyThere`, `account.copyAndOpen`, `account.keyCopied` | after Save; its press; after that press | Sign in to {host} as {label} ({email}) and add the public key. · Copy key and open {host} · Public key copied. Paste it at {host}, then check. |
| `account.copyKey`, `account.keyCopiedNoHost` | Settings, and a host whose page is not known | Copy public key · Public key copied. Add it to your account at the site that hosts the repository. |
| `account.openHost` | for a key the person picked | Open {host} |
| `account.works`, `account.worksNoName`, `account.checkedAt` | after Check | {host} knows you as {user}. You can fetch and push here. · This account can fetch and push here. · Checked {time} |
| `account.readOnly`, `account.readOnlyNoName` | after Check | {user} can read {repository} but not push to it. Ask for push access or choose another account. · This account can read {repository} but not push to it. Ask for push access or choose another account. |
| `account.notFound`, `account.keyRefused` | after Check | {repository} does not exist, or this account cannot see it. Choose another account. · {host} did not accept this key. Add it there, then check again. |
| `account.hostUnmet` | after Check | This computer has never connected to {host}. Run git fetch origin here once in a terminal, then check again. |
| `account.hostChanged` | after Check | {host} has a different key than before. Someone may be intercepting the connection, so Atlas did not connect. Check with the host first. |
| `account.program`, `account.useKey` | beside Push, Pull, Fetch | This repository names its own way to sign in, and Atlas has not started it. · Use this key |
| `account.addressPassword`, `account.pushAddress`, `account.pathRefused` | the reason beside `effectListNameOnly`; beside a picked file | The remote's address holds a password, so Atlas leaves the address and the sign-in as they are. · This repository pushes to a separate address, so Atlas leaves the sign-in as it is. · Atlas cannot use a key at this path: {path} |
| `account.keyGoneHere`; `account.keyGone` | in place of Push, Pull, Fetch and Check; the row in Settings | The key file this repository uses is gone from {path}, so Atlas does not connect to the remote. · The key file for {label} is gone from {path}. |
| `account.keyOpenHere`; `account.keyOpen` | the same places, for a key file that `ssh` skips | Other users of this computer can open the key file {path}, so ssh skips it and Atlas does not connect to the remote. In a terminal, run chmod 600 on that file. · the same for {label} |
| `account.keyLocked` | where a key is picked | Atlas does not ask for a passphrase. A key that has one works only while it is unlocked, for example in ssh-agent. |
| `account.leftUserAt`, `account.undonePart` | under the rows, with the default chosen; after an Undo that left something | This repository's Git settings still name a user to sign in as at {host}. Atlas did not write that line, so it stays. · Put back, except what another program has changed since: {settings}. |
| `account.purpose` | Settings | Use a different account in each repository. Atlas keeps no passwords or tokens. |

## Edge cases

- **A submodule** has its own settings: the account set here does not reach it, and *Change* says so when one exists.
- **An alias host** in the address (`git@github-work:`) is the other common way to keep two accounts. Atlas cannot tell one from a company's own host, and need
  not: `ssh` offers the chosen key first there too and the alias's own key after it (**bench**), so it is treated as any host Atlas does not know. *Check*
  cannot ask an alias for its key: if the host was never met, it says to run `git fetch origin` once in a terminal (`account.hostUnmet`).
- **A second address for pushing** (`pushurl`), or several remotes: only `origin` is changed; with a `pushurl` the choice sets the name and email and says why.
- **`GIT_SSH_COMMAND` in Atlas's environment** beats every setting; the form names it as the source.

## Out of scope

- **Logging in, tokens, passphrases, replacing or deleting a key**: a secret would pass through Atlas, or one other projects use would go.
- **Adding the key through a host's API**: a new way out of the computer, and a sign-in.
- **The active account of GitHub's command line**: another program's sign-in, shared by every folder; changing it for one would change it for all.
- **Writing to the person's own Git settings**: every project depends on that file.

## Acceptance criteria

1. **An account in one field, and no planted program (1d).** From an empty list to a chosen account takes the presses and the one field counted above; the
   next repository of that owner one press; no config key or command is on screen until *Show what changes*. Then the owner sets a second account in the
   installed app without help and pushes with it. Checked: `accounts/tests.rs`, `classify/tests.rs`, `accounts.spec.ts`, against a real `sshd` over a pipe
   with throwaway keys, since a stand-in `ssh` sees only the words of a command. Paths are under `src-tauri/src/git/`.

   | Given | Then |
   |---|---|
   | the chosen key refused, or its file gone, with a default key the server accepts; an open shared connection | refused; no sign-in by the other key |
   | the chosen file gone, with a key set for the host in `~/.ssh/config` | nothing starts, and the file is named |
   | an alias host whose own key is another account's | the server sees the chosen key first |
   | this computer's default chosen for an owner, then another repository of that owner | nothing is proposed |
   | a `core.sshCommand` with an added word, `;`, `$( )`, a newline, or a path with `%h`, picked in the file window too; the fixed form beside a second program; an accepted value later changed; an acceptance only the page claims | nothing starts; the planted marker never appears |
   | the host `127.0.0.1,github.com`; one starting with a hyphen; a server presenting another key for a shipped host | `known_hosts` is byte-identical |
   | `origin` as `https://kim:token@…` | the address is unchanged, and the token is in no payload, log or preference |
   | an account chosen, then `git config user.email` in a terminal; the same with the sign-in line removed; then *Use* | the line names the chosen account and the email that would go out; it stands for the second too; the values of the choice are back, and another program's line stands |
   | an account chosen for a GitHub remote; for another host | the line about GitHub's command line stands in the result; it does not |
   | *Check*, for each answer in its table | told as there; a refused key is never "could not reach"; the remote's refs are byte-identical |
   | making a key twice; a label `../x`; the form with *Make a new key* chosen | the first is unchanged, and nothing is written outside `~/.ssh`; no payload, log or Atlas file holds a private key's text; the warning stands before *Save*, and *Save* leaves the clipboard as it was |
   | *Change* with eight accounts, at 1040 by 720; an HTTPS remote, a key account and 2 unpushed commits, in *Change*, the add form and the proposal | what a press does is on screen without scrolling; all three name the changed address and the 2 commits before the press; the form too, with every way to sign in open |
   | a refused key Atlas made, after a restart; a refused key the person picked | *Copy key and open* copies that `.pub`; for the picked one no file of the key is read |

## Risks

1. **An account is set and the wrong one still signs in**: a helper, an environment variable or a key set for the host wins, or the key was pasted into the
   account the browser was signed in to. In 1d: the fixed form, and *Check* shows the user the host names. Probe: the owner's two real accounts, in the first
   week.
2. **The form feels like the terminal it replaces**, because a person has to choose between four ways to sign in. In 1d: one is chosen for them, the others are
   folded. Probe: criterion 1's walk, with the presses counted.
3. **A planted repository gets a program started or a trust entry written.** In 1d: one fixed form, built by Rust. Probe: criterion 1's planted cases.

## Later

1. **An account for a whole folder of projects** (`includeIf`): when an agent has committed under the wrong email in a clone Atlas had not opened.
2. **An acceptance bound to the host it was given for**, in the slice that adds *Check*: it is kept by place and never ends, so another repository at a deleted
   one's path that names the same key passes.

## Owner question

None.

## Revisions

- 2026-12-22: written as a part of the screen's spec, first with a list and a terminal for signing in; then to the owner's bar: register once, choose, done.
- 2026-12-22, after an independent review: the longer fixed form; Rust keeps an acceptance; host names, key paths and addresses are narrowed; a shipped host
  key is written only when it equals the one presented. Made its own spec the same day. The owner allowed making a key; it is a normal part of 1d.
- 2026-12-22, from the designer's drawings: one sentence above the list in place of one per account; this computer's default is a row and is never saved;
  copying the key and opening the host's page are one press, so *Save* leaves the clipboard alone; unpushed commits are told before the press. After all
  states were looked at: the line names the account that commits and pushes, what a press does stays beside it, and Settings offers *Copy public key*. The
  words are the content-designer's. An alias host is no longer a special case; a chosen key whose file is gone starts nothing.
- 2026-12-22, from two studies of other Git programs, decided by the lead: the choice can be set again on the line that shows the mismatch, as people ask in the
  tracker of a large client; and one line says that GitHub's command line keeps its own account (110 comments and more ask it to follow the folder).
- 2027-01-02, first slice built: accounts are saved, listed, edited and removed, and one is chosen for a repository and put back; an accepted key signs in.
  Left for the next slices: making a key, *Copy key and open*, *Check* with `known_hosts`, and the proposal for an owner's next repository. So *Signs in with*
  starts at *Default sign-in*. The code is in
  `src-tauri/crates/git-review/src/git_accounts/`.
- 2027-01-02, after an independent review of the first slice: an account counts as in use only where `origin`, as Git resolves it for fetch and for push
  (`url.*.insteadOf`, `pushInsteadOf`), is reached the way the account signs in, and where nothing else in the repository's settings names a sign-in; else the
  choice is refused before it writes, or the mismatch is told. The mismatch and its press stand in the commit form and in the panel. A key file that `ssh` skips
  because others can open it starts nothing. An account chosen inside a submodule lets the parent's Fetch run, as accepted for that folder. An earlier Undo
  than the repository's latest choice is refused. An acceptance counts only for a checkout whose Git folder is the repository's own or is kept by it for that
  very checkout, so a planted folder that shares another repository's settings borrows no key.
- 2027-01-02, from using the built app: a choice first keeps the name and email that a repository had of its own as an account of the list, so they can be chosen
  again after Undo is gone. With no room in the list the choice is refused. The sentence over the rows points at each row's own sign-in, and the bar's press
  says *Wrong account* where two accounts share a name.
- 2027-01-02, after a review of that: the kept name passes the rules of a typed one and is at most 300 characters; else the choice stands, nothing is kept and
  the result says that only Undo brings it back. It says so too for half a name, a name set after an earlier choice and the name of a removed account. A kept
  name says that it came from a repository until it is edited, and no account may have a character that cannot be seen,
  but for the joiners a name's script needs.
