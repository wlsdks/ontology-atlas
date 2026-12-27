---
uid: 865df467-1b7b-4455-9e7d-83ffb7936a93
slug: capabilities/agent-environment-doctor
kind: capability
title: Agent environment doctor
display_en: Agent environment doctor
display_ko: 에이전트 환경 진단
domain: domains/agent-access
elements: []
path: src-tauri/crates/agent-setup/src/doctor.rs
created_by: "agent:claude-code"
---

Checks whether a local agent runtime is actually installed and reachable, names each check that failed, and can repair it and measure again. No screen shows its checks since 2026-12-26: Agents shows only whether each program is installed and signed in, and asks for the sign-in check alone after it removes a sign-in Atlas kept.

## Includes
- A diagnosis pass that fixes nothing, and a separate repair pass that re-measures afterwards.
- Machine-measured facts returned as identifiers, never as a sentence.

## Excludes
- Installing the agent runtime itself beyond the repairs it names.
- Registering Atlas with agent hosts, which connector setup does.

## Uncertainty
- Read `src-tauri/crates/agent-setup/src/doctor.rs` on 2026-12-25: seven checks in dependency order (`cli`, `launcher`, `gate`, `npx-cache`, `config-dir`, `credentials-link`, `login`), of which only the last four are repairable; `acp_diagnose` and `acp_repair` are defined in `src-tauri/crates/agent-setup/src/runtime.rs`. No diagnosis was run, because that needs the installed app.