---
id: 289a7a47-e7fd-4550-9355-3cf0ec385976
date: 2026-12-20
category: Fixed
---
Claude Code sessions that run under a `CLAUDE_CONFIG_DIR` or a terminal app's Claude profile now show their state in Work status and Your turn, including a session stopped at a permission prompt. Atlas used to ask Claude Code for its session list only under `~/.claude`, so a session kept in any other config home showed no state at all; it now asks each config home that holds sessions, one after another, and merges the answers.
