---
id: d52a26e5-c443-4c63-a237-cfb6f2b2d906
date: 2026-12-12
---
## 2026-12-12 — Authored prose never runs past 80 characters a line

**Why**: Owner, 2026-12-12, approving the wide-screen review: authored prose stays at or under 80 characters a line at every width. Set in Pretendard, 691 English strings wrapped at up to 94 characters at 66 steps and 112 at 78 steps; the Wiki privacy line read 91 at 1920.
**Prior**: Overturns docs/DECISIONS.md 2026-09-12 "The reading column is worth more of its pane than the measure was buying" (66 steps) and the unrecorded 78-step band from 1536px. Keeps `ch`-based steps, `--measure-zero-advance` and the JavaScript mirror.
**Decision**: `--measure-prose-steps` is 55 at every width, the widest step at which no rendered English string passes 80 characters (median 70); the wide band and its JavaScript names are removed. The document column becomes about 604px.
**Dissent**: Hangul holds about 38 syllables a line, under the 2026-09-12 floor of 40; at 1920 the document column takes about 38% of its pane instead of half, so a short document without an outline leaves wide margins.
**Falsifier**: A wrapped line of authored English prose longer than 80 characters, counted by hand on the Wiki privacy line, a document page and Agents at 1440 and 1920; or a reader of Korean documents calling the lines choppy; or the owner calling a 1920 document page bare.
**Owner**: Lead, under the owner's approval of 2026-12-12.
