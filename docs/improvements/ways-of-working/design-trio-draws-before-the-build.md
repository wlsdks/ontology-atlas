---
title: A designer, a planner and a content designer draw a screen before it is built
doc_type: improvement
status: current
area: process
date: 2026-12-20
result: "not measured yet; one screen redesigned in four rounds with four relays the trio now sends itself"
---

# A designer, a planner and a content designer draw a screen before it is built

## The problem

On 2026-12-20 the owner judged the For you destination unusable: almost nothing on a wide
window, no visual weight, odd wording. It had been built from a spec, and no designer saw it
until it was built. The design agent was named and briefed as a reviewer. It drew from a fixture
that does not reproduce the Harness proposal rows, so nobody saw three identical rows. It had no
message tool: in one redesign the lead relayed four messages between it and the planner. Its
first two directions were competent; the owner asked for far better.

## What we did

The reviewer became the `product-designer`, which draws first and judges after. It works in a
trio with the product-planner, which rules on what the data holds, and the content-designer,
which names things. The steps:

- They capture the real screen and the real data first.
- The designer draws distinct directions.
- The planner and the content designer each critique against the goal before reading each
  other.
- The designer merges the critiques and hands the implementer a build sheet: the mockups, a
  scale sheet and the copy.
- After the build the designer walks the result.

Each screen spends one hero, and a quantity or comparison becomes a small figure rather than a
sentence. The rules live in `.claude/agents/product-designer.md` and `/ui-build` §0-P.

## What it saved

Not measured yet. The For you redesign took four rounds. The fourth, after goal-stated critique
("it reads as a report, not a decision"), is the first the owner did not reject.

## What we compared it with

- A separate UX agent: its work would overlap the planner's flow and the designer's picture.
- Rebuilding the design system: tokens and primitives held; the screens failed one level up,
  which is why `docs/DESIGN-SYSTEM.md` gains a screen-patterns section instead.

## What it can miss, and when to go back

Three agents cost more tokens than one. If the owner keeps rejecting first trio drafts, or a
trio round costs more than the rework it prevents, go back to the planner-only partner.

## Where the idea came from

[Planner and designer collaboration research](../../research/2026-12-20-planner-designer-collaboration-for-agent-teams.md):
the product trio, Shape Up, the GDS guidance on real data, NN/g parallel design, and critique
against goals.

## Commits or pull requests

The pull request that renames the design-reviewer. Rounds and relays are counted from the
2026-12-20 For you redesign session.
