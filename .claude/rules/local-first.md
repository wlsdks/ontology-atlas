# No Atlas server: what stays on disk, what leaves

> Auto-loaded. Layer 1: choose one Markdown folder and begin; `forbidden.md`
> owns Layer 2. Public copy never says "local-first" (`4ec978df`).

## Layer 1 promises

1. **Start without a gate.** `pnpm desktop:dev` opens a usable first screen;
   no login or access check.
2. **Choose a folder and continue.** The app opens a Markdown folder into the
   map and editing; the website opens none.
3. **The answer lives on the user's disk.** Vault frontmatter is the ontology;
   only the user's files hold it. Atlas keeps beside them only:
   - what it can rebuild or ask again: folder records, grants,
     preferences, the app's index;
   - each folder's last map place, lost without harm;
   - agent chats, which Remove and Reconnect keep;
   - the agent undo store: a turn's files, kept only to restore them, never
     read as the ontology, pruned to the last conversations and deleted with
     an unlisted folder's state;
   - a started work's worktree, beside its repository, and its branch, until
     the person removes them;
   - a line per started work (repository, worktree, branch, what the work was
     in at most 80 characters, the name if the person typed one, tool,
     conversation id, start time) until the person takes it off the list or Git
     no longer lists its worktree;
   - a fix's worktree and `atlas/fix-*` branch until Discard or Remove;
   - what `surface-exceptions.md` names.
4. **Single-person first.** One person's folder before any team.

## What leaves the computer

- Each outbound path is a row of
  `src/widgets/app-settings-menu/model/outbound-paths.ts`, which Settings
  lists; `outbound-inventory.contract.test.ts` fails on an unlisted host. Only the update check runs unasked, and can
  be turned off; a new unasked transfer needs a decision record.
- An LLM connection (own key or local model) is opt-in, says what leaves,
  and logs each transfer locally.
- ACP, external MCP and agents in terminals talk to their own provider; never claim
  `.ontology-atlas/llm-audit.jsonl` covers that traffic.
- Never send vault data without the user knowing.

## While writing code

- Use vault files alone: what seems to need a backend is Markdown on disk.
- File access goes in Rust (`src-tauri/src/open_vault/`); only
  `src/shared/lib/open-vault/` calls it, and the page reads no note.
- Frontmatter is the schema; no second canonical store. IndexedDB holds only
  folder records (path, counts, kind, map picture), preferences live in
  localStorage, the derived index only what files recompute: no user
  state, edits, approvals or drafts. The files on disk win.
- Pre-install no authentication for a future cloud mode.

## Security

- Never scan password, credential or key files; `permissions.deny` in
  `.claude/settings.json` enforces the read side.
- Each read or write outside the vault is a section of
  `surface-exceptions.md`; of agent memory only Harness › Improve's Keep
  writes, pressed in Improve or Needs you.
- A vault read skips dotfiles and system folders (`.env.local`, `.git/`).
