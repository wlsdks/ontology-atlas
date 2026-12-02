---
id: 3070c939-bb90-4617-ac6c-158e6a867969
date: 2026-12-02
---
## 2026-12-02 — Popular agents get their own group, and four install from the row

**Why**: the owner looked for Grok and Muse among 43 agents and found neither. Grok sat unnamed in the "cannot detect" group, and Muse was one tile among 23. They asked that well-known agents be visible and installable with one press, without accounts.
**Prior**: keeps decision (111). Chat opens only for runtimes whose permission gate was measured. Keeps the four install conditions in `.claude/rules/surfaces.md`: the person presses, the exact command shows first, the install lands in the app's own folder, and the version is pinned. It widens `INSTALLABLE_CLI` beyond Claude Code and Codex within that same npm family.
**Decision**: the settings list leads with a fixed group of ten popular agents: Gemini, GitHub Copilot, Grok Build, Muse Code, Cursor, Qwen Code, opencode, goose, Amp and Kimi. Gemini, Copilot, Grok and Qwen are agents whose registry launch is their own npm package. They install from the row at exactly the version the registry launches, and a test holds the two equal. The other six link to their own guide. The registry learns `grok` and `muse` as the CLIs behind Grok Build and Muse Code.
**Dissent**: opening chat on install for these agents lost to (111). Without a measured gate, an agent may write outside the folder without asking.
**Falsifier**: an installed agent whose session launches a different version than the one installed, or a person who still cannot find a named agent in the list.
**Owner**: Stark
