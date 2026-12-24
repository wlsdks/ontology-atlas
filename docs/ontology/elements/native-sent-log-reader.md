---
uid: 938f4ff2-057d-4377-b8fe-6f15d251127f
slug: elements/native-sent-log-reader
kind: element
title: Native sent-log reader
domain: domains/agent-access
path: src-tauri/crates/vault-records/src/sent.rs
created_by: "agent:codex-mcp-client"
---

Reads the granted vault's `.ontology-atlas/llm-audit.jsonl` in one pass and tells the Models screen what left the computer: the five newest requests, the count of all of them, and how many lines are in neither.

A line of a newer format is counted as newer; a line that does not read, or a last line still cut after a second read, is counted as damaged. The screen says both numbers. A read that changed under it, failed or ran out of time is a failure with Retry, never a partial count.

## Includes

- The parser and the fold, which open no file: `src-tauri/crates/vault-records/src/sent.rs`.
- The operation `vault_sent_log`: `src-tauri/src/vault/operations/vault_sent_log.rs`.

## Excludes

- Writing the log and approving a transfer.

## Uncertainty

- The writer cuts and re-appends the last line, so a read that opens the file between the two finds a whole log without that request.
- The Windows build is linted here; its tests run only in CI.
