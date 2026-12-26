# mcp-server

The `ontology-atlas-mcp` program: it reads JSON-RPC lines on standard input, answers on standard
output, and hands each `tools/call` to a tool handler. It is the whole MCP server; the app bundles
it and `mcp/src/index.js` starts it from a source checkout. Start at `src/protocol/mod.rs` to follow
a request, then `src/dispatch.rs` for the checks every call passes.

| Where | What lives there |
|---|---|
| `src/main.rs`, `src/server.rs` | Starting: the checks that stop the process, the line logged on connect, the session on standard input and output |
| `src/runtime.rs` | Modes and the vault root, read once from the environment |
| `src/protocol/` | One session: the reader thread, the worker that answers in order, cancellation, the `initialize` / `ping` / `tools/list` / `tools/call` methods, request ids, and the lines written back |
| `src/dispatch.rs` | `tools/call`: read-only refusal, unknown and malformed arguments, the handler, a handler that panics, `CallContext` (what a handler may ask of its call, including a question to the client) |
| `src/tools.rs`, `src/tools/` | One file per read tool, and the shared parts of the reads. `call` names every read tool; `write_handler` names every `WriteTool` with no catch-all |
| `src/tools/writes/` | One file per write tool, and what they share: the vault as a write reads it (`vault_view`), the refusals every writer makes (`write_gates`, `slug_refusal`, `object_checks`, `size_caps`), the guard a write that replaces text must send and its refusals (`write_guard`), the one patch path (`patch_document`), the answer parts (`write_aftermath`, `answer_fields`, `referrer_rewrites`) |
| `src/write_tool.rs` | `WriteTool`, the closed list of tools that change a vault; a unit test holds it equal to the generated surface |
| `src/write_checkpoint.rs` | `Permit`: read-only mode, then (unless a preview) consent and the session's write lock, then the vault and the all-or-nothing apply. A write handler is a function of a permit, and `clippy.toml` refuses a write made around it |
| `src/write_receipts.rs` | The hashes of each file a call wrote, left for the program that started the server where it names a file for them (`OATLAS_WRITE_RECEIPTS`). No answer says so |
| `src/revision.rs` | `Revision`, the first 16 hexadecimal digits of the SHA-256 of a file's bytes: what `expected_revision` is compared with |
| `src/served_versions.rs` | The version (time and SHA-256) of each file the session last gave a time for or wrote, so an `expected_mtime` it gave is checked against those bytes: an edit inside the clock's grain keeps the time |
| `src/consent/` | The question a person is asked before a write (`elicitation/create`): its text per tool, the answer read, and every refusal in words |
| `src/audit/` | What a finished write adds to `.ontology-atlas/activity.jsonl` and `map-analysis.jsonl`, through `confined-files`' `VaultSidecar` |
| `src/arguments.rs`, `src/answer.rs` | A call's arguments as JSON text read as the type a handler expects; `ToolOutput`, what a handler returns, and how it is written |
| `src/error.rs` | `ToolError` and `ErrorCode`: the code is chosen where the failure is made, never read from its message |
| `src/surface.rs` + `surface/` | The generated tool list, registry, instructions and guides the program embeds and sends as written |
| `src/suggestions.rs` | The nearest allowed name for "did you mean" |
| `tests/` | Each file runs the built program over standard input and output: `protocol_table.rs` (the protocol), `vault_writes.rs` and `write_checkpoint.rs` (writes, consent, audit), `write_revision.rs` (the guard of a write that replaces text), `reads_from_the_census.rs`, `surveys_a_repository.rs`, `inspects_architecture.rs`, `validates_without_a_repository_root.rs` (the scanning reads), `reports_meaning_assessment.rs` (the `meaning_assessment` check of `health` and `workspace_brief`), `plan_answers.rs` (every `query_plan` answer, one `.tsv` per case) |

The answers of every tool over the corpus are held by the goldens and the declared changes in
`tests/differential/`; `scripts/mcp/differential/README.md` says how to run and extend them.

Rules this crate keeps:

- An answer is a typed `#[derive(Serialize)]` struct; the field order is the key order. Nothing builds
  a JSON tree, except a write's rows, which carry values the agent sent (frontmatter of any shape)
  in an ordered `vault_edit::Setting` so their order and number text survive.
- A tool's arguments are never read until its handler asks, so any nesting depth reaches the shell.
- Half of a surrogate pair is not text: a name is read with U+FFFD, an argument that holds one is
  refused by name, and a request id is written back exactly as sent.
- A write tool takes a `Permit` and returns a `WriteDone` (its answer and what to audit). The
  permit asked first (a call that says `confirm: false` is a preview and asks nobody) and holds
  the session's write lock until `dispatch` has recorded the write, so two approved writes to one
  concept run one after the other. `permit.apply` needs a `Reservations` value, so a tool states
  how files reserved for a person are read. No write tool takes `dryRun`: a preview is a handler
  that stops before it applies its plan.
- Consent fails closed: no capability to ask, no answer within 60 seconds, a cancelled call, a
  closed connection or anything but `accept` writes nothing, and a cancelled call withdraws its
  question. A preview (`confirm: false`) asks nothing and records nothing.
- An audit line that cannot be written, or a panic while writing it, goes to standard error and
  never changes a write's answer. The sidecar files are appended with one `write` on an
  append-mode handle; the write lock, not a file lock, keeps this server's own writes apart.
- Each `errorCode` has one meaning. A code may be added; a situation moves to another code only in a
  minor release whose `mcp/CHANGELOG.md` entry lists the move. A change of an answer
  changes its golden (`tests/differential/goldens/`), recorded again from this server.
