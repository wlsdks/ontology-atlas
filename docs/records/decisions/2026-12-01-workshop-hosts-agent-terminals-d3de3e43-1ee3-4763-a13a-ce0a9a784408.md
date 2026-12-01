---
id: d3de3e43-1ee3-4763-a13a-ce0a9a784408
date: 2026-12-01
---
## 2026-12-01 — Workshop hosts the person's agents in terminals that end when Atlas quits

**Why**: owner, 2026-12-01: to act on an agent the person leaves Atlas for another terminal.
**Prior**: reverses for hosted sessions the Work status spec's (dac7de97) non-goals on starting, typing to and answering an agent; goes beyond ed30a160 by `SIGTERM` to programs listed under a session Atlas started; builds on b6aa98bb.
**Decision**: `docs/specs/2026-12-01-workshop-terminals.md`. A press starts the person's Claude Code in a worktree; Quit or a last-window close asks "N agents will end. Quit Atlas?"; exception `hosted-agent-terminal`; the third returns a session id; macOS only. Promise 3 gains one line per live session, gone when the session or an exit ends it, its row is dismissed, or a start finds its place ungranted or unlisted. "Needs you" is Atlas's own since `efbcfbc4a` (2026-11-21); it also occurs in a studied project. The approach to agent terminals (a terminal held by Atlas with a screen model beside it, a web terminal for drawing, state taken from the agent tool's own hooks) and the choice of libraries were learned from studying an MIT-licensed agent IDE project. Nothing was copied: no code, text, names, layout, protocol, numbers or look. Atlas designed differently: terminals inside the app first and a separate holder only for survival; hooks passed on the command line for one session, with no settings file written; a helper that reads nothing and sends one word; the word table as data the app sends; one answerer for terminal queries, in the model; nothing a session said on disk; no trust accepted for the person; status as three questions with a bounded "cannot tell"; and, for survival, proof by a keychain-held secret with locked frames.
**Dissent**: a keeper from the start spares agents a quit; it waits for two signed betas.
**Falsifier**: the beta walk loses agents so often the owner stops starting them in Atlas, or a planted marker leaves the terminal road.
**Owner**: Stark
