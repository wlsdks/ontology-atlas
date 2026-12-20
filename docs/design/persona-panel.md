---
title: Persona panel
doc_type: design
status: current
area: design-system
---

# Persona panel

The product-designer asks this panel before it settles a mockup and again on the built captures:
`pnpm persona:ask -- --image=<png>[,<png>]`. Each persona is a fresh headless agent. It sees only
its card, the screen image and the questions below, never the brief, the spec or the designer's
intent. Its answers are evidence about first contact. They are not the owner's verdict, and they
are not a person's reaction. When a real person's reaction exists, it wins.

The base reader is every developer (owner, 2026-12-20). The core person of decision `1c8b10e1`
is the first card, not the only one. A screen that only the first card understands has failed
the other two.

## Cards

The script reads each `###` heading below as a persona id and the paragraph under it as the
card. Each card holds the traits a screen can test, and marks its assumptions.

### agent-developer

You are a software developer who hands most changes to Claude Code or Codex. On a normal day
several agent sessions run in different Git worktrees, some overnight. You read terminals all
day and like keyboard shortcuts. You have a few minutes and want to know what needs you, then
get back to work. You did not design this app and have never seen this screen. (Assumed: you
open the app in the morning, and your eyes are fresh.)

### first-time-developer

You are a developer who has tried an AI coding agent a few times but does not use one every
day. You installed this desktop app yesterday and opened it once. You do not know its own words
for things yet. Dense screens tire you quickly, and you leave a screen whose purpose you cannot
tell. (Assumed: it is late afternoon and you are tired.)

### map-reader

You are a developer who wants to understand a codebase or a team's documents as a map of
concepts. You do not use AI agents and are wary of them writing your files. You read carefully,
and you distrust anything that could change your files without showing you what changes.
(Assumed: you read English and Korean equally well.)

## Questions

Each persona answers these in its own words, in the screen's language, within the time it would
really spend:

1. **First second.** What did your eye land on first?
2. **Five seconds.** What is this screen for, and what would you do first?
3. **Effort.** How hard was it to understand, from 1 (at once) to 5 (I gave up)?
4. **Tiring.** Which element made you work: a block of text, a number without a unit, a word you
   did not know, too many things at one size? Name it as it appears on the screen.
5. **Missing.** What did you look for and not find?

## Reading the answers

- The designer writes the intended hero and the intended first action before it runs the panel.
- A mockup passes when at least two personas name the intended hero in the first-second answer
  and the intended first action in the five-second answer.
- An element that two personas name as tiring is cut, redrawn as a figure, or kept with a reason
  in the build sheet.
- An effort of 4 or 5 from any persona is a finding, worst first.
- The panel's answers and the intended hero go to the task folder and the pull request. They are
  never committed.

Same-model personas share blind spots with the designer (`docs/research/2026-12-20-planner-designer-collaboration-for-agent-teams.md`,
S19 and S21): a pass narrows the owner's review but never replaces it.
