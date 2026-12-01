---
id: d3de3e43-1ee3-4763-a13a-ce0a9a784408
date: 2026-12-01
---
## 2026-12-01 — Workshop hosts the person's agents in terminals that end when Atlas quits

**Why**: owner, 2026-12-01: acting on an agent means leaving Atlas.
**Prior**: for hosted sessions, reverses dac7de97's non-goals on starting, typing to and answering agents; narrows its "sending a message into a running session" and `docs/specs/2026-11-25-workshop-sessions-view.md:213-214`; narrows ed30a160's "never signals an agent program" and its falsifier to programs outside a session Atlas started; narrows the 2026-08-24 notification hold (`docs/DECISIONS.md:5279`), keeping its four no-gos. Builds on b6aa98bb.
**Decision**: `docs/specs/2026-12-01-workshop-terminals.md`. A press starts Claude Code in a worktree; Quit or closing the last window asks "N agents will end. Quit Atlas?"; exception `hosted-agent-terminal`; macOS only. Promise 3 gains a line per live session, which leaves when its session or an exit ends, its row is dismissed, or its place is ungranted or unlisted. "Needs you" (Atlas's since `5823523986`, 2026-09-12, and `3c4a233df4`, before the study) first ships here as a label; a studied project has it too. The approach to agent terminals (a terminal held by Atlas with a screen model, a web terminal to draw, state from the tool's own hooks) and its libraries were learned from studying an MIT-licensed agent IDE project. Nothing was copied: no code, text, names, layout, protocol, numbers, look. Atlas designed differently: terminals inside the app first and a separate holder only for survival; one session's hooks on the command line, no settings file written; a helper that reads nothing and sends one word; the word table as data the app sends; one answerer for terminal queries, in the model; nothing a session said on disk; no trust accepted for the person; status as three questions with a bounded "cannot tell"; for survival, a keychain-held secret with locked frames.
**Dissent**: a keeper from day one spares agents a quit; it waits two betas.
**Falsifier**: lost agents make the owner stop, or a planted marker leaves the terminal road.
**Owner**: Stark
