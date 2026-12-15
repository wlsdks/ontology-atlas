---
id: 7b4c2881-f103-4c73-ad86-1ea9def524b6
date: 2026-12-15
---
## 2026-12-15 — The project graph hash orders by UTF-16 code unit on both sides and keeps its v1 name

**Why**: Each side compares its project graph hash with receipts the other wrote, but both sorted with a collator whose Han order differs (Rust's ICU4X tables by block, Node's ICU by radical and stroke), so such a receipt read `ontology_changed` for good. Of 21,078 generated vaults hashed by both, 614 disagreed, each holding a Han ideograph (U+4E16 with U+4E17: `201530da` against `48a79aa8`); ASCII 0 of 6,778. Collator ties (a soft hyphen) also left order to the caller.
**Prior**: none; Rust and TypeScript already share code-unit order for names (`answer_format::utf16`).
**Decision**: Both sort slugs and relation lists by UTF-16 code unit; `project-graph-v1` stays. `tests/fixtures/project-graph-hash-cases.json` holds both; 0 of 21,078 disagree after. A project whose lists reorder (upper case, `_`, kana, Han) reads stale once and is measured again with one press; nothing is lost. Lower-case kebab lists change 0 of 1,000, no committed vault's project changes, mixed-case ASCII lists 286 of 1,500. Rejected: `project-graph-v2` stales every bound project and touches both stored-shape checks; accepting either order keeps a collator in a content hash and cannot rescue Han projects, whose old order differs by side; code point order adds a second machine order beside the shared one.
**Dissent**: The v1 name now covers two orders, so an affected receipt says the ontology changed when only the order did (the case for v2). It errs only toward stale, never a false current.
**Falsifier**: A receipt one side wrote reads stale on the other for an unchanged project while the shared table passes.
**Owner**: Ontology Atlas owner.
