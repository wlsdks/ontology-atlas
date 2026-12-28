---
id: 106f36e6-6bef-4b63-9dbf-c702495dcbae
date: 2026-12-28
---
## 2026-12-28 — The menu bar panel shows how much of their plans the agents have used, and asks Codex for it

**Why**: a person with several agents at work asks next how much is left before one stops. The owner wants it in the panel, for every connected agent and not Claude alone.
**Prior**: `15542cd2` (Claude Code's figures, told in a task's terminal), `276d65d0` (accounts), `89b8db28` (what the panel reads while open), `docs/research/2026-12-28-how-agents-tell-plan-use.md`. Keeps the budget at rest and the rule that Atlas reads no agent's sign-in.
**Decision**: one row an account, one bar a limit, with the length and the reset time the agent itself tells. Claude's come from what Atlas already holds. Codex is asked by its own documented app server, in the person's own shell, as the panel opens and at most once a minute while it stays open; Codex then asks OpenAI, so it stands in Settings' list of what leaves and has a switch, on by default. Opening the panel is the press that starts it; no question begins while it is closed, and one that began ends within 8 s. An agent joins only with a way its maker offers and one real recording of the answer. Refused: reading a sign-in or session files, which hold the conversation; a private address of a maker; a guess, or an empty row, for an agent that tells nothing; a figure in the menu bar itself, which would ask at rest.
**Dissent**: OpenAI answered neither of two open requests on whether another app may show these figures, and its terms were not read; the method may change, and then the row goes and nothing else does. The person's shell starts once a minute while the panel stays open, also where Codex is not installed.
**Falsifier**: a question to Codex that begins with the panel closed or the switch off; a figure that differs from the agent's own screen; the budget at rest missed; or a maker's no.
**Owner**: the repository owner (what to show, and for which agents); its bounds set by the session that built it
