---
id: 4b41d75f-63af-4b93-8830-53635873d64c
date: 2026-12-20
---
## 2026-12-20 — A fix's commands run in the agent's own sandbox, not Atlas's

**Why**: seven review rounds kept finding ways out of the Seatbelt sandbox
Atlas built for fix commands, the last through LaunchServices. Claude Code
and Codex, which the person already trusts, sandbox every shell command.
**Prior**: supersedes f55ccb98, 55404c4c, 5f378ace, 84dfa0a3 and the command
half of ba95a928; its edit half, the fix worktree and the check stay.
**Decision**: Atlas drops its fix sandbox, MCP tool, terminal and untrusted
state. Commands run in the agent's own sandbox, without a card where the adapter
allows; else they ask, and say so. Claude: client settings only, no settings
file (sandbox required, none unsandboxed, no host, Git folders unwritable), mode
`default`; Codex: `workspace-write`, `CODEX_CONFIG` pins roots and network. Each
conversation writes only its own worktree. When check prepare starts, Atlas ends
the fix's conversations, commits the fix, and reads it only from Git. Escaped
jobs stay inside the agent's sandbox but outlive the conversation; Atlas
therefore never reuses a path a conversation could write and never follows a
link when it reads one. Other risks: both read most of the disk; files that run
later, as in any agent use; Claude calls its sandbox no security boundary; other
servers' command tools; as 5f378ace said, rules the agent keeps in its own
configuration, which Atlas cannot see. Not yet verified by running.
**Dissent**: one Atlas boundary for every agent beats two vendors' settings.
**Falsifier**: a fix command that runs without a card outside the agent's
sandbox, writes a Git folder or reaches the network.
**Owner**: the repository owner, 2026-12-20.
