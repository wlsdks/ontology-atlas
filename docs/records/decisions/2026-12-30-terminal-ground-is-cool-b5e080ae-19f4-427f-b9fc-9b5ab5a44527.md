---
id: b5e080ae-19f4-427f-b9fc-9b5ab5a44527
date: 2026-12-30
---
## 2026-12-30 — The terminal's default ground is cool, its colours clearer and its rows 20 px

**Why**: The owner found Work's terminal lacking beside another tool's. Claude Code tints its message and changed-line bands for a cool ground, while the default theme's ground was warm; the ANSI colours were pale, and 14 px letters stood on 18 px.
**Prior**: Overturns f987cdfe (2026-12-25) only where it puts the terminal on `--color-canvas` itself. The panels beside it stay one step up.
**Decision**: Graphite's ground is `#1a1c20`, as dark as the frame but cooler. Its six main colours are clearer, each at least 6.4:1. A normal row is 1.43 times the letters, 20 px at 14; 24 px stand beside the text and 20 px over it. What a program paints itself is left alone, and so are the other four themes' colours.
**Dissent**: 46 rows show where 52 did at 1728x1085. Drawn beside it and refused: the warm ground with larger letters, where the cool bands still clash; near-black with near-white, which spreads Korean apart; `#24272d`, which cannot be told from the sheet around it.
**Falsifier**: The owner sets the rows to Tight or picks another theme within a week.
**Owner**: Stark
