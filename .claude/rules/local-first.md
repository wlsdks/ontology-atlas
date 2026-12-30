# No Atlas server: what stays on disk, what leaves

> Auto-loaded. `forbidden.md` owns Layer 2. Public copy never says "local-first" (`4ec978df`).

## Layer 1 promises

1. **Start without a gate**: no login or access check.
2. **Choose a folder.** The app opens a Markdown folder, the website none.
3. **The answer lives on the user's disk.** Vault frontmatter is the ontology;
   only the user's files hold it. Atlas keeps beside them only:
   - what it can rebuild or ask again: folder records, grants,
     preferences, its index;
   - where Auto-pull is on (git-auto-pull.json);
   - each folder's last place: map, screen, Merged; lost without harm;
   - agent chats or their lines, kept by Remove and Reconnect;
   - the agent undo store: a turn's files, to restore, never read
     as the ontology, pruned to last chats, gone with
     an unlisted folder's state;
   - a started work's worktree and branch, until removed, a
     fix's (`atlas/fix-*`) by Discard or Remove;
   - work tickets in the repository's Git folder;
   - saved rule versions, until deleted;
   - a line per started work (repository, worktree, branch, gist, end,
     typed name, tool, account, model, rules, talks, start, files held)
     until off the list or gone from disk and Git;
   - a Claude account's name, folder, address, uses, plan use, until
     taken off, and in tasks and chats;
   - the act log: what each press or rule changed;
   - what `surface-exceptions.md` names.
4. **One person's folder** before any team.

## What leaves the computer

- Each outbound path is a row of
  `src/widgets/app-settings-menu/model/outbound-paths.ts`, which Settings
  lists; `outbound-inventory.contract.test.ts` fails on an unlisted host. Only
  two run unasked: the update check, until turned off, and Auto-pull, once a
  person turns it on for a repository. Another needs a decision record.
- A browser tab goes where the person sends it, private until closed; Atlas
  hands it no vault data and keeps no address.
- An LLM connection (own key or local model) is opt-in, says what leaves,
  and logs each transfer locally.
- External MCP and agents in terminals talk to their own provider; never claim
  `.ontology-atlas/llm-audit.jsonl` covers that traffic.
- Never send vault data without the user knowing.

## While writing code

- File access goes in Rust (`vault-screens`); only
  `src/shared/lib/open-vault/` calls it.
- No second canonical store. IndexedDB holds only folder records
  (path, counts, kind, job names, map picture), Rust's settings
  file what it obeys, localStorage other preferences, the derived index only what files recompute: no user
  state, edits, approvals or drafts. Files on disk win.

## Security

- Never scan password, credential or key files; `permissions.deny` in
  `.claude/settings.json` enforces the read side.
- Each read or write outside the vault is a section of
  `surface-exceptions.md`; of agent memory only Harness › Improve's Keep
  writes, pressed in Improve.
- A vault read skips dotfiles and system folders (`.env.local`, `.git/`).
