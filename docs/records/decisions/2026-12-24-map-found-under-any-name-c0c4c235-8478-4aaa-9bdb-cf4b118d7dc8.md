---
id: c0c4c235-8478-4aaa-9bdb-cf4b118d7dc8
date: 2026-12-24
---
## 2026-12-24 — A picked project's map is found under any folder name and offered first

**Why**: a newcomer walk on 2026-12-24 opened a project whose map stands in `docs-map/`. The question offered to make `atlas/`, never mentioned the 158 concepts beside it, and its main button made an empty second map.
**Prior**: narrows 2026-12-02 `0688d1ee`, whose falsifier ("a folder that already holds concepts is offered `atlas/`") was met. `atlas/` and `docs/ontology/` still open without a question.
**Decision**: when neither of those two places holds a map, Atlas looks at the folders right below the picked one and in its `docs/`. One that files concepts in `domains/`, `capabilities/` and the like, and has no build of its own, is named in the question, and opening it is the main button. No agent is asked for a first map there.
**Dissent**: opening it without a question saves a press; rejected because a repository can carry a sample or a test map, and only the person knows which one is theirs.
**Falsifier**: a person answers the question with the wrong folder because a sample was named, or a project with a map one level down is still offered `atlas/`.
**Owner**: Stark
