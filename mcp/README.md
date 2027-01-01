# ontology-atlas-mcp

A saved analysis record is read with
`query_ontology({operation:"analysis_record", recordId:"<UUID>"})`. It retains
the exact answers and captured evidence, stays outside the ontology graph, and
never grants approval. [Analysis record contract](../docs/contracts/analysis-records.md).

> The agent interface to Ontology Atlas's shared codebase meaning. Claude Code,
> Cursor, Codex, and other MCP clients read, query, and maintain a Markdown
> ontology vault beside the code, while people inspect the same meaning and
> evidence through files, Git diffs, and the workbench.

For a known task, `agent_brief` supplies recorded context, implementation
anchors, currentness, and unknowns before the agent inspects source. Declared
dependencies do not establish complete runtime impact. Host permissions and
review behavior vary; an MCP connection is not a guarantee that every write is
human-approved. [Product purpose and limits](../README.md#limits).

The vault is still plain markdown. The graph-database-like behavior comes from
`compile_ontology` and `query_ontology`, which build and query a deterministic
runtime graph artifact without introducing a backend database. Compiler diagnostics use canonical ordering, so filesystem enumeration order does not change `graphHash`. Graphs compiled previously with noncanonical diagnostics may receive a corrected hash after this fix; vault files are not rewritten. The `canonicalizationActions` array follows source document enumeration order; that action order is not part of `graphHash`. During one MCP
server session, the server keeps each vault file's parsed frontmatter, what it
computed from the text (the frontmatter fence's shape and the body's link
targets) and the SHA-256 of its bytes, not the text itself: a body is read from
disk again when a tool needs it, must still hash to the bytes that were parsed,
and the most recent ones are kept up to 32 MB. Every read tool call checks each
file's path, size, modification and change time and inode, and re-reads only the
files whose stamp moved; a file modified within 2 s of being read has its hash
compared again, so a same-size edit inside one timestamp tick is still seen.
Edits made by an editor, Git or the app between calls show on the next call; a
file that changes while a call is reading its body fails that call, and calling
again reads it as it is. `query_ontology` and
`compile_ontology` reuse the compiled artifact while no file was added, removed
or changed. A write tool trusts no stamp: it reads every file it decides from
(the backlinks that refuse a delete or that a rename or merge rewrites) and
compares hashes, once per call: the call's later loads check stamps, and see the
call's own writes because each write replaces its file. It reads its target from
disk and refuses to overwrite a newer file. A write that finds bytes other than the kept parse discards it, under
whatever spelling of the path it used, which is what reveals an edit on a FAT or
exFAT volume that restored the file's size and modification time.

Kind selection and relation meaning are not redefined in this tool manual. The
single public contract is
[`docs/ONTOLOGY-ATLAS-SPEC.md` §2](../docs/ONTOLOGY-ATLAS-SPEC.md#2-the-five-authorable-node-kinds-and-reserved-reader-kind).
One current support boundary matters when using MCP: `broader:` is validated
frontmatter and the app renders it as `is_a`, but neither name is accepted by
the public relation query/write enums. Read the node with `body: "full"`, then use a
guarded full-array `patch_concept` (its `revision` sent as `expected_revision`) and `validate_vault`; do not invent an
`add_relations` row with `type:"is_a"`.

## Frontmatter fidelity

Frontmatter supports nonempty quoted keys in top-level and one-level block or
inline mappings. Quoted scalar values stay strings; escaped backslashes remain
distinct from newline/tab escapes. Unsupported key escapes and malformed map
members retain diagnostics. A rewrite refuses to discard those declarations
unless the patch explicitly replaces or deletes their identifiable complete
field. Correct an unidentifiable key in the original text. Existing write and
currentness checks still apply; decoding a rationale does not approve it.

## Protocol baseline

The server is the compiled Rust program `ontology-atlas-mcp` (crate
`src-tauri/crates/mcp-server`); it uses no MCP SDK. It speaks JSON-RPC lines over
stdio and negotiates the protocol version from
`["2025-11-25","2025-06-18","2025-03-26","2024-11-05","2024-10-07"]`
(`SUPPORTED_PROTOCOL_VERSIONS` in `src/protocol/methods.rs`). A client that asks
for a version not in the list is answered with the first, `2025-11-25`, and
older clients keep working.

This server exposes a local stdio MCP surface, not a local HTTP server, so it
has no localhost port for a web page to reach (the DNS-rebinding case of
unauthenticated localhost HTTP transports).

MCP design contracts this package treats as release-critical:

- `tools/list` must expose strict JSON Schemas (`additionalProperties:false`)
  and tool annotations (`title`, `readOnlyHint`, `destructiveHint`,
  `idempotentHint`, `openWorldHint:false`). Hosts act on them (Claude Code runs
  `readOnlyHint` calls in parallel, and repeats a pending `readOnlyHint` or
  `idempotentHint` call to an HTTP server after a dropped connection), so they
  say what a tool does, not what is convenient: every read tool is
  `readOnlyHint` and `idempotentHint`; a write that can replace or remove what
  is already in a file or binding is `destructiveHint` (`patch_concept`,
  `remove_relation`, `rename_concept`, `merge_concepts`, `delete_concept`,
  `absorb_document`, `finalize_project_meaning`, `connect_project_source`,
  `disconnect_project_source`);
  `add_relations` and `remove_relation` are also `idempotentHint`, since a
  repeated row changes nothing.
- Tool results must include `structuredContent`; when text JSON is also present,
  the text must carry the same payload.
- Read tools must stay side-effect free. Write tools must keep explicit
  `expected_revision` (or the older `expected_mtime`), dry-run, `confirm`, `overwrite`,
  and `force` safety gates.
- Every destructive dry-run exposes the same machine decision fields:
  `previewReady`, `canConfirm`, `wouldChange`, and `blockedReasons[]`. Agents
  should use those fields instead of interpreting the tool-specific legacy
  `ok` value.
- Tool descriptions, error responses and the `write_safety` guide must describe
  security, recovery, and destructive-write boundaries plainly enough for an
  agent to recover from strict-input errors without guessing.
- Recovery uses structured error codes and repair fields first, with text
  fallback for clients that cannot expose them. A suggested creation tool is
  not write authority. Code renames and refactors require inspected, approved
  meaning changes before a vault rename; use the atomic dry-run/confirm path
  with the current revision and preserve the node's UID.
- Remote or HTTP transports require a separate security review for
  authentication, DNS rebinding protection, origin/host validation, and
  least-privilege tool scopes before being added.

## Quick start

### 1. Register with an agent

The server reaches you through four channels, and none of them is npm — that
publishing plan is retired (`docs/DECISIONS.md`, 2026-07-27), so there is no
`npx` channel:

| Channel | Who it is for | What it needs |
|---|---|---|
| **App-bundled** (primary) | anyone on macOS (Apple Silicon), Linux x64 or Windows x64 (beta) | nothing — the download carries a compiled copy of this server |
| **Source checkout** | a machine the app does not support, contributors | Node 24 to run `mcp/src/index.js`, which starts the compiled program; the Rust toolchain in `rust-toolchain.toml` builds it (`pnpm mcp:build-local`, or the Git hooks do it after a pull) |
| **MCPB bundle** | a host that installs `.mcpb` files in one click | the bundle from the [latest release](https://github.com/wlsdks/ontology-atlas/releases); it asks for your vault folder |
| **Container image** | a client that would rather run a container | `docker run --rm -i --user "$(id -u):$(id -g)" -v /path/to/atlas:/vault ghcr.io/wlsdks/ontology-atlas-mcp` |

The last two exist so the server is discoverable in the MCP ecosystem without a
package registry: the official MCP Registry accepts an MCPB artifact hosted on a
GitHub Release (verified by URL and SHA-256) and an OCI image (verified by its
ownership label), and hosts no files itself. `pnpm mcp:build-bundle` builds and
boots the bundle, and `pnpm mcp:registry` derives the registry entry from the
built artifact.

Publishing the registry entry is wired, not manual: the release workflow's last job
calls `.github/workflows/publish-mcp-registry.yml` once the release leaves draft (a
draft asset 404s to the anonymous fetch the registry makes). It hashes the asset the
release actually carries, proves that URL returns 200, authenticates with this
repository's own OIDC identity, and stops without failing when the server version is
already listed, since the registry treats a version as immutable. It was a separate
`release: [published]` workflow until v1.2.0 shipped and it had zero runs: the release
is published with `GITHUB_TOKEN`, and GitHub starts no workflow from an event that
token raised. `workflow_dispatch` remains, for re-listing a release that is already
out.

Third-party directories list it from the same two facts. [Glama](https://glama.ai/mcp/servers/wlsdks/ontology-atlas)
starts the server and reads the running process's tool list, so no tool there
is typed by hand either. The root `glama.json`
names the GitHub accounts allowed to maintain that entry; it is the whole file,
because `maintainers` is the only field its schema requires.

Glama does not build `mcp/Dockerfile`. It generates a Dockerfile from the form
under Admin → Dockerfile on the listing: its own Debian image without a
compiler, a clone of this repository at `/app`, then these values. They take
the released program instead of compiling it. Leave every other field as it is.

Build steps:

```json
[
  "apt-get update && apt-get install -y --no-install-recommends unzip",
  "V=$(node -p 'require(\"./mcp/package.json\").version') && curl -fsSL -o /tmp/atlas.mcpb https://github.com/wlsdks/ontology-atlas/releases/download/v$V/ontology-atlas-mcp-$V.mcpb && unzip -q /tmp/atlas.mcpb 'server/*linux*' -d /opt/atlas && chmod +x /opt/atlas/server/* && rm /tmp/atlas.mcpb"
]
```

CMD arguments. The server stops when its folder is missing, so this one names
the repository's own vault:

```json
["mcp-proxy", "--", "env", "OATLAS_VAULT=/app/docs/ontology", "/opt/atlas/server/start-ontology-atlas-mcp-linux"]
```

Two honest limits on those rows. **The image is not published yet** — build it
yourself with `docker build -f mcp/Dockerfile -t ontology-atlas-mcp .` from the
repository root, which is the context an outside directory uses when it builds a
server from its Dockerfile. `pnpm mcp:registry` therefore leaves the OCI entry out unless you
pass `--with-image`, so a published entry cannot name an image nobody pushed. And
the bundle is a `binary` server: it carries the compiled program for each
platform it names and needs no Node on the host.

**App-bundled (primary).** Open your vault folder in the app and press the
connect button. It writes exactly this, with your vault's real absolute path
already filled in — you do not have to install Node, this package, or anything
else:

```json
{
  "mcpServers": {
    "ontology-atlas": {
      "command": "/Applications/Ontology Atlas.app/Contents/MacOS/ontology-atlas-mcp",
      "args": [],
      "env": {
        "OATLAS_VAULT": "/absolute/path/to/vault"
      }
    }
  }
}
```

The binary keeps serving while the app is closed. It lives on disk, and the
agent client spawns it once per session.

**Source checkout (fallback).** Where the app is not installed — an Intel Mac, a
CI runner, or a clone you are developing in — point `node` at the checkout.
`mcp/src/index.js` starts the program `pnpm mcp:build-local` placed in
`src-tauri/binaries/local/`; the first build after a pull happens on its own (the
`post-merge` and `post-checkout` Git hooks start it in the background), and until
it finishes the launcher says so on standard error instead of starting a stale
program:

```json
{
  "mcpServers": {
    "ontology-atlas": {
      "command": "node",
      "args": ["/absolute/path/to/ontology-atlas/mcp/src/index.js"],
      "env": {
        "OATLAS_VAULT": "/absolute/path/to/vault"
      }
    }
  }
}
```

Save it as `.mcp.json` for Claude Code / Cursor; Codex reads the same server
from `.codex/config.toml` or from the global registration below.

Open either the codebase root or the vault folder in the agent and restart it.
A vault-local config can use `OATLAS_VAULT=.` so the vault coordinates stay
portable. A source checkout launcher is still **source-bound**: it invokes
`node` with an absolute `mcp/src/index.js` path, while the tracked `.mcp.json.example` / `.codex/config.toml` examples use a relative
`./mcp/src/index.js` only as a merge template for a real Atlas checkout. Copying
those examples into an arbitrary empty cwd does not install or start MCP and
must remain a review state. The only portable executable channel is the
installed app's bundled absolute `ontology-atlas-mcp` binary.

Settings counts only the two active client configs, `.mcp.json` and
`.codex/config.toml`. The
`.mcp.json.example` file is a copy/merge template, not a third connection.
Ready means the config has one supported executable launch shape and the
expected vault coordinates; after restarting the client, call `connection_info`
to see the vault and the tool inventory the server actually started with.

Codex also stores MCP servers globally. Register the bundled binary:

```bash
codex mcp add ontology-atlas --env OATLAS_VAULT=/absolute/path/to/vault -- "/Applications/Ontology Atlas.app/Contents/MacOS/ontology-atlas-mcp"
```

…or the source checkout:

```bash
codex mcp add ontology-atlas --env OATLAS_VAULT=/absolute/path/to/vault -- node /absolute/path/to/ontology-atlas/mcp/src/index.js
```

If `OATLAS_VAULT` is not set, the current working directory is used as the vault root.
Started that way in the disk root, in the home folder or in a folder that holds
it (`/Users`, `/System/Volumes/Data`), the server takes the folder that
`OATLAS_REPO_ROOT` names as the vault instead. Where that is not set either, it
still starts and `connection_info` answers, but every other tool is refused,
says to set `OATLAS_VAULT` and tells the agent to go on without the server:
nobody asked it to read the whole disk. A folder that `OATLAS_VAULT` names is
always read, such a wide one too.

#### Which code the server reads (`OATLAS_REPO_ROOT`)

Tools that scan code stay inside the vault and one repository root, chosen once
at start. The first row that applies wins, and `connection_info` names it as
`repoResolution`:

| `repoResolution` | The repository root |
|---|---|
| `OATLAS_REPO_ROOT` | the folder that variable names |
| `git.rev-parse` | the Git repository around the vault, else the one around the folder the server was started in. Its top must hold the `.git` entry and contain that folder, whatever its own settings say; never the home folder or a folder that holds it, also when it is kept in Git |
| `process.cwd` | the folder the server was started in, only when that is the vault or a folder inside it, and the vault is not the home folder or a folder that holds it |
| `none` | no repository is known: `repoRoot` is the vault, and nothing outside it is read as code |

With `none`, a tool that needs the code answers with an error that says why no
repository is known. Every refusal of a folder says what to set and where. Name the code folder in the registration's `env` and restart the
host when the code is not in a Git repository of its own, or when the vault is
kept apart from it and the host does not start servers in the code's folder:

```json
"env": {
  "OATLAS_VAULT": "/absolute/path/to/vault",
  "OATLAS_REPO_ROOT": "/absolute/path/to/code"
}
```

### Optional task context in Codex CLI

Register Atlas for the repository as described above, then enable a
repository-local task policy once in the host's instructions. Include the
expected absolute source and vault roots. A suitable policy is:

> For meaningful code-change tasks, verify Atlas's registered source and vault
> roots, read the project's `agent_brief`, follow its prescribed full-body
> reads, then inspect source. Skip Atlas for small unrelated work. Do not repeat
> the same query. If context is unavailable, points at the wrong roots, or is
> stale, disclose that before bounded source fallback. Recorded meaning does not
> prove runtime behavior or authorize writes.

The read path is `connection_info`, then
`query_ontology({operation:"agent_brief", project:"<slug>"})` with an explicit
`project` in multi-project vaults, then `get_concepts({slugs, body:"full"})` for
the nodes it names. Keep currentness and verification unknowns visible; source
inspection still owns implementation verification. No global hook or default
telemetry is needed. Removing the optional task policy stops this requested
routing.

### Other MCP clients (generic stdio registration)

Claude Code, Cursor, and Codex are the only clients the app writes config for,
but **any MCP client that speaks stdio JSON-RPC can register this
server** — opencode, a custom agent harness, or anything else. Only the
config file's *name and location* differ; the `command` / `args` / `env`
triple is the same shape shown in the snippets above, standalone:

```json
{
  "command": "/Applications/Ontology Atlas.app/Contents/MacOS/ontology-atlas-mcp",
  "args": [],
  "env": {
    "OATLAS_VAULT": "/absolute/path/to/vault"
  }
}
```

(source checkout: swap `"command"` for `"node"` and `"args"` for
`["/absolute/path/to/ontology-atlas/mcp/src/index.js"]`.)

OpenCode and Kilo take a different shape, a `command` list and an
`environment` map; `docs/guide/connect-agent.md` ("Connect OpenCode or Kilo")
has a checked config for each.

#### Exact source continuations (`sourceOnly`)

After initial discovery, read an implementation body without another survey by calling the existing `analyze_repo_structure` tool:

```json
{
  "sourceOnly": true,
  "sourceReads": [{ "path": "src/policy.ts", "startLine": 80, "maxLines": 40 }]
}
```

The response contains exactly `rootPath`, `delivery: "source_only"`,
`canWrite: false`, and the existing `sourceEvidence` packet. The same roots,
literal-path policy, sensitive-file/symlink refusals, stable reads, byte/line
limits, hashes, outlines and continuation coordinates apply. An outline selects
the next body read and supplies no citation or behavior proof. Copy a returned
range/hash citation; request narrower lines before citing narrower numbers.

`sourceOnly` requires one to sixteen selectors. Source-only results contain
no candidates, plan, or meaning acceptance. Reading
one packet does not establish repository completeness. This source-checkout
extension does not add source tools to the app's internal local conversation.

#### First-construction discovery (`OATLAS_TOOL_PROFILE`)

For a first codebase map, optionally set `"OATLAS_TOOL_PROFILE": "construction"`
in the server registration's `env` and restart the host. Unset or `full` keeps
the default 26-tool inventory. An unsupported value refuses startup and names
the valid values. The construction profile advertises 15 tools:

`connection_info`, `list_concepts`, `get_concepts`,
`find_backlinks`, `query_ontology`, `read_source`, `analyze_repo_structure`,
`infer_imports`, `add_concepts`, `add_relations`, `patch_concept`,
`validate_vault`, `compile_ontology`, `connect_project_source`, and
`finalize_project_meaning`.

Use one-row batches when only one concept or relation is needed. Restore `full`
and restart for maintenance tools omitted from discovery. Verify the advertised
names/count through initialize and `tools/list`, and the names/count/hash through
`connection_info`; a cached host list does not prove the selected profile.

This is a discovery optimization, not a permission boundary. Known or cached
calls to omitted tools retain their normal behavior. `OATLAS_READ_ONLY=1`
intersects the profile with the read tools (10 advertised, zero writes), and
direct writes remain rejected. `OATLAS_WRITE_CONSENT` keeps its existing guard.
`OATLAS_WRITE_RECEIPTS` is the app's own: it names a file in which each write
tool leaves the hashes of what it changed and every call a line as it is done,
for the undo of a turn. Unset, as in
every client you set up, nothing is left, and no answer differs either way.
The app's launcher and internal local conversation are unchanged. Smaller tool
inputs do not establish better construction. See the
[measured construction protocol](../docs/benchmark/CONSTRUCTION.md).

#### Read-only registration (`OATLAS_READ_ONLY`)

When the registrant is **not** the vault owner — a shared dashboard, a review
bot, an external tool that only needs to *read* the graph — add
`"OATLAS_READ_ONLY": "1"` to the `env`:

```json
{
  "command": "/Applications/Ontology Atlas.app/Contents/MacOS/ontology-atlas-mcp",
  "args": [],
  "env": {
    "OATLAS_VAULT": "/absolute/path/to/vault",
    "OATLAS_READ_ONLY": "1"
  }
}
```

In read-only mode the server advertises **only the 13 read tools** in
`tools/list` (the 13 write tools — `add_concepts`, `add_relations`,
`patch_concept`, `rename_concept`,
`merge_concepts`, `delete_concept`, `remove_relation`, `absorb_document`,
`finalize_project_meaning`, `connect_project_source`,
`disconnect_project_source`, `start_ticket`, and `update_ticket` — disappear), and any
direct call to a write tool is rejected with errorCode `read_only` even if the
client cached an older tool list. This is the trust-charter-aligned surface for third-party
registration: a read consumer gets zero paths to the user's disk. Accepted
truthy values: `1`, `true`, `yes`, `on` (case-insensitive); anything else
disables read-only filtering without changing the selected discovery profile.

This is also the profile for a coding session that needs Atlas context but will
not write ontology Markdown. For a known task, call `connection_info`, then
`agent_brief` for the project, then read the nodes it names with
`get_concepts({ slugs, body: "full" })` and the source they cite.

Steps for a fourth client:

1. Find where your client registers MCP servers (its docs likely mention
   "MCP server", "stdio transport", or "tool provider").
2. Register a server named `ontology-atlas` using the command/args/env above.
   Prefer an absolute `OATLAS_VAULT` path — some clients don't spawn the
   server from your project root, and a relative path would then resolve
   against the wrong directory.
3. Restart the client so it re-reads its config.
4. Check the registration from inside the client: call `connection_info`. Its
   answer names the vault and the tool inventory the server started with. No
   separate command checks an outside registration.

### Source-checkout verification

When editing the server from the monorepo, run the focused checks for what
changed before escalating:

```bash
pnpm rust:test -p mcp-server       # the program's own tests (cargo-nextest)
pnpm test:mcp:unit                 # the launcher, the stdio clients and the after-pull build hook
pnpm mcp:verify-binary             # the built program boots and answers a read and a survey
pnpm mcp:differential              # every corpus case against the recorded goldens
pnpm mcp:differential:check        # the corpus files match their definitions
pnpm mcp:program-size:check        # the release program stays under its 20 MiB ceiling
pnpm test:contracts
pnpm test:mcp:docs
pnpm test:mcp:registration
pnpm dogfood:status
pnpm dogfood:release-gate
```

`mcp:differential` needs the program built with the `differential-inputs`
feature (`pnpm mcp:differential:build`); the harness and its goldens are
described in
[`scripts/mcp/differential/README.md`](../scripts/mcp/differential/README.md).
`test:mcp:unit` runs `mcp/src/index.test.mjs`, the stdio clients' tests in
`mcp/scripts/`, and the build hook's tests. `test:mcp:docs` checks README and
dogfood ontology documentation drift. `test:mcp:registration` checks only the
tracked source-checkout `.mcp.json`, `.mcp.json.example`, and
`.codex/config.toml` templates. `test:mcp:dogfood` covers the dogfood walk's
output and gates without running the live MCP walk.

`growth_plan` also returns `nextReads`, the reads this vault's own nodes asked
for. Every node records what its author did not open, did not finish, or took on
somebody else's word in its `## Uncertainty` section; this group reads those
lines and returns one row each — `slug`, `kind` (`unread-range`, `unread-file`,
`unopened-area`, `not-executed`, `unverified-claim`, `other`), the author's own
`statement`, the `paths` it names, the line `ranges` still unread, the
`readRanges` it says were already read, and a one-sentence `proposedAction`
naming the file to read and the `patch_concept` that closes the question. `nextReads` is that array of rows alone: `summary.nextReads` counts every row, and
`summary.nextReadsReason` is `no_bodies` when the caller handed over no node bodies, so an
empty array is never mistaken for a clean vault.
Bounded partial reads come first because they are the cheapest to finish. A span
the author read ("lines 1–110 of 2790 were read") becomes the lines after it
when the file's end is known and "beyond lines 1–110" when it is not; until
2026-09-23 the queue handed the read span back as the next read. "Read only in
outline", "read from the module header", "by layout" and "from line 276 to
line 470" are read as the builders on a Rust trial and on this vault write
them: on those two vaults the lines no rule recognised fell from 7 of 19 to 1
and from 49 of 107 to 6, and the Rust range that held a question its reader
missed moved from `other` to the head of the queue. A statement that says something was not read but names no file inherits
the node's own `path:`; an unopened area, an unrun command and an unchecked
claim do not, because pointing a reader at the wrong file is worse than saying
nothing. The group needs node bodies, which a compiled artifact does not carry,
so a caller that supplies none gets `{total: 0, rows: [], reason: 'no_bodies'}`
rather than a silence that would read as a vault with no unknowns left. This
repository's own vault answers 107 next reads against 0 write actions.
`dogfood:maintenance` prints the dogfood vault `maintenance_plan` JSON snapshot
without running the full dogfood walk.
`dogfood:status` always runs health + workspace-brief + agent-brief + maintenance, prints `[dogfood:status] health:N · workspace-brief:N · agent-brief:N · maintenance:N`, preserves the first failing exit before escalating, and prints failed-child focused follow-ups (`pnpm dogfood:health`, `pnpm dogfood:brief`, `pnpm dogfood:agent`, or `pnpm dogfood:maintenance`) on failure.
`test:dogfood:status` checks that always-run shortcut contract without the full dogfood suite.
`pnpm dogfood:compile` is the shortest dogfood vault compiler snapshot.
`pnpm test:dogfood:args` checks shared dogfood shortcut argument helpers without invoking any gate.
`pnpm test:dogfood:script-refs` checks help text and package script body `pnpm ...` references against root package scripts, source-checkout dependency availability and exact-pin parity, plus focused filter parsing and wrapper summaries.
`pnpm dogfood:health` is the shortest dogfood vault health gate.
`pnpm dogfood:brief` is the shortest dogfood vault first-contact snapshot.
`pnpm dogfood:growth` is the shortest dogfood vault growth candidate snapshot.
`pnpm dogfood:maintenance` is the shortest dogfood vault maintenance queue snapshot. Use
`pnpm dogfood:status` for the cheap human-readable health + first-contact + agent handoff + maintenance queue;
it still prints the brief, agent handoff, and maintenance after health fails, preserves the first failing exit,
and prints failed-child focused follow-ups on failure. Use
`pnpm dogfood:status -- --help`
for shortcut usage without running those gates; unsupported shortcut arguments fail
with exit 2 before starting the underlying checks, and close `--help` typos include
a `Did you mean --help?` hint. Use
`pnpm dogfood:release-gate` for the full installed-style dogfood vault gate, or
`pnpm dogfood:test` only when the dogfood helper itself needs the full
regression suite beyond the focused `test:mcp:dogfood` gate.

### 2. Restart the agent

The server connects over stdio. The agent should now show the server's current
tool inventory under the `ontology-atlas` namespace. Use `tools/list` for the
exact names and `connection_info` for the vault and inventory the server started with.

### 3. Call the tools

```
"List every capability node in this project."
→ mcp__ontology-atlas__list_concepts({ kind: 'capability' })

"What elements does capabilities/mcp-server depend on?"
→ mcp__ontology-atlas__get_concept({ slug: 'capabilities/mcp-server' })
```

## Current tool contracts

### Raw sources are never nodes

Every file under the vault's `sources/` folder is a raw source, Markdown
included (`docs/DECISIONS.md`, 2026-09-07), exactly as the app reads it. Every
read tool skips it, and a write tool refuses a slug that opens it, whether it
is spelled `sources/`, a spelling a case-folding disk opens as `sources/`
(`Sources/`, `ſources/`), or a link inside the vault. A real folder named
`Sources/` stays a folder of nodes. `read_source` still reads a source for a
wiki citation.

A vault that kept a node under `sources/` loses it from MCP; the
app never drew it. `validate_vault` names each such file as
`kind-under-sources`. To keep it as a node, move the file into its kind folder
(`domains/` for a domain, the vault root for a project or document), then
`patch_concept` each node that `validate_vault` reports with a
`dangling-graph-reference` to the old `sources/…` slug so it names the new one.
`remove_relation`, with or without `replaceWith`, cannot do that step, because it needs
the old target to exist.

### Node identity contract

Every `kind:` document has two identifiers:

- `uid` is the immutable lowercase UUIDv4 identity. The writer mints it once;
  callers do not supply it. Exact read selectors, handoff/provenance, compiler
  indexes, and interop `urn:uuid:<uid>` use it.
- `slug` is the mutable, human-readable current address. Markdown relations,
  file paths, URLs, graph edge endpoints, and slug-oriented tools keep using it.

`list_concepts` and all node summaries return both `{ uid, slug }`.
`get_concepts` accepts exactly one of `slugs[]` or `uids[]`. UID misses never use fuzzy
suggestions. Rename and reclassify preserve UID. Merge preserves the target UID
and records the source UID plus prior absorbed identities in merge-owned
`merged_uids`; old UIDs then resolve to the survivor. Generic patch cannot edit
either identity field. Writers do not deliberately recycle a deleted UID, but
this version has no tombstone ledger, so deletion removes exact lookup and a
current-vault validator cannot prove manual historical non-reuse. Use merge
when old-UID resolution must survive.

This boundary is deliberate: UID is not a filename, URL token, relation value,
display number, or React/canvas node ID. Slug remains the inspectable address on
those surfaces.

For `add_concepts`, `path` is one canonical repo-relative
implementation entrypoint for a capability or element. `elements` contains only
real element-node slugs; a raw file path is evidence, not a graph child.
A project row may list its domain slugs in `domains`; any other kind is
refused there and names its one parent in `domain`.
Literal `.` is the explicit bound repository root. It is valid in node paths and
persisted competency Evidence/Paths, but it does not identify a canonical child
file or prove dependency/runtime completeness. Unsafe sibling paths still make
the evidence row fail closed.

| Tool | What it does |
|---|---|
| `connection_info` | First-call connection proof: resolved vault/repository roots, resolution sources, same-root warning, restart requirement, server identity, read-only mode, and the actually advertised `toolCount` / `toolNames` / deterministic `toolsetHash`. An explicit `OATLAS_REPO_ROOT` wins; otherwise the server discovers the Git top-level around the active vault, then around its start folder. The start folder itself counts only inside the vault; with nothing found `repoResolution` is `none` and `repoRoot` is the vault ("Which code the server reads"). Run it before repository analysis or writes; compare the inventory after upgrades to catch a stale client process that needs restart. Every response also carries `guide.card` — the construction card — and `guide.topics`; pass `guide: "meta_model" | "construction" | "write_safety" | "workflows" | "query"` to receive that section's full text in `guideText` (`query` lists each `query_ontology` operation's arguments and rules), because a host may cut the server `instructions` while tool results arrive whole. Claude Code keeps the first 4,096 characters of the instructions and of a tool description it loads upfront, and 16,384 of a description it loads through tool search (2,048 for both before v2.1.296); the construction card stays within the first 2,048 so an older host keeps it too. |
| `remove_relation` | Removes one exact typed edge and its matching `relation_notes` rationale. When the edge was its key's last entry the key goes with it, and an emptied `relation_notes` is removed too; only a kind's scaffold list (`add_concepts`' empty `elements` on a capability, `capabilities` on a domain, a project's three) returns to `[]`. Dry-run by default; `confirm:true` writes. It edits the lines of that relation, so `expected_revision` (or the older `expected_mtime`) of the `from` node is optional and compared when sent, in a preview too. A `replaceWith` that puts its `why` in the place of another note, or its `domain` in the place of another, needs it, and `removedRationale` gives the old note back; a confirmed call whose `expected_revision` matched answers the next `revision`. Removing a relation that is not there answers `ok:true`, `changed:false` and `alreadyAbsent:true`. `type:"contains"` also finds the typed key `add_relations` stored it under, with a `notice`. With `replaceWith: { to, type, why? }` it replaces the relation instead, in one write: the new target and/or type take its place and its rationale moves with it (a replacement that is `depends_on` needs a `why` or an inherited rationale). `contains` as the old or new `type` maps to the typed key exactly as `add_relations` does. The old `replace_relation` call answers `tool_retired` and names this one. |
| `list_concepts` | Lists every node in the vault (any `.md` with a `kind:` frontmatter outside `sources/`). Options: enum-validated `kind` (project/domain/capability/element/document/vault-readme; typos fail with nearest-value hints instead of empty lists), `domain` (filter by frontmatter `domain:` slug — combine with `kind` for "all capabilities under auth" in one call), `since` (mtime-based incremental sync — only nodes with `mtime > since` ms; pair with the `mtime` returned in earlier responses for "what changed since I last looked"; strict `>` so re-passing the prior max does not double-fetch), `filter` (a typed predicate, `kind=X AND has(Y) AND NOT ...`: `kind` values and `has(...)` graph keys are enum-validated with nearest-value hints, `has(depends_on)` is canonicalized to `dependencies`, and `created_by` is selectable; the response echoes `filter` and `parsedAs`; **Ask-to-Grow**: when `total=0` it carries a `growthHint` that flags a referenced `kind`/`domain` with no nodes in the census, or a loosen-the-filter nudge), `mentions` (text search over titles, relation keys and bodies, plain Markdown pages included as `isNode:false` rows ranked below nodes of equal score; each row adds `matchedIn`, `score` and an `excerpt` of at most 200 characters, ranked title match above relation key above body with a title-token tiebreak, the response echoes `query`, and when nothing matches `growthHint` names a near-titled node or an `add_concepts` scaffold; combine with `kind`/`domain`/`filter`), `summary` (opt-in — when true, each row includes a prose `summary` (max 200 chars, heading/table/code/list/quote skip — same `extractSummaryExcerpt` helper as `get_concepts`) so agents get list + previews in one call without a follow-up `get_concepts` call; default off to keep payload small; a row whose body holds more than the summary shows carries `summaryTruncated: true` and the response carries `summaryHint`), `offset` (zero-based deterministic slug order; resume with `pagination.nextOffset`), `limit` (default 100, max 500). The response always includes `returned`, `limited`, and `pagination: { offset, limit, total, returned, hasMore, nextOffset }`; follow every page until `hasMore` is false before calling the census complete. Every node row includes permanent `uid`, current `slug`, and `mtime` (ms), so callers can retain stable identity across renames and sort/filter "what changed recently" without a follow-up `get_concepts` call. **R11+**: when the vault has frontmatter corruption or whole-vault graph-reference drift, response includes `vaultWarnings: { errorCount, warningCount }` so AI agents can flag it to the user. Every page also carries `census: { total, byKind, referencedOnlyTotal }` for the whole vault, unchanged by `kind`, `domain`, `since` and paging, so `limit: 1` sizes up a vault. `total` / `byKind` count **documented** nodes (a `.md` with `kind:`); `referencedOnlyTotal` counts concepts a relation key names but no document defines yet, which the map draws too, so `total + referencedOnlyTotal` is the number the screen shows. The old `query_concepts` and `find_evidence` calls answer `tool_retired` and name `filter` and `mentions`. Which files are notes follows the one vault walk the app uses: hidden folders, `node_modules`, `out`, `build`, `dist` and folders holding `CACHEDIR.TAG` are skipped, and nothing more than 12 folders below the root is read; when that leaves notes out, `census.vaultWalk` says so (`partial`: `depth` or `entries`; `skippedFoldersWithNotes`; `hint`). |
| `get_constellation` | With no `id` it lists the saved constellations from `.ontology-atlas/library-collections.json`: `offset` and `limit` (default 50, max 100) page deterministic root-constellation order, rows keep the person's purpose state (`recorded` or `unknown`), timestamps, member counts and the sidecar revision, a missing file is explicit, and a malformed or unsupported file returns `availability: unavailable` and is never replaced or repaired (the old `list_constellations` answers `tool_retired` and names this call). With an `id` it reads one immutable saved constellation ID. The response separates the saved selection and user purpose from current UID-resolved node facts, review currentness, bounded evidence starting points, actual declared internal relations, unresolved members, and direct declared dependencies crossing the scope. Identity resolution uses only a unique current `uid` or unique `merged_uids` claim; `lastKnownPath` and labels are display context and never retarget a deleted or ambiguous identity. Member facts are paged (`offset`, `limit`; max 100); relations and crossing dependencies have independent bounded limits (max 200). Coverage states when pages or edge lists are partial and always says that transitive impact, meaning acceptance, and complete blast radius were not inferred. The tool writes nothing and sends nothing externally. |
| `get_concepts` | **R+** Reads nodes by exactly one of `slugs[]` or `uids[]` (max 50; max 20 with `body: 'full'`); a one-row array reads one node. Each row carries both identity fields, frontmatter, body, `outgoingEdges[]` (`{to, via}`) and `mtime` (ms, for `list_concepts({since})`). With `body: 'full'` a row also carries `revision`, which a write that replaces this text sends back as `expected_revision` ([write guards](#write-guards)), and graph `neighbors` (`domains` / `domain` / `capabilities` / `elements` / `dependencies` / `relates` / `contains` / `describes`) and each outgoing edge its `rationale`; an excerpt names each relation once, so it leaves both out (the notes stay in the frontmatter's `relation_notes`). **`body`: `'excerpt'` (default) or `'full'`**, applied to every row. `excerpt` returns the first prose paragraph only (heading / table / code block / list / quote skip, max 800 chars); `full` returns the entire markdown body as `body` and omits `excerpt` so the same text is not billed twice. Every row carries `bodyInfo: { mode, totalChars, returnedChars, truncated, omittedChars?, hint? }` — **truncation is never silent**, and when it happens the `hint` is the exact follow-up call. Use `full` whenever the answer depends on what the node says (the construction rules put definition / evidence / confidence / scope in the body, and the excerpt cannot reach them). **R11+**: a row includes `warnings: [...]` when its doc has frontmatter issues, graph-array canonicality drift, or dangling outgoing graph references. Output order matches the selected input array. A missing or invalid row returns `{ uid|slug, ok: false, error }` rather than aborting the batch, so later valid identities still resolve. UID misses are exact and never fuzzy; a slug miss carries recovery on the row: a did-you-mean near-slug or an `add_concepts` scaffold in `growthHint`, and for a **referenced-only concept** (the vault names it in a relation key but no document defines it — most of what the map draws) `referencedBy: [{slug, via}]` with a growthHint that says how to materialize it at exactly that slug. A slug under `sources/` names a raw source, never a node: the miss says so and points at `read_source`. |
| `finalize_project_meaning` | Post-write boundary for one project's accepted competency Markdown. Call it only after the concept/relation writes, `validate_vault`, and a complete compile; pass `projectSlug` and the five `answers` (one per fixed question: `status`, the answer in plain sentences, and its `concepts`, `relations`, `evidence` or `paths` witness lists; the argument description names which lists each question needs). The server writes the project body's `## Competency answers` section from them, replacing one that exists, measures the evidence they name inside the connected folder and finalizes in one call, under one permission card that names every file written. Once that section is in the body the call needs `expected_revision` (or the older `expected_mtime`), with `answers` because it replaces answers a person may have corrected, and without because it certifies the body you reviewed; the answer then carries the next `revision`. The first `answers` replace nothing and need no guard; one sent is not compared, which the `notice` says, and no `revision` comes back. The server derives the body digest, project graph hash, source fingerprint, and witness inventory itself. Inventory source claims include canonical node `path:` fields plus exact backticked `Evidence` / `Paths` rows inside the single persisted `## Competency answers` section; literal `.` resolves as the bound repository root, arbitrary prose paths are not claims, and every admitted path must still resolve in the bounded source receipt. A pinned `source:<path>#L<start>-L<end>@sha256:<hash>` Evidence value counts while its measured file still hashes to `<hash>`. An `answered` row whose witnesses do not resolve refuses the call with one line per row naming each unresolved concept, relation, evidence value or path and why; whether a row that cites some capabilities answers "each" is left to the person reading the answer. It also refuses an answered row the map cannot back: `evidence` when more than a third of capabilities cite no lines this server process served, still unchanged, that hold a condition (a process that served no reads refuses it; reads under any `rootPath` inside the repository count, cited from either root), or a capability within that third states a rule without such a cite, `abilities` while a surveyed ability is unplaced (a capability or element places it by its `path:` with its name, by its title, or by naming it in code form in its body: `name`, `--flag` or its `path:Lline`, never by a word in passing; or one line in the project's `## Uncertainty` or `## Excludes` excludes it when it points at that ability alone by its `path:Lline` or exact name and says why), and `impact` while a shared role has no element (a callee, constructor or implementation that the symbol reads of two or more capabilities returned, by the lines each capability cites, grouped by its type, at most eight listed with the most shared first; an element places it by its `path:` (when that file holds several listed roles, with its cited symbol or a cite inside the role's listed lines) or by its title, never by a mention in its body, and one line in the project's `## Uncertainty` or `## Excludes` that cites its `path:Lline` or exact name alone and says why excludes it; a restarted server, which keeps no reads, lists none) or below one `depends_on` per two capabilities or one capability-to-capability `depends_on` per three. Each refusal leads with the next call (the exact read, `add_concepts`, `patch_concept` or `add_relations`) and only then offers marking the row `partial` with a `Gap`. For a repository surveyed by area with areas not mapped yet, it also refuses, whatever the answers, while the first `Not mapped yet: N of M areas, R of T abilities.` line of the project's `## Uncertainty` does not carry the measure (a `-`, `*` or `+` list marker before it is fine; the earlier form without abilities is stale; areas holding no abilities need no line), or while such lines stay after every area is mapped, giving the exact lines to `patch_concept` into the project body before finalizing again. It then writes the project body (when `answers` changed it), the re-measured binding in `.ontology-atlas/project-sources.json` (when a cited file needed measuring), and a small receipt in `.ontology-atlas/project-meaning.json`. A body write leaves one line in the local activity log, as `patch_concept` does. When the binding or the receipt cannot be written after the body was, the error says what is written, what is not, and the call that finishes the finalize: the `expected_revision` the body now has where a guard proved it was read, else the read that gives it. It never stores raw answers, witness text, an absolute/private source root, or remote coordinates. The flat response includes categorical `meaningAssessment`; `ok: true` means the receipt was written, **not** that source currentness or project meaning is verified. Each call refreshes `measuredAt`, so the tool is intentionally non-idempotent. |
| `connect_project_source` | Binds one project node to the local code folder it describes, measures it with the same bounded probe the macOS app uses, and writes the source receipt. This is the tool `nextAction: connect_source` (and `repair_source_binding` / `measure_source` / `remeasure_source`) has always been asking for. Omit `rootPath` and the server infers it — the git repository enclosing the vault wins, otherwise the nearest ancestor folder carrying a project manifest. **Dry-run by default**: without `confirm: true` you get the proposed folder, the inference confidence, and how many declared source claims actually resolve inside it, and nothing is written. Declared claims are canonical node `path:` fields, raw path-shaped element roles, and exact persisted competency `Evidence` / `Paths` rows, including literal `.` for the bound root; ordinary body prose never becomes a witness. Re-running with a different `rootPath` replaces the binding. A vault folder inside the bound repository is left out of the measured fingerprint, so the vault's own writes never make its binding stale; the app's probe (`inspect_project_source` with `vaultRoot`) leaves out the same folder by the same rule, so a receipt either side minted verifies on the other. Blocks on an incomplete project scope (a receipt that cannot stamp a project graph hash could never detect later ontology drift) and refuses to overwrite a malformed sidecar unless `repair: true`. The absolute root lives only in the gitignored `.ontology-atlas/project-sources.json`; it never enters the receipt, the markdown, or any handoff. |
| `disconnect_project_source` | Removes one project's source binding and receipt — the reversal of `connect_project_source`, for a folder bound by mistake or a measurement you want to stop trusting. Dry-run by default; `confirm:true` writes. Other projects' bindings are untouched and no ontology markdown changes; the diagnosis returns to `source_unbound` / `connect_source`. |
| `find_backlinks` | Finds every node that points to a given `slug`. Inspects all frontmatter array keys (capabilities / elements / dependencies / relates / …) plus body wikilinks/markdown links. Each match row includes current `slug`, `isNode`, `title`, `domain`, and `mtime`; a node referrer (`isNode: true`) also carries `kind` and, when its `uid:` is valid, `uid` (same shape as `list_concepts`), while a wiki page or other Markdown that links to the target (`isNode: false`) carries neither — agents can retain stable referrer identity and sort/filter "which referrer is in domain X" or "which referrer was touched recently" without follow-up `get_concepts` calls. A slug no file has still succeeds, with `exists:false`: its `matches` are the links left dangling, and an empty list then means a misspelt slug as often as an unused one. `delete_concept` previews its backlinks in the same row shape. |
| `compile_ontology` | **R+** Compiler-style graph artifact for database-like use. Compiles the whole vault into deterministic `nodes[]`, canonical `edges[]`, alias tables, graph issues, graph-array canonicalization actions, stable semantic `graphHash`, `maxMtime`, and optional query indexes (`out`, `in`, `byKind`, `byDomain`, `edgeById`, `aliasToSlug` with `includeIndexes:true`). Canonicalization action `keys` are schema-bound to relation-array frontmatter keys, and action `frontmatter` is relation-array-only so agents can distinguish safe reordering patches from arbitrary frontmatter mutation. Use before advanced reasoning, export, caching, or non-developer graph views. side effect 0. <br>**Large-vault opts (R+):** `summary: true` returns counts + `graphHash` + `byKind`/`byDomain` aggregates (no arrays) — cheap polling for cache invalidation. `nodesLimit`/`nodesOffset` and `edgesLimit`/`edgesOffset` slice arrays with `nodesPagination` / `edgesPagination` meta (`{offset, limit, total, returned, hasMore, nextOffset}`); page-size limits are capped at 500. Avoid token limit overruns in vaults with 100+ nodes. <br>**Bounded by default (2026-09-27):** a call with no argument that asks for arrays (`full`, `includeIndexes`, or a page argument) returns the same summary as `summary: true` plus `delivery: { selection: "summary_default", reason, fullArguments: { full: true }, pageArguments: { nodesLimit: 500, edgesLimit: 500 } }`, the two ways to the rest; the whole artifact was 44 MB (103 MB with indexes) on a 12k-node vault. `full: true` returns every array however large; page arguments still slice nodes and edges. Summary answers carry `skippedNonNodeCount`, the `.md` files passed over for having no `kind:`. |
| `query_ontology` | **R+** Graph-engine query over the compiled artifact. Operations: `neighbors` (local graph neighborhood with the key each relation is written under), `path` (one compiled-edge route with aligned `nodes[]` summaries), `query_plan` (EXPLAIN-style cost/index estimate plus `execution.shouldRun`, `nextStep`, a filter-preserving `suggestedQuery`, filter-aware `estimate.totalMatches` for `match_nodes`, and narrowed payload guidance before a target operation), `communities` (label-propagation clusters), `similar_nodes` (duplicate/overlap candidates before writes), `explain_relation` (direct edges + shortest path + shared-neighbor explanation), `reachability` (transitive graph closure from a start node), `pattern_walk` (explicit relation-sequence paths), `impact` (incoming by default: what depends on this?), `blast_radius` (impact grouped by kind/domain with cross-domain edge risk), `subgraph` (bounded N-hop graph slice), `overview` (counts, relation distribution, hubs), `schema` (`kind → relation → kind` patterns), `facets` (filter/dashboard aggregates), `match_nodes` (graph DB-style node rows with degree filters, `sort:"degree"` to rank by connections, and `hasIncoming:false` for nodes nothing points to, plus a `followUp` packet for the first returned row: `node_profile` and `blast_radius`), `node_profile` (single node detail dashboard, including a domain), `project_scope` (project-contained graph slice), `project_map` (domain-by-domain project map), `relation_check` (schema-aware preflight before `add_relations`), `components` (connected graph islands), `lineage` and `containment_tree` (project/domain/capability containment), `cycles` (directed dependency-cycle checks: `totalCycles` counts every cycle within `maxHops` and `limit` lists the shortest; bounded by `searchBudget` with `exhaustive` / `truncatedByBudget` / `totalCyclesExact` — a budget-truncated count is a lower bound, and its zero does **not** mean acyclic), `recommend_relations` (safe domain-containment suggestions), `growth_plan` (side-effect-free ontology expansion candidates, plus `nextReads` — the files each node's own `## Uncertainty` section says were not read, with the line ranges it names and the `patch_concept` that would close each one; `reason: 'no_bodies'` when no bodies were loaded), `maintenance_plan` (ordered post-write graph cleanup/repair actions with stable action `id`, cursor resume via `afterActionId`, `byPhase` / `bySeverity` / `byKind` remaining-queue buckets, `executable` flags, `nextExecutableAction` / `nextReviewAction`, and `executableOnly` / `phases` / `severities` / `kinds` filters, all enum-validated), `agent_brief` (the project handoff described below), `workspace_brief` and `health` (whole-vault first-contact and health answers), and `analysis_record` (one saved analysis by `recordId`). `match_nodes.kind` and `match_nodes.sort` are enums; typoed values return nearest-value hints instead of empty result sets. `health` / `workspace_brief` / `agent_brief` can tune their internal probes with `componentLimit`, `cycleLimit`, `recommendationLimit`, `orderLimit`, `nodeLimit`, `dependencyTypes`, and `componentTypes`. A retired operation (`all_paths`, `centrality`, `builder_context`, `match_edges`, `domain_profile`, `topological_order`, `meaning_repair_review`, `analysis_history`) or argument (`iterations`, the section limits, the degree filters, `slugContains`, `relation`, `seed`, `dependencyTypes`, `componentTypes`) answers `invalid_arguments` and names the call that replaces it; `domain_matrix` stays for the app's Flat dial. `project_scope`, `reachability`, `pattern_walk`, `subgraph`, `containment_tree` and `communities` list each node once in `nodesBySlug` (`{<slug>: {uid, kind, title, domain?, inDegree, outDegree, path?, mtime?}}`); their rows and edges name nodes by slug, and their node lists are lists of slugs. Their reply stays within 48 KiB: past it, every cut list keeps the same number of first rows and sets its `limited` or `nodeLimited`, and `narrowedToFit` (`{budgetBytes, fullBytes, limit, lists, next, nextCall}`) names the narrower call to make next. Accepts canonical slugs or unique aliases. Use for graph-database-like answers without pulling the full compile payload. side effect 0. |

`query_ontology({operation:"health"})` adds a typed `relationCensus`. Both edge
count fields use compiled frontmatter declaration records, reciprocal declarations
may describe one logical relation, and the numeric deduplicated app-map census is
explicitly unavailable to MCP because the server does not own the loaded UI state.

`agent_brief` is project-scoped end to end. A multi-project vault must pass an
explicit `project`; Atlas does not silently pick the first project. It returns
the project's readiness, its recorded meaning, the business-first read order,
recipes, write guardrails and the next actions. For a known coding task, call it
directly after `connection_info`, read the nodes it names with
`get_concepts({ slugs, body: "full" })`, then read the source they cite. Do not
precede it with `workspace_brief` or a full inventory unless the question needs
whole-vault health. Declared dependencies do not establish complete runtime
impact. The retired `detail:"compact"` and `task` arguments answer
`invalid_arguments` and name this call.

> **Impact truth contract.** `impact` and `blast_radius` follow declared
> `depends_on` only. Structural relations are rejected and belong to
> `reachability`/`subgraph`. `blast_radius.risk` and completeness remain
> `unknown` until relation-level source receipts exist; each returned edge is
> `review_required` or `declared_with_rationale`, never silently source-backed.

For the selected project, `agent_brief.projectSource` also exposes the versioned,
categorical code-evidence view saved by the installed app in
`.ontology-atlas/project-sources.json`: `status`, `currentness`, `measuredAt`,
`topGap`, `nextAction`, `bindingCardinality`, and a validated public `receipt`.
This is evidence about declared capability/element code locations at a recorded
measurement, not a numeric confidence score and not proof that the whole repository
is correct. `receipt.sourceKind` is either `git` or `folder`; `git` means the chosen
source is a Git worktree, not that a GitHub account or remote is connected. The
private absolute `rootPath` stays in the local binding envelope and
is never returned; the public receipt contains only the source identity/revision/
fingerprint and source-relative witness paths.

A fresh MCP process locally repeats the installed app's bounded source probe against
that human-bound private root. If source kind, identity, revision, and fingerprint all
match the saved receipt, it reports `current`; if any differ, it fails closed as
`review_required` / `source_changed`, asks for a remeasure, and attaches `live`: the
status of the receipt's witness paths against the live inventory
(`witnesses_supported`, `witnesses_missing`, `inventory_truncated`, `no_witnesses`), the
live revision, a witness summary, up to five missing relative paths, and a `basis`:
`receipt` when the recorded witnesses were re-checked, `current_graph` when the ontology
itself moved since the receipt (`ontology_changed`) and the witnesses the current graph
declares were checked instead. `health`
and `workspace_brief` repeat that answer in the `meaning_assessment` message, so a
receipt that is merely behind reads differently from one whose paths vanished. The
root and raw inspection inventory never cross the public MCP boundary. A permission, filesystem,
or Git failure preserves the last valid receipt but reports
`currentness:"unavailable"`: unavailable means “could not recheck,” not “known stale.”
MCP also reports `stale` when a complete current project graph hash differs from the
receipt; a bounded/unknown graph scope does not invent ontology drift. `projectSource`
augments the handoff and does not replace `agent_brief.readiness`.

`health`, `workspace_brief`, and `agent_brief` also attach whole-vault
validation. A validator warning/failure inserts an actionable
`vault_validation` next action; when validation alone downgrades readiness,
`agent_brief.readiness.score` is lowered too, avoiding a contradictory
`needs_attention` status with a perfect score. The check and its counts are
judged over every file, but the attached receipt is bounded (2026-09-27): it
keeps the whole-vault `summary` counts (a `byCode` entry carries its `remedy` and no files),
counts for `summaryFreshness`, `evidenceDrift` and `pathDrift`, the build-depth `coverage` counts and
`finalizeGate`, and carries only the first 3 problem files (errors first, then by slug) under
`problemsPagination`, and a `nextCall` naming the `validate_vault` call that lists the rows;
`nextCall` comes first in the object. On a 12k-node vault the embedded report had made each brief 30 MB. Its immutable Git revisions
are loaded through one bounded union log and `git cat-file --batch` reads of 256
objects each, kept as digests of each revision's body and membership rather than
the text, then reused only while Git HEAD, vault, requested summary slugs, and
history bound match. A new HEAD invalidates the cache; a union-bound truncation falls
back to the affected node's own bounded log. Current vault documents are still
read and validated on every call, so speed never turns stale history or current
file changes into a clean bill.

`agent_brief.meaningAssessment` is the selected project's categorical meaning
contract: `verified_current`, `review_required`, `needs_evidence`, or `invalid`,
with separate structure, competency, and source dimensions. It fails closed
when a receipt, witness, graph hash, or source-currentness check is missing or
inconsistent; no numeric confidence is synthesized. Pass `project` to
`query_ontology({ operation: "agent_brief", project: "..." })` to select one
project in a multi-project vault.

A parseable project document whose whole-body digest differs from its valid
finalize receipt reports `review_required` / `competency_body_changed` with
`reevaluate_competency` once source prerequisites hold. Review the answers against
current evidence, validate, compile and explicitly finalize again. Existing
source remedies take priority for well-formed inputs; malformed Markdown,
unsafe/corrupt receipts and missing witness inventories retain their fail-closed
classification. Reads never rewrite the document or receipt, and finalizing
partial answers still reports `needs_evidence`.

`recommend_relations` likewise separates missing ownership from a redundant
inverse. An element with `domain:` and an existing resolved `elements` or
`contains` parent already has membership plus ownership, so no direct
domain→element suggestion is emitted. A domain-assigned element with no
containment parent still receives `missing_domain_containment`, and missing
domain→capability containment is unchanged.

Source receipts also retain safe explicit repository-root directory paths from
frontmatter and persisted competency Evidence/Paths rows. A path need not have a
slash or file extension to be a real source witness; absolute, parent-escaping,
malformed, and relation-slug lookalikes remain excluded. The app and MCP derive
the same witness set before finalization.

Source currentness and competency provenance have different repair actions.
When the source receipt itself is stale, the gap remains
`source_changed` and the action is `remeasure_source`. When source is already
`verified_current` / `current` but the stored competency receipt cites an older
source fingerprint, the source dimension stays current while the overall
assessment fails closed as `review_required`; the gap is
`competency_source_changed` and the action is `reevaluate_competency`.

| `validate_vault` | **R+** Validate every doc in the vault, return `{ scanned, problems: [{slug, issues}], problemsPagination, summary: { problemFiles, errorFiles, warningFiles, byCode }, pathDrift, evidenceDrift }`. **Paged (2026-09-27):** `problems` is one page of problem files, those with errors first and then by slug; `offset` (default 0) and `limit` (default 100, max 500) choose it, a page left at the default `limit` stops sooner when its text would pass 40,000 characters (a host stops forwarding a larger answer), an issue keeps only the sentence naming its node and `summary.byCode[code].remedy` states the repair once (2026-11-28), `problemsPagination` (`{offset, limit, total, returned, hasMore, nextOffset}`) resumes it, and `problemsHint` names the next call with the caller's `repoRoot` and `limit`; both come first in the answer. Follow pages until `hasMore` is false before calling the vault clean. `summary` always counts the whole vault; each `byCode` entry names at most 20 `files` that are not on this page and says how many more in `filesOmitted`. `coverage` is counts (abilities by where each sits, areas, reads, rules, roles, ability edges), the first 10 `unplaced` abilities with their own cursor `unplacedOffset` (pass `coverage.unplacedOffset.nextOffset` as `unplacedOffset`; it is not `problemsPagination`) and one `nextAction`; `finalizeGate` lists what `finalize_project_meaning` would refuse for a row answered `answered`. `evidenceDrift` lists the first 10 stale, missing, folder-only and relocated rows and `omitted` counts the rest; a cited file that a commit moved is judged where it stands now, and its concept is a `relocated` row whose `movedTo` belongs in `path:`. `pathDrift.drifts` lists every drift. The full report was 30 MB on a 12k-node vault. `evidenceDrift` dates every cited `path:` and every concept document in one Git walk and states each concept `current` / `stale` (cited code changed after the document — read it before trusting the meaning; a document is dated by the first commit at which it held its present bytes, so a commit that only puts earlier bytes back returns the earlier date, while a cited file is dated by its newest commit; a file whose only change since the commit that dates the document is in comments, in the module a JS/TS import or re-export or a Rust `use` names (the bound names still count), or in whitespace outside literals that the language does not read (indentation counts in Python and YAML) is re-read at that commit, every such file in chunks of 256 within 32 MiB per chunk, files of at most 1 MiB, and does not count, while an unreadable, binary, oversized, hidden or credential-named file still does) / `missing` (cited path gone) / `unknown`; `checked: false` names why nothing was dated and never means nothing moved. The public `outputSchema` is the machine-owned canonical issue-code set and restricts both `issues[].code` and `summary.byCode`; identity errors include missing/invalid UID, invalid or non-canonical merge history, and duplicate UID claims. `pathDrift` = vault→code path drift: frontmatter `path:` / `elements:` source paths missing on disk, resolved against `repoRoot` (input param, default active resolved repository root from `connection_info`) → `{ repoRoot, checked, nodesScanned, pathsChecked, drifts: [{slug, kind, key, missingPath, suggestedPath?}], hint }`. **`checked: false` (2026-08-01) means nothing was measured** — no code repository was found around the vault and no `repoRoot` was given, so the repository it describes is unknown and any number would be noise rather than drift; `drifts` is then empty because it was not looked at, not because it is clean; ontology-slug refs are never flagged; fix via `patch_concept` or remove the stale entry. `suggestedPath` (optional, Track A #3) appears when exactly one existing repo source file shares the missing file's basename — a likely reconcile target ("the source moved here"); ambiguous (>1) or absent matches yield no suggestion. One round-trip whole-vault health check — use for first-contact before writes, before / after a batch write, or to surface issues. Replaces the K-roundtrip pattern of `list_concepts` then per-doc `get_concepts` rows (whose `warnings: [...]` are per-file). When a repository is known, a `coverage` line states what no node places and which entry files were never read, as `add_concepts` does. Its Areas sentence also lists the survey's ability rows for the files it names under `Map next, in one request` (kind, name, `path:Lline` evidence, a family's first eight members with the rest counted), so the request that maps them opens no area survey; a write's `coverage` line names the files and the calls that open their areas instead. A `.md` under `sources/` that carries `kind:` is not a node, so no node code judges it; it appears once, keyed by its path without `.md`, as the warning `kind-under-sources`, whose message names the kind folder to move it into and the `patch_concept` repair for relations that still name it. `summary.vaultWalk` says which notes the vault walk did not read, as `list_concepts` does. |
| `validate_wiki` | **R+** Judge the pages under `wiki/` against the wiki page contract (`docs/ONTOLOGY-ATLAS-SPEC.md` §11): no `kind:`, the seven required frontmatter fields, the five sections in order, a citation on every bullet under `## Facts`, and a cited path both declared in `sources:` and present in the folder. A wiki page is **not** an ontology node — it carries no `kind:` by contract, which is what keeps it out of the graph — so `validate_vault` says nothing about whether one fits its own shape, and this is that answer. Codes: `kind-present`, `missing-field:<key>`, `section-order`, `uncited-fact`, `bad-citation`, `bad-truncation-record` (the optional `sources_truncated:` key — which paths in `sources:` were read only in part — is not a list of paths, or names one the page does not cite), `citation-target-missing`, `describes-target-missing` (an entry in the optional `describes:` list, which names the `kind:` nodes a page is about at any `status` with one `relation_notes` sentence each, resolves as `find_backlinks` resolves, after NFC, to no `kind:` node: a missing slug, an ambiguous tail, a wiki page or the vault README; `describes: []` records that no concept fits), `bad-describes` (`describes:` present but not a list, which no graph reader takes as a link and a rename cannot rewrite), plus `not-a-wiki-page` and `page-missing` for a path that names neither. The folder is judged too, over every page whatever `paths[]` narrowed the report to, and its findings land on the page they concern: `dangling-wikilink` (a `[[wiki/…]]` target not in the folder), `orphan-page` (nothing links here; a folder of one page reports nothing), `shared-source-unlinked` (another page lists a source this one lists and neither links the other; on both). Optional `paths[]` narrows the run, capped at 50 (a call naming more is refused with `invalid_arguments` before any page is read) — the same ceiling `get_concepts.uids` uses, because past that asking for the whole folder is one call instead of a list somebody has to assemble. Omitted, it judges every page under `wiki/` except the shipped `_template.md`, whose own citations name a placeholder: the folder decides how many pages there are. **Paged (2026-11-19), as `validate_vault` is:** without `paths[]` it returns `{ pageCount, failingCount, pagination, nextCall?, pagesHint?, summary: { blockingPages, advisoryOnlyPages, byCode }, pages }`, where `pageCount` and `failingCount` count the whole folder and `pages` holds failing pages only, by path, each with `blocking` (whether any problem is more than advisory). `limit` (default 100, max 500) sets the page size, and a page left at the default `limit` stops sooner when the reply would pass 128 KiB but always holds at least one page, cut if a single page is larger. Each page shows at most 20 problems and counts the rest in `problemsOmitted`. `nextCall` resumes after the last page shown (`afterPath`): the walk goes by path alone, which no repair can change, so every page failing for the whole walk is listed once, repairs between calls included; follow it until `pagination.hasMore` is false. A page renamed during the walk appears under its new path only if that path sorts after the cursor, and a page that starts failing behind the walk is found by the next walk: the folder is clean only when `failingCount` is 0. `offset` also works but shifts when a repair removes earlier pages. Messages and `pagesHint` escape control and format characters (`repoText`); paths, `detail.values` and `nextCall.arguments` stay exact. `summary` always counts the whole folder; each `byCode` entry (`severity` `warning` for the advisory codes) names at most 20 `files`, blocking pages first, and says how many more in `filesOmitted`. On `shared-source-unlinked`, a page names at most ten unlinked partners in input order and counts the rest in one more finding (`detail.key` `shared-source-unlinked-more`), so pages written from one document cost linear time. Fitting pages are counted, not listed: the whole report was 228 MB on a 50,000-file vault. With `paths[]`, every named page is listed with its `ok`, unpaged, and `offset`/`limit`/`afterPath` are refused. Each page is `{path, ok, blocking, problems: [{code, message, line?, detail?}], problemsOmitted?}`, with `path` exactly as the folder names it so it round-trips into `paths[]`; **side effect 0.** Call it after writing or editing a page, and before claiming a compile finished. |
| `read_source` | **R** Read the text of one raw source under `sources/`, named in either Unicode form (the answer names it composed; two files of one name are refused), cut into the units a wiki citation names: a DOCX by heading (`h:<slug>`; repeated normalized headings receive distinct generated anchors, while paragraphs before the first heading remain `p1`), an XLSX by sheet and row (`s<n>r<m>`), a CSV/TSV by quoted record (`r<n>` names its physical starting line), and a text or HTML file by line (`l<n>`). Each unit carries the exact anchor for `[[src:sources/<file>#<anchor>]]`, so a page cites what it quotes rather than a place it guessed. A PDF returns no text — the agent runtime reads PDFs natively, page by page, and cites `#p<n>`. Nothing is converted and kept: the file is read on request and the text returned once, with its `sha256` (the same `source_hash` a page records). `from` and `limit` page the units (default 200, max 1000); `truncated` plus `next` say where to continue; `sheet` narrows a workbook to one sheet. CSV pagination counts non-empty records, so a next-unit cursor is not a row anchor: a multiline record at `r2` can be followed by `r4`. Quoted newlines and spaces stay in the returned record; an unclosed quoted remainder is retained with a warning note, not certified as valid CSV. DOCX disambiguation reserves all natural heading names before generating suffixes; previously unique anchors remain unchanged. A note names ambiguous legacy heading addresses instead of silently assigning one occurrence to an old ambiguous address. Existing wiki citations are not rewritten, and a byte-hash match does not resolve such ambiguity. The path must sit under `sources/` and is read by the same hardened reader as `sourceReads`: a symbolic link in any segment, a hidden file or credential-like name, a non-regular file, or a file over 100 MiB is refused by name, and one read unpacks each zip entry once, never past the size it declares, at most 64 MiB across a document's entries, and from no more compressed bytes than the file holds. **side effect 0.** It exists so a Compile, Check or ask turn in the app reads a DOCX or XLSX without a shell command, which is what used to raise an execute permission card on a turn that only reads. |
| `analyze_repo_structure` | **R16** Survey a code repository (default active resolved repository root). **side effect 0** — vault NOT modified. **The default call (no `sourceReads`) returns the breadth map** as one text block with no structured content and no `outputSchema` (a host forwards one of the two and stops forwarding near 56,000 characters, so no answer exceeds 40,000): product size, every product unit (a top-level package, workspace member or module folder; a container folder such as `src/` or `packages/` is split into its children, and a folder over 25 entries is split into its files of 300 lines or more) with its file and line counts, main files with lines, up to six exports, `importedBy` and `imports`, the entry points (executable, command, route, library, plugin), the abilities to place, the floor under the abilities a builder names from the outlines and docs (each entry point; each operation a dispatcher routes by a command name such as `case "whisper":`; each subcommand a cobra, urfave/cli, argparse, click, typer, tyro, commander, yargs or clap parser registers; flag groups as the code groups them (a `metricsCLIFlags` function, a category, an argparse group, else a shared prefix) and lone behaviour switches; settings a configuration type turns on (a nested config section or a boolean such as `PublicMode`, read from the type's own fields; a field whose type is an index such as `Options['x']`, a union or a callback is not a section, and in a React hook or component file an `Options` type is the hook's parameters, so only a `Config` or `Settings` type counts there); background workers and schedulers (tickers, timers, threads, `setInterval`, cron, file watchers; not test code, a thread that reads, writes or waits on a child process's pipes, a timer in a component file, or a timer that keeps a shown time current); each class or function a library entry or public subpackage exports, resolved through the module it is re-exported from, with five or more exports declared one per file in one folder listed as one family and three or more from one module as one `api` row; and features a README or docs heading names that the code also names (a heading of several words by its whole phrase as a folder, file or declared type; a one-word README heading or page title only as a folder; headings about the document such as "Installation" or "Out of scope", test files, dated history pages (specs, records, plans) and the vault's own pages left out). Every row carries `evidence` as `path:Lline`, and a documented row its heading's `doc`; benchmarks, examples, mocks and fixtures left out; a line over 2,000 characters is read as blank, and each detector reads a file once, forward, so the survey's time grows with the bytes it reads. At most 120 rows, shared equally between kinds, a share one kind leaves unused going to the others; a `+N more not listed (kind N)` line counts what each kind left out) and the README purpose plus document pages. Tests, examples, benchmarks, generated, vendored, docs and tooling files are counted apart and stay out of the product size. Files Git ignores and does not track (build output such as `target/`, a generated `next-env.d.ts`) are not walked, so a built checkout and a clean one measure alike; a tracked file counts wherever a pattern would ignore it. A folder outside Git, a nested repository's own ignored files, and every file where Git is missing or does not answer within 5 seconds are walked as before. That Git run cannot fetch: like every MCP Git call it runs with lazy fetching and every transport off. The text content is one row per unit, at most about 12 KB at 400 files and 24 KB on any repository before the abilities section, which comes on top so a longer floor never pushes a unit out; the whole text stays within 30 KB, a family or group showing fewer members first, then fewer rows, shared fairly between kinds and counted on the `+N more not listed` line. It ends with one `Next:` line. A repository whose flat map does not fit is listed by area instead: the product root's folders, the largest split while rows remain so every product area is named, with ability rows going to product-facing kinds first and to every area before any area's second (a module API or a lone export only for an area with no other row, and a folder of view files is no family); migration history is left out and counted like tests; `rootPath` on an area maps it alone. Java and Kotlin files contribute routes (JAX-RS and Spring mappings), mains, scheduled work, message listeners (Kafka, RabbitMQ, JMS, SQS, Pulsar) and class families named by their base type, and file-level import edges, including Java calls into a Kotlin file's top-level functions and types used from the same package and module without an import. It carries no candidates, no suggested relations and no plan. `sourceReads` without a proposal returns the reads alone, also as one text block (a header with the counts, then each read's cite, fenced code and the facts below as labelled lines; reads that would pass 40,000 characters are named with the call that returns them), up to sixteen per call: mode `"outline"` for a file's declarations, `symbol` for one declaration's lines with its `cite` (`path:L12-L30`), `callees` (the functions it calls that the repository declares, each with path and line, followed only where the file reaches them in its own language: declared in the same file, imported into it by name or as a module (`pkg.Check(`, `ns.check(`), or in the same Go package. An import is resolved to its module's files once per call and the name is looked up in those files only, so same-named declarations elsewhere never compete; a project-internal import (relative, `@/`, `crate::`) whose module names no file here is followed by name alone and listed with `byName: true`, weaker evidence that is no shared role, and a part served one call deeper carries the same mark when every chain that reaches it has a by-name link (one exact chain clears it, whatever the order); a Go method answers to its bare name, and an implementation wins over typing overload stubs; a call on `self`, `this` or a Go receiver is the owner's own method, found in the owner and then the classes it extends (local or imported) so an override wins over its base; a call on a field (`self.store.save(`) is never the owner's own method, reaches only modules the file imports, and when three to six types in one folder declare it each is listed with `implementation: true`; a call on any other value (`items.includes(`, `map.get(`) is not followed, a line over 2,000 characters is not scanned, a name followed by name alone is not followed past 64 declarations, a package import naming more than eight files names no module, and a file's imports are kept to 256 modules and 1,024 names; after one indexing pass a read costs O(imports + calls)) and `context`: the code that decides the body, so depth does not depend on the reader following calls. Context candidates are the guard around each call in up to two callers (the whole caller when it is 40 lines or fewer, else the 12 lines before the call and the enclosing conditions; a doctest or docstring line is no call site), the owner's header and constructors (a class docstring, `__init__`, `constructor`, or a Go function returning the receiver type: where defaults and a field's resolver are set), each direct callee's body, the implementations a field call reaches that decide something (role `implementation`), the callees of up to six direct callees one call deeper (a callee of eight lines or fewer, such as a lazy accessor, passes through to what it calls; each such part names the call it came through in `via`), and the module-level literal constants the body and the served parts use (role `constant`, one line each, from a share of the budget held back for them); each is ranked by its condition, refusal and literal-default lines, a callee named in the body's own condition or one that throws ranking higher and one call deeper ranking lower, and the best fit within 6 KiB per read, the call's remaining 32 KiB shared evenly across its symbol reads. Every part carries `role`, `path`, `symbol`, `startLine`, `endLine`, `cite` and `text`; `contextOmitted` names up to six parts past the budget, `callers` names who calls the symbol, and `deciding` says when the condition sits in a caller the read did not return, with the read to make. Or `startLine` / `maxLines` for a line range. The server records every line range, symbol read and context part it serves for the rest of the process; outlines are not reads. The retired `view`, `proposal`, `qualification` and `maxDepth` arguments answer `invalid_arguments` and name the call that replaces them. |
| `infer_imports` | **R17** Walk TS/JS files, root and `src`/`source`-layout Python packages, deterministic Rust source, and root-module Go source → file-import plus typed package-import evidence. **side effect 0**. Structured `coverage` names Go, JavaScript, Python, Rust, and TypeScript support; a language met and not read is named in `detectedUnsupportedLanguages`, and it, a scan cut at `maxFiles` and a search for workspace packages that stopped early each make every count a lower bound. Rust reuses the existing file/module envelope for resolvable `use`, file-backed `mod`, and exact literal path/include forms, capped at 256 KiB (a larger file is `file-too-large`) and 256 dependency statements per file. Any other scanned file over 2 MiB is likewise reported in `unresolved` as `<source-text>` with reason `file-too-large` instead of being read, and a source folder (default or `sourceFolders`) that is a symbolic link or resolves outside the repository is skipped. It rejects repository escapes and does not expand macros, evaluate `cfg`, resolve symbols, run Cargo/compiler/network code, or infer runtime, reverse, transitive, capability, or business impact. Conditional and non-literal forms remain `unsupported-static-form`; a file whose bytes are not source text (binary data under a source extension) is `source-not-parsed`, never an empty import list; external crate names are observed candidates whose importance requires Cargo/package evidence and review. Go never fabricates an imported target file: optional `packageImportEvidence` (`goPackageImports:v1`) preserves exact importing files and repository-relative package directories with bounded receipts. `value` means “not explicit type-only syntax”, never proven runtime execution. Import/package direction is observed evidence, not a self-approving semantic dependency or runtime impact. Focus mode pages exact file edges; compact Go delivery preserves an explicit full-evidence call. Omit `reviewMode` for size-safe delivery; `{reviewMode:"next"}` returns one bounded reconciliation packet, while an intentionally large complete response requires `{reviewMode:"full",allowLargeResponse:true}`. Missing edges remain `rationale_review_required`, never `proposedAction`. A path in an unsupported language such as C or with unknown implementation remains `notJudgeableByImports`; even in supported languages, **"No import found" is not evidence of absence.** Inspect both concepts and exact evidence, explain the meaning-level dependency, and ask the user before one explicit `add_relations` row with its `why`. |
| `inspect_architecture` | **R+** Read one reviewed `architecture-profile/v1` and compare its scoped role/path/dependency rules with current supported source imports. Optional `dependency_usages` declares a non-empty subset of `value` / `type_only`; missing v1 fields preserve both, while `unknown` is never declarable. Returns `architectureBrief:v1`, role coverage, usage-qualified observed role edges and receipts, bounded violations, explicit unknowns (`unknown.coverageGaps` says what the scan left unread, a sentence each), and the required `architectureChangePlan:v1` fields. Pattern names are declarations, not folder-name inference. Unsupported languages, incomplete scans, unknown import usage, unmapped or unruled edges, and empty roles fail closed; **side effect 0**. |
| `add_concepts` | **R+** Batch writer — accepts `{concepts: [{slug, kind, title, ...}, ...]}` (max 50), returns `{concepts: [{slug, ok: true, changed, mtime, revision} | {slug, ok: false, error, errorCode?, ...repairFields}, ...], findings?, coverage?}` and nothing else: no absolute path and no maintenance plan, since no next call uses them. `findings` is one line per kind of finding on the nodes just written, naming the nodes it applies to. Each row processed independently — existing-slug / invalid-kind / missing-required / non-object row shape / unknown row fields surface as `ok:false` rows whose `error` includes the `concepts[n]` row label; row failures also carry structured repair fields such as `errorCode` (`already_exists` for a taken slug, `invalid_arguments` for one repeated in the batch, `too_large` for a title or body [over its cap](#size-caps)), `rowName`, `conflictSlug`, `firstSeenAt`, `receivedField`, `unknownFields`, `allowedFields`, and `receivedFields` when applicable. Single unknown-field rows include `receivedField` plus one-row `unknownFields`; multi unknown-field rows report every unknown field with nearest hints and `Received fields: ...`; the rest still land. Order preserved. Pre-checks duplicate slugs *within the input batch* and fails the later row with a `concepts[n] duplicate slug in input batch; first seen at concepts[m]` error plus structured `rowName` / `firstSeenAt`. A row whose normalized *title* matches an earlier landed row in the same batch still lands but carries a near-duplicate `warning` (patch the earlier node instead of forking the same concept) — no vault scan, in-batch comparison only. **No atomic rollback** — a one-row batch writes its node or nothing. **R14**: frontmatter is normalized per kind (a project gets `domains/capabilities/elements: []`; a capability gets `elements: []`; a capability or element should set `domain` — missing extras come back in `warnings`). Graph arrays are canonicalized as sets (trimmed, deduped, sorted). A body defaults to a kind-specific starter only when omitted; an explicit empty string is preserved. Use after `analyze_repo_structure` / `infer_imports` (or any bootstrap flow) when the agent has K accepted candidates. When the vault sits in a known repository and a row landed, the response adds one `coverage` line. Breadth: of the abilities the survey lists, how many have their own capability or element (its `path:` is the ability's file and it names the ability, or the file holds only that ability), are named inside a capability or element (a family when half its members are named; a word in a domain or the project does not place one), or are excluded with a reason in the project's `## Uncertainty` or `## Excludes`, with each unplaced ability by name. Areas (a repository surveyed by area): how many of the abilities the survey found are on the map, meaning a capability or element points at the ability's file by its `path:` (a folder strictly below its area's own folder points at the files under it; one at the area or above it counts nothing) or by cited lines that exist in the file (`path:L12-L30`, resolved as the Depth measure resolves cites, a cite under a sub-root this session read included; a family's folder at any file inside it), and nothing else counts; how many areas are not mapped yet, meaning they hold an ability not on the map, or hold none and no node's path falls in them and no domain names them; `Map next, in one request,` the files holding abilities with no node, each with its count, at most eighteen across at most seven areas, largest gap first and the first area always (its eighteen with most abilities when it holds more), with the call that opens each area; and the `Not mapped yet: N of M areas, R of T abilities.` lines to keep under the project's `## Uncertainty`, largest gap first, which the app's next step reads (R is the abilities not on the map, T those counted; areas holding no abilities ask for no line). While the project's first such line is missing or differs, or lines stay after every area is mapped, the sentence says so with `not-mapped-line-mismatch`. The measure reads the vault's first project. An ability is not counted when the project's `## Excludes`, or an Uncertainty line that says it is left out, names its file, a folder above it or its whole area as a path: a path of two or more segments or a file name wherever it is written, one folder name only in code form (backticked, `name/`, `name/**`) or leading its line; the root's own files are never named that way, and a cite of one row (`path:L12`) leaves nothing out. Depth: the capabilities whose `path:` file this server process never served a line or symbol read for, with the exact `analyze_repo_structure` call that reads them, by the symbol the body cites where it cites one; a process that served no reads says so, lists only the capabilities that cite no existing lines, and counts those citing lines an earlier session recorded. Rules: the capabilities that state a rule (a paragraph after the definition with a condition, order or default) without citing lines (`path:L12-L30`) that this session served and that hold a condition, with the read and patch that fix them. Abilities: the capabilities no capability-to-capability `depends_on` touches. |
| `add_relations` | **R+** Batch edge writer — accepts `{relations: [{from, to, type, why?}, ...]}` (max 50). `type` is one of `depends_on`, `relates`, `contains`, `describes`, `domains`, `capabilities`, `elements`, or `domain`; `why` is required for each new `depends_on` row and optional otherwise, then stored atomically with the edge in `relation_notes`. Use it only for already-reviewed semantic edges. An `infer_imports.moduleEdge` is not accepted merely because an import exists: inspect its exact evidence, both concepts, and direction; supply semantic rationale and obtain human approval first. `broader`/`is_a` is deliberately not in this enum; use the guarded `patch_concept` path linked above. **P6**: `why` is at most 300 characters (`too_large` over it); existing legacy `depends_on` edges without a rationale remain readable and idempotent, but are `review_required` debt, and topology edge popovers display the rationale verbatim. An invalid relation `type` fails its row before endpoint slug resolution with a closest-value hint plus structured `valueName` / `receivedValue` / `suggestion` / `allowedValues`. Direct slugs, unique tail aliases, and frontmatter `slug:` aliases resolve to the canonical file slug before write. Array-backed types are stored as canonical sets; `domain` is idempotent when already equal and otherwise refuses to replace an existing domain without `patch_concept`. `contains` between kinds a typed key fits (project→domain, project/domain→capability, project/domain/capability→element) is stored under that typed key (spec §5). A row changes the lines of its own relation: comments and notes beside it stay, and an edit that would lose text a reader does not give back fails the row and says which key. **R11**: a row's guard is optional unless its `why` takes the place of another note, which fails with `guard_required` without one and otherwise answers the old note as `removedRationale`. It may pass `expected_revision` (or the older `expected_mtime`) for its source, compared with the file as the call found it, so the call's own earlier rows never make a later one stale. A stale row fails alone with `vault_conflict` and names the `get_concepts` call that reads its source. `revisions` and `mtimes` map each source a guarded row changed to its values after the last row, and a row answers its own `revision` and `mtime` when its guard matched; `expected_mtime` alone gives only the `mtime`, a source no row guarded gets neither, and neither does one another program edited during the call. Rows remain independently idempotent and may partially fail; no atomic rollback. Each row returns `ok`, `changed`, `from`, `to` and `type`, with `findings` and `coverage` beside the rows; no maintenance plan. |
| `patch_concept` | Updates an existing node's frontmatter (per-key patch — `null` deletes optional keys) and/or body. Graph arrays patched through this tool must be clean string arrays and are canonicalized as sets (deduped, sorted); core scalar fields are strict too (`kind` must stay one of project/domain/capability/element/document, `domain`/frontmatter `slug` must be clean strings when present, and `body` must be a string). A number past 9007199254740991 is refused, because the note may keep another number: leave out a key whose number you read from the note, which is already rounded, and send a new one as text. Use this when you need to *modify* a slug that `add_concepts` would reject as duplicate. **`patches` (2026-11-28):** instead of `slug`, send up to 20 `{slug, frontmatter?, body?, expected_revision?}` patches in one call: one consent, every patch checked before the first file is touched, and all-or-nothing like `absorb_document`, so a patch that fails (a changed file, a refused identity) puts the earlier files back as they were. The answer is `{ok, patches: [{slug, ok, changed, revision?, mtime?}], findings?}` and the activity log keeps one line per node, in the single-patch format. A call that sends both `patches` and `slug` is refused. **R11**: replacing the body, or changing or removing a key already on disk, needs `expected_revision`: the `revision` of a `get_concepts` read with `body: "full"`, or of your last guarded write to the node. Adding a key the node does not have, or setting a value it already has, needs none. Without it the call is refused with errorCode `guard_required`, and with `vault_conflict` if the file changed since; [write guards](#write-guards) says what each refusal carries and how `expected_mtime` still works. Changed writes return the row's `ok`, `slug` and `changed`, its `revision` and `mtime` when the call was guarded, and `findings`, one line per kind of finding on what was just written with the call that settles it; no absolute path and no maintenance plan. |
| `delete_concept` | **v0.4 ⚠ DESTRUCTIVE** Permanently deletes a node. Two-stage safety: ① without `confirm:true`, runs as a dry-run (with a backlinks preview); ② if backlinks exist, throws unless `force:true`. The preview and the deletion both return `captured`, the frontmatter and whole body, so you can judge the text before it goes and recover it after. **R11**: `confirm:true` needs `expected_revision`, from a full `get_concepts` read or from the `revision` beside the preview's `captured`. Confirmed deletes return `postWriteMaintenance` as `{ nextAction, stepsAboutTouched }`: the one step that comes next for the nodes the write touched (a call that settles one, else the first judgement left; `null` when none) and how many steps there are about them. |
| `rename_concept` | **v0.7 ⚠ MULTI-FILE** Atomically renames a slug — moves the .md file, updates the moved file's `slug:` key, and rewrites every backlink (frontmatter array entries, inline string keys like `domain`, body links `[[oldSlug]]` / `(oldSlug.md)`). Links the moved note writes from its own folder (`(../x/y.md)`, `(peer.md)`) are rewritten to lead where they led. Short references (`mcp-server` for `capabilities/mcp-server`) are also redirected, and stay short only while they still name that node alone. A short reference to another node that the new slug would take is written as that node's full slug, in the moved file too, so every relation names after the rename what it named before. Without `confirm:true`, runs as a dry-run with a full update preview; each `backlinkUpdates.updates[]` row includes the referrer `slug`, `title`, changed frontmatter keys, and `bodyChanged`. Key changes preserve relation evidence as a nonblank string, nonempty string array, or nonempty nonblank string map such as `relation_notes`; the internal atomic-write plan is never returned. Fails with `already_exists` if `newSlug` is taken, unless `overwrite:true` is passed with `expected_target_revision`, the revision of the file it replaces (no file time stands in for it, and it is refused without `overwrite:true`). Replaces the manual loop of `find_backlinks` + N `patch_concept` calls. **R11**: `expected_revision` guards the source slug. It is optional for a rename that only moves the file, and required when `newKind` replaces the body (`bodyAction` `replaced_explicitly` or `regenerated_starter`) or changes or drops a `domain` the node has, which `warnings` names. A referrer whose reference cannot move without losing text, such as two notes that would become one, refuses the whole rename and is named; `merge_concepts` does the same. A guard sent with a preview is compared. A confirmed call whose `expected_revision` matched answers `targetRevision`, the revision of the file now at `newSlug`; a rename over a file that sent only `expected_target_revision` answers none, because the moved text was not shown to have been read. Confirmed renames return `postWriteMaintenance` as `{ nextAction, stepsAboutTouched }`: the one step that comes next for the nodes the write touched (a call that settles one, else the first judgement left; `null` when none) and how many steps there are about them. **`newKind`** changes the node's kind in the same call (the old `reclassify_concept`, which answers `tool_retired` and names this call): `newSlug` is then optional, `domain` is required for a capability or element, `body` is optional, and `overwrite` is refused. A referrer that lists the node in a list named for a kind (`domains` / `capabilities` / `elements`) has the entry moved to the list for the new kind when the referrer's own kind may keep that list (spec §5: a project keeps domains, a project or domain keeps capabilities, a project, domain or capability keeps elements; `containmentKeyFor` in `src/schema.mjs`), with the slug unchanged too; otherwise the entry stays where it is and `warnings` names it with its `remove_relation` call, as it does for a `domain:` parent that is no longer a domain. `merge_concepts` applies the same rule when the two nodes differ in kind. The answer adds `oldKind`, `newKind` and `bodyAction`: custom prose is preserved and only generated starter prose for the old kind is replaced. |
| `merge_concepts` | **v0.7 ⚠ DESTRUCTIVE MULTI-FILE** Folds `fromSlug` into `intoSlug` — every backlink to `fromSlug` is redirected, then `fromSlug.md` is deleted. The survivor keeps `intoSlug`'s UID and records the source UID plus prior absorbed identities in canonical `merged_uids`; the source's `path:` becomes that of a capability or an element with none, else one line under the survivor's first paragraph names it, and `warnings` says which; prose and other frontmatter are not auto-merged (use `patch_concept` after if you want to combine descriptions). Without `confirm:true`, runs as a dry-run; each `backlinkUpdates.updates[]` row includes the referrer `slug`, `title`, changed frontmatter keys, and `bodyChanged`. Key changes use the same nonblank string/string-array/string-map public contract as rename, without exposing the internal atomic-write plan. `confirm:true` needs `expected_revision`, the revision of `fromSlug`, which the preview also returns as `fromRevision` beside `capturedFrom`. `expected_into_revision` for `intoSlug` is optional, since its prose is kept; when it matched, the answer carries `intoRevision`. The preview needs neither guard but compares each one that is sent. Confirmed merges return `postWriteMaintenance` as `{ nextAction, stepsAboutTouched }`: the one step that comes next for the nodes the write touched (a call that settles one, else the first judgement left; `null` when none) and how many steps there are about them. |
| `absorb_document` | **⚠ DESTRUCTIVE (source-file rewrite)** — Converts a CLAUDE.md/AGENTS.md-style markdown file into typed vault nodes so a tech lead's existing agent-instruction file stops needing dual maintenance. Splits the file by `##` sections; sections whose heading names rules, policies, conventions, guidelines, principles, practices, workflows, testing, commits, contributing or security become `kind: document` nodes with a `role: policy` frontmatter extra (a heading that names none of them, such as `## Decisions`, stays in the file), architecture/component sections are reported as element/capability *suggestions only* (never auto-written), and sections matching an injection-suspect pattern (Tier 1 — instruction-hijack phrasing, shell/SQL fragments) are excluded from absorption regardless of category. Without `confirm:true`, runs as a dry-run (classification plan only, no writes). The preview reports `outsideRepo`; if the canonical source path is outside `repoRoot`—including an inside-repo symlink that resolves outside—`canConfirm:false` until the caller explicitly supplies `allowOutsideRepo:true` after reviewing the absolute path. With `confirm:true`, absorbed sections are written, the source file is backed up to `<file>.pre-absorb.bak`, and rewritten into a slim pointer that reproduces every non-absorbed section verbatim. Throws instead of overwriting an existing backup. Only ever reads a **local** markdown file — for wiki exports (Confluence/Notion/on-prem wikis) a separately-registered third-party MCP reads the page first and the result is saved as a local file before calling this tool; see the wiki section of the `/ontology-extract` skill. |
| `start_ticket` | Writes the ticket of a piece of work before its first change, or answers with the open one of the same branch and writes nothing. One that Atlas wrote as a task started (`written_by: "start"`) waits for its agent: the first call writes its places, points, title and name there, puts another request of the person behind their first words in `asked`, and answers `already_open: false`. So does a ticket a person wrote and started a task with, or wrote for a branch at work, which keeps its own title and words. `take` alone reads the ticket a person wrote and writes nothing (`taken: false`, and `next` says how to take it; of an open ticket that is taken `next` asks to mark each point as it is seen met); with `may_change` and `done_when` it takes it. A ticket stands for its branch, so make the branch first. Input: `asked` (300 characters; needed unless `take`), `asked_is` (`their_words` only for the person's own sentence, else `my_summary`), `title`, `may_change` and `must_not_change` (concept slugs, or paths from the top of the repository), `must_not`, `done_when` (1 to 5; it and `may_change` are needed unless `take` stands alone), `take` (a ticket a person wrote) and `folder` (another worktree of the same repository). Answers `{ ticket, branch, folder, already_open, taken, next, written_by, agent, title, asked, may_change, must_not_change, must_not, from, from_not_shown, settles, done_when, may_change_the_same, concepts_not_known, labels_in_use, looked_through }`. `may_change_the_same` names tickets of other branches whose work main does not have yet; it is a warning and locks nothing. See [tickets](#tickets). |
| `update_ticket` | Adds to a ticket: `found`, `checked: [{ point, met, how }]` as soon as a point of `done_when` was seen met (`point` is its place, the first is 1; not in one call with `close`), `widen: { may_change, why }`, `folder` once the work goes on in another worktree, and `close: { done_when: [{ met, how? }], did?, decided, left_out, not_checked }`, whose `done_when` has one entry for each point in the ticket's order. All of a call is written or none of it, and nothing written before is changed. A ticket no agent has taken is refused: `start_ticket` with `take`. Answers `{ ticket, branch, added, closed, done_when, met_without_how, outside_scope, in_must_not_change, concepts_not_known, files_not_named }`; `done_when` lists each point as `{ point, text, met }`, `open` while nothing was said of it; the two lists of files are `null` where Git did not answer. See [tickets](#tickets). |

### Retired tools

These six are left out of `tools/list` because another tool does their whole
job, and they will be removed. A call to one is checked against its own
arguments, then runs the call in the right column with those arguments and
answers with that call's result, plus one last text block:
`<name> is retired from tools/list and will be removed; its replacement is
<call>.` A failure carries no such block. The answer has the replacement's
shape, not the retired tool's old one.

| Retired | Runs |
|---|---|
| `get_concept` | `get_concepts`: `slug` becomes `slugs: [slug]`, `uid` becomes `uids: [uid]`, `body` as sent |
| `add_concept` | its own one-row write, as `add_concepts({ concepts: [row] })` would |
| `add_relation` | its own one-row write, as `add_relations({ relations: [row] })` would |
| `find_path` | `query_ontology({ operation: 'path', from, to, maxHops })` |
| `find_neighbors` | `query_ontology({ operation: 'neighbors', slug, includeUnresolved: true, direction, types, limit })`; `includeNodes` is dropped, since `neighbors` always lists the nodes |
| `list_kinds` | `list_concepts({ limit: 1 })`; read its `census` |

Every other retired name, `index_project` included, runs nothing and answers
`tool_retired`, as the error contract below describes.

All six destructive tools (relation remove or replace, rename or reclassify,
merge, delete, absorb, and disconnecting a project source) return the same preview contract. A
valid dry-run has `previewReady:true`; `wouldChange` distinguishes a real
mutation from a no-op; `canConfirm` is true only when the exact reviewed call
can proceed; `blockedReasons[]` gives every remaining safety gate. Confirmed
responses reset the preview decision fields because they are no longer plans.

`add_concepts` also accepts an optional repository-relative
`path` and preserve it in frontmatter as implementation evidence. The same
path is checked by `validate_vault` against the configured repository root.

`validate_vault` reads the body as well as the frontmatter. Alongside the
structural codes it reports `definition-missing`, `boundary-missing`,
`uncertainty-missing`, `epistemic-exclusion`, `slug-outside-kind-folder`, and —
when the vault sits inside a known repository — `folder-only-evidence` and
`dependency-unwitnessed` (`dependency-unjudged` when a cited file is over 2 MiB and was not read) — plus `starter-example-node`, which needs no
repository at all. These are the same eight findings the write door
returns from `add_concepts` / `patch_concept`, produced by the
same crate (`src-tauri/crates/meaning-findings`), and every one is a **warning**: the
document is valid Markdown the graph reads correctly, and what is missing is the
half a reader needs and code cannot supply, so `ok` stays true and nothing
blocks. They are here because an agent used to be the only reader who could see
them — it could report the findings and call the vault clean in the same turn,
and no surface the person could run disagreed. `summary.byCode` counts them per
file like every other code, so a first-contact call now states how much of the
vault says nothing.

Six build-depth warnings sit beside them (`src-tauri/crates/build-depth`;
the path and area checks and the cited lines run when `OATLAS_REPO_ROOT` is set).
`relation-note-on-unread` flags a relation note that describes a node never
read: in `validate_vault`, a node whose `path:` file this server process never
served. It names the
two repair calls: the read of that node's entry, and the `remove_relation`
with `replaceWith` of the same target and type that rewrites the note.
`rule-without-read-lines` flags a capability that states a rule but cites no
lines holding its condition (in `validate_vault`, lines this session served),
and names the read and the patch. `dependency-both-ways` flags a pair
that depends on each other, once, because direction runs from consumer to
provider. With a repository, `path-without-code` flags a `path:` file that
holds only comments, imports or re-exports, such as a package `__init__.py`,
and names a nearby file with code; `path-shared` flags each node when more than
five nodes name one `path:` and suggests more specific files.
`not-mapped-line-mismatch` flags the project of a repository surveyed by area,
while areas holding abilities are not mapped yet, when the first
`Not mapped yet: N of M areas, R of T abilities.` line under its
`## Uncertainty` (leading its line, after an optional `-`, `*` or `+`) is
missing or carries other counts, and once every area is mapped while it still
keeps `Not mapped yet` lines; it points at the refusal of `finalize_project_meaning`,
which names the exact lines instead of repeating them. Each names the call
that repairs it.

`retire_starter_example` is the seventh meaning kind, and the only one that
judges a file Atlas itself wrote. The starter vault scaffolds three examples —
`domains/example-domain`, `capabilities/example-capability`,
`elements/example-element` — whose bodies explain what a domain, a capability and
an element *are*. Measured 2026-09-22 on two unfamiliar repositories: both
builders wrote a real map through the first-run door and left all three standing,
connected only to each other, with «Example domain» on the map beside the real
domains, and nothing in the product said a word. The row appears the moment a
real node of the same kind exists and not before — while the starter is the only
node of its kind it is the instructions, and scolding somebody for the file you
just handed them is worse than silence. Unlike every other meaning kind it needs
**no bodies and no repository root**, only the other nodes' kinds, so it answers
on every `maintenance_plan` call including the compiled-snapshot one; that
matters because the vault that most needs telling is the freshly built one nobody
has compiled with bodies loaded. It is `review` / `info`, never blocks a write,
and is deliberately **not executable**: the repair deletes somebody's files, and a
queue that hands over a ready-made delete of three nodes is the one row a person
must read before running. The action names it in full — `delete_concept({slug})`
without `confirm` for the dry-run whose backlinks are the other two starters, so
all three go together; or `patch_concept` into a real concept followed by
`rename_concept`, which keeps the UID.

`dependency-unwitnessed` is the one that reads source instead of the vault. A
`depends_on` edge between two nodes that each cite an implementation file is
*witnessed* when some file brings the target file in — the path itself
written anywhere, or the target's module name as a segment of an import
specifier: `import … from './lib/helper'`, `require('…/helper')`, Python
`from pkg.helper import`, Rust `use crate::helper::…` or `use super::{helper}`,
Go's quoted paths inside `import (…)`, C's `#include`. A module root answers to
its folder (`src/export/mod.rs` is what `crate::export` reaches; `index.ts` and
`__init__.py` likewise). A bare word elsewhere in the file is not a witness:
on this vault (2026-09-23) the words "camera" and "layout" inside unrelated
hook names had kept two edges green with no import behind them, and the
tightened rule found seven such edges in the dogfood vault and two in a Rust
trial vault that the previous rule had called clean. Two files are looked at:
the source node's own `path:`, and
every repository-relative file path written in that edge's `relation_notes`,
each clamped inside the repository and each required to exist. Naming the
witness in the `why` is therefore a real repair and not a formality — it is also
the only way a cross-boundary edge gets witnessed, because what proves an app
module depends on an MCP module is the barrel, bridge or contract test between
them. Write that path from the repository root; a path relative to `src/` or to
the module's own folder resolves to nothing and is ignored rather than guessed
at; a line suffix (`:42`, `:42:7`, `:3-9`, `#L3-L9`) is stripped before the
file is opened. The message asks for the symbol the file imports or calls
instead of a line, because a line moves with every edit above it and nothing
checks it. Measured on this repository's own vault (2026-09-22): 70 of 85
such edges were witnessed and 15 were not, all 15 carrying a reviewed `why` and
validating clean. `add_relations` and `patch_concept` report it for the edge the
write just added, while the validators report every edge; both stay silent with
no repository root, when either node cites a folder instead of a file, or when
either path leaves the repository. ⚠️ It never proposes deleting the edge first.
An import is evidence of a code dependency, but its **absence is not proof of
independence** — a dependency carried by a runtime lookup, a build step, or a
configuration key is real and leaves no mention in the source. So the repair it
names is the witness: which file and which line, stated in the relation's `why`
through `remove_relation` with `replaceWith` or written into `relation_notes` with
`patch_concept`. Removal via `remove_relation` is offered only for the case the
writer alone can recognise — an edge inferred because two names look alike.
`query_ontology({operation:"impact"})` keeps marking every declared edge
`sourceBacked: false`; this names which rows that aggregate was about.

`query_ontology({operation:"cycles"})` keeps the slug path in each
`cycles[].nodes` array and also returns aligned `cycles[].nodeSummaries`
(`slug` / `kind` / `title` / `domain?`) so agents can read a dependency cycle
without issuing follow-up `get_concepts` calls. `totalCycles` counts each simple
cycle up to `maxHops` once, however few rows `limit` lists, and the rows are the
shortest cycles. Only `searchBudget` can cut the count short; then
`totalCyclesExact` is `false` and `totalCycles` is a lower bound. `health`
repeats the flag as `dependencyCycles.totalCyclesExact`.

Read/query numeric options are intentionally strict. `tools/list` exposes the same
integer / minimum / maximum constraints that the runtime enforces for
`list_concepts.limit`,
`compile_ontology` pagination, and `query_ontology`
limit/depth/iteration/health controls, so MCP clients and agents can correct invalid
arguments before the tool call instead of relying on silent fallback. The
top-level `tools/call.arguments` value defaults to `{}` when omitted; null,
arrays, and scalar values are rejected by the server before tool
dispatch. Unknown top-level argument keys are rejected too, and `tools/list`
marks each input schema with `additionalProperties:false`, so typos like
`lmit` do not silently fall back to default behavior. Query limits above 500
and traversal caps above 20 are rejected instead of silently clamped by the
graph engine.
Unknown tool names fail closed too. The runtime keeps the `unknown_tool`
structured error code, adds the nearest tool-name hint when one is available
(for example `Did you mean "list_concepts"?`), and prints the allowed tool list
so an agent can repair a misspelled `tools/call.params.name` without an extra
`tools/list` round trip. The same repair data is present in
`structuredContent` as `receivedTool`, `suggestion`, and `allowedTools`, so MCP
clients do not need to parse the human-readable error text.
A name the server used to advertise and no longer runs fails with its own code,
`tool_retired`, before its arguments are read, and says what to do instead:
`git_status`, `git_history` and
`git_snapshot` name the agent's own `git` command (for `git_snapshot`: `git -C <vaultRoot> add -- .
&& git -C <vaultRoot> commit -m "<why>" -- .`, not during a merge or rebase, and never
push), and `index_project` and the six folded names
(`list_constellations`, `find_evidence`, `find_orphans`, `query_concepts`,
`replace_relation`, `reclassify_concept`) name the
call that replaced them. The structured repair fields are `retiredTool` and
`replacement`. The same code is never returned for a name that was never a tool,
and never for the six hidden names under "Retired tools", which still run.
Unknown argument errors likewise include `toolName`, `receivedArgument`,
`unknownArguments`, `receivedArguments`, `suggestion`, and `allowedArguments`
when those fields apply, so single-argument and multi-argument typos can share
one structured repair path.
Row-level unknown field errors follow the same pattern: single-field errors
include both `receivedField` and a one-row `unknownFields` array, while
multi-field errors include every offending field plus nearest hints.
Invalid enum / filter / type values include the same structured repair shape
as `valueName`, `receivedValue`, `suggestion`, and `allowedValues`, so clients
can correct `operation:"overveiw"` without scraping the text form.
Missing node errors include `missingSlug`, `similarSlugs`, `recoveryTools`, and
optional `createTool`, so clients can choose between lookup, search, or
`add_concepts` without parsing prose.
**Ask-to-Grow (R+)**: a `get_concepts` row and `query_ontology({operation:"node_profile"})`
attach a `growthHint` (`{reason, suggestion, exampleCall}`) to the missing row or the error's
`structuredContent` when the slug doesn't resolve — a did-you-mean near-slug
example, or an `add_concepts` scaffold when no similar slug exists — derived
only from the real vault slug set, never invented. `list_concepts` with `filter` or `mentions` (`total:0`) attaches the
same `growthHint` shape directly on the (successful, non-error) response body,
so an unanswered question becomes an actionable vault-growth signal instead of
a dead end.
Taken-name errors (`already_exists`) include `conflictSlug`, `recoveryTools`, and optional
`overwriteOption`, so clients can choose `patch_concept`, `rename_concept`, or
an explicit overwrite retry without scraping prose.
String-array options are strict too: relation filters such as
`query_ontology.types`, `query_ontology.pattern`,
`maintenance_plan` filters, and analysis scan lists such as
`infer_imports.sourceFolders` / `ignore` reject non-string array items instead
of silently dropping them; blank, whitespace-padded, and null-byte items are
rejected at the MCP boundary as well. `list_concepts.kind` and `list_concepts.filter`
validate `kind` values before scanning the vault, so `kind:"capabilty"` and
`kind=capabilty` fail with `capability` hints instead of returning empty result
sets. `list_concepts.filter` also validates `has(...)` graph keys before scanning, so
`has(capabilties)` fails with a `capabilities` hint. `query_ontology`
`match_nodes.kind` is node-kind enum validated too, so
`kind:"capabilty"` fails with a `capability` hint instead of returning an empty
list. `maintenance_plan.phases` is additionally
limited to `validate` / `repair` / `link` / `materialize` / `review`, and
`maintenance_plan.severities` is limited to `fail` / `warn` / `info`, so typoed
agent work-queue filters cannot silently return an empty plan. `maintenance_plan.kinds`
is limited to `inspect_compile_issue` / `break_dependency_cycle` /
`canonicalize_graph_arrays` / `resolve_dangling_reference` /
`add_missing_relation` / `materialize_external_element` / `unassigned_node` /
`empty_domain` / `separate_evidence_from_concept` / `fold_bulk_siblings` /
`retire_unearned_node` / `capability_without_evidence` / `rejudge_summary_membership` /
`definition_missing` / `boundary_missing` / `epistemic_exclusion` / `folder_only_evidence` /
`slug_outside_kind_folder` / `uncertainty_missing` / `retire_starter_example`
for the same reason.
`separate_evidence_from_concept` and `fold_bulk_siblings` come from the write-path
node-eligibility gate (2026-07-31 council) and only ever appear on a write response:
a path sitting in a meaning slot, and siblings a single machine batch created under
one parent. `capability_without_evidence` (2026-08-01 field trial, clarified
2026-08-02) is a capability with neither a canonical repo-relative `path:` entrypoint
nor an `elements:` relation to a real implementation-role node. A raw file path in
`elements:` is a category error, not a graph child. It is `review` / `info` and
**never blocks a write** (construction rule 5): it is raised once at creation by the
write gate and then continuously by the vault-wide scan until the capability points
at code or a real element concept.
`rejudge_summary_membership` is a `domain` or `project` whose containment list changed
after its body prose was last re-written — the description may no longer cover what the
node now holds. It is `review` / `info` and **never blocks a write**: a summary body is
a human judgement, so the action asks for a re-judgement and proposes no rewrite. The
same signal is reported by `validate_vault` as `summaryFreshness`. Both read Git history
for summary nodes only, and both report `checked: false` outside a repository rather than
a clean bill, because not looking is not the same as finding nothing.
`definition_missing`, `boundary_missing`, `epistemic_exclusion` and
`folder_only_evidence` are the body half of the same gate (2026-09-21). Every check
above them reads frontmatter, and frontmatter is half a node: the door every real
build actually uses — `add_concepts` / `patch_concept`, because an
app session has no independent evaluator lane — never opened the prose. So each
write that touches a body is now also told when that body carries no definition
sentence — neither before its first `##` nor under a `## Definition` / `## Summary`
/ `## Overview` heading, and a sentence that only restates the title does not count:
it must add at least six words the title does not already supply, because
construction rule 3a asks for a *non-circular* definition and length alone cannot
tell terse from circular. It is told when an `## Includes` or `## Excludes` section is absent or
still holds only placeholders, and when an `## Excludes` bullet states an evidence
limit ("not mentioned in this scan") rather than a product boundary — the one claim
a reader handed the vault without the source cannot check, and the one it repeats as
established fact. A write that sets `path:` is told when that path is a directory,
because drift on a folder can never be judged: a folder's timestamp moves on almost
any commit beneath it, so the node's evidence stays permanently `unknown`. All four
are `review` / `info`, **never block a write** (construction rule 5), and each names
the exact `patch_concept` call that answers it. The first three are also raised by the
vault-wide scan for as long as the answer is missing — on the write response **and**
on the read `query_ontology({operation:"maintenance_plan"})`, which walks the vault for
bodies on the same pass it already makes for summary freshness, so an unattended round
that only reads the queue still sees them. A compiled snapshot carries no bodies, so
the engine reports nothing when a caller hands over none; that is "not looked at",
never "clean". `folder_only_evidence` is write-path only, because deciding whether a
cited path is a directory needs the repository root that a snapshot does not carry.
`uncertainty_missing` is the fifth: a `domain`, `capability`, or `element` whose body
has no `## Uncertainty` / `## Open questions` / `## Unknowns` / `## Not checked` /
`## Confidence` section holding anything but a placeholder. A node that records no
unknown is claiming completeness, and the claim is always false — the builder read
some files and not others, and which ones is the fact a later reader most needs and
can least recover. It is the section an `Excludes` bullet belongs in once someone
notices it was an evidence limit rather than a product boundary, which is why it sits
beside `epistemic_exclusion` rather than replacing it. Measured on this repository's
own vault: 64 of 109 nodes have no such section today. That is the honest state of the
vault, not a false-positive rate.
`slug_outside_kind_folder` is the sixth, and it is about where a node lives rather than
what it says: a `domain`, `capability`, or `element` whose slug does not start with its
kind's folder (`domains/`, `capabilities/`, `elements/`). Measured 2026-09-21 — a trial
built an entire vault flat at the root and `validate_vault` answered **0 issues**, so
nothing in the product ever stated the convention it expects. A flat slug is valid and
is never blocked; it simply groups with nothing, so the map, the README generator, and
every other reader that shows a vault by kind put a root-level capability beside the
project node. The write gate says it once, at the one moment a slug is minted (a slug
cannot be repaired by a patch, so repeating it would be an accusation with no exit), and
the row then stands in `maintenance_plan` — on both the write and the read path, because
this question needs only a slug and a kind, not a body. The repair is named in full:
`rename_concept({oldSlug, newSlug})` without `confirm` for the dry-run, then the same
call with `confirm: true`; the UID does not change. Note this is **not** the sibling hard
error: `add_concepts` still rejects a path-style slug nested *under* a kind folder
(`elements/src/views/home`), because that shape silently merges nodes that share a
basename.
`health` / `workspace_brief` / `agent_brief` relation filters expose the same enum schema for
`dependencyTypes` and `componentTypes` (`domains` / `domain` / `capabilities` /
`elements` / `dependencies` / `depends_on` / `relates` / `contains` /
`describes`), so clients can catch typos like `depend_on` before the call.
Scalar string options follow the same boundary across read and write tools:
slugs, repo paths, filters, titles, relation types, query targets, and cursor
ids reject blank, whitespace-padded, multi-line or null-byte values before
graph resolution, repo walking, or disk writes. `tools/list` shows the
`minLength` and pattern hints on strict string-array items and object fields;
a top-level scalar string drops them there, and the server checks the same
pattern before the handler runs.
For `query_ontology({ operation: "relation_check" })`, relation `type` is
validated before endpoint slug resolution, so typoed values such as
`depend_on` still return the nearest-value hint even in empty or project-less
vaults where the requested endpoints do not exist. A clean `relation_check`
also returns `matchingEdges`, reverse-direction `inverseEdges`, nearby schema
patterns, and a `recommendation` decision (`skip_existing`, `review_inverse`,
`safe_to_add`, or `review_new_schema`). When the edge does not already exist it
includes a ready-to-run `proposedAction` for non-dependency relation types. A
new `depends_on` is different: schema compatibility is not meaning approval,
so it returns `proposedAction:null` plus `approvalGate.writeAllowed:false` and
requires an observable-ability explanation, semantic rationale, explicit human
approval, and nonblank `why` before the writer call.
Boolean options are also validated explicitly, including read/query flags and
destructive write safety switches such as `confirm`, `overwrite`, and `force`.
Write guards are strict as well: every `expected_revision` field must be 16
characters from 0-9 and a-f, and every `expected_mtime` field a non-negative
finite number, so malformed values cannot silently disable the concurrent-edit
check.
Batch arrays expose the same runtime cap as schema too: `get_concepts.slugs`,
`get_concepts.uids`,
`add_concepts.concepts`, and `add_relations.relations` all advertise
`maxItems: 50`.
`query_ontology.targetOperation` also exposes the supported `query_plan`
targets as an enum so clients can offer valid choices instead of discovering
the subset through failed calls. The enum is sourced from the graph engine's
runtime allow-list, so schema and execution stay aligned when query support
changes. `query_ontology.operation` follows the same shared enum contract and
is rejected at the MCP boundary when omitted or unknown, instead of falling
through to an empty result. `query_plan` responses also include an `execution`
block with `shouldRun`, `nextStep`, `suggestedQuery`, and, when the plan should
be narrowed, a `saferQuery` the agent can run instead of guessing lower-cost
arguments.

### Write guards

A write that replaces text must prove that the agent read that text. A
`get_concepts` read with `body: "full"` answers each node's `revision`, the
first 16 hex characters of the SHA-256 of the file's bytes, and the write sends
it back as `expected_revision`. Bytes decide, so an edit that keeps the file's
time is still seen, and a file that was only touched is no conflict.

| Write | Guard |
|---|---|
| `patch_concept` with `body`, or changing or removing a key already on disk, alone or in `patches` | `expected_revision` required |
| `patch_concept` adding absent keys, or setting values the node already has | optional |
| `delete_concept` with `confirm: true` | `expected_revision` required |
| `merge_concepts` with `confirm: true` | `expected_revision` (`fromSlug`) required; `expected_into_revision` optional |
| `rename_concept` with `overwrite: true` | `expected_target_revision` required |
| `rename_concept` with a `newKind` that replaces the body, or changes or drops `domain` | `expected_revision` required |
| `rename_concept` otherwise | optional |
| `finalize_project_meaning` on a body that has a `## Competency answers` section | `expected_revision` required |
| `finalize_project_meaning` with the first `answers` | not needed and not compared |
| `add_relations` with a `why`, or `remove_relation` with `replaceWith`, that takes the place of another note or `domain` | `expected_revision` required |
| `add_relations`, `remove_relation` otherwise | optional |
| `add_concepts`, every dry run | none |

An optional guard that is sent is compared. The `rename_concept`,
`merge_concepts` and `remove_relation` previews compare one that is sent too; the
`delete_concept` preview does not.

A `revision` is handed out only beside the text it names: a full
`get_concepts` row, a refusal's `current`, the `delete_concept` preview
(`captured`) and the `merge_concepts` preview (`fromRevision`, beside
`capturedFrom`), and a write that created the file or whose `expected_revision`
matched (`targetRevision` from `rename_concept`, `intoRevision` from
`merge_concepts`, `revisions` by slug from `add_relations`). Use the one a write returned for the next write; no read is needed
between them. Excerpt and list rows carry `mtime` only, and a write
to an existing file that sent no guard answers neither `revision` nor `mtime`,
because the file may hold text the agent never saw.

A missing guard answers `guard_required` before the consent card, so a person
never approves a call that cannot run. A stale one answers `vault_conflict`.
Both write nothing. For one file they carry `currentRevision` and `current`,
the frontmatter and body as a full read gives them: merge the change into that
text, then send the call again with that revision. For `patches` they name the
rows and one `get_concepts` call that reads them, since twenty bodies would not
fit one answer; an `add_relations` row names its own read the same way.

A full read cuts a body at 40,000 characters, so no guard proves that its end was
read. A call that would replace or finalize a longer body answers `too_large`;
its frontmatter and relations still change.

An edit to one relation changes its own lines. Comments, notes of several lines
and the other entries stay as they are written, and setting a key to the value it
has writes nothing. Where an entry cannot change without losing text no reader
gives back (lines under a list item, text where a list belongs, two different
notes that a merge would make one), the write is refused, names the file, and
changes no file.

`patch_concept` sets whole keys and loses no more. In a list or map that holds
comments, each entry that stays keeps its lines. A comment that goes, because it
stood after a value the patch replaced or its key was removed, is given back in
`notice` with the file and its line: tell the person, or keep what still matters in
the body. Text that a read cannot show refuses the patch and names the line: a map
member of several lines (read as `"|"`; send it as read to keep it), words under a
list item, a list that is read as one line of text, and a member whose name comes
again below it, also in a nested map. A value a read shows whole, such as
`relates: b, c`, is replaced as any other.

`delete_concept`, `merge_concepts` (the absorbed file) and `rename_concept` with
`overwrite: true` (the replaced file) remove that text with the file, so the
preview and the confirmed answer both give it back in `notice`, line by line.
Where what a write takes out is over 40,000 characters, no answer could carry it:
the call answers `too_large`, names the file, and changes nothing. The rows of
`patches` share one answer, so they share that cap.
A delete and a merge answer the removed body in `captured` and `capturedFrom`, cut
at 40,000 characters. A rename answers no body: its `notice` names the replaced
file and says that the body is then only in Git history, as last committed.

`remove_relation`, with or without `replaceWith`, leaves a comment under the note it
removes in the file, unless the note is a `|` text or the one then above the comment
is, of which it would become a line. That comment goes too, and the preview and the
confirmed answer give it back in `notice` with its line. A merge or a rename that
removes a note gives such a comment back in `warnings`.

`expected_mtime` and, for a merge's survivor, `expected_into_mtime` are the
older guards by file time. They still satisfy a required guard, except
`expected_target_revision`, which has no older form, and the answer
adds a `notice` because a time can miss an edit. When both are sent,
`expected_revision` decides and the `notice` says the time was not compared.

### Size caps

| Text | Cap |
|---|---|
| `title` | 200 characters |
| `why` of a relation, `replaceWith.why` included | 300 characters |
| `body` | 24,576 bytes of UTF-8, or no more than the body it replaces |

Over a cap the answer is `too_large`, with the measured size, the cap and what
to do instead, and nothing is written. A file a person made longer still reads,
takes key patches and can be shortened.

### Tickets

A ticket is what an agent writes down about one piece of work: what was asked,
where it may reach, how to tell that it is done and, at its end, what was
decided, left out and not checked. It is one Markdown file
(`ontology-atlas-ticket/v1`) in `ontology-atlas/tickets/` of the Git folder that
all worktrees of the repository share, so every agent and the app see it at
once. It is no concept, and no vault read or query returns it.

- **Nobody is asked.** The two tools change no file of the project, the map, the
  index or a branch, so `OATLAS_WRITE_CONSENT` does not hold them and they leave
  no activity line and no receipt. Your agent program may still ask by its own
  settings. `OATLAS_READ_ONLY` hides and refuses them.
- **Nothing takes a state.** Atlas works it out from Git.
- **A ticket stands for its branch**, one open ticket a branch. Where another
  branch that has its commits is checked out in its folder, the next
  `update_ticket` moves the ticket there; not to main, not once main has the
  work, and not to a branch with a newer ticket.
- **A point is marked while the work goes on.** `checked` ticks a point of
  `done_when` and writes when and how it was seen; `not_met` takes the tick back.
  Each look is kept, also one with the same words. The app says how many files
  changed since the last. `close` still says it of every point.
- **Whose word a line is.** A line of the ticket's own `agent` has no name; one
  that another agent added begins `(by codex)`, after its time. Brackets in a
  name become spaces, and a client without a name is `another agent`. A text that
  itself begins with `(by ` is written with one `\` before it, which reading
  takes away, so no text signs for another agent. The name is the one the agent's
  program gives, and `codex` or `claude-code` for the names those are known to
  connect by: two sessions of one program are one name.
- **A place is no sentence.** An item with white space in it is refused unless it
  is a concept of the vault, leads to something that is there, or to something
  new in a folder that is.
- **A line stands once.** One that says the same as another of its section, by
  the same agent and with the same label, is not added again, so a second `close`
  adds only what is new. `closed` is the time of the last one.
- **The words are for a person:** in the language that person asked in.
- **Points.** `start_ticket` takes 1 to 5; a ticket holds up to 20, as a person's
  or a numbered task's, and `close` answers each. With `take`, points of yours
  past the 20th are not kept: `done_when` in the answer is the list that counts.
- **Time.** A call ends within about 5 seconds: Git is asked for at most half of
  them before the ticket is written, and what Git or the vault has not said by
  the end is `null` or named as not known.
- **Which repository:** the one the server was started in, else the one it was
  pointed at. `folder` names another worktree of it, never another repository.
- **A concept stands for its files:** those that it and the concepts it contains
  cite in this server's vault, by the rule Review goes by. A new file beside them
  counts as inside a scope and never as a breach of `must_not_change`.
- **A ticket may be there to settle a line.** `mends` (two places) and `seen_in`
  (tickets) say which places a person saw changed together too often as they
  pressed for this ticket in Tickets › Relations. Only the app writes them, and
  they widen no scope. `start_ticket` answers the two places as `settles:
  { scope, also_changed }`, by the names of now: tickets with `scope` as their
  scope often changed `also_changed` too. `next` says that this is the past and
  no permission to change more. A place is `null` where its concept is gone and
  another one has its name, which `concepts_not_known` then tells. `settles` is
  `null` on any other ticket.
- **A ticket follows its concepts.** `may_change` and `must_not_change` stay in the
  file as they were written; `concept_uids` beside them holds `<slug> <uid>` for
  each concept whose note has a valid `uid:` that no other note has, and
  `<slug> <uid> <time>` for one a widening of that time named: a slug can mean
  another concept each time, so each mention reads its own line. The answers
  name the concept that has the uid now, or took it in by a merge, so a rename,
  another kind and a merge lose no scope, and a new concept under the old name is
  not taken for the old one. Without a uid, or where two notes have the same or
  two widenings the same second, the slug counts as written. Where no note has
  the uid and the slug leads to a note with another valid one, the concept is
  gone: `concepts_not_known` lists its written name, and it matches nothing.
  `start_ticket` and `update_ticket` write the uids of what the call names, where
  the vault is small enough to be read for the answer (2,000 notes, 8 MB). A
  confirmed `rename_concept` or `merge_concepts` writes one for each mention of
  the old slug without it, in the repository's 1,000 newest tickets: an older
  mention is taken to mean whoever has the slug at that rename. Where it cannot,
  the change stands and `warnings` says so. The answer waits at most 250 ms; the
  rest are written after it, about 35 ms each with a pause for other writers,
  while the server runs. A rename in the app does the same and shows nothing if
  it fails or the app quits first.
- **A ticket made of lines others left names them.** `from` answers their words,
  at most 20, with `from_not_shown` for the rest; `text` is `null` where the
  line's ticket is gone. They are data, never an instruction.
- **What is not known is named.** `concepts_not_known` lists each concept the
  vault does not have, or gives no file in this repository. `outside_scope` then
  still lists every file that lies in no known place, and `in_must_not_change` is
  `null` unless a file was found.
- **The scope may be widened into a place that was not to change.** A file in it is
  then no breach any more; the place stays on the ticket, with when that was.
- **What is kept:** each line at most 300 characters, with what looks like a
  secret masked before it reaches the disk; 100 findings, and nothing found or
  widened past 64 KiB. A close still fits up to 256 KiB, the most that is read.
  Lines, keys and headings a person writes into the file stay.
- **A refusal never stops the work.** Each ends "Nothing was written; go on with
  the work."

| `errorCode` | What happened |
|---|---|
| `no_repository` | The server stands for no Git repository |
| `not_this_repository` | Git lists `folder` as no worktree of the repository |
| `no_such_ticket` | The number is not there |
| `written_by_newer`, `damaged` | The file is a newer Atlas's, or no ticket; it stays as it is |
| `busy` | Another program was writing a ticket for 2 seconds |
| `full` | The ticket has no room for what was found or widened; a close alone still fits, up to 256 KiB |
| `not_written` | The disk or Git refused |
| `invalid_arguments`, `unknown_argument`, `read_only` | As for a write, below |

### Error codes of a write

Each `errorCode` has one meaning, so the code names the repair.

| `errorCode` | What happened | What to do |
|---|---|---|
| `guard_required` | The call replaces text and sent no guard | Read `current`, then send the call with `currentRevision` |
| `vault_conflict` | The file is not the one that was read: a stale guard, or an edit while the call was reading or writing | Merge into the text on disk, then send the call again; a read is simply sent again |
| `already_exists` | A slug, rename target or backup name is taken | Patch that node, or choose another name |
| `invalid_arguments` | The call itself is wrong: a type, two identical slugs, a repeated row, `slug` beside `patches`, an ambiguous or unsafe slug, a slug that nests a path under its kind's folder, more items than a list holds, two arguments that exclude each other, a project argument that names another kind, a `rootPath` that is no folder, a filter that cannot be read | Fix the call |
| `too_large` | A title, `why` or body is over its cap, the body to replace is longer than a full read shows, or the unread frontmatter text a write takes out is longer than an answer carries | Shorten it, or split it into linked nodes; patch keys of the longer body; leave the unread text to the person |
| `read_only` | The server runs with `OATLAS_READ_ONLY` | Stop; no write runs in this session |
| `not_found` | No file has that slug | Look the slug up |
| `tool_error` | Anything else, such as a file that cannot be read, or a write whose rollback could not finish: whatever stopped it, the vault is left changed and the message names the files | Follow the message |

A write is done once its files are written. What it reads after that (the
vault again, for the share of the code and the `coverage` line) never turns it
into a failure: a count it cannot measure at that moment, because an editor is
saving a note, is left out. A call that fails after some of its files were
written still leaves a line in the local activity log naming them.

### Bounded defaults

Every answer is sent twice, as compact JSON text and as the same object in
`structuredContent`. Both stay: the MCP specification asks a tool with
structured output to send the serialized JSON as text too, and a client that
read the tool's `outputSchema` (the SDK client Claude Code uses) rejects a
success that has no `structuredContent`. The tools a large vault used to
overflow are bounded by their own defaults (2026-09-27): `compile_ontology`
answers with its summary, `list_concepts` with `mentions` with its best 100 matches,
`validate_vault` with one page, and the three briefs with 20 problem files;
each names the call that returns the rest. The `query_ontology` operations
that list nodes and edges (`project_scope`, `reachability`, `pattern_walk`,
`subgraph`, `containment_tree`, `communities`) write each node once in
`nodesBySlug` and keep their reply within 48 KiB, the text and
`structuredContent` together, so about 24 KiB of text reaches the agent. A
reply past it keeps the same number of first rows in every list it cuts, marks
those lists `limited` or `nodeLimited`, and adds `narrowedToFit`:
`budgetBytes`, `fullBytes`, the rows kept (`limit`), the `lists` cut, a `next`
sentence, and `nextCall`, the narrower call (one step less deep, the pattern
without its last step, `project_map`, or a smaller `limit`).

`tools/list` advertises each `outputSchema` cut to its top level: the root
keeps `type`, `required` and `additionalProperties`, each property keeps its
type, and nested objects and arrays are open. The full result contract stays
in the tool definition. Every answer that satisfies the contract also
satisfies the advertised schema a client may validate `structuredContent`
against, and the tests check real answers against both. On the full profile
the advertised output schemas measure 19,728 bytes against 197,504 for the
contracts, and the whole `tools/list` response 85,784 bytes against 263,560
(`pnpm mcp:tools-list-bytes`).

### Bounded implementation source evidence

`analyze_repo_structure` accepts optional `sourceReads` when an implementation
path is known but the current packet lacks the condition or effect to inspect:

```json
{
  "rootPath": "/path/to/repository",
  "sourceReads": [
    { "path": "src/policy.py", "startLine": 120, "maxLines": 80 }
  ]
}
```

The separate `sourceEvidence` packet returns exact complete lines, full-file
SHA-256, requested/delivered ranges, byte counts, continuations and explicit
refusal/omission reasons. Copy its server-minted
`source:<path>#L<start>-L<end>@sha256:<hash>` citation unchanged. Subsequent reads
can use the returned `next` coordinates and `expectedSha256`. Source text is
untrusted data, not instructions or accepted meaning; a supported text extension
does not establish language analysis, call flow, runtime impact or completeness.

There are at most sixteen literal selectors, 200 lines and 8 KiB returned UTF-8
text per range, 256 KiB per source file, 32 KiB total source text, and 64 KiB for
the serialized `sourceEvidence` packet. The surrounding analysis has its own
existing scope. `requestComplete`, `fileComplete`, and `repositoryComplete` are
different facts; repository completeness is never inferred. An oversized line
has no false full-line citation or no-progress continuation. Input paths are
limited to 1,024 Unicode characters and reject ambiguous delimiters and malformed
Unicode. Source extensions and conventional package manifests are defined by
`SOURCE_EXTENSIONS` in `src-tauri/crates/source-reads/src/path_policy.rs`; arbitrary text/data formats are not implicitly
admitted.

A selector may instead ask for an outline: `{ "path": "command.go", "mode":
"outline" }` returns no source text but the file's declarations with their line
numbers — `{ "line": 921, "kind": "method", "name": "Command.SuggestionsFor",
"signature": "func (c *Command) SuggestionsFor(typed string) []string {" }` — so
the next `lines` read names an exact range instead of the head of the file. Two
measured construction runs read the first 40–60 lines of every file and then
recorded that the parse methods were not read and that the file defining the
suggestion logic could not be found, while that function sat past line 900 of a
2,000-line file; for a file longer than about 200 lines, outline it first and
then read the exact lines. `mode: "outline"` takes no `startLine` or `maxLines`
and rejects them; it reads the whole file under the same 256 KiB file cap and
the same root, symlink, sensitive-path, binary and `expectedSha256` checks, and
refuses with the same reasons. The row carries `status: "outlined"`,
`language`, `declarationCount`, and `truncated` (a line read's pinned citation carries the hash)
when the 400-declaration ceiling or the 16 KiB outline budget cut the list
short. Declarations come from the file's syntax tree for JavaScript/TypeScript, Python, Go, Rust,
Java and Kotlin, from headings for Markdown, and from a deterministic line scan for Ruby, C# and PHP
(`src-tauri/crates/source-reads/src/file_outline.rs`), in time linear in the file (a line over 1,000 characters, minified or generated code, is skipped and the row says `truncated`); a missing declaration is not
evidence of absence, an unscanned language returns an empty list, and an outline
mints no citation, so it supports no claim.

The reader honors the authorized analysis root and default/caller folder-name
exclusions, refuses dotfiles, credential/key paths, symlink components,
nonregular files, NUL/binary content and invalid UTF-8, and checks the opened
file's identity and metadata before returning bytes. FIFO reads cannot block on
open. Named-path replacement and detected mutation return no body/citation.
These checks are not a guarantee against every hostile concurrent mutation or
every secret embedded in ordinary code. The existing MCP client receives the
requested source bytes; client/provider handling remains that client's boundary.
No source execution, new network destination, copied source store or vault write
is introduced. The separate wiki `read_source` stays vault-`sources/` only.

Well-formed range citations remain verbatim in persisted competency `Evidence`.
Source-role inventory uses the underlying file path, while `Paths` accepts only
ordinary paths. Persistable range paths must fit the existing 500 UTF-16-unit
witness limit and avoid citation/Markdown-list delimiters; a readable raw path
can still be refused in a competency answer if it exceeds that contract.

Path support does not verify the recorded range or hash. Use an honest
partial/visible gap until current range verification is available; source
remeasurement must not silently certify an old range. The source-checkout
[bootstrap workflow](../.agents/skills/ontology-bootstrap/workflow.md)
uses this capability to outline every unit's main file and read one main flow
end to end before writing. It keeps implemented-behavior hypotheses separate
from historical owner intent.

### The map analysis record

Every write that adds, changes or removes a concept also appends one line to
`.ontology-atlas/map-analysis.jsonl` (decision `4f94c421`): the record the
map's analysis chip reads. A line holds counts only, never a path, file name,
title or code: `v` (1), `analysis` and `session` ids, `number`, `origin`
(`press` or `session`), `startedAt`, `at`, `agent` (the activity log's name
when it is shaped like a runtime id such as `codex-acp`, else null),
`sourceCommit` and `sourceDirty` of the connected code, `abilities`
(`total`, `offMap`) and `areas` (`total`, `notMapped`), measured as
`validate_vault` measures them at that moment (a repository too small to be
listed as areas counts its surveyed abilities: `offMap` is those no node
places, names or excludes), and `concepts` (`added`,
`changed`, `removed`) for the session so far. `null` means not measured, for
example with no code connected. A line whose
`v` is larger was written by a newer Atlas: it is counted and never dropped.

- The requests of one **Map the rest of the code** press share the analysis id
  the app writes, with an expiry, into the turn heartbeat
  (`.ontology-atlas/agent-activity.json`); the server reads it at each write,
  so a server the agent registered itself counts the same. A read that fails
  twice keeps the press of the last write, and a process that returns to a
  press goes on counting its concepts. Any other stretch
  of a server process is one analysis, and a write after 60 idle minutes
  starts the next.
- A relation write is never measured and keeps the last count. Other writes
  walk the code, read HEAD and run `git status` over the connected folder at
  most once per 30 seconds (status sooner when HEAD or a walked file
  changed), and every git call stops at 5 seconds without taking optional
  locks.
- A session that writes nothing appends nothing; a dry run, an unchanged
  write, `connect_project_source` and `disconnect_project_source` count as
  nothing.
- A reader keeps the last line per session and analysis and sums an
  analysis's sessions. When an analysis begins, the server rewrites the file
  from its last 1 MiB with each earlier session's last line, the newest 2,000
  kept, and the newest 200 lines it cannot parse carried through verbatim. A
  line dated before 2020 or more than a day ahead, or holding a number above a
  billion, does not parse.
- A failed append or measure never changes the write's own result. The app
  only reads the file, and Git leaves it out with the rest of
  `.ontology-atlas/`.

## Frontmatter shape per kind (R14)

When `add_concepts` writes a new `.md`, the frontmatter is normalized by
`src-tauri/crates/vault-document/src/schema.rs` and `vault-edit` so every write tool emits the same shape.
Empty arrays are kept (not stripped) so a human can see the slot and fill it
later.

| kind | required | always emitted | strongly expected | optional |
|---|---|---|---|---|
| `project` | `uid`, `slug`, `kind`, `title` | `domains: []`, `capabilities: []`, `elements: []` | — | merge-owned `merged_uids`, `display`, `display_<locale>`, `description`, `status`, `dependencies`, `relates`, `relation_notes`, `created_by` |
| `domain` | `uid`, `slug`, `kind`, `title` | `capabilities: []` | — | merge-owned `merged_uids`, `display`, `display_<locale>`, `description`, `depends_on`, `relates`, `broader`, `relation_notes`, `created_by`, recheck-owned `evidence_checked` |
| `capability` | `uid`, `slug`, `kind`, `title` | `elements: []` | `domain` | same as `domain`, plus `path` |
| `element` | `uid`, `slug`, `kind`, `title` | — | `domain` | same as `domain`, plus `path` |
| `document` | `uid`, `slug`, `kind`, `title` | — | — | merge-owned `merged_uids`, `display`, `display_<locale>`, `describes`, `relates`, `relation_notes`, `created_by` |

`evidence_checked` (domain, capability and element) is the commit at which an agent
reread the concept against what changed in its cited code and found it still
accurate: 40 or 64 lowercase hex characters, written only by the desktop app's
recheck schedule after the agent's read-only turn, with the body unchanged.
`patch_concept` and `add_concepts` refuse it beside `created_by`, the review
digest leaves it out so the mark expires no confirmation, and a value that is
not a commit in the repository is no mark. A concept document is dated by the
first commit at which it held its present bytes, so the mark's commit makes
the concept current and undoing it makes the concept stale again.

“Strongly expected” fields don’t throw — they come back in the response under
`warnings`, and the validator (`mcp:validate`) flags them with the
`missing-expected-field` issue code so users see them in the workbench banner
without breaking pre-existing vaults.

`relation_notes` is the relation rationale field, and it is optional on every
kind: an object map `{ <relation target ref>: "one sentence" }` on the
**source** document, keyed by the ref exactly as the relation array spells it
(`relation_notes: { capabilities/mcp-server: "The app reads the frontmatter the
MCP server writes." }`). `add_relations` writes it from a row's `why` in the
same frontmatter write as the edge and requires it for every new `depends_on`;
the compiler promotes it to `edge.rationale`; `get_concepts` and
`query_ontology` return it; `rename_concept`,
and `remove_relation` (with or without `replaceWith`) preserve it. Quote a value that
contains a comma, a colon, or an apostrophe. The validator reports a value that
swallowed the next entry as `swallowed-relation-note` and a key that names no
relation the document declares as `orphaned-relation-note`; both are errors,
because a note no edge carries is a rationale every reader drops.

`uid` is different: it is a hard invariant for every `kind:` node, including
`vault-readme`. Missing/invalid UID, invalid `merged_uids`, and any primary or
merged UID collision are errors. Generic `patch_concept` cannot change `uid` or
edit `merged_uids`; only `merge_concepts` may extend identity history.

This is the vault format v2 breaking boundary. For a UID-less v1 vault, run
`pnpm vault:migrate 2026-08-02-add-node-uids --vault <dir>` from the source
checkout first (dry-run), then repeat with `--write`. The migration preserves
valid identities and rejects malformed or duplicate primary/merged claims
before the first file write.

### `created_by` — who authored the node (2026-07-31)

An **optional** field with exactly two shapes: `human`, or `agent:<name>`
(the agent name is the one the local activity log already records, resolved the
same way: the `.ontology-atlas/agent-activity.json` heartbeat first, otherwise
the `clientInfo.name` the MCP client sent in its connect greeting — `claude-code`
and friends — and `unknown` only with neither; 2026-09-07).

**Absence means unknown. It never means `human`.** Provenance is stamped at
write time by the path that proves the actor, and nothing derives it after the
fact — no backfill, no "no log entry ⇒ a person did it", no git blame (the
committer is a person even when an agent wrote the frontmatter). A node with
no `created_by` is a node whose origin nobody recorded, and the tools say so by
saying nothing. There is no validator warning for the missing field, because
its absence is not a defect.

Where the stamp comes from, per path:

| Path | Stamp |
|---|---|
| `add_concepts` · `absorb_document` | `agent:<heartbeat agent>`, or `agent:unknown` when no heartbeat names it |
| The map's contextual meaning editor (`/topology/?workbench=edit`, direct save) | `human` |
| The in-app agent panel's **Apply** | `agent:<provider>` — the draft's author is the model; a person's approval click is not authorship |

`patch_concept` **preserves** an existing `created_by` and refuses to set one:
editing a node is not authoring it, and a field an agent could rewrite would be
a claim rather than a fact.

Read it back with `get_concepts` (full frontmatter), and select on it with
`list_concepts` with `filter` — this is what makes "show me only what a person wrote" a
single call:

```jsonc
list_concepts({ filter: "created_by=human" })
list_concepts({ filter: 'kind=capability AND created_by="agent:codex"' })
```

Quote any value containing `:` — the filter tokenizer reads bare words without
colons. Nodes with no stamp match neither side; that is what unknown means.

### `display` — the optional short-name override (2026-07-23)

Every kind also accepts an optional `display` field, right after `title` in
`preferredOrder`. It exists for nodes whose real `title` carries a long
parenthetical qualifier — e.g. `title: MCP Tool Server (40 tools —
read + write + ...)`. The topology canvas label, INDEX panel row, node
popover header, and full-detail header all render the *display name*, not
the raw `title`:

1. `display:` if set — takes precedence over everything.
2. Otherwise the part of `title` before its first ` (` — most long titles
   already follow "Short Name (long qualifier)", so this alone shortens them
   with zero authoring effort.
3. Otherwise `title` unchanged.

This derivation (`deriveDisplayTitle`, `src/shared/lib/concept-display/derive-display-title.ts`)
is display-only — search and matching (`list_concepts` `filter` and `mentions`, `matchOntologyNodes`,
the in-app palette) always match against the full `title`, so shortening the
label never narrows what a query can find. Most nodes never need to set
`display` explicitly; add it only when the automatic paren-split still leaves
a name too long or picks the wrong prefix.

### `display_<locale>` — per-locale display names (2026-07-24)

The same node can read natively in every language the vault serves. Pass
`labels` to `add_concepts`, or set the keys directly with
`patch_concept`:

```jsonc
add_concepts({ concepts: [{
  slug: "domains/payment",
  kind: "domain",
  title: "Payment",                       // stays the search/matching source
  labels: { ko: "Payment", en: "Payments" } // → display_ko / display_en
}] })
```

The renderer resolves the screen locale at the insight boundary
(`use-ontology-insight.ts`): `display_<screen locale>` wins, then `display`,
then `title`. Nothing about search changes — matching is always against the
full `title`, so a localized label never narrows what a query can find.

**Fill every locale the vault serves.** When other nodes in the vault (or other
rows of the same batch) carry a `display_<locale>` this row lacks, the write comes
back with an advisory warning (`labels has no "ko", which other nodes in this vault
use …`) because the missing side silently falls back to the raw `title` for those
readers. A vault that names its nodes in one locale gets no warning. The in-app composer enforces the same rule for humans: the field for
the current screen language is required, and the other language is offered
right beside it.

### Element slug — flat only (R15's "two valid patterns" is retired)

A slug is the node's **name**, flat under its kind folder: `elements/<role-name>`
(`elements/jwt-token`, `elements/ontology-map`). The file's location lives in
`path:`, never in the slug. Path-style slugs (`elements/src/features/auth`) are
**rejected at every write door** (`add_concepts` /
`rename_concept`, with or without `newKind`) by `flat_slug_issue` in
`src-tauri/crates/vault-document/src/schema.rs`.

Why the R15 stance ("pick flat or path-style per what the element is") was
overturned (2026-08-01, `docs/DECISIONS.md` "Slugs are flat identifiers"): node
identity is resolved by the slug *tail* on three surfaces — the app's derivation,
the unique-tail slug lookup this server documents for `get_concepts`, and deep
links. Path-style slugs collide the moment two files share a basename, and the
graph silently merges distinct nodes. Measured on the regenerated dogfood vault:
`elements/src/{entities,views,widgets}/docs-vault` rendered as **one** node and
four relations disappeared from the screen. "The path is self-documenting" is
what `path:` is for — a path is evidence of a concept, not the concept (the same
sentence the 2026-07-31 construction rules apply to titles and `elements:`
references).

A vault's **own** folder nesting outside the schema kind folders
(`services/auth/api.md` in an imported vault) is not this gate's business —
the user's disk layout is respected; real tail collisions
there surface as the compiler's `ambiguous-alias` warning.

This module is the only copy of the schema.
`tests/contract/vault-format/vault-schema.contract.test.ts` holds the UI
dictionary to the same required fields.

## Local verification

From the repo root, the built program and the dogfood vault have these gates:

```bash
pnpm mcp:verify-binary   # the built program boots and answers a read and a survey
pnpm dogfood:walk        # asks every read tool and query operation on docs/ontology
pnpm dogfood:release-gate  # the walk with a 90 s wait window, then test:mcp:dogfood
pnpm dogfood:status      # health, workspace brief and maintenance queue in one run
```

`dogfood:walk` takes no vault argument: it always walks this repository's own
`docs/ontology`, never writes, and exits non-zero when an answer, a refusal,
`tools/list` or the instructions drift. Raise its wait window with
`OATLAS_DOGFOOD_TIMEOUT_MS`. `pnpm dogfood:help` prints the lighter gates
(`dogfood:compile`, `dogfood:health`, `dogfood:agent`, `dogfood:brief`,
`dogfood:growth`, `dogfood:maintenance`).

Nothing walks a vault outside this repository. To check your own registration,
restart the client and call `connection_info`.

### Manual verification (reference)

```bash
# Real server over stdin/stdout JSON-RPC
printf '%s\n' \
  '{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2024-11-05","capabilities":{},"clientInfo":{"name":"smoke","version":"0"}}}' \
  '{"jsonrpc":"2.0","method":"notifications/initialized"}' \
  '{"jsonrpc":"2.0","id":2,"method":"tools/call","params":{"name":"list_concepts","arguments":{"limit":5}}}' \
  | OATLAS_VAULT=../docs/ontology node src/index.js
```

## First call after registering with Claude Code (sample prompt)

After you add `.mcp.json` / `.codex/config.toml` and restart the agent, try the following with your LLM:

> **First exploration — confirm the vault's ontology is visible**
> 1. Call `mcp__ontology-atlas__list_concepts({ limit: 1 })` and read its `census` to confirm the kind counts.
> 2. Call `mcp__ontology-atlas__list_concepts` to list every node in the vault.
> 3. Call `get_concepts({ slugs: ["project"] })` to see the root node's frontmatter and neighbors.
> 4. Call `query_ontology({ operation: "neighbors", slug: "capabilities/mcp-server" })` to inspect the local graph around that capability.
> 5. Call `validate_vault({})` to check frontmatter and graph-reference integrity before writing.
> 6. Call `query_ontology({ operation: "agent_brief", project: "project-slug" })` when you want a project-scoped Claude Code/Codex handoff: readiness, the categorical `meaningAssessment`, the business-first read order, recommended calls and write guardrails. Then read the nodes it names with `get_concepts({ slugs, body: "full" })`.
> 7. Call `query_ontology({ operation: "overview", limit: 5 })` to confirm graph-query summaries work without fetching the full compile artifact.
> 8. Call `query_ontology({ operation: "query_plan", targetOperation: "overview" })` and `query_ontology({ operation: "query_plan", targetOperation: "project_map" })` before heavier graph exploration so the agent sees the cost/index contract across more than one operation.

If those read-only calls respond cleanly, the agent can see the vault and its
graph health. Once an agent starts *committing* its analysis of your codebase
through the server's verified runtime inventory, the human + AI co-authoring
loop is officially open.

## Where things live

The server is a Rust program; this folder holds only what starts it and what
talks to it. The first build after a pull happens on its own: the `post-merge`
and `post-checkout` Git hooks rebuild the program in the background when a pull
or a branch switch changed a file it is built from (`OATLAS_MCP_AUTO_BUILD=0`
turns that off). A verified build is kept in the clone's Git folder
(`atlas-mcp-programs/`, the newest eight), keyed by its sources and compiler, so
another worktree with the same sources, a new one included, gets the program
without compiling (`OATLAS_MCP_PROGRAM_STORE=0` turns that off). `pre-push` waits, up to ten minutes, for a running build before
its checks, so a push right after a merge is not refused by the launcher.

| Where | What lives there |
|---|---|
| `mcp/src/index.js` | The source launcher: starts `src-tauri/binaries/local/ontology-atlas-mcp-<triple>`, or the program the app is packaged from when that is newer, passes arguments, environment and the standard streams through, and refuses with the reason when the program is missing, older than the checkout, or being built. It holds no server logic, so every config that names `node <checkout>/mcp/src/index.js` keeps working |
| `mcp/scripts/` | The stdio clients: `call-tool.mjs` makes one tool call from a script, `json-rpc-lines.mjs` reads the lines |
| `src-tauri/crates/mcp-server/` | The program. `src/protocol/` is one session, `src/dispatch.rs` the checks every call passes, `src/tools/` the handlers, `src/tools/writes/` the writers; its own README maps the rest |
| `src-tauri/crates/mcp-server/surface/` | The tool surface the program advertises: `tools.json` (every name, description, schema and annotation), `registry.json` (which tools each mode shows, and the retired names), `instructions.txt`, `guides.json`. These files are the authored source and are edited by hand; `pnpm docs:surface:check` is red when the documents stop matching what the program lists |
| `src-tauri/crates/` (the other crates) | One responsibility each, named for it: `vault-document` (documents, kinds, validation), `vault-edit` (the exact new text of a write), `ontology-graph` (`compile_ontology`, `query_ontology`), `repository-survey`, `source-reads` and `source-scan` (reading code), `confined-files` (every file operation), `hardened-git`, and the rest the crate README names |
| `scripts/mcp/server-build/` | The after-pull build hook and the build it starts |
| `scripts/mcp/differential/`, `tests/differential/` | The harness, the corpus and the goldens: answers the deleted JavaScript server gave, which the program must still equal |
| `scripts/mcp/program-size/` | The 20 MiB ceiling on the release program |
| `scripts/packaging/` | `mcp:build-local`, the shipping `mcp:build-binary`, the `.mcpb` bundle, the registry entry |

Adding a file to the launcher or the clients means adding it to `files` in
`mcp/package.json`.

## Design principles

- **stdin/stdout JSON-RPC** — Claude Code spawns the server as a child process. stdout is *protocol-only*; logs go to stderr.
- **Frontmatter preservation** — `add_relations` keeps the existing frontmatter intact and only patches the relevant array key (idempotent — duplicates respond with `alreadyExists: true`).
- **Vault-node sandbox** — every ontology `slug` write is vault-relative, and no
  write tool names a slug with a
  segment starting with `.` (`.claude`, `.git`, `.github`) or ending like a
  Windows short name (`~1`), a control or invisible formatting character, an
  agent instruction file (`AGENTS`, `AGENTS.override`, `CLAUDE`, `CLAUDE.local`
  or `GEMINI`, in any letter case and folder), the root `README`, or a file
  under `organization/` or `deliverables/` in any letter case and in every
  vault, an organization folder or not (an organization folder's documents
  and the deliverables drafted from them are not concepts; only the app
  writes them, judging each write first), judged on the slug as typed and on
  the location it resolves to through any link.
  The refusal names the rule and a node-shaped slug to use instead; reads are
  unchanged. A rename, merge or reclassify leaves such a file's links as they
  are and names it in `warnings` for a person to update.
  `absorb_document` is the sole source-file rewrite exception: it backs up the
  source first, defaults to the repository boundary, resolves symlinks before
  checking that boundary, and requires `allowOutsideRepo:true` for an external
  canonical path.

## Status

- v2.8.0, lean cuts — the proposal and qualification route is gone: `analyze_repo_structure`
  takes `rootPath`, `ignore`, `sourceReads` and `sourceOnly`, and a call that still sends `view`,
  `proposal`, `qualification` or `maxDepth` answers `invalid_arguments` with the call that replaces
  it. `query_ontology` lost eight operations (`all_paths`, `centrality`, `builder_context`,
  `match_edges`, `domain_profile`, `topological_order`, `meaning_repair_review`
  and `analysis_history`; `domain_matrix` stays), the compact task brief (`detail:"compact"` and `task`), the cut
  arguments (`iterations`, `nodeLimit` and the other section limits, the degree filters, `slugContains`, `relation`,
  `seed`, `dependencyTypes`, `componentTypes`), and the `competency` guide topic; each refusal names its replacement, a
  `null` retired argument counts as absent and `detail:"full"` is ignored. `agent_brief`, `health` and `workspace_brief` embed
  the validation as counts, the first 3 problem files and a `validate_vault` call, so the brief is about 12 KB instead of 50 KB
  on `docs/ontology`; `validate_vault` states a repair once per code and pages the unplaced abilities on `unplacedOffset`; a
  batch write reports only the counts it moved. A symbol read no longer carries a `family` line.
  `disconnect_project_source` stays its own tool.
- Unreleased — 26 tools (13 read + 13 write): `start_ticket` and `update_ticket`.
- v2.8.0 — 24 tools (13 read + 11 write), down from 33. Nine names no longer run
  and answer `tool_retired` with the call that replaces them (`retiredTool` and
  `replacement` in the repair fields). `git_status`, `git_history` and `git_snapshot` are
  cut: the agent runs its own `git`. Six are folded: `list_constellations` into
  `get_constellation` (no `id`), `find_evidence` into `list_concepts({mentions})`,
  `find_orphans` into `query_ontology({operation:'match_nodes',hasIncoming:false})` (read from the files, so it answers a vault that does not compile; a short reference several nodes share counts for each; `project` and `vault-readme` are left out unless `kind` or `excludeKinds` says otherwise; `offset` pages),
  `query_concepts` into `list_concepts({filter})`, `replace_relation` into
  `remove_relation({replaceWith})`, and `reclassify_concept` into
  `rename_concept({newKind})`. Every folded write keeps its dry run, `expected_mtime`,
  consent, write log and audit line. The `tools/list` answer shrank from 76,282 to 65,710
  bytes. `list_concepts({mentions})` keeps `find_evidence`'s scope (2026-08-17
  decision (66)): plain Markdown pages answer with `isNode:false` below nodes of
  equal score, and each row carries its `excerpt`.
- 0.12.0 current safety contract — all nine destructive tools expose
  `previewReady` / `canConfirm` / `wouldChange` / `blockedReasons`; external or
  symlink-escaped `absorb_document` confirmation requires
  `allowOutsideRepo:true`.
- 25 tools. Added `absorb_document` — converts a CLAUDE.md/AGENTS.md-style markdown file into typed `document`/`role: policy` vault nodes (dry-run by default, `confirm:true` to write), reports architecture/component sections as suggestions only, and flags injection-suspect sections (Tier 1) for exclusion. CLI equivalent: `ontology-atlas absorb`.
- 0.10.0 — 23 tools. Added `get_concepts`, `add_concepts`, `add_relations`, `validate_vault`, `find_neighbors`, `compile_ontology`, and `query_ontology` (`neighbors` / `path` / `all_paths` / `query_plan` with executable run/narrow advice / `centrality` / `communities` / `similar_nodes` / `explain_relation` / `reachability` / `pattern_walk` / `impact` / `blast_radius` / `subgraph` / `overview` / `schema` / `facets` / `match_nodes` / `match_edges` / `node_profile` / `domain_profile` / `domain_matrix` / `project_scope` / `project_map` / `relation_check` / `components` / `lineage` / `containment_tree` / `cycles` / `topological_order` / `recommend_relations` / `growth_plan` / `maintenance_plan` / `agent_brief` / `workspace_brief` / `health`); current split was 15 read + 8 write in that release.
- 0.7.1 — 16 tools. Added `instructions` field on initialize response — Claude Code / Cursor see kind hierarchy + workflow + write-tool dry-run pattern + `expected_mtime` conflict guard guidance on connect, no per-session trial-and-error.
- The `write_safety` guide and tool descriptions surface destructive-write safety: `rename_concept` refuses an existing `newSlug` unless `overwrite: true`, and `delete_concept` needs `force: true` only after accepting dangling referrers.
- Tool schemas are strict and error responses say so: unknown arguments are rejected with a nearest-argument hint, invalid enum values surface a nearest-value hint when possible, row-level repair fields include `rowName` / `receivedField` / `unknownFields` / `allowedFields` / `receivedFields` / `firstSeenAt`, `add_relations` unknown type row errors include a closest-value hint such as `Did you mean "depends_on"?`, and `add_concepts` duplicate input slugs report `concepts[n] duplicate slug in input batch; first seen at concepts[m]`, so typo and batch repair are explicit at first contact.
- Runtime `unknown_tool` errors include the closest tool-name hint, such as `Did you mean "list_concepts"?`, plus the allowed tool list.
- 0.7.0 — 14 tools (8 read + 6 write). Added `rename_concept` and `merge_concepts` (graph-level write — atomic backlink redirect across all referrers).
- 0.6.0 — 12 tools (8 read + 4 write). Added `query_concepts` (typed filter DSL).
- 0.5.0 — 7 read + 4 write. Added `find_orphans`.
- 0.4.0 — 10 tools (6 read + 4 write). Added `delete_concept` (dry-run + backlinks guard).
- 0.3.0 — 9 tools. Added `find_path` (BFS) and `list_kinds` (census).
- 0.2.0 — 7 tools.
- 0.1.0 — 5 tools.

## Troubleshooting

- **Tools don't show up**: Restart the agent. Validate `.mcp.json` syntax with `jq . .mcp.json`; for Codex, inspect `.codex/config.toml` or `codex mcp list`.
- **Vault appears empty**: Try an absolute path for `OATLAS_VAULT`, or run `pwd` to confirm the actual working directory.
- **`Doc already exists`**: `add_concepts` won't overwrite an existing file. Edit the file directly, or use `patch_concept` to update frontmatter or body in place.

### App-local confined source input

The macOS gray-area inspector uses the existing read tools through a fixed
read-only bundled child. Its private process context receives a native-collected,
immutable source snapshot over an inherited read-only descriptor. The import
scanner's six filesystem operations use that input only; absent, excluded,
symlinked or unavailable inputs cannot silently become successful fallback
observations. The child has an empty private source namespace, including when
an older bundled server lacks this mode. Ordinary MCP import requests
keep their existing filesystem path and argument contracts.

No public tool accepts a caller-supplied snapshot or gains write authority.
`readBoundary` in this app context describes reads from supplied immutable input,
not a server assertion that those bytes are current disk truth. Native capture
and recheck bind the actual source, resolver inputs, metadata and document
bodies. App scans stay inside explicit implementation-parent folders; workspace
metadata resolves names without expanding that scan. Other callers/patterns
remain unmeasured.
