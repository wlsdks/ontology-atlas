---
title: Git
doc_type: feature
status: current
area: git
routes: [/git]
---

# Git

`/git` is plain source control for the whole repository around the open folder,
and works the same without any ontology. Three columns, each holding what the
open row of the one before it names: a **sidebar** of everything the repository
names, the **list** of what is open there, and the **page** of what is open in
the list. **Changes** is what is not committed and the form that commits it,
**History** the commits of the checked-out branch. **Agent changes** what each request
to an agent of a task changed, to take back. **Ontology** reads the open
folder's changes by concept and document. The page keeps nothing of its own: Git
holds the history, and Atlas runs the Git installed on this computer.

The rail tile, the title bar and every language call the screen Git. Its badge
is the number of changed files in the repository, the same number the page uses.

## Before there is a repository

A folder that is not chosen, not in Git, or on a computer without Git shows
what is missing and the one press that goes on. *Initialize Git repository* runs
`git init` and nothing else. A folder inside a repository never gets a second one, and neither
does a folder that holds Git's own data: a bare repository, a `.git` folder, or a
folder whose `.git` names a bare one. A second, empty one in a bare repository would be what
everybody who has that folder as their remote reaches, so Atlas refuses to make it and the
page offers *Pick a folder* instead. The page works only when the open folder lies inside the working tree Git reports, so a
repository's settings cannot send it to another folder.

## Project tabs

Projects stand as tabs in the title bar, where every other screen has the
folder's chip. A press opens that project in the whole app, as the switcher does: Git
has no folder of its own, so the map shows the same one. While it opens, the row
stays and the pressed tab is marked. Each project opens on the place of Git it was
left on. Back over such a change opens the project that was left, on its place.

- **One project** is a tab too, without a cross, and the press after it says *Add project*.
  With two or more it is the `+` alone.
- **`+`** lists the projects Atlas knows that have no tab, then *Choose another
  folder…*, the picker of every other door with its own question for a code folder.
  A project opened any other way while Git is shown gets a tab too.
- **Closing**, by the cross, Delete or a middle click, takes the tab away and never
  the folder. The open tab shows its cross, the others under the pointer. Closing the
  open one goes back to the project that was open before, else to its neighbour. A folder that was taken off Atlas's
  list, or is not on the disk, has no tab.
- **Order**: by dragging, or Option with the left and right arrows. The arrows alone
  walk the tabs without opening one. Command O opens the switcher under the open tab.
- **More than fit** stand behind *4 more*, whose field finds any known project. The
  open tab always stands in the row.
- **Names** stand whole while the row has room for all of them. Else those beyond 22
  characters are cut in the middle, or before the word that tells two apart; equal ones
  take the folder above them. Such a tab's hint is its path.

The tabs and their order are a preference on this computer: the paths of folders
Atlas lists already. A worktree opened as a folder is a project like any other,
for the folder list does not say which repository it belongs to.

## The bar

The title bar names the page and the folder, or the [projects](#project-tabs). Under it, over the list and the page of
every place, one bar holds what is done to the checked-out branch: Fetch, Pull and
Push, then New branch and Stash, always in this order and at the same place. Each is
an icon over the middle of its name, one height, and its count stands beside the icon.
On a page under 704 the names are only spoken.

- **What to do next.** Pull and Push hold the number of commits they would bring
  or send. At most one press wears a box, the one that is due: Pull where there is
  something to pull, else Push. The numbers are from the last fetch, so the remote
  may have moved since; the hint of Fetch says how long ago it was.
- **The branch** stands in the band at the top of the sidebar, with the commits
  to pull and to push in words under it, or that it is all in the default branch, that
  it has no remote branch yet, or the merge or rebase Git stopped in. While the
  sidebar is folded the band heads the list, as wide as it. It opens the list of
  branches ([below](#branches-and-stashes)), and its hint names the remote branch.
- **Presses.** One runs at a time. A press that cannot act stays in place and
  says why. It runs on when the person leaves the page, and they find it
  running, or its result, when they are back.
- **Auto-pull main** stands at the right end: while on, how it stands, then its switch
  ([below](#auto-pull)).
- **Connect a remote** appears only when the repository has none. It writes the
  address into the repository's settings and sends nothing.
- **The remote's address** stands under the accounts, in the panel at the end of the bar,
  with *Change*, which takes another one under the same checks and sends nothing. A Fetch, Pull
  or Push that could not reach the remote, or was refused a sign-in, leads there too, unless the branch follows another remote than `origin`. What signs in with an address, a
  user name or a token, is never shown, and the panel says so; a changed address keeps only
  what was typed. An address that cannot be read whole, such as `https:/` with one slash or
  an `@` in its path, is not shown at all: the panel says that there is one, and the form
  starts empty. It starts empty over SSH too where a user other than `git` was left out.
  Where `origin` has several addresses, another one to push to, or one that is set outside
  the repository's own settings, none is offered.
- **Agents.** While a Claude Code session started in this working copy works or waits for
  the person, its mark and a word say which, its hint names the acts that wait for it, and
  a press opens Work. One that is merely open holds nothing back and is not named here. Other tools are not seen, and none seen is not proof of none. It
  follows Work's own switch.
- **The account** ends the bar: the label of the account chosen here, else the name the next
  commit carries. Its press opens the accounts ([below](#git-accounts)). The mark is amber while
  no account is chosen and none of the last 200 commits carries that email, and while the
  repository's settings no longer match the chosen account; before the first commit it is not.
  Settings has the name and email alone under the open folder.

### Push

Push sends exactly the commit the page shows to the branch of the same name.
Uncommitted files stay and hold nothing back. The first Push of a branch makes
`origin/<branch>` and follows it from then on. Push stops, and says so, when:

- the branch, commit or upstream moved since it was shown;
- the upstream has another name: a branch made from `origin/main` follows
  `main`, and sending there would land it;
- the remote has several push addresses, or is a folder that came along with
  the repository;
- the repository's own settings name an SSH command, proxy, receive-pack
  command, remote helper or credential helper.

When the remote holds commits this computer does not, the push is refused and
Pull can be pressed until something is fetched or pushed, or the branch or its
commits move. No refusal shows the remote's address, which can hold a password.
A push that a hook or a rule of the remote refuses says so, in the remote's own
words, and that the commits are still on this computer.

Atlas does not run a `pre-push` hook. Where the repository has one, the bar says
so before the press.

### Nothing is written over a branch

In a few repositories Git itself writes over a local branch on the way. Atlas looks first, changes
nothing there, and names the setting, link or file that causes it:

- **Fetch and Pull**, and the fetch of Cleanup and of a new worktree, stop where what comes would land
  on local branches: a mirror's refspec, `fetch.all` with such a remote, a folder of
  `.git/refs/remotes` or `FETCH_HEAD` that is a link to `refs/heads`, or a single followed branch whose
  name here stands for a local one. A refspec for one branch without a `+` is fetched: it only moves on.
- **Pull, Merge, Abort and Stash** stop where `ORIG_HEAD` stands for another branch. Git notes there where the
  branch stood, and so over that one. Deleting the file loses no commit.

### Pull

Pull fetches, then merges, and never rebases. It can be pressed whatever the
last fetch counted, for it asks the remote itself, and only the remote's answer
is told as "up to date". It works on the whole repository, so it can change
files outside the open folder. The answer says how many files changed.

Before it merges, Atlas looks at what the merge would write. If a file no commit
holds stands there, such as an ignored `.env`, nothing is merged: the page names
the first five such files and counts the rest. An ignored file that already
equals the incoming one stops nothing. Git itself refuses to merge over the
person's uncommitted changes, and those files are named the same way. So is a file the
person deleted that the merge would write again, as at a switch and with Auto-pull: Git would
write it back without a word. Where
both sides have commits, a merge that Git gives up, for example because a
folder takes no file, puts every tracked file back as committed. An edit Git
was told not to look at (`--assume-unchanged`), and a file that stands where a
committed folder was, would go with it. Such a file stops no Pull: it has a
second name in Git's folder while Git runs, and Atlas puts it back. Where another
program wrote a newer text there meanwhile, that one stays, and the answer names
the file that holds the older one. Only where the disk gives it no second name does
it stop the Pull and is named. Edits Git can see are held in a commit for the
same time. Where Git could not bring them all back, that commit is on the list of
stashes and the answer names it, beside the reason Git gave. If Atlas was ended on
the way, the next Pull or merge does that; a note of that commit it can no longer
read is named by its own place until somebody removes it. It also names a stash that Git itself
left there because the edits did not fit what came. A text an earlier Pull kept is named
however this one ends. The fetched commits stay, so the next Pull starts from them. A file another program writes between the look and the
merge is not seen.

A notice under the bar, the one a stash cut short uses, says whether the Pull
went through, why where it did not, and where the person's uncommitted work is: in
Stashes, with *Show the stash*, and whether it overlapped with what came; in one commit, with a press that copies its hash; or in a file in Git's
folder, named with the file it belongs to. It stays through a change of screen. It
goes when the person closes it, when its stash leaves the list, and for a file in
Git's folder when a later Pull no longer names it. A commit is named by no later
Pull, so it stays until closed. Quitting Atlas ends the notice: the next Pull names
the files again, but not such a commit. The rules are in
`src/views/git/model/pull-notice.ts`.

Atlas also stops when it cannot foresee the merge (`pull-not-foreseeable`):
another merge strategy than Git's own, a merge option it does not know, several
branches at once, or a rename or `-X` option with a Git older than 2.38. The
look runs no merge driver. A file with one counts as written, and the merge
itself runs the person's driver once. The rules are in
`src-tauri/crates/git-review/src/remote/in_way.rs` and `merge_terms.rs`.

### Git accounts

An account is a label, a name, an email and a way to sign in: as this computer does by
itself, with an SSH key the person has, or with a sign-in the computer's own password store
holds for a user name at a host. The list is for the computer; the choice is for a
repository. This computer's default, what Git's own settings say, heads the list and is
never saved.

- **Choose.** One press on a row. What it does stands over the rows before it: the name and
  email go on commits made here, Push, Pull and Fetch first try the sign-in shown at the
  row's right, and terminals
  and agents here do the same. Commits not yet pushed keep their email, and are counted. A
  row says where the remote's address changes. *Show what changes* has the exact lines. The
  result has the way back until Atlas closes, and only for the repository's latest choice. It
  names the account it leads to, or this computer's default, where one of them was in use. What
  any other press came to is gone once the panel is closed. A
  setting that another program changed since stays, and is named. A name and email that the
  repository had of its own, and that no account and not the default has, go into the list
  first and stay there, also after the way back. The row says *from a repository* until the
  person edits it, for it may look like an account of theirs. What no form would take, half a
  name, a name that another program set after a choice, the name of an account since removed
  and a sign-in of the repository's own return by the way back alone, as the result says.
  A list without room for the name refuses the choice. No account may have a character that
  cannot be seen or that turns the order of the text, but for the joiners that Persian, Sinhala and
  some emoji are written with in a name.
- **Add.** The email is the one empty field; *Edit* opens the rest. *Save and use here* does
  both. For a key only the place of its file is kept, and Atlas never opens it. A key needs an
  SSH address: an HTTPS one of GitHub, GitLab or Bitbucket is changed to it, and for another
  host the person types it. Atlas asks for no passphrase: a key that has one works while it is
  unlocked elsewhere.
- **What stays.** Where the remote's address holds or may hold a sign-in, or there is a
  separate address to push to, only the name and email change, and the panel says why. A
  sign-in user that Atlas did not write stays: choosing the default says that it remains.
- **Refused before it writes.** Where a Git rule (`url.*.insteadOf`, `pushInsteadOf`) leads
  `origin` another way than the account signs in, or another settings file or line of the
  repository names a sign-in that would win.
- **Changed elsewhere.** When a terminal or an agent changed the name, the email or the
  sign-in since, or the remote's address, the commit form and the row say what the next commit
  would carry and offer *Use … again*, and the bar reads *Wrong account*.
- **A repository that names its own way to sign in.** Atlas starts no such program. Where it
  is `ssh` with a key in the one form Atlas writes, and nothing else, *Use this key* accepts
  it for that repository. While the key's file is gone, or others on the computer can open it so
  that `ssh` skips it, Fetch, Pull and Push start nothing. A submodule needs its own choice;
  the parent's Fetch runs with what was accepted for that folder.
- **Settings › Git accounts** lists, adds, edits and removes them. That changes no
  repository: each keeps its lines until an account is chosen there again.

The `gh` command keeps an active account of its own, which Atlas neither reads nor changes.
Not built yet: making a key, checking the connection, and proposing an account for the next
repository of the same owner.

### Auto-pull

A switch at the bar's right end brings new commits of `origin`'s default branch into
the local one by itself. It is off until a person switches it on, for one repository,
and carries the branch's own name: *Auto-pull main*. A repository without `origin`
does not show it.

- **On**, Atlas asks `origin` at once, or once the last Fetch is 10 minutes old, and
  then every 10 minutes while Atlas runs, with its window open or closed. It only fast-forwards: it never pushes, merges, prunes
  or discards. The branch the person is on never changes, unless it is that one.
- **It waits**, and the bar says for what: an unfinished merge or rebase, commits
  that are not pushed, any uncommitted file, a file in the way, a Claude Code session
  at work in that folder, or a change less than two minutes old. Other agents are
  not seen before they save a file. With *Session status* off in Settings, Claude Code is not seen
  either, and the panel and the switch's hint say so. While it waits it looks again each minute
  without the network.
- **The panel**, by a press on the state, says what ends the wait, since when it lasts
  once that is an hour, and the last moves. Where the branch is open in another
  folder it names that folder, because Pull, Commit and Stash act on the open one. A
  press on a move opens the commit the branch stood on before.
- **A commit does not end the wait** for uncommitted files: the branch then has a commit
  that `origin` lacks, and only a Pull joins the two. A stash ends it.
- **Signing in** never asks through Atlas: Git is told that nobody is there to answer.
  A program of the person's own that ignores this, such as an SSH agent that wants each
  use approved, can still show its own window.
- **It needs the person** when `origin` refuses the sign-in or a move failed. The bar
  says so in amber and Needs you has a row, for the open folder's repository. A wait
  that only the person can end gets a row too, once it has held for an hour and the
  oldest commit that waits is older than a day.
- **Check again**, in the panel after a refused sign-in or an ask that failed, asks
  `origin` whatever branch is open. After a refused sign-in nothing is asked until
  this press, or until a Fetch, Pull or Push reaches `origin`.
- **On a disk that takes `Main` and `main` for one name**, a folder on `Main` gets no
  commits, since its files would stay behind: the panel names the folder and the
  `git checkout` that ends it.
- **What cannot be switched on** says why: no local default branch, one that does not
  follow `origin`, or none on `origin` at the last fetch.
- **A press never waits for it**: Fetch, Pull and Push end an automatic check.

Each move is written to the act log before it is made. Settings lists the fetch among
what leaves the computer. The rules are in `src-tauri/crates/git-auto-pull/`.

## The sidebar

Four parts from top to bottom, each on its own ground: where the person stands, the
places of the page, the branches by what needs the person, and the names looked for
less often.

- **The band** names the checked-out branch, which has no row below, and how many of
  its commits the default branch does not have; for the default branch that is its
  distance from the remote's. When an agent waits or works on it, that comes first. A
  press opens the list of branches. On no branch it shows the short commit and says so.
- **Places**: Changes with its number of files, History, [Agent changes](#agent-changes) once
  an agent of a task changed something, [GitHub](#github) where `origin`
  names it, and Ontology,
  called *Documents* in a folder without concepts and left out for one without
  documents. A plain arrival opens Changes when a file is uncommitted, else
  History; the next one opens what was left. The address names every place:
  `?tab=changes`, `history`, `agents`, `github` or `ontology`, and `?at=branch:<name>`, `remote:`,
  `tag:`, `stash:<commit>` or `worktree:<folder>`. `?commit=<hash>` alone opens
  History, and an address that names something gone falls back to a plain arrival; of a commit
  this repository does not hold, a line over the list says so.
  History stays lit while the checked-out branch's own commits are open.
- **Branches**, each once, with the time of its last commit:
  1. those with an agent, two lines high: waiting for the person, then working. Five are
     shown, and *Show 3 more* unfolds the others. An agent that only stands open is not
     said here;
  2. the default branch, the one `origin/HEAD` names, else `main` or `master`;
  3. *Not merged yet*, the newest commit first: ten, and the others folded. At its right
     end each says how many commits it has that the default branch lacks, and the hint of
     the group names that branch, such as `origin/main`. One whose commits Git
     could not count stays here;
  4. *In use in other worktrees*, merged or not, folded at first;
  5. *Merged*: the default branch has every commit. Folded at first when there are more
     than five. Its press *Choose to delete…* is under
     [Branches and stashes](#branches-and-stashes);
  6. *Merged as new commits*: the default branch has their changes as commits of its own, as
     *Squash and merge* and *Rebase and merge* on GitHub leave them. Over such a branch's
     commits the head names the commit it landed with, and a press opens it. None of them is
     offered for deletion, since their own commits are in no other branch, nor for a merge,
     which would bring the same changes again. Git is asked for each newest commit once, after
     the counts, and again once the default branch moved. History draws no line for them, as it
     draws the open branches. A later commit on the branch, or a
     revert of its work in the default branch, puts it back under *Not merged yet*.

  An empty group is not drawn. The counts come after the names, in one read of Git for
  the whole list: until then, and without a default branch, all stand in
  one list. The order changes at once, never while the pointer moves over it. A name
  too long for its row is cut in its middle; its hint says it whole, with the
  worktree that has the branch open and the commits to pull as of the last fetch.
- **Agents.** Atlas sees Claude Code alone, on macOS, with the list of sessions
  switched on, so a branch that says nothing may still have one. Of several sessions
  on a branch the most pressing one is said.
- **Changing.** Where a file of a worktree changed in the last two minutes, its branch
  wears a moving dot and says *Changing*, there and in History, whatever program wrote
  it: another agent, a terminal or the person. It keeps its place, in a
  folded group too. History's dot stands still while the sidebar moves one. An agent seen
  working or waiting there says so instead. At the head of the sidebar what the branch
  itself has to say comes first, and *Changing* gives way to it. It follows Work's *Watch file changes* switch, on
  macOS, and it goes on beside a terminal that has the
  keyboard. Nothing is watched once other windows hide all of Atlas,
  or while Ontology is open.
- **A field** over the branches finds a branch, a tag, a stash or a worktree by name,
  once there are more than eight branches and tags. What it finds stands flat, out of
  every fold, the checked-out branch too. Enter opens the first one and Escape clears
  the field.
- **The foot** holds Remotes, Tags, Stashes, Worktrees and Submodules, folded, each
  with its number. It is always in view: an unfolded one scrolls inside its own room,
  and the branches give theirs up first. Stashes always stands; the others are left
  out at none, and Worktrees when this folder is the only one.
- At most 1,000 branches and tags are read, and 200 of each other kind; a line
  under them says how many more there are.
- Its rows are one stop of the keyboard: Up and Down move through all parts, Right
  and Left unfold and fold, Enter opens.
- A press at the right end of the band folds the sidebar and brings it back: while it is
  folded the band stands on over the list, with the press where it was. In a window under
  1360 it starts folded, and the press brings the sidebar over the list until something is
  chosen, Escape is pressed or the page beside it is. Its places, such as Changes, History
  and GitHub, then stand side by side over the list, each with its number, one press away and
  in the same spot whichever is open. Each keeps its whole name at every width, and what the
  list has no room for stands on a second line. A branch, a tag, a stash or a worktree has its own
  head there instead. The search for a commit is then an icon in that line and opens over it.

**A press on a name reads and changes nothing on disk.** A branch, a remote's
branch, a tag or a worktree opens its commits under a head that names it and says
how many of its commits the default branch does not have, whether an agent waits or
works there, and in which folder the branch is open. A stash opens its files, new ones included, with when and on which
branch it was made. A submodule opens nothing: its path and the commit it is set
to stand in the row.

## Branches and stashes

- **The list under the branch's name** holds a field, the checked-out branch, the
  others with the newest commit first, and under *Branches used in other folders*
  those another worktree has open. Typing narrows it; Enter switches to the marked
  one, or opens to read the checked-out one or one that is open elsewhere, and Escape
  returns to the name. Back closes the list, and the panel of *New branch*, and leaves
  the page as it is.
- **Switch** stands in the head over a branch's commits. With nothing uncommitted
  it goes at once. Otherwise it asks once, in the middle of the window, with those
  files, their folders and the lines changed in each, and the branch left and the one
  gone to; the page behind stays readable. More than eight files scroll, by the keyboard too.
  *Bring them* leaves them as they are, uncommitted, and *Stash* puts them aside
  first, and *Go back* takes them out again. A remote's branch is made in this folder under its own name.
- **A file in the way.** Where the other branch would write over uncommitted files
  they are named and only Stash is offered. So is a deleted file that the other branch has
  with another text, which Git would write again without a word. Where no stash would keep them as they
  are, because Git ignores them for example, nothing is offered and nothing changes; a
  press on a file it names opens that file in Changes, unless Git ignores it.
  Where only a stash would change them, only bringing them is offered. Files that
  another program saves during the press stop it: they are named, with *See the
  files* and *Switch again*, which asks anew.
- **The menu of a row.** `•••` stands on the row under the pointer, in the sidebar and in
  History; a right click and Shift+F10 open the same menu. For a branch it holds *Switch*,
  *Merge*, *New branch…* and *Rename…*, for a tag and a worktree *New branch…*, and for a commit
  *New branch…*, which starts there, and *Copy hash*.
- **Merge** brings a branch, or a remote's, into the checked-out one and into no
  other. There are three ways to it, and each only asks: drag the branch's row, of the
  sidebar or of the tree, onto the band of the checked-out branch; press *Merge* in the
  head over its commits; or choose it in the row's menu. A drag
  begins once the pointer has moved a few pixels with the button held; Escape, a drop
  elsewhere and leaving the window end it with nothing done. A branch that cannot be
  merged says why in the band, before the drop.
  - The window names both branches, the commits and files that come in, and the files
    that would conflict. *Merge and fix conflicts* stops at those in Changes. Files that a
    program of the person's Git settings merges are named, since nobody can foresee them.
    With uncommitted files in the way, a deleted one that the merge would write again among them, a setting Atlas cannot foresee or no name for the
    commit, there is no Merge press and the reason stands in its place.
  - While Git works the window has *Stop*, which ends it as a commit is ended.
  - After it the checked-out branch's heading says *Merged*, with *Undo merge*. The press
    is left out where another act followed or a remote has the merge, and the heading's
    hint says why. It is offered until the branch moves on or Atlas closes.
  - Where Git gives a merge up, or could not write a file, a notice names the files and
    where their text from before is kept. Edits that are only in a stash open it, with Pop.
    Files Git left behind stand apart from those that changed meanwhile, which may be
    somebody's work. *Nothing changed* is said only where a comparison showed it. After an
    undoing, the notice names each file that did not go back, or says that nobody could
    look. A merge that landed on another branch, as another program had switched, names it.
  - What an earlier merge wrote, and a cut-off or an undoing left in the way, is named as
    its leftover, not as a file to commit. *Check again* also counts the uncommitted files
    anew. Edits that only a commit holds are first put in Stashes, by a press that says so
    and merges nothing; the window then looks again and offers the merge.
- **New branch** opens one panel under its press in the bar, also from `+` beside
  *Branches*, from a row's menu and by Shift+Command+B.
  - The field begins with what the repository's own branches begin with, such as `feat/`,
    the one with the newest commit first; another one can be chosen, typed out or taken away. A blank
    becomes a hyphen while it is typed. A name that is taken is said under the field.
  - Under it a small drawing says what the press will do: the new branch in the colour of
    the checked-out one, the uncommitted files that come along by name, and the branch and
    commit it starts from. A press on the start opens the list of branches. From another
    commit than the checked-out one the next window asks what happens to the files, and
    *Cancel* there gives the panel back with its name.
  - Before the first commit there is nothing to start from: the press says to make it first.
  - *Create in a new worktree…* opens the window of a new worktree with the name and the
    start filled in. While an agent works in this folder it is the panel's own act.
- **Rename**, in a branch's menu, in that of the checked-out branch's name over the
  sidebar, and at the foot of the list under it, opens one small window with the name in a
  field and the part after the last slash marked. A name that is taken or that Git does not
  allow is said under the field. The branch keeps its commits, its log and its settings, and
  no file changes. A branch on the remote keeps its old name: this one stops following it, as
  Push sends only to a branch of the same name, and the next Push makes the new one there. A pull request
  opened from the old one does not get those commits. A card then gives both names, with
  *Undo*, which also follows the remote's branch again; it goes with the next act. A branch that another worktree has
  open cannot be renamed here, nor one with a rebase under way; the menu or the window says so.
- **Choose to delete…**, beside *Merged* in the sidebar, asks once: every merged branch
  is listed, and the press says how many go. All are ticked but those a person most likely
  keeps: a long-lived name such as `develop`, and a branch on the newest commit of the
  default branch, which was most likely just made. The question names what they were
  measured against: the default branch as last fetched, `origin/main`, or the local `main`
  where there is no remote or `main` is ahead of it. Only names on this computer go, and
  those on the remote stay. Git looks again at the press: a branch that moved, that a
  worktree uses or rebases, that has commits the default branch lacks, that Git holds a
  lock on, or that is the default branch stays and is named with its reason. On a disk that
  folds letter case, names are compared without it. A card then says how many can be
  brought back, those of earlier presses included until it is closed. Its *Undo* makes each
  again at its commit, with what it followed; one whose name is in use or whose commit Git
  has thrown away is named, and the others come back. An agent at work in the folder holds
  neither back, since no file changes; another act of Git does, and the question says so.
- **Stash** puts every uncommitted file aside, new ones included and ignored ones
  not, under the branch's name. **Pop** brings them back. **Delete** asks first; a
  deleted stash stays in its section, in a quieter ink, and can be put back until
  Atlas closes. A Pop names the files that may have other bytes than before, where
  the rules for line ends or filters changed, and says why a stash is still on the
  list. It never says that all is as it was: nobody can prove that.
- **A stash that was cut off**, by a crash for example. Atlas looks once for each
  repository after a start, when this page first has it open
  (`src/widgets/git-repository/model/found-aside.ts`), and each of these acts looks
  for itself. What it finds goes back, and a notice under the bar names the
  files in their places, those beside another file, those still kept in
  `.atlas-set-aside/` and the stash that holds the changes. It stays until it is
  closed. An act that found something did nothing else; the same press goes on.
- **Another Atlas at work** in the repository, or a lock file that cannot be used, is
  said on the line under the bar, and nothing has changed.
- **What it came to** stands in the head of what the act opened, with the way back:
  *Go back* returns to the branch before and to its files, *Stash again* undoes a Pop.
  A Pop is told in the row over the files. The answer stands until Git does
  something else, also after another place or another screen was open. Whenever a
  stash was made, it is opened with Pop, also when the switch after it did not
  happen, with the reason, or when nobody can tell whether it did: then only what
  was read again is said.
- **A commit left on no branch** by a switch keeps a row over the
  branches, with *New branch*, until a branch is made at it or Atlas closes.
- **An agent in this folder.** While a Claude Code session works or waits for an
  answer in the open folder's own worktree, Switch, New branch, Stash and Pop change
  nothing and say why. One that is open and idle is named in the question. A session
  in another worktree holds nothing back; its branch's head leads to it in Work.
- A `post-checkout` hook is not run, and the head says so.
- Each refusal says in its own words what stands against the act and names the files,
  the branch or the folder; nothing has changed then. The acts and their refusals are
  in `src-tauri/crates/branch-acts/`.

## Changes

The list holds the commit form and the uncommitted files. The page reads every
changed file in one scroll, in the order of
the list: what was changed first, then what is new, so an agent's new files do
not bury an edit. In both, conflicts, the open folder's documents, then the
other files by folder. A row says the last part of its folder beside its name, and
one row over them ticks them all, with their number and their lines. The list and the reading follow each other. Up and Down
move through the list, Enter goes to a file's lines, Escape comes back. Another
screen and back finds the same line being read, also in an open past commit.

On a page under 840px (the agent panel beside it) the lines and the commit
row stay, and the title bar's **Files** or **Commits** button brings the list
in their place; a press on a row brings the lines back. The branch is cut in
its middle, never away. Every press of the bar keeps its place and its count, under 704
as an icon alone, and an answer stands on the line under the bar. Every place folds the
same way.

With nothing to commit the list names the last commit and the page shows it; a
press on its row opens it in History.

A document's row leads with its name on the map, in the reader's language, and
its file name stands beside it.

Over a list of more than eight files a field finds files by path, file name or
document name, and **Documents only** keeps the open folder's documents.
Narrowing changes no tick. While it is on, the box over the list acts on the
files in view, and **Select only these 2** ticks those and unticks every other;
a file that starts unticked is not among them unless it was ticked by itself.
A commit ends the narrowing.

The page reads again on arrival, when the window comes to the front, after each
act, and while any of it is in sight when something in the worktree changed. It asks every two seconds
whether anything did (`work_status_open_worktree`: stats of Git's own files and macOS's
file-change notices, no Git process) and reads at most once in ten seconds, a slow repository less
often. With nothing told it reads once a minute, because macOS can drop a notice; where nobody
watches (another system, the File changes switch off, a watcher that reported an error) it reads
every ten seconds, and for ten minutes after a read found a changed file no notice told of. A push or a merge made in a terminal brings the bar with it. If a read fails, the last list stays with its time. While another Git
holds the repository's lock the page waits, and after ten minutes it names the
lock file. It never deletes one.

A file is one row, also when Git and the disk spell its name differently: a
Korean name with its letters composed or apart, or `Note.txt` and `note.txt`.
Git can call such a file new, changed or not. Atlas asks the disk whether the two
names find one file, so on a disk that keeps two files there, both have a row.
The rules are in `src-tauri/crates/shown-changes/src/held_files.rs`.

Limits a person can meet:

- The list shows 5,000 files. Commit those to see the rest.
- A file with more than 1,000 changed lines starts folded and shows 3,000 at
  most. The rest is in the editor.
- A document is shown as its Markdown source here, not as a page.
- A file whose name says it may hold a secret is listed and never read.
- A character that shows nothing, such as a zero-width space, is drawn as its number (`U+200B`).

### Secrets in shown code

A copy of an `.env` may have any name, so a secret written out in a line is drawn as `••••` and the
rest of the line stays: the value given to a name such as `DB_PASSWORD` or `apiKey`, a token known by
its shape, a password in an address, and a private key. This holds in the changed lines here, both
sides of a stopped merge, a file opened in [Work](./work-status.md), [Review](./change-briefing.md)'s
patches, the code reader and the diffs a recheck sends to an agent. Two different secrets look the
same, so a line can stand as removed and added with one text.

It is no proof. Code gives secret names to values that are none, so `password: swordfish` without
quotes stays, as nothing tells it from a type. The files themselves, and what a commit takes, are
never changed by it.

### Which files a commit takes

Every file starts ticked, with these exceptions, each marked on its row:

- its name says it may hold secrets;
- only part of it is staged; ticking it commits the whole file;
- it is over 50 MB.

If anything is already staged, only wholly staged files start ticked. Once the
person has begun to choose, a new file arrives unticked. A file the person
unticked stays out until they tick it or Atlas closes, also when it leaves the
list and comes back. *Select all* leaves the exceptions out.

Some files have no tick, and the row says why: a file in conflict, one removed
from Git but kept on disk, a repository inside this one, a file with a filter
only this repository names (below), a rename that changes only letter case, a
second name Git holds for one file, and an edit Git was told not to look at. A
terminal can commit most of these.

### Commit

A tick is for the whole file. The hint of a changed text file's tick says so, in
the list and over its lines, and names `git commit -p` for a part of it.

**A commit holds exactly the files the person ticked, as they were shown.**
A subject is needed; a description is optional. *Commit and push* sends the
branch afterwards.

- If a ticked file or the branch changed after it was shown, nothing is
  committed and the page says which. A file whose lines Atlas could not read
  counts as changed until they are read; that is tried again by itself.
- What was staged and not ticked stays staged.
- The repository's commit hooks run, with the time they have taken and *Stop*.
  They have no time limit.
- When a hook or another program changed a file or added one while the commit
  was made, the page names it. *Commit and push* then does not push until the
  person has looked and pressed Push, and Push in the bar waits until the page
  has named it.
- What a commit came to stands first, over whatever changed since, and *View
  commit* opens it in History. On another branch it is not said.
- A file that the person's own act changed, a Pull, a switch or a stash for example, is
  shown anew by itself. So is a file in conflict, however often it is saved.
- A refused commit shows the last lines the hook, the signing program or Git
  printed. What may be a secret in them is `••••`, as in every refusal that shows
  Git's words: a push, a pull, a fetch, a merge, a worktree's set-up. The words in
  the form stay.

There is no commit during a merge, rebase or the like, or with no branch checked
out; the page says so.

**One change at a time.** Atlas changes a repository, with all its worktrees, in
turns: a Pull pressed while a commit's hooks run starts when the commit ends. A
press that waits says so at once and names what goes first: a commit, a pull, a
fix, a cleanup of worktrees. After 30 seconds it gives up and says that Atlas is
still making another change; the message and the chosen files stay. *Stop* ends a
commit while others wait for it, and one that waits itself, at once.

A commit never waits for a remote. Fetch, Pull and Push take turns among
themselves, with a change of the remote's address, with a cleanup of worktrees and
with the deletion of a fix, and connect once per press. Pull receives first, then waits its turn and merges what it received; if
the branch or its upstream was changed in between, it merges nothing and says so.
Git's own locks keep a commit and a fetch or a push beside it apart.

A quit waits three seconds for a change under way. A commit whose hook runs longer
is stopped as *Stop* does it, and its hook with it: nothing goes on after Atlas.

**Name and email.** The form says whom the commit is by when one is missing,
when this repository sets its own, or when none of its last 200 commits carries
that address. That line stays under whatever the last press came to while files
are ticked. *Change* writes both into this repository's settings, where
terminals and agents use them too, and *Undo* takes that back. The global
settings are never written.

### Discard and Put back

Discard asks first, under the file's own heading.

| The file | What Discard does | The way back |
|---|---|---|
| Changed | The last commit's version returns | *Put back*, until Atlas closes |
| New | It goes to the Trash | The Trash |
| Renamed | The old name returns, the new file goes to the Trash | The Trash |
| Deleted | It returns as committed | *Delete again*, until Atlas closes |

Atlas keeps the discarded text in memory, 8 MB in all, and writes it nowhere.
A file that does not fit goes to the Trash instead, or the question says that it
cannot be recovered. *Put back* writes only where nothing newer stands;
otherwise the kept text can be copied, except a secret file's. Discard waits
while a merge or rebase is unfinished and when the staged text differs from the
file. A file in conflict, a repository inside this one, a file with a filter
only this repository names and a second name Git holds for one file have no
Discard: the last would put the file itself in the Trash. The Trash works on
macOS; elsewhere the page shows the file in its folder.

## History

A row is one line that begins with the time. Then come the lines of the branches with the
commit's place on them, the names on the commit (where the remote stands, its tags, where it was
deployed), what it did as it was written, and at the end its short hash. Another person's name
has a column of its own before the hash, where the list is wide, and stands after the sentence
where it is not; the sentence is cut before it. The pull request's number is on the
opened commit. At the top no line names today, which stands over the times beside the name of the
checked-out branch. Each older day has a line of its own over its first commit. A commit out of
its day's order, as on another branch, says its month and day in place of the time; a hover on
either says the whole date. Under such a branch, or what an opened merge brought, the next commit
that says a time has the name of its day over it once more, today too.

The list has the whole page until a commit is opened. A press on a commit
opens it beside the list; its cross, or Escape, closes it and gives the list the page back.
Beside it a row leaves out the type, the hash and the author, who stays in what a screen
reader says and is drawn where a search found the commit by that name; one name stands for all that are on a
commit, with the number of the others. Nothing else moves.
Coming back to the screen finds a commit that was open still open.

Without a search, History draws the repository's branches. The checked-out branch
stands on top with its own line in the accent, the default branch under it, and one
curve joins the two where they part. Every other open branch with commits of its
own is one row over the commit it leaves from: its name, and under it its newest commit.
Each has a colour of its own, the same on its line, its name, its mark in the sidebar and, faintly,
on the ground under its name and its commits, so that where a branch begins and ends is seen; the
default branch has no ground. It keeps that colour while Atlas is open; a tag has a shape of its own. Where an agent works on a branch, its
mark stands over the newest commit, where the next one will come, and a branch without a commit
of its own is drawn while an agent is at it. A ring says that opening the row shows more commits, a dot that it
does not. The number of its commits stands right after a branch's name; a press on it, on a
merge's chevron, or Right and Left opens the branch or the merge in place to eight commits, with a row for the others. Of more than four branches at one commit three
stand and a row brings the rest. Branches whose start is on neither line, or was not
found, stand under a short heading of their own after the default branch's first 30
commits; its older ones follow as the list is scrolled.

A checked-out branch with nothing of its own says which branch has all its
commits, and its line leads to the commit it stands on. A branch that lies wholly in another
says so on its own page. What was opened, the open commit and the place in the list are
there again after leaving, and an answer that differs moves no row being read.

A search, a branch chosen in the sidebar, and a repository whose tree cannot be
read show one plain list of the same rows, which the rest of this section describes.

What landed on the checked-out branch, newest first, 200 commits at a time: its own
commits and the merges into it. A merge that brought
more than one commit has a chevron, shown on hover, on focus and while it is
open, and opens in place to them, by a press or with Right and Left. A merge GitHub
names after its branch is called by its pull request's title.

Where the branch left the default one, a line in the list says that everything from
there on is in that branch too. Above it stand the branch's own commits, beside
a line that ends there. A search, a branch that never left and one that shares nothing have no such
line. When Git takes long to find the place, the line waits until it moves no row in view.

While the list is scrolled, one line at its top keeps saying which older day the first
row in view is of, or which merge brought it.

Search looks in the message, the author and the hash of every commit, those a
merge brought included, not in file names. In History it looks through every branch,
here and on a remote; with a branch chosen, through that one. The older days stay over what was found,
and the line over the first row says how many there are; a row whose title does not hold the searched
words shows after it what does. A commit that is the whole of a merge also
found is listed once. Enter opens the first one found and Down goes on to the
list. When the search is cleared, the list shows the commit opened from it, or where it
stood before.

Each commit opened is a step Back returns from, to the one before, and so is each
place of the sidebar; its row comes into view again, and it is read on
from where it was left. The address names it (`?commit=<hash>`). Coming to the
screen from the rail gives back the place and the commit that were open last.
The commits of another branch, a tag or a worktree are read the same way.

An opened commit is a page of its own beside the list: what it did, on one line under it its kind
and scope, who made it and under which email, when, its pull request and its hash, then its reason. Under a line stand
its files against its first parent, each in a box of its own. A press on a file's heading folds its
lines away and brings them back, in Changes and in a stash too; one press beside the number of files
does so for all of them.
Lines from before lie darker than the page in quiet letters, lines of now lie over it. A merge without words of
its own shows those of the one commit it brought; one that brought more says
how many and lists them on a press, each a press away. A long reason shows its
beginning, and the rest on a press. The short hash copies the whole one. From two files on, the files
stand in their folders beside the lines, or on a page under 1160 behind one row over them, with their counts and a field that finds
one by name; the heading pinned at the top says which file of how many it is and steps
to the one before or after, in Changes and in a stash too. Where the page
is too narrow for both they are one line that opens over the lines. Code is inked
by its syntax, more quietly than the change itself.

The commit closes once the branch no longer has it, as after an amend in a
terminal, but not while no branch is checked out, as during a bisect.
The newest one, once a person opens it, also says how to take it back and keep its
changes, unless it is a merge, the first commit, or not known to be unpushed.

## GitHub

Which commits passed CI and how far each deployment has come, for a repository whose
`origin` is on `github.com`. It is about the person's own commits: the default branch,
their branches and what is deployed. Atlas does not sign in, so only a public repository
has an answer.

- **Keep up to date** is a switch for this one repository, off until a person presses it.
  While it is on and any place of Git shows the repository in a window that is not hidden,
  Atlas asks by itself: the runs every 2 minutes while one goes and every 10 otherwise,
  soon after a push from Atlas, the jobs of the runs that stand open, and the deployments
  with whether they arrived. One request at a time, spread over what GitHub answers in an
  hour, of which the last 12 stay for presses; while GitHub does not say what is left, at
  most one in 75 seconds. Before the first answer the page says when Atlas asks, and *Ask
  now* asks sooner. A repository GitHub does not show is left alone for an hour, or until
  a press is answered; a single run or deployment it does not show holds only itself back.
  Leaving Git or hiding the window stops it, and so does *Off* for a request still waiting
  for its turn. Another `origin` needs a new press.
- **Without it, it asks on a press alone.** *Ask once* or *Ask now* is one request, the jobs
  of one run another, *Ask how far it is deployed* another, and whether a deployment arrived
  one for each environment on that commit. A press that asks says so in its hint, with the
  questions left this hour once GitHub told. Arriving, coming back and opening a commit ask
  nothing; only a press on a branch whose run failed, waits or goes on asks for that run's
  jobs too. A request sends the repository's name, this computer's internet address and the
  Atlas version. The answers stand until Atlas quits and are never written to disk.
- **The figure** says first whether the newest commit of the default branch passed CI. Beside
  that stand its newest commits, as many as fit, at most 36, the newest at the right, each
  with its state by shape and ink. A dot is a commit that GitHub ran nothing for, that was not
  asked for, or that the answer says too little of; a hover says which.
- **Environments** have a row each under it, on the same axis: a line to the commit that was
  sent there, and after it a press that says how many commits are not deployed yet. Those on one
  commit share a row, and the one that lacks most is first. The press lists exactly those commits
  at the end of the page, in the rows of [History](#history), read from Git on this computer. The
  first such list stands open at arrival. Where the commit is older than the line, the press
  takes the whole axis. One outside the branch says so, and one whose deployment goes on or
  failed says that.
- **CI by branch**: a row a branch under the days, by the start of its newest run, without the
  default branch. A row says its state where that is not *passed* and when newer commits here were
  not checked, and names the owner of a fork, which never counts for the figure. Five that passed
  are shown, the others behind a press.
- **An opened commit** shows its deployments and its runs over its files, here and in
  History, with when GitHub was asked. A run that failed, waits or goes on stands first and
  open; those that passed are one row with their number, which a press unfolds. Opening the
  commit asks nothing: a run whose jobs are not known yet offers *Show the failed step*. Once they are
  known, it shows the job that failed or goes on with its step, a bar with a part for each step
  where there are at most 30, and how many other jobs passed or were skipped. The log is on
  GitHub, where a press leads. What goes on is drawn as of the moment it was seen, without
  anything that moves.
- **History** says on a commit's line, in place of its dot, what CI said, once GitHub was asked,
  and before its sentence where it was deployed.
- **Without an answer** the page says which it is: a limit with the time it ends, a
  repository GitHub does not show, no connection, or an `origin` that is elsewhere. An
  answer from before stays under that notice. Atlas tries again by itself only where the
  switch is on, and after a limit not before the time GitHub gave.
- The sidebar counts the branches that wait for a person and those that failed.

## Agent changes

What each request to an agent of a task changed in this repository, whether a tool or a
command wrote it, kept for 14 days. The list groups the requests by ticket, by task or by
agent; under it stands what was taken back here. A press on a group or on one request
opens its files with their changed lines. In Work the same undo stands under the
[changed files](./work-status.md#tasks-handed-to-an-agent) of a task, for that task alone.

**Undo** first shows what it would do, file by file: the lines that go, the files that
are deleted or made again, and those that stay, with the reason. The next press does
that and no more:

- What the person or another agent wrote since stays. Where they changed the same lines,
  the whole file is left as it is and names the request that is in the way; undoing that
  one's group too takes both back.
- A file that another agent or task left with the same text stays, here and in every other
  folder of the repository, whichever of them is undone and even when both are. Once their
  branches are merged nobody can tell whose text stands there. The window names the other
  agent and its request; whoever does not need the text changes or deletes the file by hand.
- Nothing is committed and no history is rewritten. What was undone stands uncommitted in the folder it was undone
  in: in Changes for the open one, else the answer names the folder and leads to its task in Work.
- It works in the folder the agent worked in or, once that is gone or on a tick, in the
  open one, so work that was merged or squashed can be taken back too. What is undone is
  read from the files of that folder: a change that Git brought back can be undone again.
- It touches nothing that is staged. Where the staged text is still the one from before, the
  answer names the files, since a commit would hold that.
- A file that holds the text of one whose name looks secret is left and named: Atlas keeps no
  copy of that, so nothing could bring it back.
- A file that changed after it was shown is left and named. While an agent works in the
  folder, or a merge is not finished, nothing is changed.
- **Bring back** undoes an undo in the same way. The undo is written down before the first
  file changes, so one that a crash cut short can be brought back or finished too.

A request belongs to the ticket whose branch it worked on, the last one begun by then.

What is left out is named under the request, and stays as it is:

- a file changed while two agents ran commands in one folder, or while nobody can say
  whether the agent or the person wrote it: between two keys in the terminal that may each
  have answered its question, after such a key that went before Atlas had looked, before Atlas
  had looked at all, while a command was announced that Atlas never heard to end (a rule or a
  hook stopped it, or the turn was interrupted), or as the agent brought it back from a stash;
- on a Mac, a file that another program than the agent wrote last, as an editor in which the person
  saved while a command ran. macOS does not tell every editor from Atlas, so the question before an
  undo still asks the person to look. What a command wrote through a container, or a helper that
  already ran, has another mark too and stays;
- a file that another agent or task had left with the same text before, with the name of that
  agent and its request. Once the earlier request is past its 14 days the file is named
  without them, and stays all the same. A request is taken for the only writer of a text
  where nothing that is kept tells of another: one that is past its days, or one that an
  Atlas before this rule had already named as not told apart;
- a whole copy that the agent made of a file with uncommitted words of the person or of
  another agent, as `cp notes.md notes.bak` does: it may be the last place of them. A file
  that the agent moved goes back to where it was, and stays where it cannot;
- a file that the agent fetched from a stash or a branch, once that is dropped or deleted;
- a file that was in the folder before and only now shows in Git, as when the agent
  rewrites `.gitignore`. It is not copied;
- how many commands Atlas could not look at in time, whose changes may be missing;
- how many files may hold a secret, by their name or because the text of such a file stands
  in them, and how many came with a pull or a switch.

While an agent asks in the terminal whether it may write, a key that may be the answer waits for
a look at the folder, a quarter of a second at the most. What the person wrote before it stays
theirs, and what the call writes after the last such key can be undone. What they save while
the key waits is named, and stays. Of words typed beside an answer, or while the command
already runs, only the first three letters and each Return wait. In a folder where a look
takes longer no key waits, and what changed until the look was done is named.

A file Git ignores and one over 8 MB are never copied, and nothing outside the folder is
seen. So a copy that the agent makes of an ignored file counts as its own, and so does an
ignored file that it moves over another one; *Bring back* returns both. **What the person saves
in the folder while a command of the agent runs counts as the agent's**: nothing on the disk
tells the two apart. The page says so, the lines are shown before the press, and *Bring back*
returns them. What they save while the agent waits for their answer stays theirs. Only the
agent a task starts with is seen, which is Claude Code today, and neither one opened in a tab
nor work from before this place. Whether the code still builds once the lines are out, the
tests say.

## An unfinished merge

A merge can stop halfway, after a Pull or in a terminal. The band of the branch names it,
and in the form's place Changes says what goes into which branch and how many
files are left to resolve.

- **A text** shows both sides of each conflict with their line numbers. The
  person keeps the wanted lines in an editor and deletes the marks; once saved,
  the file shows as resolved, with its changes against this branch.
- **A picture, or a file one side deleted,** is resolved by choosing a side.
- **The person's other changes** are listed under the merge's own files. Each row
  says whether it goes into the merge, which it does once it is staged.
- **Finish merge** makes the merge's commit from everything staged and the
  resolved files, and names the staged files that are not the merge's. One staged
  after the page was read stops the press once, with its name in view. It refuses
  while a file still holds conflict marks. Hooks run as for any commit.
- **Abort merge** goes back to before the merge. It first names the files whose
  edits go: those in conflicted files are lost, later edits to the other files
  can be put back until Atlas closes. If Git stops halfway, the page names every
  file that is not as it was. With a Git older than 2.38, or several branches
  merged at once, the page gives the command for a terminal instead.

A rebase, cherry-pick, revert or bisect is named with its conflicts and the
commands that go on or stop, to copy; those run in a terminal.

## Ontology

It reads the same repository through the open folder's documents.
`/git/?tab=ontology` opens it. It commits nothing.

`/git/?document=<slug>` opens Changes with that document of the open folder
chosen among the changed files, then drops the name from the address. A document
with nothing to commit opens the files as they are.

- **Timeline.** Commits only on the remote, changes not committed, commits only
  on this computer, then those on both. Ten are read at a time, and the last row
  says whether older ones exist.
- **A step by concept or by file.** The changed document is shown whole, with
  added and removed lines marked in place. The folder's README is a file, never
  a concept.
- **One document's history.** The other commits that changed it are listed under
  it. Pressing one opens that commit on the same document.
- **Merged worktrees.** One line opens the Worktrees of Work.

### Restoring one document

*Restore this version* puts one document back as it was in the commit being
read. The result is an uncommitted change, unless it is the last committed text:
then the page says that there is nothing to commit. When the document already
has that text, the page says so. Both times the commit stays open. *Discard* puts one document back as
the last commit has it. Both hold the text they replace as Discard in
Changes does: *Put back* stands beside the result, and the text is listed
under the files that can be put back. With no room for it, nothing is replaced
until the person agrees that it goes to the Trash, or is lost where there is
none. The same question comes where the Git folder lies on another disk than
the files, since nothing can be held there. Text that was staged comes back
unstaged, and *Put back* says so.

Both leave a document alone when it changed since the page read it, while a
merge or the like is unfinished, when the document is in conflict, and when Git
was told not to look at it. Restore also refuses a version with another `uid` or
`slug`, since other documents link to the present one. The reason is in
`docs/records/decisions/2026-09-19-record-screen-restores-one-document-*.md`.

## Files a repository's own filter covers

Git can pass a file through a program when it stores or writes it, to encrypt
it for example. Atlas does not run such a program when only the repository's
own settings name it, because a planted one could be anything. A filter in the
person's global settings runs as in a terminal. So, for the first kind:

- the file has no tick, and the other files can be committed;
- Restore, Discard and a Pull that would write such a file are refused before
  anything changes, with the file's name;
- a hook that compares such a file can stop a commit in Atlas; a terminal
  commits it;
- when Git cannot tell whether such a document changed, Ontology says it
  was not compared instead of calling it changed.

A scheduled recheck, a workaround fix and Work's worktree cleanup follow the
same rule. The one check is `src-tauri/crates/hardened-git/src/replaced_filters.rs`.

## What writes, and when

Opening the page only reads. Everything that changes a file, a commit, a setting
or the remote is one press by the person, with two exceptions. A Discard or Put
back that was cut off, by a crash for example, is finished at the next visit: the
file is back or in the list of files that can be put back. And
[Auto-pull](#auto-pull), where a person switched it on, moves the default branch forward.
The copies behind [Agent changes](#agent-changes) lie in Atlas's own data folder.

## The map's comparison with committed history

The installed map compares a domain's or project's description with the commits
that changed its members, to say which is older. It reads local commits only,
fetches nothing and writes nothing. A body over 2 MiB, a Git read over ten
seconds or a comparison over 30 seconds ends as "unavailable", never as a
partial answer.
