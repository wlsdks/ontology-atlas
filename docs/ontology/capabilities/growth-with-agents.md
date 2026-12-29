---
uid: db2bc5b8-adeb-4a40-8034-90074bd2cf38
slug: capabilities/growth-with-agents
kind: capability
title: My constellation
display_en: My constellation
display_ko: 내 별자리
domain: domains/human-workbench
elements: []
path: src/views/my-constellation/ui/MyConstellationPage.tsx
created_by: "agent:atlas-scripts"
dependencies: [capabilities/harness-self-improvement]
relation_notes: { capabilities/harness-self-improvement: "Conversations are counted only from the ledger Improve writes at each check: work_year.rs reads Past::of, so with Improve off or never run three of the six abilities are missing." }
---

Shows one person the days they worked with agents over a year, and how far each of up to six abilities went beyond their own first record. Only they see it.

The first record is the first week, Monday to Sunday, with at least three days of any record and something counted, and the best is the greatest week from there on. For conversations it begins no earlier than Improve's record does, and for long runs only in a week where most conversations tell their time (`src/views/my-constellation/model/abilities.ts:L54-L63`). An ability whose source tells nothing is left out, never drawn as zero.

## Includes
- A year of days, each stepped by the person's own quartiles (`src/views/my-constellation/model/day-grid.ts`), with the agents its commits name.
- Naming an agent by a commit's `Co-Authored-By` trailer: its name or address (`src-tauri/crates/agent-harness/src/work_year/named_agent.rs`).
- The counts behind it, from the repository's Git history and Improve's stored figures (`src-tauri/crates/agent-harness/src/work_year.rs`).
- One line for each source that is missing, and why.

## Excludes
- A score, a rank or a comparison with another person.
- Findings about how to work better: `capabilities/harness-self-improvement`.

## Uncertainty
- A namesake in the same project is counted as the person.