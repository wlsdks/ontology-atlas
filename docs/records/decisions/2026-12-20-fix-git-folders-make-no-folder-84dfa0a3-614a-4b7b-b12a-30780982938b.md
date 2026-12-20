---
id: 84dfa0a3-614a-4b7b-b12a-30780982938b
date: 2026-12-20
---
## 2026-12-20 — No folder appears in a fix's Git administrative folder

**Why**: a job a fix's command left running can time Atlas's walk of Git's
folders by their access times and move in a folder carrying a link just
after it; the check then answers Ok and the approved `git commit` follows
the link out of the fix. Detecting that is a race Atlas cannot win.
**Prior**: extends 5f378ace and 55404c4c; their walk stays the second line.
**Decision**: the fix sandbox refuses to create a folder or a link under a
worktree's administrative folder; files are still written and renamed, so
edit, commit and test run as before. `git rebase`, `cherry-pick`, `revert`,
`bisect` and `am` fail there, and the output says why. Residual risks: the
check before a card covers only commands marked `execute`, so an approved
command tool of another MCP server runs unchecked; and the agent program,
not Atlas (it offers no file capability), writes card-less edits, so a
link swapped into the path before that write (not reproduced) is beyond
Atlas's reach.
**Dissent**: a fix that needs a rebase asks the person, or uses commits.
**Falsifier**: a command in a fix that makes or moves in a folder or link
under an administrative folder, or either residual risk closed from Atlas.
**Owner**: the repository owner, through the coordinator's review, 2026-12-20.
