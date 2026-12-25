---
id: f987cdfe-b95c-4dd0-b8d9-21b091c5370c
date: 2026-12-25
---
## 2026-12-25 — Work is a list, the agent's terminal and a result, and both side panels fold

**Why**: the owner could not tell the parts of the Work screen apart: list, head and strips stood on one lighter ground around the terminal, and plain terminals hid the agent behind tabs. Three directions were drawn from the same tasks, and the owner chose this one on 2026-12-25 with one condition: both side panels fold and open.
**Prior**: 2026-12-24 `1468b60b` (Work starts tasks) stands. Reverses the ground of 2026-12-25 in `docs/specs/2026-12-24-start-work.md` › Revisions, which put the screen's parts lighter than an already lighter terminal, and its overlay pane in a narrow window.
**Decision**: the terminal stands on the app's darkest ground, `--color-canvas`, and the panels one step above it. The agent keeps the centre; the task's plain terminals, and later its changed files, stand at the right. Command+B and Option+Command+B fold the two panels, and one takes the other's place where both would leave the agent under 80 columns. A folded panel never opens by itself; its button says what it would show.
**Dissent**: a window with the terminal alone is better for a person with one agent, for whom the list says one row and the result repeats what the agent just printed.
**Falsifier**: over two weeks of the owner's own use both panels stay folded in most sessions, or the owner opens a terminal program outside Atlas to run what the right panel holds.
**Owner**: Stark
