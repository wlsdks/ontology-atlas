---
uid: 48d477e7-0ed8-492c-a03e-1876954e5d80
slug: capabilities/repository-harness-view
kind: capability
title: Harness
display_en: Harness
display_ko: 하네스
domain: domains/agent-access
elements: []
path: src/views/architecture/ui/HarnessPage.tsx
created_by: "agent:claude-code"
dependencies: [capabilities/project-source-binding]
relation_notes: { capabilities/project-source-binding: "The files are read in the one repository the opened map is bound to, inside the grant that binding holds." }
---

Shows what an agent meets in the connected repository: the instructions it reads, what stops it before it acts, and what checks its work afterwards.

A file is read by its name alone against a fixed list: a denied name is refused first, listed guides, rules, hooks, skills and workflows give their text, settings files give only named parts, and any other path is not allowed (`src-tauri/crates/agent-file-scan/src/read_scope.rs:L203-L233`).

## Includes
- Context, Guardrails, and Hooks & CI, each over the repository's own files and the person's agent settings.
- Conflicts: lines two worktrees both changed. Experiments: the repository's own records of what was tested.

## Excludes
- Changing those files. Findings from past sessions and what Keep writes: `capabilities/harness-self-improvement`.
- Installing or connecting an agent: `capabilities/agent-program-setup`, `capabilities/agent-connector-setup`.

## Uncertainty
- Which guide files each agent tool loads follows that tool's version and is written by hand here; it was not checked against the tools for this node.
- The conflict, experiment and workaround reads were not opened for this node.