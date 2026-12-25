---
id: 14172c8d-f1d5-4bd6-85d4-e73b064617d9
date: 2026-12-25
---
## 2026-12-25 — Where the person's own shell decides the Claude account, Atlas says so and guesses none

**Why**: people with two accounts write a shell function that names a folder, often by project. Then a task opened on another account than Atlas showed, and its plan figures landed at the wrong one. That is the falsifier of `276d65d0`, met in a review before landing.
**Prior**: completes `276d65d0`, whose folder in `CLAUDE_CONFIG_DIR` such a function replaces, and `faba1f0b`; narrows when `15542cd2` hands over a status line.
**Decision**: the person's shell judges its own `claude` after its startup files and answers with one word; no text of theirs reaches Atlas. Where an alias, a function or a script holds `CLAUDE_CONFIG_DIR`, no question is asked, no address and no figure shows, and a task is neither started nor gone on with on an account of the list. A task on the terminal's own account opens as before. As a second look, the folder Claude Code says it used is held against the one it was given, and a conversation's path against the account's folder; where they differ, nothing is kept. A status line is handed over only where the shell opens Claude Code itself with plain options: with another program, a script, `--settings` or `--setting-sources`, the person's own set-up wins and no figure comes. A terminal opened before another sign-in was seen tells no figure any more. A task whose conversation has begun goes on only where the account's folder holds it.
**Dissent**: a function that only reads the variable, and a harmless wrapper script, lose the choice or the figures too. A function that reaches the folder through a second one is seen only once the tool was asked. A press on Start with a listed account waits for one more start of the shell, 10 seconds at most.
**Falsifier**: a task on an account other than the one shown; a figure of one account at another; or a rule of the person's settings that holds in their terminal and not in a task.
**Owner**: the lead, on 2026-12-25, within what the owner approved for accounts
