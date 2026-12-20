---
id: 4923bef1-637d-4cd8-babb-76d253515366
date: 2026-12-20
---
## 2026-12-20 — Guardrails reads Claude Code's settings that skip asking

**Why**: A session acted on a message nobody typed; the answer sat in two 59 KB files and a default no screen showed (`docs/specs/2026-12-20-harness-guardrail-rows.md`).
**Prior**: Amends the fourth exception's Files, Returned, Never returned and How rows. Narrows `3b55c4d4`'s "never a folder listing" to one fixed root and keeps its "never writes". Extends `d73dd377`'s settings folders to `settings.json`. Keeps `ffd59b03`, `aa764ca0` and 2026-09-05: a built-in Auto counts.
**Decision**: The app reads `permissions.defaultMode`, `disableAutoMode` (either spelling), `skipDangerousModePermissionPrompt`, `sandbox.autoAllowBashIfSandboxed`, `sandbox.enabled`, `enableAllProjectMcpServers` and `crossSessionInbound` from the fourth exception's Claude files and from `settings.json` in the app's `CLAUDE_CONFIG_DIR` and each terminal-profile home, also User files for hooks and counts. Rust resolves each rule and default per folder and counts what skips asking; nothing is written. Returned: those fields, resolved values, sources, counts, and an unknown value cut to 64 characters without control, bidi or format characters. How: one listing of the fixed profile root, each entry's `home` checked without following a link, at most 16 kept, sorted. A wrong-typed value keeps only its JSON type. Gate: `tests/fixtures/harness-skip-asking.json` and the `harness_scopes` tests (spec criteria 2, 4, 5, 7).
**Dissent**: The rules depend on a host version Atlas does not read; a curated list goes stale; reading profile homes on arrival is wider than a pick.
**Falsifier**: A row reads unset or uncounted while the host delivers or auto-approves by default; parser text or a planted value reaches the payload; the live parity walk finds a mismatch; after 30 days the owner still asks an agent what they set.
**Owner**: Ontology Atlas owner
