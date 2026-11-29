---
id: 620eb550-f5f5-4a2b-87e2-88bbd6ed1741
date: 2026-11-29
---
## 2026-11-29 — Agent writes in the vault apply without a card; Ask before every write restores the cards

**Why**: The owner dropped human approval as a principle: people stopped using Atlas because they kept pressing approve (PRODUCT-DIRECTION v10). The API-key agent follows the same rule.
**Prior**: Overturns the agent half of (92), the 875477f1 clause that an agent's write waits for `allow_once`, and the "Ask every time" default and per-folder choice of 15443720. Narrows e2087a4d's "deleting and merging still ask" to a budget. Keeps 2026-09-29 (rounds) and the forced Codex `read-only` mode. Closes the 2026-09-07 dissent that a non-Git vault has no undo.
**Decision**: In a person's turn the app answers `allow_once` for an in-vault `.md` edit (no dot path, no instruction file), the 2026-11-25 Atlas reads and writes, and `delete_concept` (no `force`) or `merge_concepts` until 5 files are removed; the sixth shows one card listing all six. The API-key agent applies plain vault Markdown at once. Outside the vault, dot paths, instruction files, other file types, shell, unlisted tools, `absorb_document`, plan, investigation and rounds still ask. While `isUndoReady` is false the turn asks and says why once. Receipts say `appliedWithoutReview` and name no approver.
**Dissent**: An injected agent can rewrite every vault page; only undo, the change list and the budget limit it. Codex writes inside its sandbox are not probed here. Undo leaves out what a person saves through the app during a turn, but a writer the app does not see (a sync client, `git pull`, another editor) is counted as the turn's while it is open, so undo takes that change back with it. A file an in-vault `CLAUDE.md` imports with `@path` is ordinary Markdown to this rule, so an agent can rewrite an instruction import without a card; undo still takes it back.
**Falsifier**: An agent write undo cannot restore byte for byte; a cardless write outside the vault, to a dot path, instruction or non-Markdown file, or in a round; more than 5 removals in a turn without a card; a receipt naming an approver; undo rolling back an audit log or a later human edit.
**Owner**: the repository owner.
