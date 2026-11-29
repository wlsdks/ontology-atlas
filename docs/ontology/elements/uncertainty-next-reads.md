---
uid: 0c31a367-819b-436d-8319-38d224aff5cd
slug: elements/uncertainty-next-reads
kind: element
title: Uncertainty next reads
display_en: Uncertainty next reads
display_ko: 불확실성 다음 읽기
domain: domains/meaning-layer
path: src-tauri/crates/ontology-graph/src/query/selection/growth_plan.rs
created_by: "agent:claude-code"
dependencies: [elements/meaning-gap-findings]
relation_notes: { elements/meaning-gap-findings: "The JavaScript reader imported `uncertaintySectionLines` from meaning-findings.mjs to find the section it reads. The Rust server has no such import, so this edge has no witness there yet and is kept until a person decides whether it still holds." }
---

Reads what a node's author recorded as not read and turns each of those sentences into a named next read (which file, which lines, and what kind of gap), so the most honest prose in the vault becomes work somebody can pick up.

## Includes
- One row per statement under a node's `## Uncertainty` heading, sorted so the cheapest complete answer comes first: a named range, then an unread file, then an unopened area.
- The direction of a span: lines the author says were read are kept as what was read, and the next read is the lines after them (to the file's stated end, or "beyond" them when the end is unknown), never the same lines again.
- The phrasing builders actually write: read only in outline, read from the module header, by layout, from line A to line B, never exercised, not checked.
- A kept row for a statement whose wording matches no known shape, so the vault never learns that only recognised phrasing counts.

## Excludes
- Performing the read or writing anything back; a row is work named, not work done.
- Judging whether the recorded unknown matters to the product.

## Uncertainty
- Not served by the Rust server yet. The reader was the JavaScript module `uncertainty-reads.mjs`, read whole, and went with that server; `docs/specs/2026-11-27-mcp-server-in-rust.md` row 37 names its port as a gap, not a wanted change. `path:` names where its rows arrive: `src-tauri/crates/ontology-graph/src/query/selection/growth_plan.rs` takes them from the tool layer (`OutsideFacts::next_reads`), and no caller hands any, so this vault's plan reported `nextReads: 0` on 2026-11-29. The phrasing table above was measured on two vaults against the JavaScript reader.
