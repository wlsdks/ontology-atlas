---
title: What people still want from Git, and what Atlas could newly solve
doc_type: research
status: current
area: process
date: 2026-12-29
---

# What people still want from Git, and what Atlas could newly solve

**Question.** What have people long wanted from Git and Git tools that nobody
solves well, and which of it can Atlas newly solve today? Beside that, which
small moments annoy people every day?

**Answer.** Three needs are both real and open to us: taking back one turn of an
agent whatever wrote the files, hearing which reasons a change throws away, and
telling a running agent that another one is changing the same part. Help with
judging a large change is wanted as much, but our own measurement says our map is
not yet good enough to lead a reader. Choosing single lines, blame and a merge
editor are wanted too, and others already have them.

**How to read the evidence.** Votes are reactions on GitHub, then comments,
counted on 2026-12-29. They show who cared enough to press, not how often a thing
happens. "Our step" marks what we infer. What two files of 2026-12-22 already
hold is not repeated: `2026-12-22-git-pain-with-parallel-agents.md` and
`2026-12-22-git-programs-made-easy.md`. "Atlas today" was read in this
repository's code and map notes, not tried in the app.

## Eight needs, ranked

Each part is our judgement from 1 to 3: how strong the need is, how badly it is
solved, how well Atlas is placed. The product ranks; the need breaks a tie.

| # | Need | Need | Unsolved | Placed | Product |
|---|---|---|---|---|---|
| 1 | Take back one agent turn, whole | 3 | 3 | 2 | 18 |
| 2 | Know why a line is there before it goes | 2 | 3 | 3 | 18 |
| 3 | Judge a large agent change | 3 | 2 | 2 | 12 |
| 4 | Hear of a collision while it can be avoided | 2 | 2 | 3 | 12 |
| 5 | Approve a change without reading code | 1 | 3 | 3 | 9 |
| 6 | Know where I am and what a press will do | 2 | 2 | 2 | 8 |
| 7 | Find the conversation behind a commit | 2 | 2 | 2 | 8 |
| 8 | One clean history from many commits | 2 | 2 | 1 | 4 |

### 1. Take back what the agent just did, all of it

**Evidence: strong.** Bringing back Codex's undo has 571 votes and 109 comments
since January and is open (S1). Rewinding chat and files together has 237 (S2).
The same wish for Claude Code had 178 when it was closed in September 2025 (S3). In
polls among one author's followers up to March 2024, 17 % of 1,475 had lost work to
a Git problem in the last year or two (S6); she calls the polls unscientific. The
voice against: some answer that Git itself is the undo, so commit often (S1).

**Who tries.** Claude Code rewinds. Its manual says that files changed only by a
shell command are not covered, that most edits by helper agents are not, and that
a restore can drop edits of another session (S5). A user showed rewind reporting
success while such files stayed changed: 45 votes, open (S4).

**Atlas today.** For a conversation it hosts it copies the map's text as a turn
starts, and any other file as a tool is about to write it
(`src-tauri/crates/agent-undo/src/undo_store/other_files.rs`). For changes that
came with or after a shell command it says that it cannot tell whose they are
(`src-tauri/crates/agent-undo/src/told_turn.rs`). So it is honest about the gap, but
has it too. **Our step:** save the worktree's whole state as a turn starts,
uncommitted and new files included, and offer *Put back this turn* on the Git
screen. A file changed again since is left alone and named.

**Cheapest test.** One throwaway repository, ten turns, half of them editing
through the shell; count the files put back exactly. **Bad idea if** the copy is
slow or large, holds secret files, or people run agents mostly in terminals, where
Atlas may not know when a turn begins.

### 2. Know why a line is there, before it goes

**Evidence: moderate, from several kinds of source.** Of 12,374 developers asked in
2026 what keeps context from them, 60.9 % said it lives in people's heads (S14).
In 63 small commits of five projects the message gave the goal for 60, but the need
behind it for only 10; for 24 more the need stood only elsewhere, in pull requests,
issues or comments (S15, the paper's table 6). In 2025,
16.3 % of 31,476 named code whose how or why is hard to see as a trouble with AI
tools (S13). Seeing who wrote a line had 125 votes in Zed and has 51 in VS Code
(S16, S17).

**Who tries.** Blame is common and answers who and when. We found no tool that
says, on a change, which reasons it removes. We did not search for one
exhaustively.

**Atlas today.** The Wiki keeps the reasons whose lines still stand
(`src-tauri/crates/standing-reasons/src/lib.rs`). **Our step:** turn it round. On a
change or a clash, name the reasons whose lines it removes, each with its commit.
It needs no reading of code, and it warns at the only moment it matters.

**Cheapest test.** Take 30 merged changes here, list the reasons each removed, and
let one person mark which they would have wanted to hear. **Bad idea if** the
reasons are thin. Our own count found a stated reason behind 99 % of standing
lines here, where agents commit, but 19 % and 14 % in two projects people wrote
(`docs/specs/2026-12-29-wiki-written-by-work.md`). It must stay silent there. An
agent's message can also be wrong.

### 3. The agent changed forty files: what do I have to look at?

**Evidence: strong.** Review inside the editor: 331 votes for
Claude Code (S7), 251 for Codex (S8), both open. Writing a remark on a line that
goes back to the running agent: 198 in Zed since June (S9). In one large company,
24 interviews and 2,590 answers say that AI authoring raises the reviewers' load,
and that letting AI review did not ease it (S10). On GitHub most pull requests by
agents get no review (S12).

**Who tries.** Editors show files and lines. A study with 17 practitioners arrived
at overview first, then file, then lines; 63 % of 43 people *expected* less effort
from its prototype (S11). That is hope, not a measurement.

**Atlas today.** It reads a change by concept, and a ticket compares changed files
with the scope that was set. **Our step:** one page per branch in this order: what
was asked, what lies outside it, which concepts moved, what was not checked. A
remark on a line goes to the agent still running there.

**Cheapest test.** Three people, the same branch by files and by concepts, timing
how long each needs to say what it did. Build the remark to the agent first: it does
not lean on the map. **Bad idea if** the map leads wrong. On 32 judged merges,
citations by path found only 8 of 27 concepts one judge wanted seen, and 11 of
another's 25 (`docs/ontology/capabilities/change-review.md`). Order files by it;
never hide any.

### 4. Tell me now that two agents are on the same thing

**Evidence: measured, though not as felt pain.** Of 747 pairs of agent pull requests
open together, 19.8 % clashed within one agent product and 41.7 % across products
(S18). In the polls, 61 % of 1,482 had shipped a bug through a badly settled
conflict at least once (S6).

**Who tries.** Separate folders keep agents apart and so put the discovery off. On
tasks built to break, 105 of 108 runs broke when the second agent knew nothing; a
short account of the other's change rescued 89 of 108 (S19, the paper's table 2). It
assumed a complete and correct account.

**Atlas today.** It tries the merge of the last commits of each pair, and shows
which other task changes the same part, uncommitted work included
(`src-tauri/crates/worktree-conflicts/src/lib.rs`,
`src-tauri/crates/task-changes/src/lib.rs`). **Our step:** the missing half is the
message. One press hands the waiting agent a short account of what the other
changed. A person presses; nothing is sent by itself.

**Cheapest test.** Five real clashes, each settled with and without the message.
**Bad idea if** it speaks too often: files in common are not a clash.

### 5. I asked for this: may it go in? From someone who reads no code

**Evidence: growing use, little study.** Among Linear's paying customers the share
of product managers attaching pull requests rose from 3 to 10 % in two years, of
designers from 1 to 8 % (S57, a vendor's own data; opened, not merged). In a study
by the VS Code team, people believed they had to merge a change before they could
try it (S32; the number of people is not given). We found no study of
non-developers approving code.

**Atlas today.** It has the ticket, the worktree and the waiting question. **Our
step:** three things in a row: what you asked, *Try it* in its own folder, then
*Take it in* or *Not yet, because …*, which goes to the agent. Say what no check
covered.

**Cheapest test.** Two people who do not code, one real change each, watched.
**Bad idea if** it makes approval feel safe when nothing was tested.

### 6. Where am I, and what will this button do?

**Evidence: old and steady.** A 2013 study of Git's design says it puzzles even
experienced developers (S26). In the polls, 48 % of 1,511 did not know that the
two sides of a conflict swap between merge and rebase, and 21 % were puzzled by the
question; 14 % of 1,783 had no idea what HEAD means (S6). A VS Code contributor
sums up reports that people cannot tell which folder a session uses or whether a
press commits, sends or merges (S25).

**Who tries.** Every client, with badges. **Atlas today** partly answers: the bar
names the branch and an agent at work there. **Our step:** one sentence on demand
that says the folder, the branch, how many commits stand only on this Mac and who
is working here; and on every press the place it reaches.

**Cheapest test.** Show five people the screen for ten seconds and ask what is
unsent and where Push goes. **Bad idea if** it becomes a standing line nobody reads.

### 7. Which conversation made this commit?

**Evidence: tools ahead of demand.** Entire has 5,439 stars (S20) and Git AI 3,096
(S21). Yet when Claude Code put a link to the session into commit messages of web
and remote sessions unasked, the request to make that a choice drew 123 votes (S22).
Of only 25 developers who answered a survey, 68 % would share their chats (S24).

**Who tries.** Entire keeps the whole transcript inside the repository and has to be
switched on for each one (S59). A report there warns that everyone with access then
reads it (S23). **Atlas today** knows the folder a session was started in, not who
wrote a line, and keeps no past sessions
(`docs/specs/2026-12-22-git-one-screen-two-jobs.md`). **Our step:** a note kept only
on this Mac: this commit was made in that folder while this ticket was at work. It
says *while*, never *by*.

**Cheapest test.** On 50 commits of known origin, count right, wrong and unknown
matches. **Bad idea if** two agents share a folder, or the note ever leaves the Mac
unasked.

### 8. Twenty agent commits, one readable story

**Evidence: moderate.** Squash on merge had 81 votes in GitHub Desktop (S31),
stacked pull requests 43 in lazygit (S30), moving single lines between changes 51
in GitButler, closed this month (S58). Splitting an agent's change is harder than
it looks: four older methods left 20.6 to 37.4 % of histories unable to run (S28).

**Who tries.** Git itself now has an experimental command that joins, splits and
rewords commits, stops at any conflict and runs no hooks (S29). **Our step:** at
merge, offer *As one commit*, with the ticket's sentence as the first draft, and
keep the agent's branch as it was.

**Cheapest test.** Offer it on ten merges and count how often the draft is kept.
**Bad idea because** joining commits also joins their reasons, which need 2 lives on.
So keep each message in the body.

## Wanted, but solved elsewhere: catch up or leave

- **Choosing single lines** to commit: 170 in Zed, open (S33); closed long ago as
  done in GitHub Desktop for discarding (120, S34) and in VS Code (98, S35). A gap
  in Atlas, not a new idea.
- **Set-up of a new worktree** (env files, dependencies): 29 votes. Claude Code now
  has a hook for it (S38).
- **Left-over worktrees:** 36 votes (S39), 19 in Vibe Kanban (S60). Real, and the
  earlier file covers it.

## Looked at and refused

1. **An alarm for conflicts of meaning after a clean merge.** Across 834 runs on
   real, reviewed changes one broke (S19). The authors warn that neither this nor
   their built cases show real frequency. Until someone measures more, an alarm
   would mostly be wrong. Need 4 covers the useful part.
2. **Conversations or links to them inside commits or the repository.** People
   objected to the link (S22) and to the spread of transcripts (S23).
3. **Our own merge editor.** The wish had 2,273 votes in VS Code (S36). Once it was
   the default, a return to marks in the file drew 561 (S37). Two clear sides, the
   reasons for each, and a hand-over to the agent serve better.

## Twelve small annoyances

Ordered by how often the moment comes in a working day. The order is our guess; no
source counts it. "Atlas" says what a look at the code showed on 2026-12-29.

| # | Moment | Expected, and what came | Votes, date | Smallest cure |
|---|---|---|---|---|
| 1 | Committing in a terminal, then looking at the app | The list follows; it still showed old changes, even another branch | 125 and 163 comments, 2024, closed (S40); 30, 2026-06, open (S41) | Read again when files or HEAD move, and while in doubt say how old the list is. Atlas watches the folder; test it with a commit from a terminal |
| 2 | Reading many changed files | A key goes to the next changed file; there was none | 117, 2017, open (S42) | One key for next, one for back, over file ends. In Atlas arrow keys move in the list; none found across changes |
| 3 | A file was only indented anew | Only the real edits; the choice to hide space changes was missing | 97, 2017, closed 2021, title only (S43) | *Hide space changes*, remembered. Not found in Atlas |
| 4 | A file was moved and edited | One file with its edits; one deleted and one new | 61, 2025-11, open (S44) | Show "moved from …". Atlas asks Git for renames; check it for a file not yet added |
| 5 | Typing the message | Letters go into the field; they went to a search box, or Korean input froze | 31, 2020 (S45); 34, 2020 (S46); both closed | Nothing that loads may take the cursor. Atlas guards composed input on Enter; test it with Korean during a refresh |
| 6 | A slip of spelling in the message | A red line under the word; nothing | 450, 2017, closed 2022 (S47) | Turn on the system's spell check in both fields. Atlas sets nothing there, so try it |
| 7 | Looking for the commit from ten past three | The time; "yesterday" came, the time only on hover | 150, 2023 (S48); 118 and 109 comments, 2022 (S49); closed | Exact time in the row or one setting. Atlas groups commits by day; the rows carry no time, the opened commit does |
| 8 | Leaving for the day or another project | A word that work is unsent; silence | 32, 2022, open (S50) | On leaving, one quiet line that counts the commits only on this Mac |
| 9 | A commit hangs on a check | A way to stop; only quitting the app helped | 73, 2023, open (S51) | *Stop* and the last lines of output. The plan of the Git screen has both |
| 10 | Pull when both sides moved on | It joins them or asks one plain question; three settings commands came | 30, 2022, closed (S52) | Say how many commits each side has, offer *Join them*, and name the way back |
| 11 | Opening a project, or a first push | No question unless I asked for something; the key program popped up, or a key with a password was simply refused | 18, 2026-04, open (S53); 363 and 302 comments, 2016, closed 2022 (S54) | Reach the network only on a press; on a refusal name the key and the one command that unlocks it. Atlas starts Git without questions, so the refusal needs these words |
| 12 | A typo seen right after committing | Correct the message in place; another program was needed | 40, 2018, open (S55) | *Change message* on the last commit while it is unsent, or undo it with message and ticks kept |

People also want the message written from what they told the agent, not only from
the lines (24, 2025-10, open, S56). The ticket's sentence is that text.

## What stays unproven

- **How often** any of this happens. Apart from the polls (S6) we found no survey
  from 2024 to 2026 about Git troubles by themselves; JetBrains' yearly survey was
  not read. Watching five people for an hour settles more than votes.
- **That removed reasons change a decision** (need 2). The test of 30 changes says.
- **That people who read no code want to approve on their own** (need 5). Only use
  is counted, not wish or outcome.
- **How agents in terminals show a turn's start** (need 1). One day of trying the
  hosted agents would settle it.
- Most papers were read as abstracts, and web pages through a tool that sums them
  up. The figures of S15 and S19 stand in the papers' bodies, not on their abstract
  pages, so the table links the bodies; they were read twice through that tool.
- What we say about Atlas was read in code; nobody pressed anything for this file.

## Not opened, refused, or not used

- By our own list: Reddit, Stack Overflow's questions, X, Cursor's site and forum.
  So Cursor's worktrees are missing here.
- Refused: a JetBrains research post on feelings about AI (blog.jetbrains.com), the
  2016 paper that tests a simpler Git (core.ac.uk), and a case study of a founder
  who does not code (preprints.org), which showed only a bot check.
- JetBrains' tracker (youtrack.jetbrains.com) answered, but our query mixed in other
  topics, so no vote from it is used. One search for Conductor and Sculptor gave only
  blog posts, not used. Not searched: Hacker News, Tower, Graphite, GitHub
  Discussions as such.
- Two pages held a line addressed to agents (S5, S57). Neither was followed.

## Sources

Issue text carries no licence of its own: facts and ideas only. "Title and counts"
means that nothing else was read.

| Id | Source | Author, published | Read | Licence or terms | What we took | Words | Strength |
|---|---|---|---|---|---|---|---|
| S1 | [Bring undo back](https://github.com/openai/codex/issues/9203) | an issue reporter, 2026-01-14 | 2026-12-29, part, api | no licence seen; ideas only | Demand, and the voice against | ours | asserted |
| S2 | [Rewind chat and edits](https://github.com/openai/codex/issues/11626) | an issue reporter, 2026-02-12 | 2026-12-29, part, api | no licence seen; ideas only | Demand | ours | asserted |
| S3 | [Undo for AI code](https://github.com/anthropics/claude-code/issues/353) | an issue reporter, 2025-03-05 | 2026-12-29, part, api | no licence seen; ideas only | Title and counts | ours | asserted |
| S4 | [Rewind misses shell edits](https://github.com/anthropics/claude-code/issues/87575) | an issue reporter, 2026-08-18 | 2026-12-29, part, api | no licence seen; ideas only | Success reported, files unchanged | ours | asserted |
| S5 | [Checkpointing](https://code.claude.com/docs/en/checkpointing) | Anthropic, a vendor, undated | 2026-12-29, full | no licence seen; ideas only | What rewind does not cover | ours | rule |
| S6 | [Git poll results](https://jvns.ca/blog/2024/03/28/git-poll-results/) | Julia Evans, 2024-03-28 | 2026-12-29, part | copyright notice; ideas only | Shares from self-chosen voters | ours | measured |
| S7 | [Review changes in the editor](https://github.com/anthropics/claude-code/issues/33932) | an issue reporter, 2026-03-13 | 2026-12-29, part, api | no licence seen; ideas only | Demand | ours | asserted |
| S8 | [Approve changes in the editor](https://github.com/openai/codex/issues/2998) | an issue reporter, 2025-08-31 | 2026-12-29, part, api | no licence seen; ideas only | Demand | ours | asserted |
| S9 | [Remarks that reach the agent](https://github.com/zed-industries/zed/issues/59157) | an issue reporter, 2026-06-11 | 2026-12-29, part, api | no licence seen; ideas only | Demand | ours | asserted |
| S10 | [Level Up!](https://arxiv.org/abs/2611.18939) | Kaia Newman and others, 2026-11-13 | 2026-12-29, part | CC BY 4.0 | Reviewers' load; abstract only | ours | measured |
| S11 | [Trust-Calibrated Code Review](https://arxiv.org/abs/2606.01969) | Lo Gullstrand Heander and others, 2026-06-01 | 2026-12-29, part | CC BY 4.0 | Three levels; abstract only | ours | measured |
| S12 | [How humans review AI pull requests](https://arxiv.org/abs/2605.02273) | Kacper Duma and others, 2026-05-04 | 2026-12-29, part | CC BY 4.0 | Most get no review; abstract only | ours | measured |
| S13 | [Developer Survey 2025, AI](https://survey.stackoverflow.co/2025/ai) | Stack Overflow, 2025-07 | 2026-12-29, part | data under ODbL | One share | ours | measured |
| S14 | [Developer Survey 2026](https://survey.stackoverflow.co/2026/) | Stack Overflow, 2026 | 2026-12-29, part | data under ODbL 1.0 | Context in people's heads | ours | measured |
| S15 | [Recovering change rationale, body of version 2](https://arxiv.org/html/2604.10345v2) | Mehedi Sun and others, 2026-07-29 | 2026-12-29, part | CC BY 4.0 | Where goal and need are written; section 3.4.2, table 6 | ours | measured |
| S16 | [Inline blame in Zed](https://github.com/zed-industries/zed/issues/4793) | an issue reporter, 2023-04-14 | 2026-12-29, part, api | no licence seen; ideas only | Title and counts | ours | asserted |
| S17 | [Blame beside the lines](https://github.com/microsoft/vscode/issues/203841) | an issue reporter, 2024-01-30 | 2026-12-29, part, api | no licence seen; ideas only | Demand | ours | asserted |
| S18 | [Agent pull requests and conflicts](https://arxiv.org/abs/2607.04697) | George Xu and others, 2026-07-07 | 2026-12-29, part | CC BY 4.0 | Clash rates; abstract only | ours | measured |
| S19 | [Passes Alone, Fails Together, body of version 1](https://arxiv.org/html/2609.25396v1) | Haocheng Xia and others, 2026-09-21 | 2026-12-29, part | CC BY 4.0 | Rare in real pairs; a message helps; section 4, table 2 | ours | measured |
| S20 | [Entire](https://github.com/entireio/cli) | Entire, a vendor, undated | 2026-12-29, part, api | MIT; ideas only | Stars | ours | measured |
| S21 | [Git AI](https://github.com/git-ai-project/git-ai) | Git AI project, undated | 2026-12-29, part, api | Apache-2.0; ideas only | Stars | ours | measured |
| S22 | [Session link in commits](https://github.com/anthropics/claude-code/issues/66504) | an issue reporter, 2026-06-09 | 2026-12-29, part, api | no licence seen; ideas only | Refusal of the default | ours | asserted |
| S23 | [Transcripts in the repository](https://github.com/entireio/cli/issues/340) | an issue reporter, 2026-02-15 | 2026-12-29, part, api | no licence seen; ideas only | Who can read them | ours | asserted |
| S24 | [From Conversation to Contribution](https://arxiv.org/abs/2607.05677) | Zihan Fang and others, 2026-07-06 | 2026-12-29, part | arXiv default licence; ideas only | Willingness, 25 answers | ours | measured |
| S25 | [Make worktree actions understandable](https://github.com/microsoft/vscode/issues/336620) | a VS Code contributor, 2026-09-17 | 2026-12-29, part, api | no licence seen; ideas only | Questions people cannot answer | ours | asserted |
| S26 | [What's wrong with Git?](https://dspace.mit.edu/handle/1721.1/105233) | Santiago Perez De Rosso and Daniel Jackson, 2013-10 | 2026-12-29, part | CC BY-NC-SA 4.0; ideas only | Puzzles experts too; abstract only | ours | asserted |
| S28 | [Runnable Commit Untangling](https://arxiv.org/abs/2610.11593) | Jinfeng Jiang and others, 2026-10-08 | 2026-12-29, part | arXiv default licence; ideas only | Splits that do not run; abstract only | ours | measured |
| S29 | [git history](https://github.com/git/git/blob/master/Documentation/git-history.adoc) | Git project, undated | 2026-12-29, part, api | GPL-2.0; facts only | What the command does and refuses | ours | rule |
| S30 | [Stacked pull requests](https://github.com/jesseduffield/lazygit/issues/2527) | an issue reporter, 2023-03-29 | 2026-12-29, part, api | no licence seen; ideas only | Title and counts | ours | asserted |
| S31 | [Squash when merging](https://github.com/desktop/desktop/issues/2507) | an issue reporter, 2017-08-19 | 2026-12-29, part, api | no licence seen; ideas only | Title and counts | ours | asserted |
| S32 | [Merging in order to try](https://github.com/microsoft/vscode/issues/316162) | VS Code team, 2026-05-13 | 2026-12-29, part, api | no licence seen; ideas only | One study finding | ours | measured |
| S33 | [Commit single lines](https://github.com/zed-industries/zed/issues/45295) | an issue reporter, 2025-12-18 | 2026-12-29, part, api | no licence seen; ideas only | Demand | ours | asserted |
| S34 | [Discard single lines](https://github.com/desktop/desktop/issues/2402) | an issue reporter, 2017-08-05 | 2026-12-29, part, api | no licence seen; ideas only | Title and counts | ours | asserted |
| S35 | [Stage chosen parts](https://github.com/microsoft/vscode/issues/43887) | an issue reporter, 2018-02-17 | 2026-12-29, part, api | no licence seen; ideas only | Title and counts | ours | asserted |
| S36 | [Three-way merge](https://github.com/microsoft/vscode/issues/37350) | an issue reporter, 2017-10-31 | 2026-12-29, part, api | no licence seen; ideas only | Title and counts | ours | asserted |
| S37 | [Back to marks in the file](https://github.com/microsoft/vscode/issues/160806) | VS Code team, 2022-09-13 | 2026-12-29, part, api | no licence seen; ideas only | Title and counts | ours | asserted |
| S38 | [Set-up step for new folders](https://github.com/anthropics/claude-code/issues/27744) | an issue reporter, 2026-02-22 | 2026-12-29, part, api | no licence seen; ideas only | Need, and that a hook exists now | ours | asserted |
| S39 | [Left-over worktrees](https://github.com/anthropics/claude-code/issues/26725) | an issue reporter, 2026-02-18 | 2026-12-29, part, api | no licence seen; ideas only | Title and counts | ours | asserted |
| S40 | [Git state out of step](https://github.com/zed-industries/zed/issues/13176) | an issue reporter, 2024-06-17 | 2026-12-29, part, api | no licence seen; ideas only | Wrong branch and changes shown | ours | asserted |
| S41 | [Marks stay after a terminal commit](https://github.com/zed-industries/zed/issues/60102) | an issue reporter, 2026-06-29 | 2026-12-29, part, api | no licence seen; ideas only | The moment | ours | asserted |
| S42 | [Keys through changed files](https://github.com/microsoft/vscode/issues/24389) | an issue reporter, 2017-04-10 | 2026-12-29, part, api | no licence seen; ideas only | The moment | ours | asserted |
| S43 | [Hide space changes](https://github.com/desktop/desktop/issues/1940) | an issue reporter, 2017-06-08 | 2026-12-29, part, api | no licence seen; ideas only | Title and counts | ours | asserted |
| S44 | [Moved files](https://github.com/zed-industries/zed/issues/43089) | an issue reporter, 2025-11-19 | 2026-12-29, part, api | no licence seen; ideas only | The moment | ours | asserted |
| S45 | [Typing jumps away](https://github.com/microsoft/vscode/issues/92401) | an issue reporter, 2020-03-10 | 2026-12-29, part, api | no licence seen; ideas only | The moment | ours | asserted |
| S46 | [Message field freezes](https://github.com/microsoft/vscode/issues/112621) | an issue reporter, 2020-12-16 | 2026-12-29, part, api | no licence seen; ideas only | Korean input | ours | asserted |
| S47 | [Spelling in the message](https://github.com/microsoft/vscode/issues/35571) | an issue reporter, 2017-10-04 | 2026-12-29, part, api | no licence seen; ideas only | The moment | ours | asserted |
| S48 | [Always show the time](https://github.com/desktop/desktop/issues/17702) | an issue reporter, 2023-11-08 | 2026-12-29, part, api | no licence seen; ideas only | The moment | ours | asserted |
| S49 | [Standard dates](https://github.com/desktop/desktop/issues/14611) | an issue reporter, 2022-05-13 | 2026-12-29, part, api | no licence seen; ideas only | The moment | ours | asserted |
| S50 | [Warn on closing](https://github.com/microsoft/vscode/issues/152625) | an issue reporter, 2022-06-20 | 2026-12-29, part, api | no licence seen; ideas only | The moment | ours | asserted |
| S51 | [Stop a long commit](https://github.com/microsoft/vscode/issues/171353) | an issue reporter, 2023-01-15 | 2026-12-29, part, api | no licence seen; ideas only | The moment | ours | asserted |
| S52 | [Divergent branches](https://github.com/desktop/desktop/issues/14431) | an issue reporter, 2022-04-21 | 2026-12-29, part, api | no licence seen; ideas only | The moment | ours | asserted |
| S53 | [Key questions nobody caused](https://github.com/openai/codex/issues/17655) | an issue reporter, 2026-04-13 | 2026-12-29, part, api | no licence seen; ideas only | The moment | ours | asserted |
| S54 | [Keys with a password](https://github.com/microsoft/vscode/issues/13680) | an issue reporter, 2016-10-13 | 2026-12-29, part, api | no licence seen; ideas only | The moment | ours | asserted |
| S55 | [Correct a message](https://github.com/desktop/desktop/issues/5219) | an issue reporter, 2018-07-23 | 2026-12-29, part, api | no licence seen; ideas only | The moment | ours | asserted |
| S56 | [Better written messages](https://github.com/microsoft/vscode/issues/273271) | an issue reporter, 2025-10-25 | 2026-12-29, part, api | no licence seen; ideas only | Use the chat's content | ours | asserted |
| S57 | [AI usage in software teams](https://linear.app/data) | Linear, a vendor, 2026 | 2026-12-29, part | no licence seen; ideas only | Share of managers and designers | ours | measured |
| S58 | [Move single lines](https://github.com/gitbutlerapp/gitbutler/issues/2513) | an issue reporter, 2024-01-14 | 2026-12-29, part, api | no licence seen; ideas only | Title and counts | ours | asserted |
| S59 | [Entire checkpoints](https://docs.entire.com/guides/checkpoints/overview) | Entire, a vendor, undated | 2026-12-29, part | no licence seen; ideas only | Where transcripts are kept | ours | rule |
| S60 | [Clean worktrees by setting](https://github.com/BloopAI/vibe-kanban/issues/765) | an issue reporter, 2025-09-17 | 2026-12-29, part, api | no licence seen; ideas only | Title and counts | ours | asserted |
