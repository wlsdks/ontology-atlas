---
id: 19d94414-97d7-4f47-8ccf-044a6532a3f5
date: 2026-12-13
---
## 2026-12-13 — A doubled quote inside single quotes reads as one

**Why**: `title: 'It''s ready'` showed two quotes, and an edit in the app saved the two characters it was shown, so a correct file became a wrong one. Mapping keys already read the same spelling as one quote.
**Prior**: 2026-10-02 (quoted frontmatter fidelity) stands. The Rust server spec recorded this point under Later and asked that every reader change in one pull request; this does that and leaves its two block-scalar differences alone.
**Decision**: `''` inside a single-quoted value is one `'` in the app's reader, its codec, the scripts' reader and the Rust reader, whose `unquote` the Git screen now shares. The unclosed-quote diagnosis skips the pair and keeps the letter in its suggested repair. `\'` and `\\` keep their reading. Writers still write double quotes, and no file is migrated.
**Dissent**: A file that meant two literal quotes inside single quotes now shows one. YAML tools already read it that way, and this repository's own vault holds no such value. A confirmation hashes the parsed values, so a confirmed concept holding such a value reads as changed since its confirmation once, although its file did not change.
**Falsifier**: A vault in use holds a single-quoted value whose author meant two quotes, or two of the four readers disagree on a single-quoted value.
**Owner**: Ontology Atlas maintainers.
