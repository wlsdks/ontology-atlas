---
title: "A page that looks again asks Git once"
doc_type: improvement
status: current
area: git
date: 2026-12-31
result: "Opening Review sends each question to Git once, where five were sent twice within eight milliseconds"
---

# A page that looks again asks Git once

## The problem

Every question about Git carries a number, the look, and is asked again when the number rises. Review
raises it as it opens, because no other screen may have asked Git for a while. It did so in an effect that
ran after its own questions had gone out, so each went out with the old number and, about eight
milliseconds later, with the new one. Git did the work of both at the same time, and each made the other
slower. The person saw the second answer.

## What we did

Review raises the look before the page's effects run, and an effect that still holds the older number
leaves its question to the render that follows (`isPastLook` in `src/shared/lib/open-vault/git-look.ts`,
used by `src/features/vault-ontology/model/git-answers.ts` and
`src/views/change-briefing/model/use-recheck-board.ts`). The list of what a mark stands on can come again
as an equal one while the page fills; the second then waits for the answer that is on its way.

## What it saved

Opening each screen of the built app in turn and listing the reads that were sent again with the same
words within 1.2 s. A copy of this repository with 27,553 commits, on the owner's Mac while other work ran.

| Question of Review | Before | After |
|---|---|---|
| What the listed documents stand on | 2 at once, 1,117 and 1,147 ms | 1, 581 ms |
| The last work | 2 at once, 809 and 715 ms | 1 |
| The cited lines that changed | 2 at once, 288 and 282 ms | 1 |
| Uncommitted documents | 2 at once, 35 and 44 ms | 1 |
| Whether marking is held | 2 at once, 15 and 17 ms | 1, 6 ms |

One run each, and the Mac was less busy in the second one, so the times are not a fair comparison. The
number of questions is.

## What we compared it with

Leaving out the look when the page opens: Git may have moved since the last screen that asked, and the page
would show the old answer for up to a minute.

## What it can miss, and when to go back

A new effect that asks Git with the look has to leave out the older number too, or it asks twice again. The
Git and Work screens still ask three small questions twice, 86 ms at most, and were left as they are.

## Where the idea came from

The same fault on the Clean up page
([a cleanup plan judges worktrees side by side](a-cleanup-plan-judges-worktrees-side-by-side.md)).

## Commits or pull requests

The commit that adds this file.
