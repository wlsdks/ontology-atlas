---
title: MCP server
doc_type: feature
status: current
area: mcp
routes: []
---

# MCP server

## 3. MCP server (current runtime inventory)

AI agents read/write the same vault as humans. Two ways to get the server running, and only two:

| Channel | How the agent starts it | What the user does |
|---|---|---|
| **Installed desktop app** (primary; macOS 2026-07-27, Windows beta 2026-08-01) | The app ships a compiled MCP server inside its own bundle (`Ontology Atlas.app/Contents/MacOS/ontology-atlas-mcp` on macOS, `ontology-atlas-mcp.exe` beside the Windows executable). The agent client spawns that binary directly, so it keeps serving while the app is closed. | Open the vault folder in the app and press **Connect agent**. The app writes `.mcp.json` / `.codex/config.toml` with the bundled binary's absolute path and the vault's real path already filled in — no terminal, no Node, no install step. A map inside its project (`<project>/atlas`) is connected by a command the app gives to copy ([Agents](./agents.md)). |
| **Source checkout** (fallback) | `node <checkout>/mcp/src/index.js` with `OATLAS_VAULT` set; the launcher starts the Rust program that `pnpm mcp:build-local` builds into `src-tauri/binaries/local/`. | Clone the repo, run `pnpm mcp:build-local`, then paste the config. |

npm publishing is retired (`docs/DECISIONS.md`, 2026-07-27) — there is no `npx` channel.

**Connecting a project to its code (2026-08-04).** `connect_project_source`
binds one project node to the local folder holding the
code it describes, measures it, and writes the source receipt that
`agent_brief` reports. Omit the folder and it infers one — the git repository
enclosing the vault, otherwise the nearest ancestor carrying a project
manifest — then tells you how many of the ontology's declared `path:` claims
actually exist inside it before anything is written. `confirm: true` binds;
`disconnect_project_source` undoes it. Until this
landed, the app could say "no code folder is connected" and name
`connect_source` as the next action while nothing outside the macOS folder
picker could perform it.

**Tickets of an agent's work (2026-12-28).** `start_ticket` writes what a piece of
work was asked, may change and is done by, before its first change;
`update_ticket` adds what was found on the way, marks each condition as soon as
it was seen met, and closes the ticket with what was
decided, left out and not checked. Each is one Markdown file in
`ontology-atlas/tickets/` of the Git folder that all worktrees of the
repository share, so an agent in another worktree is told at its start which
open tickets may change the same places. Nobody types where a ticket stands:
Atlas works it out from Git, and a folder without Git has none. The two tools
change no file of the project or the map, so they never ask first, and
`OATLAS_READ_ONLY` hides them ([decision](../records/decisions/2026-12-28-agents-write-tickets-without-asking-4c537888-dc53-4753-b7e6-ebeb38c5135e.md),
[contract](../../mcp/README.md#tickets)).

**Workflow automation** (Claude Code + Codex):

| Trigger | What | Where |
|---|---|---|
| **SessionStart hook** (implicit) | Compact vault census auto-injected into agent context on session start: total nodes, kind distribution, and only an actionable drift warning when needed. The hook deliberately avoids domains, hub lists, and full node tables to keep token use low. | `.claude/hooks/inject-ontology-summary.sh` / `.codex/hooks/inject-ontology-summary.sh` — silent in repos without a vault |
| **`/ontology-bootstrap` skill** (cold start) | Empty vault → evidence-earned first graph. `analyze_repo_structure` side-effect-zero breadth map → outline every unit and read each capability by `symbol` → batch writers (`add_concepts`, `add_relations`) → validate/compile/source-connect/finalize. Missing evidence stops the build and is named as Uncertainty instead of guessed. | `.claude/skills/ontology-bootstrap/SKILL.md` / `.agents/skills/ontology-bootstrap/SKILL.md` |
| **`/ontology-sync` skill** (code change) | "I'm done with this task — please sync the ontology now" loop. git diff + context → MCP write tools | `.claude/skills/ontology-sync/SKILL.md` / `.agents/skills/ontology-sync/SKILL.md` |
| **`/ontology-extract` skill** (prose ingress) | User shares prose (meeting note / PR / RFC / Notion paragraph) → `list_concepts` with `mentions` + `similar_nodes` cross-check → candidate table → user picks → land. LLM hallucination guard via prose-source citation in body | `.claude/skills/ontology-extract/SKILL.md` / `.agents/skills/ontology-extract/SKILL.md` |
| **`/ontology-extract` skill, wiki pages** (wiki ingress, agent-mediated) | User already has a third-party wiki MCP (e.g. Atlassian's official Confluence MCP) registered in the session. That MCP reads the page (read-only); this skill feeds the returned markdown into the existing `absorb_document` tool (dry-run → user approval → `confirm:true`), then cites the source page URL in each landed node's body. Not a Confluence integration this repo ships — an *agent-mediated* path that reuses Slice 0's absorption pipeline for any structured wiki export (Confluence, Notion, on-prem wikis) once the user has wired the read side themselves. | `.claude/skills/ontology-extract/SKILL.md` / `.agents/skills/ontology-extract/SKILL.md` |
| **Agent config scaffold** | The installed app starter writes ready-to-use `.mcp.json` and `.codex/config.toml` files into the vault folder. Claude Code / Cursor attach after opening the configured folder; Codex additionally loads the project-local `.codex/config.toml` only after that canonical folder is trusted, so `codex mcp list` and `connection_info` are required proof instead of treating the file's presence as a connection. The connection check (`VaultAgentSetupPanel`, opened from the folder server band on the **Agents** MCP tab) validates and counts only those two active client files, names the next missing or invalid one, and carries the first-contact proof packet an agent pastes. | `src/entities/vault-session/lib/agent-mcp-config.ts` · `src/entities/vault-session/model/local-vault/vault-sidecars.ts` · `src/entities/vault-session/model/local-vault/vault-starter.ts` · `src/widgets/app-settings-menu/ui/agent-setup/VaultAgentSetupPanel.tsx` · `src/widgets/app-settings-menu/ui/AppSettingsMenu.tsx` · `src/views/docs-vault/ui/DocsVaultPage.tsx` · `src/views/docs-vault/model/use-docs-vault-commands.tsx` |
| **`mcp__ontology-atlas__*` `instructions` field** | Server's initialize response carries kind hierarchy, first-time workflow, write safety patterns — every connecting agent gets the discipline without trial-and-error | `mcp/src/index.js` |
| **`.ontology-atlasignore`** | Vault-root gitignore-style file. **It does not exclude any file from the vault** — the name invites that reading, but nothing is hidden from `validate`, the graph, or search. Patterns match `materialize_external_element` refs in `growth_plan` / `maintenance_plan` and skip *those suggestions*. Intentional external code (e.g. `src/**`, `vendor/**`) stops surfacing as noise. `externalElementRefsIgnored` count exposed for transparency | `src-tauri/crates/ontology-graph/src/query/selection/ignored_references.rs` (this vault has no ignore file — it needs none) |

`add_concepts` writes through a single per-kind frontmatter schema (`src-tauri/crates/vault-document/src/schema.rs`) — one shape.

#### Prose / wiki absorption

Three ingress paths land the same vault, differing only by input source and
approval granularity — none of them let an agent write unreviewed nodes:

| Input | Path | Approval unit |
|---|---|---|
| Pasted prose (meeting note / PR / RFC paragraph) | `/ontology-extract` skill — `list_concepts` with `mentions` + `similar_nodes` cross-check → candidate table | Per candidate node/edge |
| Local CLAUDE.md/AGENTS.md-style file | `absorb_document` MCP tool — splits by `##` section, classifies policy vs. architecture, Tier 1 injection filter. MCP canonical paths outside `repoRoot` (including symlink escapes) need explicit `allowOutsideRepo:true` after preview | Per section (dry-run first, `confirm:true` to write) |
| Confluence/Notion/wiki page, via a third-party wiki MCP the user already registered (e.g. Atlassian's official Confluence MCP) | `/ontology-extract` skill (wiki pages) — that MCP reads the page (read-only), the returned markdown is fed into the same `absorb_document` pipeline, and the source page URL is cited in each landed node's body | Per section (dry-run first, `confirm:true` to write) |

The wiki path works identically for on-premise Confluence/wiki instances — the
absorption tool only ever reads a local markdown file; whatever gets it there
(cloud MCP, on-prem export, `curl` to a file) is out of scope for this repo.
This project does not ship a Confluence integration; it ships an absorption
pipeline that a second, user-owned MCP can feed.

### Interop — read the graph from outside

Data flows *out* the same way it flows in: as portable files, no backend.
`compile_ontology` returns the deterministic compiled artifact
(nodes/edges/`graphHash`) to any MCP client. Node identity is the stable `uid`,
while slug is the readable current address; rename/reclassify preserve the
`uid`, and merge preserves the survivor's `uid` and absorbs source identities.
Read-only MCP registration for external read consumers: set `OATLAS_READ_ONLY=1`
(`tools/list` exposes only read tools; write calls are rejected).

Staying file-only here is deliberate and matches the Obsidian precedent
(files + offline core, servers behind an opt-in localhost plugin). A live HTTP
transport is out of scope until two concrete external-tool requests prove that
the Markdown files + the local stdio MCP genuinely can't serve them.

**Vault live updates** (`/topology` + all pages):

- **Adaptive polling** (visible-only) — `useLocalVault` fingerprint check while the tab is visible; bursts to ~1.5s right after a detected change and decays to ~5s when idle, so agent writes surface fast without idle churn (generation-token poller avoids orphaned timers across hide/show)
- **Graph diff pulse** — newly appearing slugs amber-pulse for 5s on `/topology`
- **Toasts** — `Added: <slug>` (info) / `Edited: <slug>` (success, mtime change) on every page
- **Save-conflict guard** — if a file changed on disk between read and write, `/docs` editor save surfaces a localized conflict notice and keeps the buffer dirty instead of silently overwriting unsaved edits. Show the file's new text puts the person's own aside, and the draft keeps every text put aside, through leaving, a save and another conflict, until they go back to it or press Discard the text set aside
- **A concept without a `uid:` line** — an editor save, a key edit, a body edit or a rename gives it one, as an agent's first write does; a text older than the note's `uid:` line takes it back, and a copied file whose line is taken out gets a uid of its own. Another `uid:` than the note's is refused, and the notice says how to go on
- Effect: When files are edited via IDE · AI agent, the graph updates and toasts appear within ~1.5–5s without the user needing to reload.

#### Read tools (13)
1. **connection_info** — active vault/repo roots plus the actually advertised `readOnly`, `toolCount`, `toolNames`, and `toolsetHash`; explicit `OATLAS_REPO_ROOT` wins, otherwise repo root is auto-discovered from the Git top-level around the active vault, then around the start folder, never the home folder or a folder that a repository's own settings name; the start folder itself counts only inside the vault, and with nothing found `repoResolution` is `none` and no tool reads code outside the vault
2. **list_concepts** `{ kind?, domain?, since?, mentions?, filter?, summary?, offset?, limit? }` — every node as `{uid, slug, …}`, optional filters, deterministic slug ordering, mtime, summary preview, explicit `{returned, limited, pagination:{offset,limit,total,returned,hasMore,nextOffset}}` metadata for lossless large-vault traversal, and on every page a whole-vault `census` `{ total, byKind, referencedOnlyTotal }` that filters and paging leave unchanged, so `limit: 1` sizes up a vault `mentions` ranks the nodes whose title, relation keys or body say a text (rows add `matchedIn`, `score` and `excerpt`; plain Markdown pages answer as `isNode:false` rows below nodes of equal score, each row with an `excerpt`, as `find_evidence` did under decision 2026-08-17 (66)) and replaces `find_evidence`; `filter` takes a typed predicate with AND/OR/NOT on `kind` / `domain` / `slug` / `title` / `created_by` / `has(arrayKey)` and replaces `query_concepts`. A zero-hit answer carries a `growthHint`.
3. **get_concepts** exactly one of `{ slugs }` or `{ uids }` — batch read (max 50), order-preserving partial results with both identities and per-node warnings
4. **find_backlinks** `{ slug }` — every referencing node as `{uid, slug, …}` (frontmatter arrays + wikilinks/markdown)
5. **compile_ontology** `{ includeIndexes?, summary?, nodesLimit?, nodesOffset?, edgesLimit?, edgesOffset? }` — deterministic graph artifact with UID-required `nodes[]`, slug-based `edges[]`, identity indexes (`uidToSlug`, `slugToUid`, `mergedUidToSlug`), graph-array canonicalization actions, semantic `graphHash`, and pagination; invalid identity fails closed
6. **query_ontology** `{ operation, ... }` — graph-engine query over the compiled artifact: `neighbors`, `path` with aligned `nodes[]`, `query_plan` (cost/index estimate with `execution.shouldRun` and a narrowed `suggestedQuery`), `communities`, `similar_nodes`, `explain_relation`, `reachability`, `pattern_walk`, `impact`, `blast_radius`, `subgraph`, `overview`, `schema`, `facets`, `match_nodes` (degree filters, `sort:"degree"`, `hasIncoming:false`), `node_profile`, `project_scope`, `project_map`, `relation_check`, `components`, `lineage`, `containment_tree`, `cycles`, `recommend_relations`, `growth_plan`, `maintenance_plan`, `agent_brief`, `workspace_brief`, `health` and `analysis_record`. A retired operation (`all_paths`, `centrality`, `builder_context`, `match_edges`, `domain_profile`, `domain_matrix`, `topological_order`, `meaning_repair_review`, `analysis_history`) answers `invalid_arguments` and names its replacement.
`impact` and `blast_radius` follow only the `depends_on` relations that humans have explicitly written. Structural relationships such as what contains what are excluded from impact scope and risk calculations — for such structural questions, `reachability` and `subgraph` provide the answers. Each dependency edge is marked as either `review_required` (needs human review) or `declared_with_rationale` (reason provided), depending on whether a rationale is recorded. Until there is a current-source receipt confirming that each relationship remains factually accurate, the completeness and `risk` of this answer remain `unknown`.

7. **validate_vault** — whole-vault health check with per-file issues and grouped summary, including required/valid/unique UID claims, merge identity history, graph-array canonicality, and dangling graph references, plus the six body findings the write door reports (`definition-missing`, `boundary-missing`, `uncertainty-missing`, `epistemic-exclusion`, `slug-outside-kind-folder`, and `folder-only-evidence` where a repository root is known) — all warnings, so a thin vault reads as thin instead of as clean

Optional explicit `sourceReads` return bounded implementation lines in a separate
`sourceEvidence` packet with exact file/range hashes, byte limits, continuation
and refusal state. Source access does not promote
semantic authority or grant writes. The
[MCP source-read contract](../../mcp/README.md#bounded-implementation-source-evidence)
owns the limits and evidence boundary.

8. **analyze_repo_structure** `{ rootPath?, ignore?, sourceReads?, sourceOnly? }` — side-effect-free breadth map of the repository: product units with their files, lines, main files, imports and entry points, plus the abilities to place. `sourceReads` returns bounded implementation lines, declaration outlines and symbol reads with their callees in one text block; `sourceOnly:true` answers the reads alone. The call carries no candidates, no plan and no write authority: the agent reads the code, then writes what it found with `add_concepts` and `add_relations`, validates, connects the source and finalizes project meaning. The retired `view`, `proposal`, `qualification` and `maxDepth` arguments answer `invalid_arguments` and name the call that replaces them.
9. **infer_imports** `{ rootPath?, sourceFolders?, ignore?, maxFiles?, reviewMode?, afterReviewId? }` — side-effect-free TS/JS, root-package Python, deterministic Rust, and root-module Go import evidence. Rust uses the existing file/module envelope for resolvable `use`, file-backed `mod`, and exact literal path/include forms; each file is capped at 256 KiB and 256 dependency statements. It does not expand macros, evaluate `cfg`, execute Cargo/compiler/network code, resolve symbols, or turn direct source direction into runtime/business impact. Conditional, escaped, non-literal, or otherwise ambiguous forms remain unresolved. External crate names are observed candidates only; package-contract evidence and review decide importance. Go remains separate as `packageImportEvidence` contract `goPackageImports:v1`, preserving exact importing files and repository-relative package directories without inventing target files. File and package receipts distinguish source role and usage; `value` does not claim runtime execution. Every collapsed edge includes whole-edge counts, their joint `productValueCount`, and up to five exact evidence receipts. Missing vault edges and Go package evidence are review-only, never executable write proposals. Compact and focus delivery surface Go counts plus the explicit full-evidence call instead of silently dropping a large package graph. Nothing auto-creates import endpoints or semantic `depends_on`; an agent must inspect both concepts, explain the meaning-level dependency, obtain human approval, and supply nonblank `why` before one explicit write. A scan reads at most `maxFiles` files, 50,000 when none is named; `coverage.limitations` counts the source files it left past that, and says when the search for the packages the workspace declares stopped before its end (10,000 folder entries, 500 packages). `detectedUnsupportedLanguages` names each language met and not read. After any of these a `focus` page says its counts are lower bounds. `analyze_repo_structure` draws its import links from a scan with the same default.
10. **inspect_architecture** `{ rootPath?, profileSlug? }` — reads one reviewed `architecture-profile/v1`, scans current imports with the same bounded source analyzer, and returns the profile's governed import usages, usage-qualified role edges and receipts, violations, explicit unknowns, and the required `architectureChangePlan:v1` fields. Unknown usage stays fail-closed and cannot be declared away. A scan that left source files unread, a cut one or one that met a language it cannot read, gives `unknown` and never `conforms`; `unknown.coverageGaps` says each reason in the sentence `infer_imports` gives. Side effect 0; named architecture patterns remain declarations rather than inferred source facts.
11. **validate_wiki** — validates the separate `wiki/**.md` page contract without treating pages as ontology nodes.
12. **read_source** — reads one bounded raw source under `sources/` with format-specific citation anchors and no converted copy.
13. **get_constellation** `{ id?, offset?, limit? }` — resolves one saved constellation by stable folder UUID, preserving member UIDs and display-only last-known paths without promoting membership into ontology edges. With no `id` it lists the saved constellations (identity, purpose, counts, unresolved-member state), which `list_constellations` used to do.

For `agent_brief`, structural readiness is not meaning confidence. A fresh call
for an explicit project derives `meaningAssessment:v1` from three independent
dimensions: the current graph structure, the versioned competency receipt and
its typed witness inventory, and project-source provenance/currentness. The
overall result is categorical (`verified_current`, `needs_evidence`,
`review_required`, or `invalid`); Atlas emits no combined score or percentage
that could hide a stale source or unresolved witness.

An explicit project scopes every handoff count, hub, entrypoint and graph pack to that
project's containment tree; a multi-project vault fails closed until `project` is supplied.
The handoff names the nodes to read in full with `get_concepts({slugs, body:"full"})`. A failed
row or a capped body remains incomplete; only `ok:true` with `bodyInfo.truncated:false`
establishes a complete body read. The retired `detail:"compact"` and `task` arguments answer
`invalid_arguments` and name this call.

`query_ontology({operation:"cycles"})` returns each cycle as the canonical slug
path plus aligned `nodeSummaries[]`, so dependency-cycle diagnostics are readable
without extra node lookups.

#### Write tools (11)

All destructive dry-runs (relation remove or replace, rename or reclassify,
merge, delete, absorb and disconnecting a project source) expose the same agent decision
contract: `previewReady`, `canConfirm`, `wouldChange`, and
`blockedReasons[]`. Tool-specific legacy `ok` is not the confirmation signal.

1. **add_concepts** `{ concepts }` — batch create nodes (max 50), order-preserving partial results; non-object row shape / unknown row field errors are isolated as `{ok:false, error}` rows, single unknown-field rows include `receivedField` plus one-row `unknownFields`, multi unknown-field rows report every offending field with nearest hints, and duplicate input slugs report both the failing `concepts[n]` row and first-seen `concepts[m]` via text plus structured `rowName` / `firstSeenAt`; changed batches return each row's result plus `findings`, one line per kind of finding on the rows just written, with no absolute path and no maintenance plan
   - **Validation**: title must be non-empty trimmed string (`isValidVaultTitle`)
   - **Caps**, here and in every other write: a title holds 200 characters, a relation's `why` 300, a body 24,576 bytes or no more than it already holds; over one the answer is `too_large`
2. **patch_concept** `{ slug, frontmatter?, body?, expected_revision?, expected_mtime? }` — update existing; graph arrays are canonicalized, but immutable `uid` and merge-owned `merged_uids` cannot be changed by generic patch
    - **Validation**: rejects `title: null` and `title: ""`, and a number past 9007199254740991, which the note may keep as another one
    - **Conflict guard**: replacing the body, or changing or removing a key on disk, needs `expected_revision` (from a `get_concepts` row read with `body: "full"`). Without it the answer is `guard_required`; when the file holds other bytes it is `vault_conflict`. Both carry the text now on disk, so the caller merges and retries once. `expected_mtime` still works, with a notice. A body over 40,000 characters, which a full read cuts, is never replaced (`too_large`); its keys still are.
3. **add_relations** `{ relations }` — batch edge writer (max 50), idempotent per row; non-object row shape / unknown row field errors are isolated as `{ok:false, error}` rows, single unknown-field rows include `receivedField` plus one-row `unknownFields`, multi unknown-field rows report every offending field with nearest hints plus structured `rowName` / `allowedFields` / `receivedFields`, and relation type typos include structured `valueName` / `receivedValue` / `suggestion` / `allowedValues`; stored relation arrays are deduped and sorted as canonical graph sets; changed batches return each row's result plus `findings`, one line per kind of finding on the rows just written, with no absolute path and no maintenance plan
    - type enum: `depends_on` (→ `dependencies`) / `relates` / `contains` / `describes` / `domains` / `capabilities` / `elements` / `domain`
    - **Validation**: both `from` AND `to` slug must exist in vault (`vaultSlugExists`)
    - Unique tail aliases and frontmatter `slug:` aliases are resolved to canonical file slugs before write
    - Idempotent: duplicate returns `{ alreadyExists: true }`
    - **Conflict guard**: a `why` that takes the place of another note needs `expected_revision`, and the row answers the old note as `removedRationale`
    - Only the lines of the relation change; an edit that would lose a comment, a note of several lines or text under an item is refused instead
4. **delete_concept** `{ slug, confirm?, force?, expected_revision?, expected_mtime? }` — permanent delete; confirmed deletes return `postWriteMaintenance` as `{ nextAction, stepsAboutTouched }`: the one step that comes next for the nodes the write touched (a call that settles one, else the first judgement left; `null` when none) and how many steps there are about them
    - `confirm: false` (dry-run with backlinks preview) / `true` (actual)
    - `force: false` (throw if backlinks exist) / `true` (delete anyway)
    - **Conflict guard**: `confirm: true` needs `expected_revision`
5. **rename_concept** `{ oldSlug, newSlug?, newKind?, domain?, body?, confirm?, overwrite?, expected_revision?, expected_target_revision?, expected_mtime? }` — atomic graph-level rename
    - Moves the .md file, updates the moved file's `slug:` key, rewrites every backlink (frontmatter array entries, inline string keys like `domain`, body links `[[oldSlug]]` / `(oldSlug.md)`)
    - Tail-only references (`mcp-server` for `capabilities/mcp-server`) also redirected to the new tail
    - `confirm: false` (dry-run with full update preview) / `true` (actual)
    - Confirmed renames return `postWriteMaintenance` as `{ nextAction, stepsAboutTouched }`: the one step that comes next for the nodes the write touched (a call that settles one, else the first judgement left; `null` when none) and how many steps there are about them
    - **Conflict guard**: `overwrite: true` needs `expected_target_revision`, and a `newKind` that replaces the body, or changes or drops `domain`, needs `expected_revision`; a plain move needs neither
    - Replaces the manual `find_backlinks` + N `patch_concept` loop
    - Preserves the node UID; only the readable address and backlinks change
    - `newKind` changes the node's kind in the same call (the retired `reclassify_concept`): `newSlug` becomes optional, `domain` is required for a capability or element, `body` is optional, `overwrite` is refused; each referrer's entry moves to the new kind's list, and entries a referrer cannot keep are named in `warnings`
6. **merge_concepts** `{ fromSlug, intoSlug, confirm?, expected_revision?, expected_into_revision?, expected_mtime?, expected_into_mtime? }` — atomic graph-level merge
    - Redirects every backlink `fromSlug` → `intoSlug`, then deletes `fromSlug.md`
    - Preserves `intoSlug` UID and records source identity history in canonical `merged_uids`; prose is not auto-combined
    - Keeps the source's `path:`: a capability or an element with none takes it, any other survivor names it in one line of its body, and `warnings` says which
    - **Conflict guard**: `confirm: true` needs `expected_revision` of `fromSlug`; `expected_into_revision` for the survivor is optional
    - `confirm: false` (dry-run) / `true` (actual)
    - Confirmed merges return `postWriteMaintenance` as `{ nextAction, stepsAboutTouched }`: the one step that comes next for the nodes the write touched (a call that settles one, else the first judgement left; `null` when none) and how many steps there are about them
7. **remove_relation** `{ from, to, type, replaceWith?, confirm?, expected_revision?, expected_mtime? }` — one exact typed relation and its rationale, dry-run first; a confirmed removal of an absent relation answers `ok: true` with `alreadyAbsent: true`, while its dry run still names the no-op. With `replaceWith: { to, type, why? }` the relation is replaced in one source-file write, its rationale moving with it (the retired `replace_relation`); it needs `expected_revision` when it takes the place of another note or `domain`
8. **absorb_document** `{ filePath, confirm?, allowOutsideRepo? }` — classifies a local agent-instruction document, writes accepted policy nodes, backs up the source, then rewrites it as a slim pointer. Canonical paths outside `repoRoot`, including symlink escapes, are blocked until a reviewed dry-run is repeated with `allowOutsideRepo:true`
9. **finalize_project_meaning** `{ projectSlug, expected_revision?, expected_mtime?, answers? }` — post-write finalization for one explicit project. With `answers` (five rows, one per fixed competency question) the server writes the project body's `## Competency answers` section from them and finalizes in one call; without, it reads the section already in the project Markdown. Once that section exists, either needs `expected_revision`; the first answers need none. After current vault validation and a complete project scope, it resolves every typed witness against the current graph/source inventory, measuring a cited file the stored source receipt does not cover inside the already connected folder, and stores a versioned receipt with optimistic-concurrency protection. The receipt stores no raw answers or private source coordinates; the answers themselves live in the project Markdown. `ok: true` means the writes succeeded, not that the ontology or source is verified; callers read the returned categorical `meaningAssessment` or a fresh explicit-project `agent_brief`.
10. **connect_project_source** `{ projectSlug, rootPath?, confirm?, repair? }` — dry-run/confirm binding of one project to a local source folder, with a measured source receipt; private absolute paths stay in the gitignored vault sidecar.
11. **disconnect_project_source** `{ projectSlug, confirm? }` — dry-run/confirm removal of one project's binding and receipt, without touching ontology Markdown or other projects.

#### Retired from tools/list (16)

These names are left out of `tools/list` because another tool, or the agent's own
command, does their whole job. The first seven still answer when called, so an agent
following older instructions keeps working, and each answer ends with a note naming the
replacement. The last nine no longer run: the call answers `tool_retired` with the
replacement in `replacement` and the name in `retiredTool`, and nothing is read or written.

| Retired | Call instead |
|---|---|
| `get_concept({ slug })` / `({ uid })` | `get_concepts({ slugs: [slug] })` / `({ uids: [uid] })` |
| `add_concept({ ...row })` | `add_concepts({ concepts: [row] })` |
| `add_relation({ from, to, type, why })` | `add_relations({ relations: [row] })` |
| `find_path({ from, to })` | `query_ontology({ operation: 'path', from, to })` |
| `find_neighbors({ slug })` | `query_ontology({ operation: 'neighbors', slug })` |
| `list_kinds()` | `list_concepts({ limit: 1 })`, reading its `census` |
| `index_project(...)` | `analyze_repo_structure`, then `infer_imports` and `validate_vault` |
| `git_status()` (answers `tool_retired`) | the agent's own `git -C <repoRoot> status -- <vault>`; `connection_info` names both paths |
| `git_history({ limit })` (answers `tool_retired`) | the agent's own `git log -- <vault>` |
| `git_snapshot({ confirm })` (answers `tool_retired`) | the agent's own `git -C <vaultRoot> add -- . && git -C <vaultRoot> commit -m "<why>" -- .`, not during a merge or rebase, and never push |
| `list_constellations()` (answers `tool_retired`) | `get_constellation()` with no `id` |
| `find_evidence({ title })` (answers `tool_retired`) | `list_concepts({ mentions: title })` |
| `find_orphans()` (answers `tool_retired`) | `query_ontology({ operation: 'match_nodes', hasIncoming: false })` |
| `query_concepts({ filter })` (answers `tool_retired`) | `list_concepts({ filter })` |
| `replace_relation({ from, oldTo, oldType, newTo, newType, why })` (answers `tool_retired`) | `remove_relation({ from, to: oldTo, type: oldType, replaceWith: { to: newTo, type: newType, why } })` |
| `reclassify_concept({ slug, newKind })` (answers `tool_retired`) | `rename_concept({ oldSlug: slug, newKind })` |

