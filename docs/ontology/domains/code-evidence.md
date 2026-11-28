---
uid: 1fb4a663-aa24-4cfc-8e61-722261aa6b57
slug: domains/code-evidence
kind: domain
title: Code evidence
display_en: Code evidence
display_ko: 코드 근거
capabilities: [capabilities/analysis-archive, capabilities/architecture-conformance, capabilities/evidence-drift-detection, capabilities/import-dependency-inference, capabilities/project-source-binding, capabilities/repo-structure-analysis]
created_by: "agent:claude-code"
relation_notes: { capabilities/repo-structure-analysis: You asked which capabilities sit under each domain; you approved this one under code evidence., capabilities/import-dependency-inference: You asked which capabilities sit under each domain; you approved this one under code evidence., capabilities/project-source-binding: You asked which capabilities sit under each domain; you approved this one under code evidence., capabilities/evidence-drift-detection: You asked which capabilities sit under each domain; you approved this one under code evidence., capabilities/architecture-conformance: You asked which capabilities sit under each domain; you approved this one under code evidence., capabilities/analysis-archive: "You asked me to add any capability the code shows that the map lacks; this is one, and the tool asked the domain to declare it back.", elements/import-reconciliation: You asked me to answer the warnings the tools return; this one asked the domain to declare the role back., elements/source-inspection-probe: You asked me to answer the warnings the tools return; this one asked the domain to declare the role back., elements/source-witness-claims: You asked me to answer the warnings the tools return; this one asked the domain to declare the role back., elements/source-receipt-store: You asked me to answer the warnings the tools return; this one asked the domain to declare the role back., elements/source-remedy-map: You asked me to answer the warnings the tools return; this one asked the domain to declare the role back., elements/source-root-discovery: You asked me to answer the warnings the tools return; this one asked the domain to declare the role back., elements/evidence-verdict-rule: You asked me to answer the warnings the tools return; this one asked the domain to declare the role back., elements/git-evidence-dating: You asked me to answer the warnings the tools return; this one asked the domain to declare the role back., elements/architecture-record-receipt: You asked me to answer the warnings the tools return; this one asked the domain to declare the role back., elements/bounded-source-read: The check said the domain does not link back; you asked me to answer every warning by the repair it names., elements/source-declaration-outline: The check said the domain does not link back; you asked me to answer every warning by the repair it names. }
elements: [elements/architecture-record-receipt, elements/bounded-source-read, elements/evidence-verdict-rule, elements/git-evidence-dating, elements/import-reconciliation, elements/source-declaration-outline, elements/source-inspection-probe, elements/source-receipt-store, elements/source-remedy-map, elements/source-root-discovery, elements/source-witness-claims]
---

The link from a recorded meaning back to the source file that proves it, and the detection of when the record and the code have drifted apart.

## Includes
- Scanning a repository's structure for candidate concepts and the file that evidences each.
- Deriving static import edges as reviewable dependency candidates.
- Binding a project to the local code folder it describes so its evidence can be rechecked later.
- Reporting when a cited file has moved or changed, and setting reviewed architecture rules beside the imports actually observed.

## Excludes
- Deciding what a meaning should say; folders, README headings and imports are evidence, never accepted meaning on their own.
- Running, building, or testing the analyzed code.
- Copying the analyzed code into the vault.

## Uncertainty
- First read from the module names of the JavaScript server's analyzer, import scan, drift, architecture and source-binding modules, plus one live `analyze_repo_structure` and one focused `infer_imports` run against this repository. Since the server moved to Rust the same roles sit in the crates `repository-survey`, `source-reads`, `source-scan`, `vault-validation` and `project-source` under `src-tauri/crates/`, read at their headers on 2026-11-29. Which languages the scanner handles well in practice, and how drift behaves on a repository with a long history, were not measured here.