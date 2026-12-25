---
id: 3ba5f983-6397-482a-89ce-17d868f6a8bd
date: 2026-12-25
---
## 2026-12-25 — A task's Claude Code can be read as a conversation, over the person's own program in Atlas's terminal

**Why**: the owner, 2026-12-25: Atlas connects the plan and offers a terminal anyway, so it could become a chat panel. The chats beside the map run on Anthropic's Agent SDK, which works on a plan today without a formal approval for other developers' products; the person's own unmodified Claude Code is firm ground.
**Prior**: widens the thirteenth exception (`1468b60b`), which reads nothing from the agent, and `15542cd2`, whose settings file for a run names one status line. Overturns nothing on the map's chats.
**Decision**: `docs/specs/2026-12-25-the-task-as-a-conversation.md`. The owner took the recommendation on both questions: (1) a task opens on Conversation, and the terminal is one press away; the view used last is kept. (2) Atlas may take what Claude Code reports through hooks named in that run's settings file, and on Continue read the text of that task's own conversation file. Both stay in memory while the task is open: never on the disk, in a log or a notice, and never sent. No settings file of the person's is written. Atlas starts and answers nothing by itself. The map's chats stay as they are until the panel does all that they do. This settles the plan, not the start of building.
**Dissent**: the panel covers most of Claude Code and not all; a menu of the program's own must be answered in the terminal. Another tool drew chats over terminals and then moved away from it.
**Falsifier**: a day of real work on a Mac in which more than 1 in 20 messages or answers needs the terminal; a message sent into a menu; a word of a conversation in a file of Atlas's; or Anthropic counting such a panel as an app that needs approval.
**Owner**: the repository owner, 2026-12-25
