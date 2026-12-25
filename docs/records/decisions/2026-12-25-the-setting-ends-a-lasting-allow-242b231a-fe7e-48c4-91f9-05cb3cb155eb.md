---
id: 242b231a-fe7e-48c4-91f9-05cb3cb155eb
date: 2026-12-25
---
## 2026-12-25 — Ask before every write ends a program that keeps an allow given for good

**Why**: a lasting allow outlived the setting. Run once each on one Mac against the two pinned programs, an allow given for good (a command or a tool in Claude 0.119.2; a file change, a command or a tool in Codex 2.18.0) let the same step go without a card after the setting was on and the program was back in its asking mode. Claude keeps it in `.claude/settings.local.json`, Codex in its process, in its own `rules/` or in the project's `.codex/config.toml`, so no mode takes it back.
**Prior**: `620eb550` stands: with the setting on, every card is back. This keeps that promise where the program would not ask. The line in `docs/architecture/turn-engine.md` that there is no lasting allow to take back was wrong.
**Decision**: with the setting on, no lasting allow is offered or taken. When it goes on, a program that would go by one is ended, the conversation says so, and the next request opens it again. As a program starts, Atlas reads the allow rules in Claude's Local settings file and the approvals in the project's Codex settings and tells the program to ask about each; Codex's own `rules/` folder, which Atlas keeps, is removed. This is a new read outside the vault: the rules go only to the program that wrote them, and the page hears only whether one is kept. No file of the person is changed, so with the setting off everything a person allowed still holds, except the commands kept in that folder.
**Dissent**: leave the program running and only stop offering the button. It would keep the turn alive, but the setting would claim to be on while the agent writes unasked.
**Falsifier**: a pinned program that takes a lasting allow back in place, or one that writes unasked by a rule this read does not find.
**Owner**: Stark
