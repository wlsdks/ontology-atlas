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
relation_notes: { capabilities/project-source-binding: "Once a map is bound to a repository the files are read there, inside the grant that binding holds; a map with no binding is read by the code opened with it or by its own folder." }
---

Shows what an agent meets in the connected repository: the instructions it reads, what stops it before it acts, and what checks its work afterwards. While no code folder is connected, it shows the agent files of the opened folder itself.

A file is read by its name alone against a fixed list: a denied name is refused first, listed guides, rules, hooks, skills and workflows give their text, settings files give only named parts, and any other path is not allowed (`src-tauri/crates/agent-file-scan/src/read_scope.rs:L203-L233`).

## Includes
- Start here, the arrival: the one thing to look at first, such as a hook whose script is missing, over the six problems Harness is for and this repository's answer to each. While no code folder is connected it asks for one.
- Context, Guardrails, and Hooks & CI, each over the repository's own files and the person's agent settings.
- Conflicts: lines two worktrees both changed. Experiments: the repository's own records of what was tested.

## Excludes
- Saving the rules as versions and choosing which a model reads: `capabilities/rule-versions`.
- Changing those files. Findings from past sessions and what Keep writes: `capabilities/harness-self-improvement`.
- Installing or connecting an agent: `capabilities/agent-program-setup`, `capabilities/agent-connector-setup`.

## Uncertainty
- Which guide files each agent tool loads follows that tool's version and is written by hand here; it was not checked against the tools for this node.
- The conflict, experiment and workaround reads were not opened for this node.
- On Windows a link and a file that is only in the cloud are named and not read. That was run in automated tests alone, never on a person's own PC.