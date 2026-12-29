---
id: a0805a6f-8012-4a78-857b-ca5b5c2b1186
date: 2026-12-29
---
## 2026-12-29 — Work reads the last request and answer of the session a person opened

**Why**: The owner opened another app's session in Work and could not tell what it was about. On 2026-12-29 they chose the drawing with the two texts ("this is much better"), told what would be read.
**Prior**: Overturns, here alone, `3c8614d6`'s refusal of a question's first line; narrows "a message" in the falsifier of `a4745bcf` to any but these two.
**Decision**: From that session's own file Atlas reads the newest message marked as the person's and the words that ended the agent's turn after it.
- Only an ask that names the opened session reads them, each second until the first read, then every 5 s, while Work is visible.
- Any other message, a tool's result and a summary are not taken; without the mark no request is shown.
- Masked, then cut to 600 and 2,000 characters.
- In memory only, gone as the session is closed, a switch goes off, or 10 s after the last ask; never on a list row, notice, menu bar, file, log, network or other agent.
- Its own switch is on by default.
- The request is looked for 64 MiB back: of 19 sessions measured, 7 had it over 8 MiB back, the farthest 44.
**Dissent**: Private words stand on a screen that may be shared, one press away. A mask is a list and misses secrets. Claude Code may rename the mark, and the request then silently goes missing.
**Falsifier**: Any one of these:
- text planted in a tool's result, a subagent, another session's message or a session not open reaches the page;
- either text is held 10 s after the close or the switch;
- a first read takes over 0.5 s, or later ones over 1 % of a core;
- the owner switches it off within a week.
**Owner**: Ontology Atlas owner
