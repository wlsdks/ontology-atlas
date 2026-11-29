---
uid: fe99e84b-5379-4cc2-a45a-c9c25ca1100a
slug: elements/architecture-record-receipt
kind: element
title: Architecture record receipt
display_en: Architecture record receipt
display_ko: 아키텍처 기록 영수증
domain: domains/code-evidence
path: src/entities/architecture-record/model/architecture-record.ts
created_by: "agent:claude-code"
---

Wraps one architecture conformance measurement as a dated machine receipt carrying the reviewed profile's identity and content hash, so a past verdict can be re-read and told apart from today's.

## Includes
- A dated envelope around one conformance result plus the profile identity that produced it.
- Records kept beside the vault as `.ontology-atlas/architecture/<profile-slug>.json`, which the app's architecture screen reads (`src/views/architecture/model/use-architecture-record.ts`).

## Excludes
- Storing the profile body; only its identity and hash travel with the receipt.
- Becoming an ontology node or in-vault Markdown; the record is deliberately not committed.

## Uncertainty
- The server's receipt module had no importer and its only writer, a terminal command, was removed on 2026-11-22; the module went with the JavaScript server, and the Rust server has no counterpart. What remains is the app's parser (`src/entities/architecture-record/model/architecture-record.ts`, read on 2026-11-29 at its types and `parseArchitectureRecord`), which `tests/contract/harness/architecture-record.contract.test.ts` holds to `tests/fixtures/architecture-golden.json`. The architecture screen also rebuilds one from an analysis run. Nothing writes a record now, and no record has been written for this vault.