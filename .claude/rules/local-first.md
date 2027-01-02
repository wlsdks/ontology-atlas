# No Atlas server: what stays on disk, what leaves

> Auto-loaded. `forbidden.md` owns Layer 2. Public copy never says "local-first" (`4ec978df`).

## Layer 1 promises

1. **Start without a gate**: no login or access check.
2. **Choose a folder.** The app opens a Markdown folder, the website none.
3. **The answer lives on the user's disk.** Vault frontmatter is the ontology;
   only the user's files hold it. Atlas keeps beside them only:
   - what it can rebuild or ask again: folder records, grants,
     preferences, index;
   - where Auto-pull and CI upkeep are on;
   - each folder's last place: map, screen, Merged;
   - words not sent or saved;
   - agent chats or their lines, kept by Remove and Reconnect;
   - pictures of messages, 30 days and 500 MB;
   - the agent undo store: a turn's files, task edits, never read
     as the ontology, pruned to last chats, gone with
     an unlisted folder's state;
   - a started work's worktree and branch, until removed, a
     fix's (`atlas/fix-*`) by Discard or Remove;
   - work tickets in the repository's Git folder;
   - saved rule versions, until deleted;
   - a line per work (repository, worktree, branch, gist, end,
     typed name, tool, account, model, rules, talks, start, checks, files held, agent open)
     until unlisted or gone from disk and Git;
   - a Claude account's name, folder, address, uses, plan use, until
     taken off, and in tasks and chats;
   - the act log: what each press or rule changed;
   - what `surface-exceptions.md` names.
4. **One person's folder** before any team.

## What leaves the computer

- Each outbound path is a row of
  `src/widgets/app-settings-menu/model/outbound-paths.ts`, which Settings
  lists; `outbound-inventory.contract.test.ts` fails on an unlisted host. Three
  run unasked: the update check, until turned off; Auto-pull and CI
  state, where switched on. A fourth needs a record.
- An LLM connection (own key or local model) is opt-in, says what leaves,
  and logs each transfer locally.
- External MCP and agents in terminals talk to their own provider; never claim
  `.ontology-atlas/llm-audit.jsonl` covers that traffic.
- Never send vault data without the user knowing; a browser tab gets none.

## While writing code

- File access goes in Rust (`vault-screens`); only
  `src/shared/lib/open-vault/` calls it.
- No second canonical store. IndexedDB holds only folder records
  (path, counts, kind, job names, map picture), Rust's settings
  file what it obeys, localStorage preferences and those words, the derived index only what files recompute: no user
  state, edits or approvals. Files on disk win.

## Security

- Never scan password, credential or key files; `permissions.deny` in
  `.claude/settings.json` enforces the read side.
- Each read or write outside the vault is a section of
  `surface-exceptions.md`; of agent memory only Harness › Improve's Keep
  writes, pressed in Improve.
- A vault read skips dotfiles and system folders (`.env.local`, `.git/`).
