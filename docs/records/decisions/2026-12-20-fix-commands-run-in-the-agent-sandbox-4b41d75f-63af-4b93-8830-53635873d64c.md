---
id: 4b41d75f-63af-4b93-8830-53635873d64c
date: 2026-12-20
---
## 2026-12-20 — A fix's commands run in the agent's own sandbox, not Atlas's

**Why**: seven review rounds found ways out of Atlas's own Seatbelt sandbox for
fix commands; Claude Code and Codex, already trusted, sandbox every command.
**Prior**: replaces f55ccb98, 55404c4c, 5f378ace, 84dfa0a3, ba95a928 (commands).
**Decision**: Atlas drops its fix sandbox, MCP tool, terminal and untrusted
state. Commands run in the agent's own sandbox, without a card where proven;
else they ask, and say so. Claude: client settings only, no settings file
(sandbox required, none unsandboxed, no host, Git folders unwritable), mode
`default`. Codex's `workspace-write` held in a sandbox run, but its ACP
approvals are untried: it asks until a probe flips one switch. Each conversation
writes only its own worktree. Before check prepare, Atlas ends the fix's
conversations, commits the fix but no agent's or tool's settings, and reads it
only from Git. Escaped jobs stay inside the agent's sandbox but outlive the
conversation; Atlas therefore never reuses a path a conversation could write and
never follows a link when it reads one. Measured: Codex's sandbox reads gh,
Docker and aws credentials; Claude's hides ~/.aws and ~/.ssh, but gh's hosts.yml
was readable in one config; as in ordinary use. Other risks: files that run
later; Claude calls its sandbox no boundary; other servers' command tools; as
5f378ace said, the agent's own configuration.
**Dissent**: one Atlas boundary for every agent beats two vendors' settings.
**Falsifier**: a fix command that runs without a card outside the agent's
sandbox, writes a Git folder or reaches the network.
**Owner**: the repository owner, 2026-12-20.
