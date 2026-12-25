---
uid: 865df467-1b7b-4455-9e7d-83ffb7936a93
slug: capabilities/agent-environment-doctor
kind: capability
title: Agent environment doctor
display_en: Agent environment doctor
display_ko: 에이전트 환경 진단
domain: domains/agent-access
elements: []
path: src/features/acp-doctor/model/acp-doctor.ts
created_by: "agent:claude-code"
dependencies: [elements/acp-runtime-gate]
relation_notes: { elements/acp-runtime-gate: "The doctor and the runtime gate read the gated session modes from one list, `agent_programs::held_in_mode`: src-tauri/crates/agent-hosting/src/acp/doctor.rs calls it, and `GATED_SESSION_MODE` in src/features/acp-session/model/runtime-wiring/runtime-gate.ts is built from the table that src-tauri/crates/agent-programs/tests/every_program.rs writes for the page and fails on where it is stale. The dependency is on the gate, not on the session hook that also imports it." }
---

Checks whether a local agent runtime is actually installed and reachable, names each check that failed, and offers to repair it and measure again.

## Includes
- A diagnosis pass that fixes nothing, and a separate repair pass that re-measures afterwards.
- Machine-measured facts returned as identifiers, with the readable sentence built by the screen in the person's language.

## Excludes
- Installing the agent runtime itself beyond the repairs it names.
- Registering Atlas with agent hosts, which connector setup does.

## Uncertainty
- Read the bridge (`src/features/acp-doctor/model/acp-doctor.ts`) and its source of truth `src-tauri/crates/agent-hosting/src/acp/doctor.rs` on 2026-12-25: seven checks in dependency order (`cli`, `launcher`, `gate`, `npx-cache`, `config-dir`, `credentials-link`, `login`), of which only the last four are repairable; `acp_diagnose` and `acp_repair` are defined in `src-tauri/crates/agent-hosting/src/acp/runtime.rs`. No diagnosis was run, because that needs the installed app.