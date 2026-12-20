---
id: 420f0dea-9d7a-4c5c-968a-eee099123440
date: 2026-12-20
---
## 2026-12-20 — Display words follow developer usage: Capability, Component, Review, Hooks & CI

**Why**: The owner's rulings of 2026-12-20 (the words developers use; technical words stay as said). Korean usage counts: the loanword for component 128,959 against the native compound 299; the loanword for review 87,402 against the native word 23,510; Microsoft Learn's Korean uses the plain word for capability (`docs/experiments/2026-12-20-rail-words-round-2-and-tree-tests.md`, after `docs/experiments/2026-12-20-user-facing-term-audit.md`). Tree tests T1 and T2 used the new words.
**Prior**: Amends the 2026-08-25 one-word rule's kind line in `.claude/rules/design.md`. Keeps the public meta-model (`docs/ONTOLOGY-ATLAS-SPEC.md`) unchanged.
**Decision**: A kind's display name may differ from its file value: the screen says Component in all four locales and Korean uses its plain word for capability, while files, MCP and the spec keep `element` and `capability`. Korean names the Review screen with the loanword; Harness's Checks tab reads Hooks & CI. The rule's line reads "a kind's display name; the file value where the file is edited". Text an agent reads (prompts) and the starter's concept titles, which its template files write, keep their words until those files change. `user-facing-vocabulary.contract.test.ts` refuses the old Korean kind words in screen copy and the old review word in the Review screen's labels.
**Dissent**: A display name that differs from the file value is a second name for a person who edits frontmatter. Korean's plain word for capability already appeared in 32 strings of the Korean catalog before this change in its general sense of a feature (the change digest's "new feature" among them), so a Korean reader may take a capability for any feature.
**Falsifier**: Two of three developers read the Korean component word as a UI component, or an agent writes `kind: component` because the screen said Component.
**Owner**: Ontology Atlas owner
