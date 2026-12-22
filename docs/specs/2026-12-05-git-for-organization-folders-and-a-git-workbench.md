---
title: Git in an organization folder, and a Git workbench for both kinds of folder
doc_type: spec
status: draft
area: product
date: 2026-12-05
decisions: [4a783c06]
---

# Git in an organization folder, and a Git workbench

**Part 2 is replaced** by [the 2026-12-22 Git spec](2026-12-22-git-unfinished-work-and-what-landed.md). Part 1 stands and
waits, by the owner's direction of 2026-12-22.

## One-minute summary

The owner said two things about the Git tab on 2026-12-05: in an organization folder it
should show different information than beside code, and Atlas should offer what a general
Git client offers.

Opened on the hand-test organization folder, the tab reads "Concepts changed 0 · Files
changed 56" and lists file paths. It was built to answer "which concept did I change";
an organization folder has no concepts, so it answers nothing there.

This plan has two parts that share one screen:

1. **An organization folder reads its history as what was learned.** A commit, or the
   work not yet committed, is shown as answers added, answers that now differ, promises
   that moved, sources read and drafts written, each opening down to its quote. Pulling a
   colleague's work shows what they learned before it is merged, and two people who wrote
   different things about the same place are both kept and marked as differing, never left
   as a conflict in a file. Before anything is sent, the screen says where it goes and how
   many of the customer's source files go with it.
2. **A Git workbench, in both kinds of folder.** The commit graph with its branches,
   branches made, switched and merged, files and parts of files staged, a stash, conflicts
   resolved, blame and a file's history: built in four stages on the Git the person already
   has installed, so nobody leaves Atlas to do ordinary Git work.

Mockups on the hand-test folder go to the owner before any of it is built.

## Person and moment

**The engineer on Friday evening, alone.** Three meetings and two agent turns today. They
want to keep the day as one or two steps they can name next month ("after the finance
call"), and to see in a line what today added: nine answers, one place that now differs,
one promise moved to Monday.

**Two engineers on one customer, Monday morning.** Each kept notes over the week in their
own clone. One pulls. They need to know what the other learned and where the two of them
now disagree, not which lines of YAML changed; and the pull must not stop on a conflict
because both added a line to the same list.

**Either of them, about to push.** The folder holds a customer's manual and meeting
transcripts. They need to see which remote this goes to and what goes.

**A developer in a codebase folder.** They commit meaning changes in Atlas and then open
another program to make a branch, stage half a file, or see where two branches parted.

## Why Atlas and not a Git client

A Git client shows lines. In an organization folder a line is a claim with a speaker, a
day and a quote, and Atlas already reads claims, judges them and knows when two differ. No
Git client can say "the owner of the claims system now has two answers"; Atlas can say it
for any two points of history with the code it has. The workbench part is the reverse
case: there Atlas has nothing special to say, and the reason to build it is only that
leaving the app for every branch is a cost the owner named.

## What already worked elsewhere

- **Records merge by union; text merges by line.** Git's own union merge keeps both sides'
  lines but works line by line and can produce an invalid structured file; a custom merge
  driver must be configured in every clone, and the large hosts do not run one for a pull
  request (GitLab documentation, "Git attributes"; a GitHub community request for
  `merge=union`, open since 2022; a Bitbucket issue on the same). So the merge of claims
  is done by Atlas at its own pull, by the folder's parser, and a file merged elsewhere
  stays plain Markdown that the judge reads.
- **What open-source clients all have.** The public list of Git clients (git-scm.com, "GUI
  Clients") and the MIT-licensed ones on it (GitHub Desktop, SourceGit, Gittyup, lazygit)
  share a core: a graph of history, branches, staging by file and by part, stash, merge
  with a conflict view, blame and file history. That shared core is the workbench's scope.
  Proprietary clients (Fork, GitKraken, Sourcetree) are read only through their public
  pages; no code or asset of any client is imported.
- **The installed Git, not a library.** Atlas already runs the person's `git` for commit,
  pull, push and restore. The Rust-native library does not yet merge or rebase (one
  project's 2026 decision record says so; its own status page is to be checked before any
  reliance), and the C library carries a different licence. Staying on the installed Git
  adds no dependency and behaves as the person's terminal does.
- **A staged first look at incoming work.** Reviewing what a fetch brought before merging
  it is the habit every client supports ("fetch, then look"); the organization folder
  gives that look a meaning.

`assumption`: nothing here comes from interviews. It rests on the owner's request, one
real folder and public documentation; the falsifiers below say what would show it wrong.

## Part 1: an organization folder's history

### What a step holds

Rust reads the folder at two points (a commit and its parent, or the last commit and the
files now on disk) with the reader the other tabs use, and answers the difference as
records, not lines:

| Row | When |
|---|---|
| Learned | a standing answer that was not there before, with its basis and its step |
| Now differs | a place that had one answer and has two; and the reverse, "settled" |
| Replaced or ruled out | an answer a later claim or a person's ruling removed |
| A promise moved | its due day or its state changed |
| New document | by type, with how many answers it arrived with |
| Read | a source file first listed in the read log |
| Draft | a deliverable written or changed |
| Question | an open question added or closed |
| Other files | anything outside the folder's shape, as file names |

The first line of a step is those counts in words ("9 learned · 1 now differs · 1 promise
moved · 2 sources read"); that sentence is also the commit title Atlas proposes, editable
before committing. Rows are grouped by document; a row opens beside the list to the claims
and quotes it rests on, with the same claim line as the other tabs. The files and their
lines are one lens away for anyone who wants them, as today.

The list of steps says the same sentence per step, so a month of history reads as what
was learned each day. Holding a document's row shows the other steps that changed it, as
the codebase screen already does for a concept.

### Who recorded it, and the folder on a day

- Each claim gets the author and day of the step that first held it (found once per
  folder from history and kept in the app's rebuildable index). The Map's panel,
  Organization's detail and Today's "new" row say "recorded by …" when a folder has more
  than one author.
- Any step can be opened as "the folder on that day": Today, the Map and Organization read
  that tree, read-only, under a bar that names the day and returns to now. This answers
  "what did we believe when we wrote the proposal".

### Working with a colleague by pull

A pull in an organization folder is three moves on one screen:

1. **Fetch and look.** "Min-ji recorded 12 answers in 3 steps. 2 differ from yours." The
   rows are the table above, read between the common ancestor and their head.
2. **Merge by record.** Where Git merges cleanly, nothing more happens. Where it stops in
   an organization document, Atlas merges by what the file means: claims are joined (a
   claim is the same when every field is), rulings are joined, open questions are joined
   by line, the read log is joined by entry. A title or summary both sides changed is the
   one real choice, shown as two values to pick from. `## My reading` and a deliverable's
   `## Mine` are each person's own words: both are kept, each under its author's name. No
   conflict marker is ever written into a file; if anything cannot be merged by these
   rules the merge is not completed and the screen says which file and why.
3. **Read the result.** The judge runs on the merged folder; a place where the two
   people's claims disagree is now an ordinary "accounts differ", with both voices, on
   Today.

What stays out of Git: the seat that is the person's, positions held on the Map, the
choice of where a turn runs. These are per person and already live beside the app.

### What leaves, said before it leaves

- Connecting a remote and every first push of a step show: the remote's host and path as
  Git has them; how many source files, deliverables and organization documents the steps
  to be sent contain; the largest file. One sentence says Atlas cannot tell who can read
  that remote.
- One setting per folder, asked when a remote is first connected: **sources travel with
  the folder** or **sources stay on this computer** (Atlas writes the ignore rule for the
  sources folder; documents keep their quotes; on a clone without the source a quote reads
  "source not on this computer" and is not re-judged). The first is needed for a colleague
  to check quotes; the second is the safe start inside a customer.
- The name and e-mail Git will write into a step are shown before the first step.

## Part 2: a Git workbench (both kinds of folder)

The screen keeps its first job: read what changed in meaning and keep it as a step. The
workbench is a second level of the same screen, opened by a control named for what it is,
for work that has nothing to do with meaning.

| Stage | What a person can do | Why this order |
|---|---|---|
| 1. Graph and branches | See history as a graph with branches and merges; list local and remote branches with ahead and behind; make, switch, rename, delete a branch; fetch, pull, push per branch; search steps by words, author or path | The owner's two-people case needs branches seen; nothing here rewrites history |
| 2. Staging | Changes as a file tree; stage and unstage a file, a part, a line; discard a part; amend the last step; a stash (keep, apply, drop) | The commonest reason to open another client |
| 3. Joining work | Merge a branch; a conflict view (ours, theirs, both, by part; vault documents by field and claim as in Part 1); revert a step; cherry-pick; tags | Needs stage 2's part view |
| 4. Looking back | Blame; one file's history across renames; compare two steps or branches; undo the last Git operation from the reflog | Read-mostly; valuable, not blocking |

Rules for every stage: operations run through the installed Git with the checks the
current commands already make (state read first, refuse if it changed); an operation that
works on the whole repository and not only the opened folder says so before it runs, as
pull does today; anything that loses work asks first with what is lost, in numbers, and
offers the reflog undo afterwards; a forced push is not offered in the first three stages;
the graph's lanes are laid out in Rust and read in pages so a repository of a hundred
thousand steps opens at once; everything works on Windows with Git for Windows.

Not planned, and why: an interactive rebase editor (rewrites shared history; the
organization folder's merge-by-record makes it unnecessary there), submodules and large
file storage (rare in a vault), pull requests and issues (a host's features, and they
would need an account).

## States

| State | What is shown |
|---|---|
| Not a repository | Today's stage: start recording |
| Organization folder, nothing to commit | The steps as "what was learned", newest first |
| Organization folder, changes | The "now" row with its counts; the proposed title |
| Incoming work fetched | "What they learned" above the steps, with Merge |
| A merge Atlas could not complete | The file, the reason, and Abort; nothing half-written |
| Sources set to stay local, on a clone | Quotes read "source not on this computer" |
| Git not installed | One sentence and where Git comes from; no workbench |
| A step with thousands of changed documents | Counts first; rows read in pages |

## Acceptance criteria

1. For a fixture folder with two commits, Rust answers the rows of the table (each kind
   present once, each beside a neighbour that is not a change), golden-tested; the same
   function answers the working tree against the last commit.
2. The proposed title for that step is the counts sentence, in the reader's language, and
   an edited title is what Git records.
3. Two clones of a fixture each add a different claim to the same relation of the same
   document and one pulls the other: the merge completes without a prompt, the document
   holds both claims, the judge reports the place as differing, and no file holds a
   conflict marker. A neighbour where both changed a title stops for one choice.
4. A merge the rules cannot finish leaves the working tree exactly as before the pull.
5. With "sources stay on this computer", a push sends no file under the sources folder
   (checked against a local bare remote), and the clone reads quotes as not present
   without setting a claim aside.
6. Journeys: an organization folder's Git tab shows a step as learned rows and opens one to
   its quote; a codebase folder's tab is unchanged; the push confirm names the remote and
   the counts.
7. Workbench stage 1: on a fixture repository with three branches and a merge, the graph
   draws every step once on the right lane (golden), switching a branch with uncommitted
   changes is refused with what would be lost, and a hundred-thousand-step history answers
   its first page in bounded work (counted, not timed).
8. Used by hand in the installed app on the hand-test folder and on this repository.

## Slices

1. Rust: the difference of two folder readings as records, the counts sentence, the
   command; the organization folder's Git tab reads steps and the "now" row with it.
2. What leaves: the push and remote confirms, the sources setting.
3. Pull as fetch, look, merge by record; the judge after merge.
4. Who recorded a claim; the folder on a day.
5. Workbench stage 1, then 2, 3, 4, each its own slice with its own mockup.

## Risks

- **Two programs' worth of Git in one tab.** The meaning view stays the first thing; the
  workbench is a level below it and never the landing.
- **A merge by record that loses a person's words.** Nothing is dropped by rule: joined
  lists only grow, personal sections are both kept, and criterion 4 holds the tree when a
  rule does not apply.
- **A customer's documents on a remote nobody meant.** The confirm with counts, and the
  safe default of the setting inside a customer, are the guard; Atlas still cannot know
  who reads a remote, and says so.
- **Scope.** Four workbench stages are months of work beside the organization folder's
  own roadmap. The order is the organization part first; each workbench stage is separate
  and can stop.

## Falsifiers

- After a month of use on a real engagement the engineer still reads `git log` or a file
  diff to know what a step changed: the rows are wrong.
- A pull between two real clones needs a hand-edited file more than once in ten: the
  merge rules are wrong.
- With stage 1 and 2 built, the owner still opens another Git client weekly: name what
  for, and that is the next stage, or the workbench is the wrong investment.

## Decisions the owner is asked for

1. Whether "a general Git client" is the right reading of the request (the alternative
   reading is a host's fork-and-pull-request flow, which this plan leaves out).
2. Which is the default for an organization folder's sources when a remote is connected:
   travel with the folder, or stay on this computer.
3. Whether the workbench starts after the organization part or beside it.

## Revisions

- 2026-12-05: first draft, from the owner's two remarks that day, the Git tab opened on
  the hand-test organization folder, and public documentation of merge drivers and Git
  clients.
- 2026-12-05, later: the lead used the tab on a second folder (an example engagement, a
  first read of eight Korean sources). Three findings join the first slice of part 1: a
  commit's Korean file names are shown as octal escapes, because `commits.rs`,
  `snapshot.rs` and `briefing.rs` read names without `core.quotepath=false` while
  `changes.rs` does; the uncommitted work is 43 chips of file names with the upgraded
  template first, where the person wants "roles 10, work 12, decisions 5" by title; and
  the commit button's count reads as a count of commits.
- 2026-12-22: Part 2 replaced by the 2026-12-22 Git spec.
