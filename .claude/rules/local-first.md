# Local-first / offline-first principle

> Auto-loaded. The product's largest UX promise: choose one Markdown folder and
> begin, with no server. This is Layer 1; `forbidden.md` owns optional Layer 2.

## Layer 1 promises

1. **Start without a gate.** `pnpm desktop:dev` opens a usable first screen;
   there is no login or access check.
2. **Choose a folder and continue.** Point the app at a Markdown folder and
   enter the topology, tree, and editing workflow immediately. The website
   opens none.
3. **The answer lives on the user's disk.** Vault frontmatter is the ontology.
   Only the user's files hold it; beside them Atlas keeps only what it can
   rebuild or ask for again (vault handle, preferences, the app's index), and
   the agent undo store: copies of the user's own files taken as an agent turn
   starts, kept in the app's data folder on this computer, pruned to the last
   conversations, never read as the ontology, and deleted with the folder's
   other state when the folder leaves the app's list.
4. **Single-person first.** v0.x is a personal tool.

## Outbound data

- An LLM connection (the user's own API key or a local model) is opt-in only;
  the UI states what leaves the computer and a local audit log records each
  transfer.
- ACP and externally connected MCP agents are a separate provider boundary.
  Distinguish Atlas's local stdio MCP child from the coding agent's provider
  traffic; never claim `.ontology-atlas/llm-audit.jsonl` covers provider-owned
  transfers.
- Never send vault data over HTTP, WebSocket, or another external interface
  without the user's knowledge.

## While writing code

- Ask of every capability: can this work from vault files alone? If it seems to
  need a backend, redesign it as Markdown on the user's disk.
- `src/entities/vault-session/` and `src/features/docs-vault-local/` own
  local-folder access; new work joins them.
- Frontmatter is the schema; no second canonical store. IndexedDB may cache
  the vault handle and preferences, the app a derived index
  (`docs/ARCHITECTURE.md`) of only what vault files recompute: no user state,
  edits, approvals or drafts. The agent undo store (promise 3) is the one
  copy kept beyond that, and only to put a turn's files back. The files on
  disk always win.
- Do not pre-install authentication for a possible future cloud mode.

## Security

- Never scan password, credential, or key files from the user's disk.
  `permissions.deny` in `.claude/settings.json` enforces the read side.
  `surface-exceptions.md` lists exceptions, gates and records; only Harness ›
  Improve writes, each after a Keep.
- Skip dotfiles and system directories such as `.env.local` and `.git/` while
  reading a vault.
