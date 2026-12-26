---
id: ddfca6fc-204e-4814-8594-053b3485a086
date: 2026-12-27
---
## 2026-12-27 — A chat that leaves plan mode is started in the mode the person's settings give

**Why**: a chat that planned was opened again, the person picked their own settings, and Claude Code went on planning: `claude --resume` restores plan mode by itself, and only `--permission-mode` overrides it (`code.claude.com/docs/en/sessions`, "Permission mode on resume", read 2026-12-27). The panel had promised "my settings" and could not say them.
**Prior**: widens `4923bef1`, which reads agent settings for Harness alone. `0dfee3d5` stands: the panel runs the person's own program under the person's own settings, and names no mode where they picked none.
**Decision**: only where a chat of Claude Code was last reported as planning and goes on in the person's own mode does Atlas name a mode. It is the one Guardrails resolves from the same files by the same rule, for the folder of the chat and the settings folder that keeps the chat's file. Where no file names one, where one cannot be read, or where one holds a word Atlas does not know, it is the mode that asks. Only the mode leaves the reader, and nothing is written.
**Dissent**: with no mode set, a new session starts in auto mode since 2.1.228, so a chat that leaves planning asks more there than a new one. Settings that a company sends from a server or by a device profile are not read; Claude Code still applies its own limits to the named mode. `bypassPermissions` is named where the person's own settings say it.
**Falsifier**: a chat that goes on in a mode that asks less than a new session in the same folder and account; or a mode on the line of a chat that did not plan.
**Owner**: stark; written on the coordinator's brief of 2026-12-27, and not yet put to him
