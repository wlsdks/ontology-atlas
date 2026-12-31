---
title: "Review read by an agent first"
doc_type: spec
status: current
area: product
date: 2026-12-31
decisions: [aa8a4f06-c5df-4c00-94cc-246f6c71a12d]
---

# Review read by an agent first

**One sentence.** Press once in Review, and an agent reads every description whose code moved; you are left with the ones that are wrong, each with
the words that would replace them, and the ones it could not tell.

## The person and the moment

Somebody opens Review a week after agents changed the code. It asks 53 questions, one a page. Most need no change: the code moved and the
description still holds. They answer three and close it, and the map goes stale. This repository's own map held 53 such questions on 2026-12-30.

## What the owner chose

On 2026-12-31, from three drawn forms: the list on the left, the document and the changed code on the right, with the agent's answer over them.
After a trial, three changes to it: **Correct it like this** is not the primary button; a second agent reads each correction, and where it doubts one
the reason stands in the place of the button; the heap of what was marked is called **Nothing wrong after this change**, not **Still right**.

## What happens

1. **Before.** A card over the list says how many wait, which agent reads and that the descriptions and the changed code go to the service it is
   connected to. It is offered from three questions on; fewer a person answers sooner.
2. **While it reads.** Ten concepts a run, one run after another, until nothing waits, a run fails or the person stops it. Each run's results come
   as it ends. The person may go on answering, leave and come back; the rail's Review tile shows the progress, and a card tells the end elsewhere.
   No concept is sent twice in one hand-over.
3. **After.** The questions stand in heaps: no longer right, cannot tell, then what no agent read. The tab counts these alone.
4. **Nothing wrong after this change** is folded under them. Each opens with the agent's reason over its document, what was not checked, and
   **Undo, I will look**, which makes it a question again. It stays a week.

## What an answer may do

| The agent says | Atlas writes by itself | On the person's press |
|---|---|---|
| accurate | one `evidence_checked` line, committed | Undo |
| outdated, with words | nothing | the words the person sees, or their own, with the mark in one commit |
| outdated, without words | nothing | the correction by an agent, as before |
| cannot tell | nothing | the usual answers |

- A replacement counts only where its passage stands exactly once in the body, is a sentence and not a heading, a table or a fence; three a concept.
- **The second agent** gets the old and the new words and the file names, never the first one's reason. It is asked to find the case that makes a claim
  false. "Holds" gives the button; a doubt gives its reason; no answer says that there was no second check.
- The turns are read-only: no tool that writes, no shell. The key `evidence_checked` stays refused to every tool.

## Where it is committed

On a working branch as before: on it. With the remote's default branch checked out: on the local branch `atlas/recheck`, whose commits are made from
the objects of the repository, with no checkout, no index and no hook. The files on disk do not change.

- Each commit there names every document it answered and the text of it at `HEAD`. An answer stands exactly as long as `HEAD` has that text.
- The branch is not written to where a commit on it is not Atlas's or a worktree has it open. The page says which, and what to do.
- At the foot of the list stands how many documents were answered there, and **Ask to merge**: a request drafted in the map's conversation, which the
  person reads and sends. It says to follow the repository's own way, and to open a pull request where that is the way.

## What it was measured on

A trial of 40 past changes, before the second agent existed, with the marks fixed first:

| Mark | Opus | Sonnet |
|---|---|---|
| Of 20 replayed changes that did make a description wrong, called accurate: at most 1 | 1 | 1 |
| The passage found once: at least 95 % | 45 of 45 | 42 of 42 |
| A false statement in a correction: at most 5 % | 3 of 45 (7 %) | 9 of 42 (21 %) |
| Right as written: at least 80 % | 41 of 45 (91 %) | 32 of 42 (76 %) |

The false statements mostly said more than the code does ("always", "every"). That is why the second agent exists. Its effect is measured on
questions not used here, by the same marks, before anybody calls the 5 % met.

## Left out

- Accepting several corrections at once. Each is a sentence somebody will rely on.
- A push, a pull request opened by Atlas, or a merge of `atlas/recheck`.
- Another agent than Claude Code: the read-only turn exists for it alone.
- Reading by itself, without a press. The nightly recheck in Automations stays what does that.

## Revisions

- 2026-12-31: first version, with the build.
