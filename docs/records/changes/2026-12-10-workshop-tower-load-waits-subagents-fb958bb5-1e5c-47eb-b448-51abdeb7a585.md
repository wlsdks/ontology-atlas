---
id: fb958bb5-1e5c-47eb-b448-51abdeb7a585
date: 2026-12-10
category: Added
---
Workshop's computer row now keeps the last hour of load, so a spike stays visible after it passes, and judges how busy the computer is by its run queue per core as well as memory. It counts the worktrees agents are working in, names how long each agent has waited for your answer (an approximate time when the wait was already under way when Workshop first saw it), and reads each Claude Code session's subagents and when they last used a tool, from that session's own files on this computer only.
