---
title: Many agents at once, and where each piece of work stands
doc_type: idea
status: draft
area: harness
date: 2026-12-24
description: "Monitor says of every piece of work whether it is merged and what it waits for; Harness shows how long finished work waits in this repository and which rule would shorten it."
---

# Many agents at once, and where each piece of work stands

**In one minute.** One person now starts many pieces of work, and several sessions carry them in many
worktrees. The person asks about the *piece*: is it merged, what is it waiting for, does it need me?
Every screen answers about something else: a session, a folder, a branch or a commit. And once a
piece is merged and its folder removed, it leaves Monitor, so the person asks an agent.

**Recommended:** two halves, in the two places that already do half of each.

1. **Monitor says where each piece stands.** One line for each piece, in words, with the reason it
   waits. What reached the main branch today stays on the list after its folder is gone.
2. **Harness manages the way of working.** It shows how long finished work waits before it is merged,
   which pieces waited longest, and hands an agent the rule that would shorten it. The Conflicts tab
   grows into this; no tab is added.

**The strongest argument against it:** asking the agent is easy, and Claude Code's own list of
sessions already shows a pull request's state. A script that prints our list, used for three days,
can end this idea before any screen is built.

**Words.** A *piece of work* is one branch with commits or changed files the main branch lacks. A
*worktree* is one more working copy of the same repository. *Merged* means that the main branch holds
it. A piece *stands on* another when it was started from that one and needs it first.

## Person and moment

1. **A developer who hands changes to Claude Code or Codex** (the person of decision `1c8b10e1`). They
   started eight things this morning. They come back from lunch and want to know what is in, what is
   stuck and what needs them, before they start a ninth.
2. **Someone who hands work to agents and does not program.** They asked for three changes to their
   product. An agent said "done" an hour ago, and the product looks the same. They do not know that
   "done" and "merged" are two things, or that anything lies between them.

**What was observed.** One person, the owner. They ask "is it merged?" and "how much longer?" many
times a day (the lead's account; not counted). It is not new: on 2026-11-21 and 22 the owner asked for
a view of who holds which worktree, with pull requests, checks and time left
([the first spec](../specs/2026-11-21-work-status-destination.md)). The parts about checks and time
left were never built. The second person above is an assumption.

**What the screen must answer at a glance**

1. Is it merged?
2. If not, what does it wait for?
3. Which ones need me?
4. Is anybody still working on it?
5. Would anything be lost if I closed this now?

For the first person the branch name and the commit count stand on the line. For the second, the title
and the words are enough, and *merged* carries one explaining line: "It is part of the product's main
version now."

## Problem

**The unit is wrong.** Harness draws the path of *one* change. Monitor's sessions are programs, its
worktrees are folders. None of them is what the person handed out.

Measured here on 2026-12-24, from Git alone, in one look at about 10:35:

| What | Count |
|---|---|
| Worktrees | 41, on 18 cores with a load of 76 |
| Branches in them with commits of their own | 28; in 24 of them the newest is under an hour old |
| of which stand on another unfinished branch | 7 |
| Pairs of those branches that change one of the same files | 115 of 378 |
| Merges into `main` in the last 24 hours | 37 |
| of those, still a branch on this computer | **0** |

- **The last row is the heart of it.** We remove a branch as soon as it is merged, as we should. So the
  answer to the question asked most often is on no list of the work. Review › Merged tells what was
  merged, but not in the place where the person watches the work.
- **A plain count misleads.** Six worktrees read as 209 to 242 commits not merged. They stand on one
  large branch; five of the six have 13 to 15 commits that are nowhere else.
- **One session is not one piece.** Here one session leads agents in many worktrees at once (the lead's notes).

**Finished work waits, and the wait is long and uneven.** We took the time from a branch's last own
commit to its merge. It holds everything after the writing: checks, review and waiting for a turn.

| Merges since 17 December | Middle | The slowest tenth begins at |
|---|---|---|
| the first 155 | 13 min | 47 min |
| the newest 50 | **57 min** | 199 min |

For the newest 50 this is 45% of all the hours between first commit and merge. Pieces merged together
count once. Why it grew is not shown: the changes, the load and the checks all changed in those days.

**"How much longer?" has no honest number.** Of the newest 50, only 12 lie within half of the middle
value, from 28 to 85 minutes. A forecast of "57 minutes" would have been badly wrong three times in
four. What can be said is how long it has waited and what stands before it.

**Why it waits: what we met this week.** One repository, and mostly single cases.

| What happened | Is it only ours? | Where it belongs |
|---|---|---|
| Six worktrees compiled one large program at once, up to 3 GB each | No, for any compiled language | [Build the same thing once](build-once-across-worktrees.md). Nothing new here. |
| The same check ran three times: agent, lead, CI. In 125 local runs (10.5 h summed) the slowest step took 3.5 h and failed 4 times in 73, at least 2 of them not because of the change | The pattern is general, our steps are not | Harness, as a cause of waiting |
| Finished branches waited in line though nothing tied them together | Yes when a script or a lead makes the line | The status line: "waits for nothing Atlas can see" |
| Taking one side of a conflict whole dropped two tests | No | Already the next slice of [Conflicts](../specs/2026-12-12-harness-conflicts.md) |
| Two worktrees used one temporary file name; an agent deleted other agents' files | No | One line in the project's rules for agents, no screen |
| Merged branches, folders and build output stay behind | No | Built: Clean up merged, in Monitor |
| Nobody can say what is finished, merged or waiting | No | **The first slice** |

**What people do today.** They ask an agent, open one terminal tab after another, or look at the pull
requests. Asking is the one to beat: it needs no screen and answers in the person's own words. It also
costs a turn in which the agent reads its conversation again, and it stops being true a minute later.

## Which screen owns what

| Screen | Its question | What this idea changes |
|---|---|---|
| **Monitor** | What is going on now: sessions, pieces of work, this computer | Its Worktrees tab lists pieces of work, not folders |
| **Git** | What is in this piece, and what do I do with it? | Nothing. Its planned list of unfinished work must be **this list**, not a second one |
| **Harness** | How is work done in this repository, and what should change? | Conflicts becomes Parallel work |
| **Needs you** | What can only I decide? | Nothing |
| **Review** | What was merged, and what should I look at again? | A merged line opens it |
| **Agents** | Setup | Nothing |

**Where this differs from the owner's idea.** The owner asked for a feature in Harness that manages
work in many worktrees. I recommend that the *state* of the work stands in Monitor and the *rules* in
Harness. The reasons:

- The owner ruled that Harness is what an agent meets in the repository (`efb93f30`) and that the page
  of running sessions follows the agents (`5b83163d`, now Monitor, `e2222feb`).
- State changes every minute and rules change every few weeks. On one page the first hides the second.
- Monitor may already read all it needs. Harness may not read who is waiting for the person.

*Wrong if*, in the first week with the list, the owner opens Harness first in three of ten times they
want to know whether something is merged. Then the list moves there.

## What Atlas can know

**From this computer, already allowed while Monitor is visible**

| Fact | From | Limit |
|---|---|---|
| Pieces, their commits, changed files, age | Git | None |
| Merged | Git: the main branch holds it | As old as the last fetch, so the line says when that was |
| Merged as one squashed commit | Git: nothing left to add | Says "nothing to add", never "merged" (`304ae050`) |
| Stands on another piece | Git: they share commits `main` lacks | Git named the start of 10 of 15 branches here on 22 December; for the rest it is worked out or unknown |
| Collides with another piece | Harness's trial merges | Committed work only |
| Sign of work | Running programs, file changes, the steps of a session | An agent that only thinks leaves no sign |
| Waits for the person, or failed | Claude Code's own session list | Claude Code on macOS only; Codex shows only that it is open |

**What needs a new decision**

- Asking GitHub, or another host, for the state of checks and pull requests. Today Atlas asks GitHub
  only on a press, for descriptions of merged changes. Asking again and again is a new transfer.
- Reading while Monitor is hidden, which a notice on the Mac would need.
- Keeping a history of why each piece waited. Today nothing of the kind is stored.

**What Atlas must not claim**

- *Finished.* It sees commits and silence. It says "no sign of work for 40 min".
- *Tested, safe or ready to merge.* It knows no result of a check for a given commit.
- *How much longer.* See the count above.
- *Repeated for nothing.* The same command twice may be two different checks.
- *Who changed it.* Git names an author, not a session.

**General, and only ours.** Everything in the first table works in any Git repository, with no script
of ours. The length of the wait needs only Git too. The turns that heavy checks
take, the store of passed checks and the clean-up commands are ours. Atlas names none of them to other
people. At most it passes on the lesson, in a sentence their agent can act on.

## What happens by itself, on a press, or never

| Part | How | If it did not exist |
|---|---|---|
| The list with its words, while Monitor is open | By itself | The person asks an agent. This is the idea. |
| "Merged today", for pieces already removed | By itself | The question asked most stays without an answer |
| The count at the top: merged today, not merged, need you | By itself | The person counts lines |
| Ask the remote again | A press, exists | "Merged" can be hours old |
| Clean up merged | A press, exists | Disk fills |
| Copy a note for a session whose work collides | A press, exists | It is found at the merge |
| How long finished work waits, in Harness | By itself, on opening | Nobody sees that it grew from 13 to 57 minutes |
| Ask an agent why, and to change the rule | A press, then a merge by the person | The figure is only a complaint |
| A stage board with columns | **Left out** | Nothing is lost. It would show stages Atlas cannot see. |
| Time left | **Left out** | The person asks once more. Saying a wrong number is worse. |
| Merge, push, queue or stop work by itself | **Never here** | Atlas did not start these agents and does not know their order |

## Ways to do it

| Way | Gives | Costs | Verdict |
|---|---|---|---|
| **A. No screen.** The lead agent, or a small script, prints the list | Most of the answer, today | Someone has to ask or keep it running; useless to a person without a terminal | **The one to beat, and the first test** |
| **B. State in Monitor, rules in Harness** | Every question above, with reads that are already allowed | Two places to learn; a line of words that must never be wrong | **Recommended** |
| **C. A board in Harness**, each piece moving from Edit to After merge along the path it already draws | One picture, where the owner asked for it | A third list of the same branches. Atlas cannot tell commit, check and review apart, so most cards would stand in one column | Rejected |
| **D. Atlas conducts:** it limits how many build, orders the merges and merges them | The most, if it worked | Every agent must obey it, also those it did not start; it needs write rights in every repository; one wrong merge costs more than all the waiting. An earlier plan of this kind, of 2026-11-22, was never built | Rejected. Look again when most agents are started from Atlas |

**Later, 2026-12-25.** The owner asked for the first part of D alone: when heavy work may start, with no merging
and no order. [Atlas shares the computer](share-the-computer.md) looks at that part again. The rest of D stays rejected.

## The first slice

**In Monitor, the Worktrees tab becomes the list of work.** It asks Git one more question, about the
main branch itself. It stores nothing, and nothing leaves the computer. What changes for the person:

1. When they open it, one sentence stands on top: for example "37 merged today. 28 not
   merged, 2 need you."
2. Each line leads with what the work *is*: the newest own commit's title. The branch name is second.
   Today the title disappears as soon as a session works there.
3. Each line then gives **one** reason, the first that is true: needs you, failed, being worked on,
   collides with another, stands on another, has files not committed, no sign of work for 40 minutes.
   Beside it stands "only on this computer" where that is so, because that is what could be lost.
   A piece with none of these reads "Not merged. Waits for nothing Atlas can see." That is the line
   a person can act on at once.
4. It counts only the piece's own commits, so work that stands on a large branch no longer reads as 240.
5. **Merged today** lists what reached the main branch, newest first, with its time, whether or not a
   folder is left. A press opens it in Review.
6. The list says when Git last heard from the remote. When Atlas could not read the programs or the
   session list, the line says so and never "no sign of work".

A small list (one session, two branches) shows the same lines and no sentence on top. With only one
branch, today's page stays.

**Then, in Harness: Parallel work**, in place of Conflicts, with the collisions first as today. Below
them stands one figure from Git, "Finished work waits 57 min here. Before that: 13 min.", and the
five pieces that waited longest. **Ask an agent why** sends those five to the person's agent, which may
read the pull requests and checks with its own access. It answers with the cause and proposes one rule
as a change the person merges. The same figure, afterwards, says whether it helped. Atlas says nothing
when there are fewer than twenty merges to compare.

**Later, each only if the slice before it leaves a gap**

- *What the remote says.* If the person still asks after slice one, and what they lack is the state of
  the checks. It needs a decision, and only Monitor being visible may start it.
- *A notice on the Mac* when a piece is merged or needs the person. It needs reading while hidden.

## Prove it here first

| Step | What we do | The figure to beat |
|---|---|---|
| 1. Three days as now | The lead marks each time the owner asks "is it merged?", "how much longer?" or "what is waiting?" | Not known yet. This gives it. |
| 2. Three days with a script | It prints the list above. No screen. | A **tenth** of step 1. That is what "ten times better" means here. |
| 3. The first slice | The same count, in the installed app | No worse than the script |
| 4. The rules | Finished work waits, newest 50 merges | From **57 min to 13 min** in the middle, and the start of the slowest tenth from 199 to under 60 |

In step 2 the owner also answers the five questions for ten pieces from the list alone. Nine of ten
must agree with Git and the pull requests, and none may say "merged" wrongly.

## Which of our own repairs must hold first

A rule we recommend to others must have worked here. The state on 2026-12-24:

| Repair | State | What has to be measured |
|---|---|---|
| Leave to CI what CI repeats | Being redesigned. One repair merged about 6 minutes after its pull request opened, another branch's local checks alone took about 35. One case each. | Wait over 50 merges, and how often CI fails on something a local run would have caught |
| Small pieces, at most four joined (`32da0cde`) | Decided today | Its own check on 2027-01-07 |
| Heavy steps take turns | Built, and the load still reached 94 | Which builds go around it: [those agents type themselves, nearly half](share-the-computer.md). We still recommend no such rule until its test. |
| Each worktree has its own temporary names and scratch folder | Not repaired | No test breaks another worktree for two weeks |
| Name the lines a merge dropped | A command exists; 4 of the 23 merges it named were false alarms | Whether it names the two dropped tests |
| Remove merged work at once | Works | Nothing. It is why "merged today" cannot be read from folders. |

The first slice in Monitor waits for none of these. It only needs the rule that a failed reading of
programs is never told as "no agent", which Monitor has today. The Harness half waits for the first two.

## What is new

Read on 2026-12-24, on their own pages; ideas only.

- [Claude Code's agent view](https://code.claude.com/docs/en/agent-view) is the closest. It groups
  sessions by what they need, and colours each one's pull request, merged included. It lists its own
  background sessions; agents that a session starts have no line of their own. So work that one session
  spreads over many worktrees has no line for each piece, and Codex is not in it. We read most of the
  page, not all.
- [Parallel Code](https://github.com/johannesjo/parallel-code) (MIT) sorts tasks by need: needs you,
  stopped, working, in a pull request. Its page does not say what happens to a merged task, or what a
  task waits for.
- Our own study of [Git with parallel agents](../research/2026-12-22-git-pain-with-parallel-agents.md)
  found leftover folders, wrong comparisons and late collisions reported by many people. It did not
  look for "is it merged?", so that this matters to others is **not shown**.

New would be three things together: a line for each *piece*, whichever tool or session carries it; an
answer that outlives the folder; and a figure for the waiting that leads to one rule. Each is small. If
Claude Code gives subagents' branches a line of their own, half of the first is gone.

## What would prove it wrong

- **The script does as well.** After step 2 the owner says that the printed list is enough. Then ship
  the instruction and build no screen.
- **The questions stay.** With the list open they still ask more than a third as often. Then what they
  lack is the state of the checks or the time left, and the first slice answers the wrong question.
- **It is only us.** Of five people who run three or more agents, four know what is merged without
  asking anybody. Ask them before the Harness half.
- **The words are wrong.** Once in the first week a line says "merged" or "no sign of work" and it is
  not so. A list that has to be checked is worth less than the question.
- **The wait is not the rules.** After two repairs the figure has not moved. Then the time goes into
  review or into the change itself, and the Harness half has nothing to offer.

## Names, for the content designer

English only, because documents are English; the Korean goes into `messages/` with the spec. None of
these is final. Test them with readers.

| Place | Candidate | Question |
|---|---|---|
| Monitor's tab, today Worktrees | Branches | Does it still fit when a merged one has no folder? |
| Harness's tab, today Conflicts | Parallel work | Do people look for collisions there? |
| Groups | Not merged / Merged today | Kept from what developers say |
| Reasons | Needs you · Failed · Working · Conflicts with {branch} · Stands on {branch} · {n} files not committed · No sign of work for {time} | Is "stands on" understood, or is "needs {branch} first" plainer? |
| No reason found | Waits for nothing Atlas can see | Honest, but does it read as an error? |
| The figure | Finished work waits {time} | "Finished" is claimed here. Is "from last commit to merge" better? |

## Questions for the designer

1. Forty lines, a sentence on top and one reason each: how does the person find the two that matter in
   the first second?
2. A merged piece is good news and also over. How long does it stay, and how quiet is it?
3. Work stands on other work in 7 of 28 cases. Is that a word on the line, an indent, or both?
4. What does the same tab look like with two branches, so that a beginner does not meet a control room?
5. How does a line move from Not merged to Merged today while the person is looking, when no line may
   move under the pointer?
6. How does Harness show one figure and five names without looking like a report?

## Where the figures come from

The tables under Problem were counted on 2026-12-24 with `git worktree list`, `git rev-list` and
`git log --first-parent --merges` on this repository. The wait is the time from the newest commit of a
merged branch that is not itself a merge, to the merge. The figures about checks and builds are the
lead's working notes of the same week and are not in the repository. The Mac was busy throughout.
