---
title: A designer, a planner and a content designer draw a screen before it is built
doc_type: improvement
status: current
area: process
date: 2026-12-20
result: "replaced on 2026-12-22 by one led maker: preferred 14 to 8 at the same money, and both screens the trio approved were refused in the app"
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

Less than hoped. The two screens built this way so far were both refused once the owner used
them: Running was merged on 2026-12-21 and refused on 12-22 (#4899), and the For you redesign,
approved over several drawing rounds, was refused on 12-22 with its content in one corner of a
wide window (#4895).

An audit on 2026-12-22 sorted 53 of the owner's complaints since 2026-11-17, on 19 screens. One
reader assigned the causes. Empty or badly proportioned windows came up 15 times and screens that
were too full 15 times, while the designer's brief named only the second. So on 2026-12-22 the way
of working changed:

- An approved still approves a direction; the screen is judged in the app with real data at the
  owner's window sizes.
- A second designer that did not draw it tries to refuse the running screen.
- Each of the three decides its own question; the designer no longer merges critiques into a
  middle ground.
- An empty half of a window is read as a missing fact.

Whether these changes prevent a refusal is not measured yet.

Later that day the trio was compared with one maker on eight sections of a web page, at the
same money. Judges who did not know which was which, and who had first shown that they refuse a
hollow copy, preferred the one maker 14 times to 8 when it was led through four more rounds, one
message each. A list that carried every line of the drafts over did not help the trio (2 to 3).
So the condition below was met, and one `product-designer`, led round by round, now makes the
screen; the planner chooses the problem first when a screen is new, and the fresh designer that
tries to refuse the result stays. App screens were not part of the comparison.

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
