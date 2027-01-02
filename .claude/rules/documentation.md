---
paths:
  - "docs/**/*.md"
  - "*.md"
  - "mcp/README.md"
---

# Documentation maintenance

Committed documents are the only memory that survives sessions; never leave the
governing document stale after a code change. Which document pairs with which
code change: `git.md`. Which document owns what: `AGENTS.md`, "Documentation,
merging, and instruction integrity".

## Language

Contributor prose is English. Han, kana and Hangul appear only as
`display_<locale>` data, inside `templates/starter-vault/<locale>/**`,
`templates/organization/<locale>/**` and a bundled sample's overlay
`samples/<name>.<locale>/**`, in the
localized READMEs (`README.{ko,ja,zh}.md`), in the guide's translations
(`docs-i18n/guide/{ko,ja,zh}/`), and in the labels of `README.md`'s language
switcher links. The localized READMEs follow `README.md` section for section,
a guide translation its `docs/guide/` chapter, and a sample overlay file the
English file at the same path. The rule covers strings a program prints:
`pnpm source:language` holds `scripts/**` and `mcp/**` at zero, and the
matcher data in `src-tauri/crates/document-absorption/src/` is the `display_ko` exception.
`pnpm docs:language` ratchets the remaining scopes.

## What CI may check about prose

Check only facts a machine can derive; never pin a sentence a person wrote
(`docs/DECISIONS.md`, 2026-08-01). A documentation gate takes one of these
shapes:

| Shape | Repository example |
|---|---|
| Generate, then compare | `pnpm docs:surface:check` diffs `docs/.generated/mcp-surface.json` against the live `tools/list` |
| Referential integrity | `pnpm docs:links`; `assertPnpmScriptsExist` |
| Derive expectations from code | enum inventories, public counts, version agreement |
| Mechanical inventory ratchet | `pnpm docs:language` |

No `assert.match` on prose, no hand-written forbidden-word list, and no pinned
vault-node count. Register a new docs gate with a `scripts/lib/check-rules/`
row and a row in the command table of `docs/DEVELOPMENT-CHECKS.md`.

## Records

`docs/DECISIONS.md`, `docs/CHANGELOG.md` and `docs/PO-PILOT.md` are frozen.
Add one immutable fragment per decision, change or release with
`pnpm record:new`; flags live in
`docs/records/README.md`. Never edit a generated composite to resolve a
conflict.

An improvement in speed, memory, reliability or a way of working, or one tried
and dropped for a reason worth knowing, has one living file in
`docs/improvements/`. The same change adds or updates it, with real
measurements (`docs/improvements/README.md`).

What an experiment post in `docs/experiments/` measured is permanent: never
delete or rename one or change a figure. An edit appends a dated `Follow-up`,
or rewords the text under a dated `Reworded` or `Correction` line, by the
template and table in `docs/experiments/README.md`. `pnpm decisions:check`
enforces it against the branch base.
