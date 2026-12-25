---
id: 276d65d0-2666-4ab6-93c1-b38a38ce9ffd
date: 2026-12-25
---
## 2026-12-25 — A project and a task open on the Claude account the person chose, in that account's own folder

**Why**: a person with a company account and a personal one gets the wrong one in a task, and another tool's users were billed for it with nothing shown. An account per project is what they ask for most.
**Prior**: widens the thirteenth exception (`1468b60b`), whose shells got no Claude variable, and the homes of the fifth. Stands on `faba1f0b`: only the tool says who is signed in.
**Decision**: Atlas keeps one list, 0600: each account's name, folder and the address last accepted, which one opens new tasks, and which each project has. A folder is used in place: Atlas opens, copies, links and writes nothing there, and looks only whether Claude Code's state file and a task's conversation file are there by name. A task's terminals get the folder in `CLAUDE_CONFIG_DIR`, letter for letter, set again after the startup files; for the terminal's own account nothing is set. A task keeps its account for good, in its own line, also once the account left the list. Without the folder there is no Continue. No other account ever takes the place of one that is missing: a project whose account left the list starts nothing until the person picks. Work reads the sessions in these folders as in the homes it knew.
**Dissent**: in a plain terminal a startup file that names a folder still wins, since no line runs after it there. Two sign-ins with one address, in two organizations, count as one account, as Atlas keeps no organization.
**Falsifier**: a task opened on an account the box did not name; a byte changed in a folder used in place; or a conversation gone on with on another account.
**Owner**: the owner, asked by the lead on 2026-12-25
