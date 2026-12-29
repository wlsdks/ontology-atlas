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

Keeps how a customer's organization runs in a folder kind of its own: documents under `organization/` whose claims each carry who wrote, said or saw it, when, the source file and its exact words. One screen shows where those accounts differ, and a person rules which one holds. Before a meeting, the person ticks the seats that will be in the room and reads one brief of the claims that matter to each. The org chart draws the same claims as rooms and seats: who sits where, who holds which decision, system and work, and where those accounts differ. The report arranges them as the findings the person hands to the customer, and names no speaker and quotes nothing that was said.

Accounts differ when a relation that takes one answer has more than one distinct standing answer, labelled by the bases on each side (`accounts_differ`, `src-tauri/crates/organization-documents/src/signals.rs:L261-L287`).

## Destinations
- In the app such a folder has Teach the AI, Today, Map, Flow, Organization, Measures and Deliverables; a codebase folder has only the Map of these. Until its first typed document the rail shows only Teach the AI, Organization, Git, Agents and This computer (`docs/features/organization.md`).

## Includes
- Refusing an agent write that changes a ruling or the person's reading; setting aside, when the folder is read, a document off the shape or a claim whose quote is not in its source, then asking the agent once to correct them.
- A read-the-sources turn over at most eight files, and a ruling with its undo.
- The brief before a meeting: where the seats of the room said different things, what to ask each, what each could settle, promises made and owed, what was said about them secondhand, and their last words, each line with its quote and file (`src-tauri/crates/organization-documents/src/meeting_brief.rs`).
- The org chart: units as nested rooms, seats in the room they are in, holdings as marks that are named only where accounts differ, goals that carry tension along the top and what nobody holds in a tray; a press dims the rest and draws the few lines that matter (`src-tauri/crates/organization-documents/src/organization_chart.rs`).
- Facts: a claim may say `fact`, a named value about its document's own subject (a count, a deadline, a schedule, a limit, what a system cannot hold); two standing values of one fact on one document are accounts that differ, and a fact's name passes the report's own-words rule before it is shown (`src-tauri/crates/organization-documents/src/document_judgement.rs`).
- The report for the customer: where paper and practice differ, where there is more than one answer, what nobody holds, goals that pull against each other, what is not known and promises past due; a spoken or seen claim is a count and a date, a stance that was only spoken is a count, and a written claim's file name is withheld when a spoken claim cites the same file (`src-tauri/crates/organization-documents/src/organization_report.rs`).

## Excludes
- Code: these documents never carry `kind:` and never reach the concept validator or the concept tools.
- A document about a person, or an opinion of one.
- A taught job and its rules, which live beside these documents and are Teach the AI's.

## Uncertainty
- Today, Flow, Measures and Deliverables were read in the feature document on 2026-12-24, not in their code.
- Run once to the end in the installed app with a real agent, on seven planted Korean sources: no shell command and no approval card, 55 documents, nothing set aside, a ruling written and shown, the brief and the report drawn from the result. The sixth sealed run, outside the app, wrote 197 claims of which 47 are facts. No run has read real material, and whether an engineer keeps the facts an agent writes is not known.
- Atlas checks an agent's file writes in its own conversations. A shell command, or an agent working outside the app, can change these documents unchecked: a bad claim shows when the folder is next read, and a changed ruling only in Git. Should Atlas stop such changes to organization documents, or only report them afterwards?
