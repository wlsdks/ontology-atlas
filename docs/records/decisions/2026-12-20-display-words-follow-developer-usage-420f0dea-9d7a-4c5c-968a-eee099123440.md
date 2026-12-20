---
id: 420f0dea-9d7a-4c5c-968a-eee099123440
date: 2026-12-20
---
## 2026-12-20 — Display words follow developer usage: Capability/기능, Component/컴포넌트, Review/리뷰, Hooks & CI

**Why**: The owner's rulings of 2026-12-20 (the words developers use; technical words stay as said). Usage counts: 컴포넌트 128,959 against 구성 요소 299; 리뷰 87,402 against 검토 23,510; Microsoft Learn's Korean says 비즈니스 기능. Tree tests T1 and T2 used the new words.
**Prior**: Amends the 2026-08-25 one-word rule's kind line in `.claude/rules/design.md`. Keeps the public meta-model (`docs/ONTOLOGY-ATLAS-SPEC.md`) unchanged.
**Decision**: A kind's display name may differ from its file value: the screen says Component (ko 컴포넌트, ja コンポーネント, zh 组件) and Capability (ko 기능), while files, MCP and the spec keep `element` and `capability`. Korean names the Review screen 리뷰; Harness's Checks tab reads Hooks & CI (ko 훅·CI). The rule's line reads "a kind's display name; the file value where the file is edited". Text an agent reads (prompts) and the starter's concept titles, which its template files write, keep their words until those files change. `user-facing-vocabulary.contract.test.ts` refuses 역량 and 요소 in Korean screen copy and 검토 in the Review screen's labels.
**Dissent**: A display name that differs from the file value is a second name for a person who edits frontmatter.
**Falsifier**: Two of three developers read 컴포넌트 as a UI component, or an agent writes `kind: component` because the screen said Component.
**Owner**: Ontology Atlas owner
