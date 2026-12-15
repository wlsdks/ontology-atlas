---
id: 7b4c2881-f103-4c73-ad86-1ea9def524b6
date: 2026-12-15
---
## 2026-12-15 — The project graph hash orders by UTF-16 code unit on both sides and keeps its v1 name

**Why**: Each side compares its project graph hash with receipts the other wrote, but both sorted with a collator whose Han order differs (Rust's ICU4X tables by block, Node's ICU by radical and stroke), and only the app named an untitled node by its heading or file name, so such receipts read `ontology_changed` for good. 614 of 21,078 generated vaults disagreed, each holding a Han ideograph; with order fixed, 793 of 1,000 with untitled nodes.
**Prior**: none; Rust and TypeScript already share code-unit order for names (`answer_format::utf16`).
**Decision**: Both sort slugs and relation lists by UTF-16 code unit and name an untitled node by its slug; `project-graph-v1` stays. `tests/fixtures/project-graph-hash-cases.json` holds both, the app on the documents its vault read builds; 0 of 22,078 disagree after. A project whose lists reorder (upper case, `_`, kana, Han; 286 of 1,500 mixed-case ASCII lists), or whose app-written receipt named an untitled node, takes two steps once: a press measures the source again, then its finalized meaning reads `competency_ontology_changed` until an agent runs `finalize_project_meaning`. The Markdown answers stay. Lower-case kebab lists change 0 of 1,000; no committed vault's project changes. Rejected: v2 stales every bound project; accepting either order keeps a collator in the hash and cannot rescue Han projects; code point order adds a second machine order.
**Dissent**: The v1 name now covers two definitions, so an affected receipt says the ontology changed when only the hash did (the case for v2); it errs only toward stale. Known, outside the hash: `competency-evidence:N` witness ids still follow each side's collator.
**Falsifier**: A receipt one side wrote reads stale on the other for an unchanged project while the shared table passes.
**Owner**: Ontology Atlas owner.
