# AGENTS.md — `src-tauri/`

Claude Code loads the rules below automatically from their `paths:` frontmatter.
Codex, Cursor, Antigravity CLI, Copilot and every other agent must open them
before changing a file in this directory — nothing else surfaces them.

- `.claude/rules/surfaces.md` and `.claude/rules/surface-exceptions.md` —
  `src-tauri/src/**`, the capability and `tauri*.json` files, and every crate
  that opens a folder, reads source or runs Git (their `paths:` list them)
- `.claude/rules/surface-exceptions-workshop.md` — `work-screen` and the crates cut
  from it (its `paths:` list them), `system_calls/`,
  `child_process/`, `crates/git-calls/` and `crates/machine-calls/`
- `.claude/rules/architecture.md` — `src-tauri/src/**`, `src-tauri/crates/**` ("Code explains itself")

The repository root `AGENTS.md` still applies. Pointers only: never copy a
rule here, so the merged instructions stay under Codex's 32 KiB cap.
