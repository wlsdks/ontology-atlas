---
title: Motion skills for agents, and what our download page can learn from them
doc_type: research
status: current
area: design-system
date: 2026-12-28
---

# Motion skills for agents, and what our download page can learn from them

**Question.** Which open motion skills and toolkits for coding agents, and which
web techniques, should shape a refined and striking download page now?

**Answer.** Learn from four files: Emil Kowalski's choreography skill (S1), the
HyperFrames motion guide (S2), Impeccable's motion review (S3) and Anthropic's
frontend-design (S4). Let the real app window play one short sequence in the
page with what we already ship, and add no animation runtime. Two decisions
stood in the way when we asked: "No motion" on `/download` (c5bb7611) and no map
on the website (dd593fac). 4dce1f77 has since settled both; the pages play
scenes drawn by code instead of captures.

## Ranked techniques

### 1. One sequence in the real window, once

Several sources agree that one authored moment beats scattered entrances (S3,
S4). Move between real captures of the app: a task handed over, work done, the
report arriving. Keep it at five seconds or less, since longer automatic
movement needs a pause control (S12), with a replay button and the report as
the last frame. The first frame must be a visible image: an image counts for
the largest paint, an element at opacity 0 does not, and canvas is not listed
(S15). Reduced motion shows the last frame.

### 2. A timeline table before any code

Give each element a role: lead, support, decoration or still (S1). A hold of 0.3
to 0.75 s comes before the payoff (S2); that an effect starts on the frame of its
cause is our own rule. Headlines and buttons do not move.

### 3. Motion that can be stopped at any time

Build the sequence so that any instant can be drawn on request, as film tools
do (S2). Then capture before, first, middle, last and settled frames, in
normal and reduced motion, and have a reviewer who did not build it judge them
(S3).

### 4. At most one scroll-linked effect, without pinning

Native scroll timelines now work in Chrome 115, Safari 26 and Firefox 159 of
2026-10-27 (S11), so this costs no script. Most people in a usability test were
at least mildly disoriented by altered scrolling (S13), and text that waits for
scroll slowed readers (S14). Only the window may respond.

### 5. A small camera push on the capture

The report picture is 3,120 px wide in a frame of at most 1,376 px. By our
arithmetic it can grow about 1.13 times on a double-density display before it
blurs; a closer view needs its own capture.

## Compared

| Source | Use for this page |
|---|---|
| Motion AI Kit (S5) | Fits the library we have; audits are paid. The smallest animate function is 3.3 kB, the full component about 33 kB (S16) |
| LottieFiles skill (S6) | Good checklist, but asks for constant ambient motion, which our website rule refuses and S2 allows only in slow, small doses |
| GSAP skills (S7) | Good on timelines. The library's own licence is not open source (S18), so our licence gate would refuse it |
| Remotion skills (S8) | Makes video files. For-profits above three employees need a paid licence (S19) |
| Rive skill (S9) | A pointer to documentation; the engine is 2.4 MB before compression (S17) |
| Theatre.js (S10) | No public commit since April 2024; one search found no skill |
| Claude Motion (S20) | A product for Team and Enterprise plans; we saw no repository |

## What stays unproven

- We found no independent test comparing a live window with a video.
- Every timing value is its author's advice. A five-second test with people new
  to Atlas, with and without the sequence, would settle whether it helps.
- Compressed sizes were not measured; the file sizes here are uncompressed.
- Install counts (S21) and stars show reach, not quality.

## Sources

| Id | Source | Author, published | Read | Licence or terms | What we took | Words | Strength |
|---|---|---|---|---|---|---|---|
| S1 | [choreograph/SKILL.md](https://github.com/emilkowalski/skills/blob/main/skills/choreograph/SKILL.md) | Emil Kowalski, 2026-12-26 | 2026-12-28, part, api | MIT | Roles, overlap, frame stepping | ours | asserted |
| S2 | [hyperframes motion.md](https://github.com/heygen-com/hyperframes/blob/main/skills/hyperframes/references/motion.md) | HeyGen, 2026-12-27 | 2026-12-28, part, api | Apache-2.0 | Hold, no decorative loops, seekable checks | ours | asserted |
| S3 | [impeccable-motion-reviewer.md](https://github.com/pbakaus/impeccable/blob/main/.claude/agents/impeccable-motion-reviewer.md) | Paul Bakaus, 2026-12-28 | 2026-12-28, part, api | Apache-2.0 | Focal moment, five captures, fresh reviewer | ours | asserted |
| S4 | [frontend-design/SKILL.md](https://github.com/anthropics/skills/blob/main/skills/frontend-design/SKILL.md) | Anthropic, 2026-09-03 | 2026-12-28, part, api | Apache-2.0 (LICENSE.txt in the skill folder) | One orchestrated moment | ours | asserted |
| S5 | [motiondivision/ai-kit](https://github.com/motiondivision/ai-kit) | Motion, 2026-11-28 | 2026-12-28, part, api | MIT in the npm package; no licence file seen | Free skill, paid audits | ours | asserted |
| S6 | [motion-design/SKILL.md](https://github.com/LottieFiles/motion-design-skill/blob/main/skills/motion-design/SKILL.md) | LottieFiles, 2026-11-19 | 2026-12-28, part, api | MIT | Checklist; the ambient-layer disagreement | ours | asserted |
| S7 | [greensock/gsap-skills](https://github.com/greensock/gsap-skills) | GreenSock, 2026-04-21 | 2026-12-28, part, api | MIT | One labelled timeline | ours | rule |
| S8 | [remotion-best-practices/SKILL.md](https://github.com/remotion-dev/skills/blob/main/skills/remotion-best-practices/SKILL.md) | Remotion, 2026-12-21 | 2026-12-28, part, api | no licence file seen; ideas only | What the skill is for | ours | rule |
| S9 | [rive-app/skills](https://github.com/rive-app/skills) | Rive, 2026-10-29 | 2026-12-28, part, api | MIT | What the skill holds | ours | rule |
| S10 | [theatre commits](https://github.com/theatre-js/theatre/commits/main) | Theatre.js, 2024-04-11 | 2026-12-28, part, api | Apache-2.0 core, AGPL-3.0 studio | Last public commit | ours | asserted |
| S11 | [scroll-timeline.json](https://github.com/mdn/browser-compat-data/blob/main/css/properties/scroll-timeline.json) | MDN, undated | 2026-12-28, part, api | CC0-1.0 | Support versions and dates | ours | rule |
| S12 | [Understanding 2.2.2](https://www.w3.org/WAI/WCAG22/Understanding/pause-stop-hide.html) | W3C, 2026 | 2026-12-28, part | W3C licence linked from the page | The five-second limit | ours | rule |
| S13 | [Scrolljacking 101](https://www.nngroup.com/articles/scrolljacking-101/) | Nielsen Norman Group, 2023 | 2026-12-28, part | copyright NN/g; terms name no ban on automated reading | Disorientation finding | ours | measured |
| S14 | [Scroll-triggered text animations](https://www.nngroup.com/articles/scroll-animations/) | Aurora Harley, 2017-04-16 | 2026-12-28, part | copyright NN/g; terms name no ban on automated reading | Waiting text slows people | ours | asserted |
| S15 | [Largest Contentful Paint](https://web.dev/articles/lcp) | web.dev, 2025-09-04 | 2026-12-28, part | licence not seen; ideas only | Which elements count | ours | rule |
| S16 | [Reduce bundle size](https://motion.dev/docs/react-reduce-bundle-size) | Motion, undated | 2026-12-28, part | terms name no ban on automated reading | Library sizes | ours | asserted |
| S17 | [Rive canvas file list](https://data.jsdelivr.com/v1/packages/npm/@rive-app/canvas@2.61.0?structure=flat) | jsDelivr, undated | 2026-12-28, part | terms not looked up; one figure | Engine size, uncompressed | ours | measured |
| S18 | [GSAP standard licence](https://gsap.com/community/standard-license/) | Webflow, 2025-04-30 | 2026-12-28, part | the licence itself | Custom terms, not open source | ours | rule |
| S19 | [Remotion licence](https://github.com/remotion-dev/remotion/blob/main/LICENSE.md) | Remotion, 2026 | 2026-12-28, full, api | the licence itself | Who must pay | ours | rule |
| S20 | [Claude Motion changelog](https://claude.com/changelog/claude-motion-is-now-generally-available) | Anthropic, 2026-12-17 | 2026-12-28, part | site terms not looked up | It exists, and for whom | ours | rule |
| S21 | [skills.sh](https://www.skills.sh/) | Vercel, undated | 2026-12-28, part | terms limit API rate, no ban on reading | Install counts | ours | measured |
