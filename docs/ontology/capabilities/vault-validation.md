---
uid: fcf07075-e97f-4246-908b-5ae699b9db04
slug: capabilities/vault-validation
kind: capability
title: Vault validation
display_en: Vault validation
display_ko: 볼트 검증
domain: domains/meaning-layer
elements: [elements/meaning-gap-findings]
path: src-tauri/crates/mcp-server/src/tools/vault_validation_report.rs
created_by: "agent:claude-code"
dependencies: [capabilities/construction-guidance, capabilities/evidence-drift-detection, elements/frontmatter-parser, elements/meaning-gap-findings, elements/vault-kind-schema]
relation_notes: { elements/meaning-gap-findings: "You asked me to turn imports I actually witnessed into dependencies: src-tauri/crates/mcp-server/src/tools/vault_validation_report.rs imports `WITNESS_TEXT_MAX_BYTES` from `meaning_findings`.", elements/frontmatter-parser: "You asked me to turn imports I actually witnessed into dependencies: src-tauri/crates/mcp-server/src/tools/vault_validation_report.rs imports `LoadedDocument` from `vault_document`, whose frontmatter reader every finding reads.", elements/vault-kind-schema: "The JavaScript validator imported schema.mjs; in Rust the kind checks sit in vault_document beside the schema, read through LoadedDocument. The Rust server has no such import, so this edge has no witness there yet and is kept until a person decides whether it still holds.", capabilities/construction-guidance: "The JavaScript validator imported construction-rules.mjs for its finding messages; in Rust each message sits beside its check (meaning_findings remedies.rs). The Rust server has no such import, so this edge has no witness there yet and is kept until a person decides whether it still holds.", capabilities/evidence-drift-detection: "You asked me to name where the witness is: src-tauri/crates/mcp-server/src/tools/vault_validation_report.rs imports the `vault_validation` crate, whose `path_drift` and `evidence_drift` modules (src-tauri/crates/vault-validation/src/lib.rs) put drift in the same run beside the vault's own issue codes." }
---

Reports, file by file, whether the vault's Markdown still forms a well-formed graph, naming each problem by a stable code and the repair it needs. Two of its checks open the repository the vault describes, so a claim the vault makes about code can be answered instead of assumed.

## Includes
- Frontmatter, kind, identity, required-field and dangling-reference checks across every document at once.
- Two checks that need a repository root and the whole vault: `dependency-unwitnessed`, a declared dependency no file it can open ever names, and `starter-example-node`, a starter example still present after the vault has grown a real map.
- A stable code per issue, so every MCP caller and the app report the same finding by the same name.

## Excludes
- Whether a well-formed meaning is a true or useful description of the product.
- Repairing anything on its own; each finding names a repair the person or agent chooses to run.
- Reading an unwitnessed dependency as a false one; that finding asks for the witness to be stated, never for the edge to be deleted.

## Uncertainty
- Read on 2026-11-29 at the module headers of `src-tauri/crates/meaning-findings/src/dependency_witness.rs` and `src-tauri/crates/meaning-findings/src/starter_example.rs`: `dependency-unwitnessed` looks for a witness in the citing node's own `path:` file and in any repository file the edge's `relation_notes` names, and `starter-example-node` is decided by slug and title, the body only strengthening the message. How `src-tauri/crates/mcp-server/src/tools/vault_validation_report.rs` wires them into the whole-vault run was not read.
- Earlier readings of the JavaScript validator (its issue-code list, why these two codes stayed out of the single-document check, and their whole-vault wiring) describe code that no longer exists and were not repeated against the Rust server.
