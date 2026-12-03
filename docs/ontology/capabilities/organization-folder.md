---
uid: 132f682f-da6e-442f-80a1-85dfb43d9705
slug: capabilities/organization-folder
kind: capability
title: Organization folder
display_en: Organization
display_ko: 조직
domain: domains/human-workbench
elements: []
path: src/views/organization/ui/OrganizationPage.tsx
created_by: "agent:ontology-atlas-scripts"
---

Keeps how a customer's organization runs in a folder kind of its own: documents under `organization/` whose claims each carry who wrote, said or saw it, when, the source file and its exact words. One screen shows where those accounts differ, and a person rules which one holds.

Accounts differ when a relation that takes one answer has more than one distinct standing answer, labelled by the bases on each side (`src-tauri/crates/organization-documents/src/signals.rs:L214-L239`).

## Includes
- Judging every agent write under `organization/` before it lands: shape, quote in its source, rulings and the person's reading untouched.
- A read-the-sources turn over at most eight files, and a ruling with its undo.

## Excludes
- Code: these documents never carry `kind:` and never reach the map, the concept validator or the concept tools.
- A document about a person, or an opinion of one.

## Uncertainty
- Not run in the installed app with a real agent; three sealed runs read planted Korean sources, none real material.
- Do shell commands and agents outside ACP need a judge of their own?