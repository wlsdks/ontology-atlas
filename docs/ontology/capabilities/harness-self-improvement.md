---
uid: fd053792-d606-457c-a629-b6fc8ce89819
slug: capabilities/harness-self-improvement
kind: capability
title: Harness self-improvement
domain: domains/agent-access
elements: []
path: src-tauri/crates/agent-harness/src/harness_improve.rs
created_by: "agent:cli"
display_en: Harness self-improvement
display_ko: 하네스 자가 개선
---

Checks a connected repository's Claude Code sessions and memory in the background, proposes at most three memory notes ranked by what they cost, writes one only when the person keeps it, and later judges each kept note against the sessions after it.

## Includes
- A quiet check every few hours, after a session has been idle for 30 minutes and while the Mac is not busy, that keeps numbers and names only.
- Keep, which writes one `atlas-<kind>.md` note and its index line in the memory folder, and Undo, which takes both back while their bytes are still Atlas's.
- A judgment per kept note (Helped, No change, Worse) once enough sessions follow it, or a plain "not enough history".

## Excludes
- Changing the model or any file other than the one note and its index line.
- Running on Windows or Linux; there every write refuses and the page says the check runs on macOS only.

## Uncertainty
- Read on 2026-12-12 from the module header `src-tauri/crates/agent-harness/src/harness_improve.rs`, the writes in `memory/writes.rs`, the session boundary in `runtime/roots.rs` and `docs/specs/2026-11-27-harness-self-improvement.md`; Keep, Undo and the background check were used by hand in the installed app on this repository the same day. No judgment has yet had enough sessions to show Helped or Worse.