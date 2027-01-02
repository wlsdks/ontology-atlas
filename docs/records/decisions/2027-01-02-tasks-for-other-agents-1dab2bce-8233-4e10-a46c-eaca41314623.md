---
id: 1dab2bce-8233-4e10-a46c-eaca41314623
date: 2027-01-02
---
## 2027-01-02 — A new task can be given to Copilot, OpenCode or Antigravity, known by its own words alone

**Why**: Only Claude Code took a task. Other apps list every agent alike and guess its state from the screen, so a pause and a question read the same. Some makers' terms may forbid a start; some could not be read.
**Prior**: `1468b60b` and "Installing an agent tool for the user" (`surfaces.md`), both widened
**Decision**: (1) Atlas starts the maker's own `copilot`, `opencode` or `agy` in a new task's worktree, the message as one argument, with documented options alone; no hook, file or setting added, no sign-in or transcript read, nothing typed into its line. (2) Its state is what it reports to its terminal (OSC 7501), for showing and notices; silence is unknown, never done, and no screen is guessed from. (3) The list tells agents that say when they end or ask from those to look at. (4) One whose terms may forbid it or are unread is named with the reason and not started. (5) One that is missing installs on a press that shows the maker's whole command first, typed into the project's terminal below; unpinned and not app-owned, as the person's own copy.
**Dissent**: The lead's: a guess would fill most unknown states, and others live with it. A wrong "done" costs more, as the person stops looking. An unpinned install is the line the maker tells people to paste.
**Falsifier**: A maker writes that its program may not be started so, or a real run drops the message or tells a false state.
**Owner**: stark
