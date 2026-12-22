---
title: What hurts in Git tools when agents work in parallel
doc_type: research
status: current
area: process
date: 2026-12-22
---

# What hurts in Git tools when agents work in parallel

**Question.** What do developers find painful in Git tools today, above all with
several AI agents on branches and worktrees, and which solutions have worked?
The answer decides what the rebuilt Git screen does.

**Answer.** The worst pains are losing uncommitted work, folders that pile up or
are cleaned away while in use, and not being able to see what one agent changed.
What has worked is checking who holds a folder before touching it, comparing a
branch with its real starting point, and recognising squashed work by a dry
merge. The planned list of work fits this evidence, but six details of the plan
should change; they are listed below.

**How to read the evidence.** Reactions and comments were counted on 2026-12-22.
They show how many people cared enough to press, not how often a thing happens.
One of the loudest reports, a hard reset every ten minutes with 121 reactions,
was withdrawn: the reporter's own program had done it (S1). "One report" marks a
single person's account. "Our step" marks our own reasoning.

## Ten findings, by harm times frequency

### 1. Uncommitted work disappears. First slice, with one part in the second

**Evidence: strong for harm, moderate for frequency.** One person lost days of
work to an agent's hard reset, twice, and others below the report describe the
same (S2). A title search in that tracker found 31 issues naming a reset, a few of
them unrelated. In one report a stash taken by position from the shared stack,
then a reset, destroyed two sessions' work (S3, one report). In another, three of
five parallel agents acted on the main folder, and one commit landed on a
different agent's branch (S4, with two more accounts below it). Undoing an
agent's edits is wanted by many: 237 reactions, still open (S5). Git programs did
this before agents: an undo pressed twice in GitHub Desktop cost two people hours
or a day (S6), and a discard in VS Code deleted files Git had never held (S7, 52
reactions).

**What tools did.** VS Code kept its discard and made the warning say what is
deleted for good (S7). Jujutsu records every operation, so one or all can be taken
back (S8). GitButler records a restore too, so a restore can be undone (S9).
Worktrunk saves uncommitted files under a private reference before a forced
removal (S10). We found no measurement of how often these saved work.

**Atlas.** It knows which agent holds a folder; a general client does not. *First
slice:* uncommitted files on every row, with their agent, also when a branch has
no commits. *Second slice:* a saved copy before anything is removed or set aside,
and one list of what Atlas did, each with Put back.

### 2. Folders pile up, and automatic cleaning removes live ones. First slice

**Evidence: strong.** Leftovers: 35 reactions, 17 comments, open since February
(S11). People there counted 13 folders at 13.8 GB, 113 at 3 GB, and 287 at about
54 GB. Another app left 8 folders at 26 GB (S12, 10 reactions). The branches of
dead folders cannot be deleted. The opposite harm is worse. A recycler destroyed
folders that live sessions were using, even locked ones; at least five other
people confirm losing folders this way (S13). Another tool's cleaner removed two
folders in use (S14, one report). A third report measured 42 of 44 reopened
sessions landing in the wrong folder (S15, one machine).

**What tools did.** Worktrunk's maintainer first refused bulk cleaning, because a
finished branch and one just begun look alike. It shipped with a minimum age, a
preview, and skips for locked and current folders (S16). GitHub Desktop now names
a missing folder and offers to remove it (S17). A cleaner that refuses whenever
ignored files are present got stuck: 572 of 576 attempts failed (S18, one report).

**Atlas.** The existing checks (agent, terminal, program, live lock, secrets) are
what these reports ask for. **Against the plan:** the cleanup always keeps folders
outside the repository. In one count, 12 of 13 leftovers were outside it, made by
a second agent tool (S11). *First slice:* show those folders with their size and
reason, and allow one to be removed when folder and repository point at each other
and nothing holds it.

### 3. "What did this agent change?" is answered against the wrong base. First slice

**Evidence: strong.** Choosing the comparison branch had 144 reactions and 48
comments, and shipped after seven months (S19). One person saw 541,973 changed
lines instead of none. The top comment, with 24 reactions, wanted only the
uncommitted work. A sibling report saw 9,514 lines before any work was done (S20).
VS Code has the same fault open (S21, 13 reactions). A summary by one of its
contributors says people cannot tell which folder and branch a session uses, or
whether a press commits, pushes or merges (S22).

Review is the wider limit. In a survey of 239 reviewers, 77.8 % saw more pull
requests to review; 64.9 % would put off one with a vague generated description
and 51 % a very large one (S23, not a representative sample). Repeat reviewers
approved more and commented less over seven months (S24, abstract only).

**Atlas.** It can group files by the concepts they touch, which we saw in no
client here. **Against the plan:** it compares every branch with `main`. *First
slice:* find the branch it really started from, name that base on the row, and
keep uncommitted work as its own line.

### 4. A push lands on the shared branch. First slice, and do not wait for it

**Evidence: few reports, very high harm.** One tool made agent branches from the
remote copy of a shared branch. Git then remembered that shared branch as the
destination, and the editor's Push sent feature commits there twice (S25, 7
reactions; a second person had it, and a third nearly lost the remote's main
branch). Git's own default refuses this: it pushes only to the same name (S26).

**What worked.** People told their agents to clear the remembered destination
(S25). The report was closed for inactivity.

**Atlas.** This is the fault the planner found in our own Push, now confirmed in
the field. *First slice:* same name only, the destination written on the button.
When Atlas creates a branch, it must not remember `main` as its destination.

### 5. Squashed branches never look finished. First slice to say so

**Evidence: strong and old.** Removing branches whose remote copy is gone: 172
reactions, open since 2023; it does not mention squashing (S27). Cleaning up after a merged pull request: 83
reactions, open since 2020, and it names squashing as the hard part (S28). Git
2.56 can delete merged branches, but only by ancestry, so squashed ones stay
(S29).

**What worked.** Two ways. gh-poi, with 1,040 stars, asks GitHub whether the pull
request with that commit was merged; it misses squashes made without one (S30).
Worktrunk, with 13,092 stars, needs no network: it tries the merge and sees
whether it would change `main`, then compares the whole change with single commits
there. It can miss a squash far back in history (S10).

**Our measurement, 2026-12-22, in a scratch repository.** Trying the merge found
nothing left to add for a squashed branch, also after later edits elsewhere in the
same file. It missed a squashed branch whose lines `main` had edited again. It
also found nothing left for a branch whose change was undone, or made separately
on `main`, so the state does not prove a merge. In this repository it took 50 to
75 ms a branch.

**Atlas. Against the plan,** which says a squash cannot be seen. It can, often,
and Atlas already runs dry merges. *First slice:* a fourth state, "nothing left to
add to `main`", in those words, not "landed". *Second slice:* delete on that
ground, with Put back.

### 6. Two branches collide, and people learn it late. First slice for the mark

**Evidence: the best measured.** Among agent pull requests open at the same time,
19.8 % of pairs from one agent product clashed (119 of 601), and 41.7 % of pairs
from different products (48 of 115) (S31). Against their own base, 27.67 % of
107,026 clashed, more often as they grew; merged ones were left out, which our
reading says raises the rate (S32). In 79 of 167 clashes the two authors had
touched no common file (S33, same authors as S31). So comparing file lists is not
enough.

**Against it mattering most:** in an older study only 1 of 92 rejected agent pull
requests was rejected for a conflict, while 11 had been done by someone else
already; for 59 of the 92 no reason was known (S34). We found no matching rate for people.

**What worked.** Parallel Code tries the merge before the person confirms, names
the files, and can hand the repair to the agent that is still running (S35, the
maintainer's account). Jujutsu lets a conflict be recorded and settled later
(S36).

**Atlas.** Harness › Conflicts already tries the pairs. **Against the plan,**
which puts the link in the second slice: the answer exists, so put the mark on the
row in the first. *Second slice:* give the note to the agent that wrote the code.
Our own merge editor: not now.

### 7. Hooks are skipped or fail without a reason. Say it first, run them second

**Evidence: strong across tools.** GitHub Desktop ran hooks in the wrong shell on
some machines (S37, 39 reactions, 43 comments) and failed where Git's own command
line worked (S38, 37 and 45). GitButler did not run them properly for 20 months
(S39, 20 reactions). One agent tool rewrites the shared hooks setting when it
makes a folder, so folders can run another folder's hooks. That was confirmed
again this month (S40, 18 reactions, 19 comments).

**What worked.** GitHub Desktop now runs hooks in the person's own shell setup and
allows a deliberate skip (S41). Some people want the skip for pushes as well (S42,
49 reactions).

**Atlas. Against the plan,** which only says beside Push that `pre-push` is
skipped. A guard the person installed is then passed by, with a line they may stop
reading. *First slice:* the sentence, and only where such a hook exists. *Second
slice, early:* run it on Push, as Atlas already does on commit, and show its
output. This changes a security rule, so it needs a decision.

### 8. The branch is open elsewhere, and the tool only refuses. Second slice

**Evidence: moderate.** lazygit users met Git's raw refusal (S43, 37 reactions).
GitHub's command line merged on the server and then failed on the local clean-up,
because the main branch was open in another folder; it took five years to fix
(S44). SourceGit hid the command without a reason and confused one person; a mark
came within three days (S45).

**Against the plan:** it takes over GitHub Desktop's question about uncommitted
changes on each switch. That question drove people away until a setting could
answer it for good (S46, 26 reactions, 38 comments). Its one stash per branch is
also not enough (S47, 132 reactions).

**Atlas.** *First slice:* "Open its folder" and who works there, in place of
Switch. *Second slice:* switching, with the answer remembered, and named stashes.

### 9. Many folders make the tool itself slow. First slice

**Evidence: two careful reports, few reactions.** With 190 folders one app started
about 250 identical Git reads at once and drove the machine's load past 200; a fix
followed within weeks (S48). With 240 folders, one read took 57 thousandths of a
second alone and 7.68 seconds among 96 (S49, one report, written by an AI).
Background reads also left lock files that blocked people's own Git (S50, 36
reactions).

**Slow graphs in large repositories: weak.** Searches in three trackers gave slow
status, staging and start, but no well-supported report about drawing a graph.

**Atlas.** Its Git calls already avoid optional locks. *First slice:* one read per
repository, shared by Git, Running and Harness, tested with 200 folders.

### 10. People ask for a graph and for force push. Later, and never by default

**Evidence: the strongest wish in this file.** A graph has 766 reactions in VS
Code (S51) and 295 in GitHub Desktop, where the reporter wanted to see where a
branch came from (S52); both are open. A request for force push had 125 (S53).
This speaks **against** our "later" and "never".

**Our step.** The graph answers "where did this come from". The list of work
answers "what is unfinished", so it should come first, and naming the base
(finding 3) covers part of the wish. Keep the graph later, but treat an owner who
opens another program for it as the sign to move it up. Force push: never as a
plain press. An agent whose careful force push was refused repeated it without
the check and overwrote others' commits (S54, one report). People who rebase will
need another tool, and the screen should say so.

## Weaker than expected

- **Being on no branch (detached HEAD):** 18 issues in GitHub Desktop's titles,
  none of the ten most supported above one reaction. A plain label is enough.
- **Missing dependencies in a new folder:** real for agents (S55, 29 reactions),
  answered by a set-up step at creation. Atlas makes folders only for its own
  fixes, so this waits until it creates others.
- **Isolation is not wanted by everyone.** Turning automatic folders off had 109
  reactions (S56). GitButler advises one shared folder for independent tasks and
  separate folders for separate running state (S57). It also added a plain Git
  mode, a request with 36 reactions (S58). So a repository with one branch and no
  extra folders must look finished, as section 6 of the plan already asks.

## What to change in the plan

| Plan today | Evidence | Change |
|---|---|---|
| Compare with where it left `main` | Finding 3 | Find and name the real base |
| A squash cannot be seen | Finding 5 | Add "nothing left to add to `main`" |
| Cleanup always keeps outside folders | Finding 2 | Show them; allow one at a time under the same checks |
| Conflict link in the second slice | Finding 6 | Mark on the row in the first |
| Say that Push skips the hook | Finding 7 | Run it, early in the second slice, after a decision |
| Ask about changes on every switch | Finding 8 | Remember the answer |

| Slice | Holds |
|---|---|
| First | 1 (rows), 2, 3, 4, 5 (state), 6 (mark), 7 (sentence), 8 (open its folder), 9 |
| Second | 1 (saved copy, one list of acts), 5 (delete), 6 (note to the agent), 7 (run), 8 (switch, stash) |
| Later | 10 (graph), folder set-up |
| Never by default | Force push, removal of folders without a press |

## Not proven

- **How often** any of this happens. Trackers hold complaints, not rates. Most of
  the agent evidence comes from the trackers of two products, whose users are many
  and loud.
- **That concepts help review.** No source tests it. Settle it by giving three
  people the same branch twice, by files and by concepts, and timing the answer to
  "what did this change?".
- **That the squash check is right in our repositories.** Settle it by running it
  over branches whose pull requests are known to be merged by squash, and counting
  misses and false claims.
- **How many people run enough agents to need this.** One vendor survey of 554 of
  its own community says about two thirds run agents at least sometimes; the page
  has no figure on Git pains (S59).

## Not opened or not found

- Not opened, by our own list: Reddit, X, YouTube and Stack Overflow. Developers
  complain there, so this file leans towards people who write issues.
- No page we tried refused the reader.
- Gittyup's tracker was listed by reactions only. Nothing near its top is about
  agents or worktrees. Git's mailing list was not searched; for Git itself we read
  documentation and release notes.
- We found no survey of Git pains from 2026. An engineering team's post on
  worktrees was seen in search results only and is not used.
- GitButler's code is under a source-available licence that forbids competing use
  until it turns into MIT (S60). Ideas only; no code.

## Sources

Issue text carries no licence of its own, so it is used for facts and ideas only.
"Part" means the report and its most-supported or shortened comments.

| Id | Source | Author, published | Read | Licence or terms | What we took | Words | Strength |
|---|---|---|---|---|---|---|---|
| S1 | [Withdrawn reset report](https://github.com/anthropics/claude-code/issues/40710) | an issue reporter, 2026-03-29 | 2026-12-22, part, api | no licence seen; ideas only | Loud and withdrawn | ours | asserted |
| S2 | [Work lost to a reset](https://github.com/anthropics/claude-code/issues/34327) | an issue reporter, 2026-03-14 | 2026-12-22, part, api | no licence seen; ideas only | Days lost, twice | ours | asserted |
| S3 | [Shared stash destroyed](https://github.com/anthropics/claude-code/issues/95355) | an issue reporter, 2026-09-18 | 2026-12-22, part, api | no licence seen; ideas only | Two sessions' work lost | ours | asserted |
| S4 | [Agents on each other's branches](https://github.com/anthropics/claude-code/issues/83311) | an issue reporter, 2026-08-02 | 2026-12-22, part, api | no licence seen; ideas only | Three of five left their folder | ours | asserted |
| S5 | [Rewind an agent's edits](https://github.com/openai/codex/issues/11626) | an issue reporter, 2026-02-12 | 2026-12-22, part, api | no licence seen; ideas only | Demand for undo | ours | asserted |
| S6 | [Undo loses work](https://github.com/desktop/desktop/issues/5874) | an issue reporter, 2018-10-11 | 2026-12-22, part, api | no licence seen; ideas only | Two undos after a revert | ours | asserted |
| S7 | [Discard deletes new files](https://github.com/microsoft/vscode/issues/32459) | an issue reporter, 2017-08-14 | 2026-12-22, part, api | no licence seen; ideas only | Harm and the clearer warning | ours | asserted |
| S8 | [Jujutsu operation log](https://github.com/jj-vcs/jj/blob/main/docs/operation-log.md) | Jujutsu project, undated | 2026-12-22, part, api | Apache-2.0; ideas only | Every act recorded | ours | rule |
| S9 | [GitButler operations log](https://docs.gitbutler.com/cli-guides/cli-tutorial/operations-log) | GitButler, a vendor, undated | 2026-12-22, part | no licence seen; ideas only | A restore is itself undoable | ours | rule |
| S10 | [Worktrunk removal rules](https://github.com/max-sixty/worktrunk/blob/main/docs/public/remove.md) | Worktrunk project, undated | 2026-12-22, full, api | Apache-2.0; ideas only | Squash checks; saved copy | ours | rule |
| S11 | [Leftover worktrees](https://github.com/anthropics/claude-code/issues/26725) | an issue reporter, 2026-02-18 | 2026-12-22, part, api | no licence seen; ideas only | Counts and sizes from several people | ours | asserted |
| S12 | [Orphaned folders](https://github.com/ParadevAI/Paradev/issues/2863) | an issue reporter, 2026-03-25 | 2026-12-22, part, api | no licence seen; ideas only | 26 GB left behind | ours | asserted |
| S13 | [Live folders recycled](https://github.com/anthropics/claude-code/issues/77268) | an issue reporter, 2026-07-13 | 2026-12-22, part, api | no licence seen; ideas only | Locks ignored; several confirmations | ours | asserted |
| S14 | [Cleaner removed folders in use](https://github.com/openai/codex/issues/62410) | an issue reporter, 2026-11-19 | 2026-12-22, part, api | no licence seen; ideas only | Two active folders lost | ours | asserted |
| S15 | [Sessions in the wrong folder](https://github.com/anthropics/claude-code/issues/91405) | an issue reporter, 2026-09-02 | 2026-12-22, part, api | no licence seen; ideas only | 42 of 44 on one machine | ours | measured |
| S16 | [Bulk cleaning request](https://github.com/max-sixty/worktrunk/issues/948) | an issue reporter, 2026-02-08 | 2026-12-22, part, api | no licence seen; ideas only | Finished against just begun; minimum age | ours | asserted |
| S17 | [GitHub Desktop 3.6.8](https://github.com/desktop/desktop/releases/tag/release-3.6.8) | GitHub, a vendor, 2026-11-02 | 2026-12-22, part, api | MIT; ideas only | Missing folders named and offered for removal | ours | rule |
| S18 | [Cleaning stalls on ignored files](https://github.com/openai/codex/issues/66829) | an issue reporter, 2026-12-10 | 2026-12-22, part, api | no licence seen; ideas only | 572 of 576 attempts failed | ours | measured |
| S19 | [Compare with another branch](https://github.com/anthropics/claude-code/issues/23626) | an issue reporter, 2026-02-06 | 2026-12-22, part, api | no licence seen; ideas only | Demand; uncommitted only | ours | asserted |
| S20 | [Panel compares with main](https://github.com/anthropics/claude-code/issues/48200) | an issue reporter, 2026-04-15 | 2026-12-22, part, api | no licence seen; ideas only | 9,514 lines before any work | ours | asserted |
| S21 | [Wrong base in VS Code](https://github.com/microsoft/vscode/issues/337971) | an issue reporter, 2026-09-25 | 2026-12-22, part, api | no licence seen; ideas only | Same fault, second product | ours | asserted |
| S22 | [Git context in agent sessions](https://github.com/microsoft/vscode/issues/336620) | a VS Code contributor, 2026-09-17 | 2026-12-22, part, api | no licence seen; ideas only | Questions people cannot answer | ours | asserted |
| S23 | [Who pays the review cost?](https://arxiv.org/abs/2610.11179) | Md Shamimur Rahman and others, 2026-10-08 | 2026-12-22, part | CC BY 4.0 | What reviewers put off | ours | measured |
| S24 | [Habituation at the gate](https://arxiv.org/abs/2606.22721) | Haoran Yu and others, 2026-06-21 | 2026-12-22, part | arXiv default licence; ideas only | More approval, fewer comments; abstract only | ours | measured |
| S25 | [Push went to the shared branch](https://github.com/anthropics/claude-code/issues/36194) | an issue reporter, 2026-03-19 | 2026-12-22, part, api | no licence seen; ideas only | Cause, harm, workaround | ours | asserted |
| S26 | [Git push settings](https://github.com/git/git/blob/master/Documentation/config/push.adoc) | Git project, undated | 2026-12-22, part, api | GPL-2.0; ideas only | The default pushes to the same name | ours | rule |
| S27 | [Remove branches gone on the remote](https://github.com/microsoft/vscode/issues/183906) | an issue reporter, 2023-05-31 | 2026-12-22, part, api | no licence seen; ideas only | Demand, still open | ours | asserted |
| S28 | [Clean up after a merge](https://github.com/cli/cli/issues/380) | an issue reporter, 2020-02-12 | 2026-12-22, part, api | no licence seen; ideas only | Squash is the hard part | ours | asserted |
| S29 | [Git 2.56 release notes](https://github.com/git/git/blob/master/Documentation/RelNotes/2.56.0.adoc) | Git project, 2026 | 2026-12-22, part, api | GPL-2.0; ideas only | Deletes merged branches by ancestry | ours | rule |
| S30 | [gh-poi](https://github.com/seachicken/gh-poi) | seachicken, 2026-12-12 | 2026-12-22, part, api | MIT; ideas only | Pull request state decides; its limits | ours | rule |
| S31 | [Agent pull requests and conflicts](https://arxiv.org/abs/2607.04697) | George Xu and others, 2026-07-07 | 2026-12-22, part | CC BY 4.0 | Clash rates for pairs | ours | measured |
| S32 | [AgenticFlict](https://arxiv.org/abs/2604.03551) | Daniel Ogenrwot and John Businge, 2026-05-12 | 2026-12-22, part | CC BY 4.0 | Clash rate with the base | ours | measured |
| S33 | [Lineage and coordination](https://arxiv.org/abs/2610.04779) | Arjun Subramanian and others, 2026-10-03 | 2026-12-22, part | CC BY 4.0 | Clashes without a common file | ours | measured |
| S34 | [On the use of agentic coding](https://arxiv.org/abs/2509.14745) | Miku Watanabe and others, 2025-09-18 | 2026-12-22, part | CC BY 4.0 | Why agent pull requests were rejected | ours | measured |
| S35 | [Merging overlapping tasks](https://github.com/johannesjo/parallel-code/issues/86) | Parallel Code project, 2026-04-25 | 2026-12-22, part, api | no licence seen; ideas only | Dry merge, then the running agent | ours | asserted |
| S36 | [Jujutsu conflicts](https://github.com/jj-vcs/jj/blob/main/docs/conflicts.md) | Jujutsu project, undated | 2026-12-22, part, api | Apache-2.0; ideas only | A conflict can wait | ours | rule |
| S37 | [Hooks in the wrong shell](https://github.com/desktop/desktop/issues/12562) | an issue reporter, 2021-07-03 | 2026-12-22, part, api | no licence seen; ideas only | Fault on Windows; report text only | ours | asserted |
| S38 | [Hook failures without context](https://github.com/desktop/desktop/issues/9351) | an issue reporter, 2020-03-25 | 2026-12-22, part, api | no licence seen; ideas only | Command line worked, the app did not | ours | asserted |
| S39 | [Hooks in GitButler](https://github.com/gitbutlerapp/gitbutler/issues/2615) | an issue reporter, 2024-02-13 | 2026-12-22, part, api | no licence seen; ideas only | Open for 20 months | ours | asserted |
| S40 | [Hooks setting overwritten](https://github.com/anthropics/claude-code/issues/27474) | an issue reporter, 2026-02-21 | 2026-12-22, part, api | no licence seen; ideas only | Shared setting rewritten; repeated proof | ours | measured |
| S41 | [GitHub Desktop 3.5.5](https://github.com/desktop/desktop/releases/tag/release-3.5.5) | GitHub, a vendor, 2026-02-18 | 2026-12-22, part, api | MIT; ideas only | Hooks in the person's shell; skip allowed | ours | rule |
| S42 | [Skip hooks on push](https://github.com/microsoft/vscode/issues/158679) | an issue reporter, 2022-08-20 | 2026-12-22, part, api | no licence seen; ideas only | Demand for a skip | ours | asserted |
| S43 | [Worktrees in lazygit](https://github.com/jesseduffield/lazygit/issues/1280) | an issue reporter, 2021-04-17 | 2026-12-22, part, api | no licence seen; ideas only | Raw refusal; support came in 2023 | ours | asserted |
| S44 | [Merge clean-up with worktrees](https://github.com/cli/cli/issues/3442) | an issue reporter, 2021-04-16 | 2026-12-22, part, api | no licence seen; ideas only | Merged, then failed locally | ours | asserted |
| S45 | [Hidden command in SourceGit](https://github.com/sourcegit-org/sourcegit/issues/1761) | an issue reporter, 2025-08-25 | 2026-12-22, part, api | no licence seen; ideas only | No reason given; quick remedy | ours | asserted |
| S46 | [Switch question](https://github.com/desktop/desktop/issues/7746) | an issue reporter, 2019-06-10 | 2026-12-22, part, api | no licence seen; ideas only | Asking each time drove people off | ours | asserted |
| S47 | [Several stashes](https://github.com/desktop/desktop/issues/12699) | an issue reporter, 2021-07-30 | 2026-12-22, part, api | no licence seen; ideas only | One per branch is not enough | ours | asserted |
| S48 | [250 reads at once](https://github.com/generalaction/emdash/issues/2987) | an issue reporter, 2026-08-11 | 2026-12-22, part, api | no licence seen; ideas only | Load and cause | ours | measured |
| S49 | [Duplicate worktree reads](https://github.com/openai/codex/issues/67594) | an issue reporter, 2026-12-13 | 2026-12-22, part, api | no licence seen; ideas only | Time per read as they overlap | ours | measured |
| S50 | [Leftover lock files](https://github.com/anthropics/claude-code/issues/11005) | an issue reporter, 2025-11-04 | 2026-12-22, part, api | no licence seen; ideas only | Background reads block people | ours | measured |
| S51 | [Graph in VS Code](https://github.com/microsoft/vscode/issues/179053) | an issue reporter, 2023-04-03 | 2026-12-22, part, api | no licence seen; ideas only | Demand | ours | asserted |
| S52 | [Graph in GitHub Desktop](https://github.com/desktop/desktop/issues/9452) | an issue reporter, 2020-04-04 | 2026-12-22, part, api | no licence seen; ideas only | Demand; where a branch came from | ours | asserted |
| S53 | [Force push in GitHub Desktop](https://github.com/desktop/desktop/issues/3580) | an issue reporter, 2017-12-12 | 2026-12-22, part, api | no licence seen; ideas only | Demand | ours | asserted |
| S54 | [Agent forced a refused push](https://github.com/anthropics/claude-code/issues/70378) | an issue reporter, 2026-06-23 | 2026-12-22, part, api | no licence seen; ideas only | The check was dropped | ours | asserted |
| S55 | [Set-up step for new folders](https://github.com/anthropics/claude-code/issues/27744) | an issue reporter, 2026-02-22 | 2026-12-22, part, api | no licence seen; ideas only | Tests cannot run without it | ours | asserted |
| S56 | [Turn automatic folders off](https://github.com/anthropics/claude-code/issues/21236) | an issue reporter, 2026-01-27 | 2026-12-22, part, api | no licence seen; ideas only | Not everyone wants isolation | ours | asserted |
| S57 | [Parallel agents in GitButler](https://docs.gitbutler.com/ai-agents/parallel-agents) | GitButler, a vendor, undated | 2026-12-22, part | no licence seen; ideas only | When one folder is enough | ours | asserted |
| S58 | [Plain Git mode](https://github.com/gitbutlerapp/gitbutler/issues/11866) | GitButler project, 2026-01-16 | 2026-12-22, part, api | no licence seen; ideas only | A special branch was not always needed | ours | asserted |
| S59 | [State of AI in engineering](https://gitkraken.com/reports/state-of-ai) | GitKraken, a vendor, 2026-07 | 2026-12-22, part | copyright notice; ideas only | Share that runs agents | ours | measured |
| S60 | [GitButler licence](https://github.com/gitbutlerapp/gitbutler/blob/master/LICENSE.md) | GitButler, a vendor, 2024 | 2026-12-22, part, api | FSL-1.1-MIT; ideas only | No competing use | ours | rule |
