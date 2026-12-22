# User walkthrough

Pictures of screens do not prove a journey. Walk the scope the `/ui-proof` row
names: the changed path, the agent handoff, or the whole path of a new surface.
For the whole app before a release use `pnpm walk` (in Claude Code, the
`usability-inspector`) instead.

**The walker** is a fresh agent that has read nothing of this repository. Give
it a profile of what it knows and cares about, one task sentence and a starting
URL, no invented life story. It records what it saw, clicked, expected and got.

> Knows Claude Code, Git and Markdown instruction files. Does not know Atlas or
> the word "ontology". Leads a team of 2 to 10, opened a link between meetings.
> Cares about agents losing context, software touching local files, and being
> able to leave later.

At each step ask four things: was the needed action understandable, was its
control visible, did the label say the outcome in the walker's words, and did
the screen confirm it afterwards?

For the agent's own journey, give a plain coding-agent session only the Atlas
MCP server and "Explain this repository's structure and cite vault nodes", and
time it to the first correct citation.

Name each stall as a pattern anyone can check, never as a feeling: dead-end
action, label in the program's words, gate before value, silent wait, unknown
way back, missing next step.

Report the outcome in one line (completed, or failed at which step), the build,
and a row per stall: step, screen, failed question, time, evidence. A clean walk
says only that this journey showed no stall. Whether a person wants the product,
returns or pays comes from people alone.
