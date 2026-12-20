# Local-first / offline-first principle

> Auto-loaded. Layer 1, the largest promise: pick one Markdown folder and
> begin, no server. `forbidden.md` owns Layer 2.

## Layer 1 promises

1. **Start without a gate.** `pnpm desktop:dev` opens a usable first screen;
   no login or access check.
2. **Choose a folder and continue.** Point the app at a Markdown folder and
   enter the map, tree and editing at once. The website opens none.
3. **The answer lives on the user's disk.** Vault frontmatter is the ontology.
   Only the user's files hold it; beside them Atlas keeps what it can rebuild or
   ask for again (vault handle, folder grants, preferences, the app's index);
   the agent undo store: a turn's files, copied at its start only to restore
   them, in the app's data folder, pruned to the last conversations, never read
   as the ontology, deleted with the folder's state once unlisted; a line per
   live hosted agent session (repository, worktree, tool, start time), gone when
   the session or an exit ends it, its row is dismissed, or a start finds its
   place ungranted or unlisted; a fix's `fix-worktrees/` folders (app data)
   and `atlas/fix-*` branch with `atlas-fix-*` keys, gone on Discard, or on
   Remove once merged; and stores `surface-exceptions.md` names.
4. **Single-person first.** Atlas serves one person's folder before any team.

## Outbound data

- An LLM connection (the user's own API key or a local model) is opt-in; the UI
  states what leaves the computer and a local audit log records each transfer.
- ACP, external MCP and hosted terminal agents are a separate provider boundary,
  apart from Atlas's local stdio MCP child; never claim
  `.ontology-atlas/llm-audit.jsonl` covers provider-owned transfers.
- Never send vault data out without the user's knowledge.

## While writing code

- Build each capability from vault files; what seems to need a backend
  becomes Markdown on disk.
- `src/entities/vault-session/` and `src/features/docs-vault-local/` own
  local-folder access; new work joins them.
- Frontmatter is the schema; no second canonical store. IndexedDB may cache the
  vault handle, preferences and listed folders' counts and map pictures, the app
  a derived index (`docs/ARCHITECTURE.md`) of only what vault files recompute:
  no user state, edits, approvals or drafts; beyond it only promise 3's
  stores. Files on disk always win.
- Do not pre-install authentication for a future cloud mode.

## Security

- Never scan password, credential or key files on the user's disk.
  `permissions.deny` in `.claude/settings.json` enforces the read side.
  `surface-exceptions.md` lists exceptions, gates and records; only Harness ›
  Improve writes, each after a Keep.
- A vault read skips dotfiles and system folders (`.env.local`, `.git/`).
