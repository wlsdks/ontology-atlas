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

A request's end is a line of its own and is put into the request's row; lines of older builds hold both. An end whose request's line is gone is a row that says where it went and that the rest is not recorded. A line of a newer format is counted as newer; a line that does not read, lacks an amount, or is still cut after a second read is counted as damaged. The screen says both numbers. A read that changed under it, failed or ran out of time is a failure with Retry, never a partial count.

## Includes

- The parser and the fold, which open no file: `src-tauri/crates/vault-records/src/sent.rs`.
- The operation `vault_sent_log`: `src-tauri/crates/granted-vault/src/operations/vault_sent_log.rs`.

## Excludes

- Writing the log and approving a transfer. The writer (`src-tauri/crates/model-calls/src/llm_audit.rs`) only appends: a request's line before the send, and its end as a line that names the request's `id`.

## Uncertainty

- The Windows build is linted here; its tests run only in CI.
