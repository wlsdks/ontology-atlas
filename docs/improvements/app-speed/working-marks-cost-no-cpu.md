---
title: "The marks that say an agent is working take no processor time"
doc_type: improvement
status: current
area: desktop
date: 2026-12-24
result: "the app at 1% of a processor core instead of 17% while an agent works"
---

# The marks that say an agent is working take no processor time

## The problem

While an agent works, Atlas shows a turning ring, a breathing dot and a light passing over the words.
Each kept the app drawing 60 times a second. The rule for such loops allowed `transform` and `opacity`
because the system can move a finished picture without drawing it again. That is true of a whole
element. It is not true of a shape inside an `<svg>` picture in WebKit, the engine the macOS app runs
on: there the picture is drawn again for every frame. The light over the words was a gradient painted
into the text, so it was drawn again too. Shown by measuring each mark alone.

## What we did

The ring, the dot's halo and the automation light now move the whole `<svg>`. The light is a second,
bright copy of the words behind a soft window; the window moves one way and the copy the other, so the
copy stays on the words (`src/shared/ui/agent-dock/working-text.tsx`, `app/styles/base-foundation.css`).
The motion contract refuses a work loop placed on a shape
(`tests/contract/motion/infinite-motion.contract.test.ts`).

## What it saved

The system web view on an 18-core Mac, 5 s for each mark beside 150 still paragraphs, 2026-12-24. The
figure is the page's process and its drawing process together, as a share of one core.

| Mark | Before | After |
|---|---|---|
| Light over three lines, three runs | 7.6 to 9.8% | 0.0 to 0.1% |
| Turning ring, one run | 5.4% | 0.0% |
| Breathing dot, one run | 6.6% | 0.0% |

In a build of the app, with a stand-in agent whose tool call kept running and the map at rest, all the
app's processes together took 16.7% of a core with the painted light put back by a style, and 1.1% and
1.0% without it, before and after (6 s each).

## What we compared it with

Moving the painted gradient in 24 steps took 2.6% and looked jerky; in 48 steps, 5.0%.

## What it can miss, and when to go back

The figures leave out the system's own window compositor. The opening scenes of the map and of the
ontology reading still move shapes inside a picture; they last seconds. The light adds brightness to
the words, so it suits a dark page only; a light theme needs another mixing.

## Where the idea came from

Our own measurement. The general rule is in
[web.dev, animations guide](https://web.dev/articles/animations-guide).

## Commits or pull requests

The commit that adds this file.
