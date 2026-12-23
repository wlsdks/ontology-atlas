---
id: f7a902df-f1b4-4424-9619-8748dc6b00fb
date: 2026-12-23
---
## 2026-12-23 — A list or a mapping that never closes is a fault of its line

**Why**: `title: [unclosed` was read as a title without a word, so a person was told what the document lacks and never what was wrong with it, and `validate_vault` passed it.
**Prior**: 2026-08-14 (6) stands, which made every line the reader cannot honour a reported line; this adds one more such line.
**Decision**: the frontmatter reader reports a value that opens `[` or `{` with no matching mark after it as `malformed-frontmatter-line`, with its line; the value is still read as literal text. A balanced bracket (`[WIP] Pay`) is no fault, and a relation key keeps its own "must be an array" message.
**Dissent**: a title may start with a lone `[` on purpose; it must now be quoted, as YAML asks and as every Atlas writer already does.
**Falsifier**: a folder that validated cleanly reports this fault on a value its author meant as text.
**Owner**: stark
