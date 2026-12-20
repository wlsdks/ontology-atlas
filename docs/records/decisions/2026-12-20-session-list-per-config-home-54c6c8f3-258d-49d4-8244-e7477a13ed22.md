---
id: 54c6c8f3-258d-49d4-8244-e7477a13ed22
date: 2026-12-20
---
## 2026-12-20 — The session list asks Claude Code once per config home Atlas already reads

**Why**: Checked in the installed app on 2026-12-20: a Claude Code session stopped at a permission prompt under a terminal app's Claude profile never reached Your turn. `claude agents --json` ran with `HOME` only and listed `~/.claude`, which is empty for a person who runs every session under a profile; given the profile's `CLAUDE_CONFIG_DIR`, the same call returned the session as waiting for a permission prompt.
**Prior**: Widens the fifth Work status exception's Run row (`.claude/rules/surface-exceptions-workshop.md`) from one call to one call per config home, the same homes its Session files row already reads (`~/.claude`, a visible `CLAUDE_CONFIG_DIR`, terminal profile homes). Keeps `37ad7ca2`: the session's own words are still never read.
**Decision**: One call per home with a `sessions/` folder, at most 8, one after another, each under the same sandbox, caps and cadence; `CLAUDE_CONFIG_DIR` is set for every home but `~/.claude`. Rows merge by session; one home failing keeps the others.
**Dissent**: More processes per read when a person keeps many profiles.
**Falsifier**: A read under load that runs longer than the cadence, or a session shown from a home outside the Session files row.
**Owner**: Stark (2026-12-20, "check the stopped agent", relayed by the lead)
