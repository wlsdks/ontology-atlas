---
uid: 1a7ecb2a-8b66-446e-9789-13b45a73ae27
slug: capabilities/rule-versions
kind: capability
title: Rule versions
display_en: Rule versions
display_ko: 규칙 버전
domain: domains/agent-access
elements: []
path: src-tauri/crates/rule-versions/src/lib.rs
created_by: "agent:claude-code"
---

Saves what Claude Code reads in a repository as a numbered version, lets one task or one model read an earlier version, and puts a model back on it in one press.

A version is laid into the task's own worktree only, when its agent opens and never before; if it cannot be laid, no agent starts and the task keeps the reason (`src-tauri/crates/started-work/src/tasks/rules.rs:L247-L268`).

## Includes
- Saving `CLAUDE.md`, `.claude/rules/` and the files they bring in: `Rules::read`.
- The usual version of each model, and the answer after a first try: `set_usual`, `answer`.
- Laying the copy, leaving the folder's own files out of that run, and clearing the copy when the agent ends: `lay`, `files_to_leave_out`. One that somebody wrote in stays, and the task says so.
- Leaving out every file that the settings keep the agent from reading: `ReadLocks`.

## Excludes
- Permissions, hooks and settings: they stay the folder's in every version.
- Changing the rule files themselves, and saying which version is better.

## Uncertainty
- Codex tasks and Windows have no versions yet.
- Denials that a device manager or a server hands to Claude Code are not read.