---
id: dce9a005-4c51-4684-b541-59a1b90d9a3e
date: 2026-12-20
---
## 2026-12-20 — Harness reads `experiment-record/v1` files from `docs/experiments` in an Experiments tab

**Why**: The measurements that should steer an agent change sit in posts no screen reads; `c00d4cc2`'s falsifier says no Harness view has read one (`docs/specs/2026-12-20-harness-experiment-records.md`).
**Prior**: Extends `e35a25fe` as `3a148e80` did: one fixed folder, and only a declared file sends anything. Overturns `ded93434`'s five tabs and "Conflicts is the last tab". Keeps `5172ef7d`, `8e69bcb5`, `3a63ada4`, `ffd59b03` and `aa764ca0`. Follows `25fbd2c5`'s public-format pattern. Acts on `c00d4cc2`'s falsifier. Under `eea49c8a`, no autonomy: moving the dial needs its own record.
**Decision**: The tab is drawn after Conflicts only when a record is declared. Format: `docs/contracts/experiment-records.md`, `contract_version: 1`; a declared file says `doc_type: experiment` in its info block; no `experiment_schema` means 1, any other value is named, not read. Only a record's own Follow-up line marks it, quoted; naming another record is Cites / Cited by and claims no change. Bounds: `resolve_inside` and the bounded read, 256 KiB a record, its own listing pass keeping the 2,000 greatest names and never failing the scan, text only on selection. Never: a write, rename or delete of a record; an undeclared file's text or name on the page; a non-`http(s)` link opened; record text acted on; a record moving a permission, autonomy setting or Keep. Gate: criteria 2 to 7, the contract's `enforced_by` Rust tests, and the second exception's row in `surface-exceptions.md`.
**Dissent**: A public format with one known writer; a same-date order may still read as a sequence.
**Falsifier**: An undeclared file's text reaches the page; a record is marked without its own Follow-up line; or 90 days on, the owner has not opened the tab before a brief change.
**Owner**: Ontology Atlas owner
