---
id: c165aaaf-429d-4a40-9dc1-4b27b8cdfafa
date: 2026-12-20
---
## 2026-12-20 — The Library's How to use opens only when pressed

**Why**: the owner, 2026-12-20, looking at the installed app after a first Obsidian copy: the guide that opened by itself was "somehow hard". A design pass found it covered the home's primary press (`Compile next 10`) at the moment it mattered: with it open, `pnpm ui:look` counted 22 occluded and 5 overlapping elements on the Library home.
**Prior**: overturns the self-raise of 2026-09-12 "The Library's home is the folder's graph; the guide and the questions are doors" (`docs/DECISIONS.md:194`), which opened the guide once per device; the rest of that decision stands. Its own dissent (design-interaction: "a self-raising popover is a modal in softer clothes"; po-leverage: cut the self-raise) is the side taken here. Also moves the 2026-11-23 lede that opened How to use: the guide now holds the three steps and two facts.
**Decision**: How to use opens only from its button; its title is the button's name; no lede; the provider line sits under step 2's action; only the lead step's action is strong; no file-format labels such as "MD 13".
**Dissent**: a guide behind a button is one nobody opens (design-lead, 2026-09-06); a first visitor may not find the three steps.
**Falsifier**: of three people new to the Library after a first copy, fewer than two name the next press within 10 s of the home; or people press How to use in their first sitting more than once.
**Owner**: Stark, 2026-12-20 (asked for the improvement; settled with the designer).
