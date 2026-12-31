---
uid: 292f0e3a-23a8-4bad-9f87-7a38e1f1a01c
slug: capabilities/mcp-tool-server
kind: capability
title: MCP tool server
display_en: MCP tool server
display_ko: MCP 도구 서버
domain: domains/agent-access
elements: [elements/mcp-initialize-instructions, elements/mcp-rpc-envelope, elements/mcp-server-runtime]
path: src-tauri/crates/mcp-server/src/surface.rs
created_by: "agent:claude-code"
dependencies: [capabilities/construction-guidance, capabilities/import-dependency-inference, capabilities/meaning-write-safety, capabilities/vault-validation, elements/graph-engine, elements/vault-file-store, elements/vault-kind-schema]
relation_notes: { elements/mcp-rpc-envelope: You asked for element nodes named by role under the capability that uses them; shaping a result or a typed error is this role., elements/mcp-server-runtime: You asked for element nodes named by role under the capability that uses them; holding the bound roots and the session cache is this role., elements/mcp-initialize-instructions: You asked for element nodes named by role under the capability that uses them; the guidance sent on connect is this role., capabilities/construction-guidance: "You asked me to turn imports I actually witnessed into dependencies: src-tauri/crates/mcp-server/src/tools/connection_info.rs embeds src-tauri/crates/mcp-server/surface/guides.json with `include_str!`, and src-tauri/crates/mcp-server/src/surface.rs embeds surface/instructions.txt, so the guidance reaches agents through the server.", capabilities/vault-validation: "You asked me to turn imports I actually witnessed into dependencies: src-tauri/crates/mcp-server/src/tools/validate_vault.rs answers from src-tauri/crates/mcp-server/src/tools/vault_validation_report.rs, which imports the `vault_validation` crate.", capabilities/import-dependency-inference: "You asked me to turn imports I actually witnessed into dependencies: src-tauri/crates/mcp-server/src/tools/infer_imports.rs scans through src-tauri/crates/mcp-server/src/tools/import_scan_target.rs, which imports `scan_imports` from `source_scan`.", elements/graph-engine: "You asked me to turn imports I actually witnessed into dependencies: src-tauri/crates/mcp-server/src/tools/query_ontology.rs hands every question to `ontology_graph::run_query`.", elements/vault-kind-schema: "You asked me to turn imports I actually witnessed into dependencies: src-tauri/crates/mcp-server/src/tools/get_concepts.rs imports `node_uid_issue` and src-tauri/crates/mcp-server/src/tools/list_concepts.rs imports `KNOWN_KINDS` from `vault_document::schema`.", elements/vault-file-store: "You asked me to turn imports I actually witnessed into dependencies: src-tauri/crates/mcp-server/src/protocol/mod.rs imports `vault_document::DocumentCache` and keeps one for the session, which every read and write loads the vault through.", capabilities/meaning-write-safety: "Every tool call the server advertises is routed by src-tauri/crates/mcp-server/src/dispatch.rs, which imports `crate::write_checkpoint` for the `Permit` a write tool needs, so each agent write passes the consent and overwrite guard." }
---

Serves canonical read and write tools over JSON-RPC and reports the discovery inventory and roots of each session. The server is one compiled program, `ontology-atlas-mcp`, built from `src-tauri/crates/mcp-server`; the app bundles it and `mcp/src/index.js` only starts it from a source checkout. The public contracts live in `mcp/README.md`.

## Includes
- The tool registry and schemas, with default full discovery and opt-in `OATLAS_TOOL_PROFILE=construction` discovery for first builds.
- The construction profile advertises 15 existing tools, including bounded source analysis, small batch writes, validation, binding and finalization. It preserves the advertised schemas and composes with read-only mode to expose 10 reads.
- Discovery filtering is separate from permission: omitted known tools remain callable under the existing read-only and consent guards. Invalid profile values refuse startup.
- Runtime proof of the bound vault/repository and the advertised names, count and hash.
- Tool annotations that state what each tool does: every read is `readOnlyHint` and `idempotentHint`, and a write that can replace or remove existing text or a binding is `destructiveHint`.
- Six retired names hidden from `tools/list` (`get_concept`, `add_concept`, `add_relation`, `find_path`, `find_neighbors`, `list_kinds`) still run their replacement and add a text block naming it; every other retired name runs nothing and answers `tool_retired`, naming the call that replaces it or the agent's own command.
- The first-build survey, build-depth findings, paged whole-folder checks and build-write answers described under the constraints below.
- `start_ticket` and `update_ticket` keep what an agent was asked, may change and left undone in a ticket in the shared Git folder, outside the vault. They change no project file and ask nobody; read-only mode hides them.
- Write-result warnings naming containment entries that reclassification or merging could not move.
- Graph query replies that list nodes and edges name each node once in `nodesBySlug` and stay within 48 KiB; a reply cut to fit says so in `narrowedToFit` with the narrower `nextCall`.

## Constraints: first-build answers
- The survey is one text answer of at most 40,000 characters: a breadth map of every product unit and the abilities to place (entry points, dispatched operations, subcommands, flag groups, settings, workers, library exports and documented features, each with `path:Lline`). A repository whose flat map does not fit is listed by area, every product area named and ability rows shared across areas. Java and Kotlin contribute routes, mains, scheduled work, message listeners and class families named by their base type.
- `sourceReads` outline a file, read lines, or read a declaration by symbol with the code that decides it, each part cited by path and lines.
- Build depth: the server records the lines it serves; writes and `validate_vault` name unplaced abilities, unread capabilities, rules without read lines and abilities no ability edge touches, each with the next call. `finalize_project_meaning` takes the five competency answers, writes that section of the project body and refuses answered rows the map cannot back.
- `validate_vault` pages its problem files within 40,000 characters and keeps a repeated repair guidance once per page; `validate_wiki` pages failing pages. Each gives the next call and a whole-folder summary.
- Build writes answer with each row's `ok`, `slug` and `changed` plus one findings line per kind of finding on what was just written, with no absolute path and no maintenance plan. A new row adds `mtime` and `revision`; a patch or relation write adds its token only when the call itself was guarded by `expected_revision` or `expected_mtime`.

## Constraints: tickets and concepts
- A ticket keeps a uid for each mention of a concept, so it follows one that is renamed or merged. `rename_concept` and `merge_concepts` write that uid into older tickets, whose slug is taken to mean the note that has it then; where they cannot, the change stands and `warnings` says so.
- A missing or malformed uid and one two notes share decide nothing: the slug counts as written. A uid no note has, while another concept has the slug, is a concept the map lost: it matches nothing.

## Constraints: what a write refuses
- A write that replaces text needs `expected_revision`, the first 16 hex characters of the SHA-256 of the file's bytes, which a read answers only beside the whole text. Without it the answer is `guard_required`, before any consent card; a changed file is `vault_conflict`. Both carry the text now on disk for one file. `expected_mtime` still works, with a notice. A body over 40,000 characters, which a read cuts, is not replaced or finalized at all.
- A relation edit, rename or merge changes the lines of its own edge. Where that would lose text a reader does not give back, it is refused, names the file and writes nothing.
- A title over 200 characters, a relation's `why` over 300, or a body over 24,576 bytes that grows the node is refused as `too_large`.
- Each `errorCode` has one meaning; `mcp/README.md` lists them with the repair each asks for.
- No write tool creates, edits, renames or deletes a file under `organization/` or `deliverables/`, in any letter case and any vault: they are not concepts, and only the app writes them, judging each write first. Reads are unchanged.

## Excludes
- The graph schema and file format, which the meaning layer owns.
- Authority to bypass the person's consent, or to treat successful validation as accepted meaning.
- Automatic profile selection in the app or expansion of the internal local agent's source tools.

## Uncertainty
- On 2026-10-03 the profile selection and annotation/list mapping were re-read in the JavaScript registry, and stdio integration checked default/full recovery, selected inventory, invalid startup and read-only direct-call rejection there. In the Rust server they are `tools_for_list` in `src-tauri/crates/mcp-server/src/surface.rs`, whose unit tests hold the full list at 26 tools and the construction profile at 15; on 2026-11-29 the built program advertised 15 tools under `OATLAS_TOOL_PROFILE=construction` and 13 under `OATLAS_READ_ONLY=1`.
- One unfamiliar-source ACP pair reduced advertised input bytes but lost a source-hidden answer and retained semantic/citation defects; general construction speed and quality improvement are unproven.
- Checked 2026-11-20 by replaying the app's first-build request once each on three unfamiliar open-source repositories (Python, TypeScript, Java): every survey and validation answer arrived under 40,000 characters and finalizing succeeded on its first call. One run per repository; the permission card was replaced by an allow-list.
- Installed-app profile wiring and rendered permission behavior were not measured in this change.
