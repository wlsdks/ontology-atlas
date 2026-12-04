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

Keeps how a customer's organization runs in a folder kind of its own: documents under `organization/` whose claims each carry who wrote, said or saw it, when, the source file and its exact words. One screen shows where those accounts differ, and a person rules which one holds. Before a meeting, the person ticks the seats that will be in the room and reads one brief of the claims that matter to each.

Accounts differ when a relation that takes one answer has more than one distinct standing answer, labelled by the bases on each side (`src-tauri/crates/organization-documents/src/signals.rs:L254-L278`).

## Includes
- Refusing an agent write that changes a ruling or the person's reading; setting aside, when the folder is read, a document off the shape or a claim whose quote is not in its source, then asking the agent once to correct them.
- A read-the-sources turn over at most eight files, and a ruling with its undo.
- The brief before a meeting: where the seats of the room said different things, what to ask each, what each could settle, promises made and owed, what was said about them secondhand, and their last words, each line with its quote and file (`src-tauri/crates/organization-documents/src/meeting_brief.rs`).

## Excludes
- Code: these documents never carry `kind:` and never reach the map, the concept validator or the concept tools.
- A document about a person, or an opinion of one.

## Uncertainty
- Not run in the installed app with a real agent; four sealed runs read planted Korean sources, none real material.
- Do shell commands and agents outside ACP need a judge of their own?