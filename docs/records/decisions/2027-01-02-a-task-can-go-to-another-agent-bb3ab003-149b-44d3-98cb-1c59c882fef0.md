---
id: bb3ab003-149b-44d3-98cb-1c59c882fef0
date: 2027-01-02
---
## 2027-01-02 — A task can go to another agent the person already uses, Codex first

**Why**: the owner asked on 2027-01-02 that the agents people already open in their terminal be managed inside Atlas. Codex could be started in Work's terminal, but not given a task: no worktree of its own, no question beside the list, no Continue.
**Prior**: overturns the line "Codex starts in the terminal, not as a task" of `docs/features/work-status.md`. Keeps `27956867` and `276d65d0`: a person's press starts every agent, and its own settings decide what it asks.
**Decision**: (1) a new task names who works on it: Claude Code on one of its accounts, or an agent the terminal finds and `agent-programs` has a record of. (2) A task remembers that agent, and Continue opens the same one. (3) What an agent can be offered is a field of its record, so a third one needs a record and no change of the page. (4) For Codex: the installed program under the person's own sign-in, which Atlas never reads; nothing that skips a question or the sandbox; no switching between accounts to get round a limit; its name in words beside a plain mark.
**Dissent**: OpenAI's terms, usage policies and brand rules are closed to our agents and nobody has read them for us. That other open-source apps do the same is no permission. Several accounts, a list of models and saved rules were left out for Codex.
**Falsifier**: a term or an answer of OpenAI says that a local app may not open the person's Codex, or Atlas is sold or runs agents on a server: then the choice goes until it is settled. Or a third agent needs more than six files outside its own record.
**Owner**: Ontology Atlas owner
