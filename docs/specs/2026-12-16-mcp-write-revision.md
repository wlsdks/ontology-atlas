---
title: MCP writes check the revision the agent read
doc_type: spec
status: draft
area: mcp
date: 2026-12-16
decisions: []
---

# MCP writes check the revision the agent read

**In one minute.** Every MCP read, list and write answers a `revision` for each vault file it
shows: the first 16 hex characters of the SHA-256 of the file's exact bytes. A write that replaces
content (a body, a whole list or map value, a delete, the absorbed side of a merge, a rename over
an existing file, finalize without `answers`) needs `expected_revision`; without it, or with a
stale one, nothing is written and the refusal carries the current revision and the current text
the write would replace, so one retry succeeds without a separate read. Key-level and anchored
edits stay unguarded. `expected_mtime` keeps working for one minor release. Writes refuse titles
over 200 characters, bodies over 24,576 bytes and `why` over 300 characters with `too_large`, and
each error meaning gets one code. It ships as one release built in five slices (Later 1 to 2 come
after it).

## Person and moment

1. **Who.** The core person of decision 1c8b10e1: a developer who hands changes to Claude Code or
   Codex. Their agent writes the map through MCP while they, the app, or a second agent edit the
   same Markdown file. The product promise is "agents write directly, humans make final judgments"
   (`docs/PRODUCT-DIRECTION.md:91-93`). A judgment that is silently erased was never made.
2. **The moment, as measured.** No person has reported a lost edit. The evidence is the planted
   audit of 2026-12-16 (the lead's MCP audit report, not committed; finding 1): the agent reads a node,
   someone appends a line, the agent replaces the body, and the line is gone (T1, no guard). With a
   guard it is still gone when the edit keeps the file's time (T3) or lands 0.4 ms later (T4).
   Delete (T6, T7) and merge lose the same way. Capturing a real session is acceptance criterion 8.
3. **For whom, and what Atlas is remembered for.** For the developer whose agent writes while they
   also edit: Atlas never overwrites text that someone else wrote after the agent read the file.

## Today

- The guard is optional: `expected_mtime.rs:14-16` returns `Ok` when it is absent. Two times count
  as equal under 1 ms apart (`confined-files/src/modified_time.rs:54-56`). A `body` replaces the
  whole body (`writes/patch_document.rs:83-86`).
- Inside one call the server already compares exact bytes. The text read when planning must still
  be on disk at the rename (`patch_document.rs:88-90`, `referrer_rewrites.rs:94-98`,
  `confined-files/src/atomic_write.rs:15-25`). The gap is between the agent's read and its call.
- The read cache keeps a SHA-256 of each file's bytes (`vault-document/src/loaded_document.rs:67-68`),
  and the desktop index keeps one too (`vault-index/src/lib.rs:776-779`). `mcp/README.md:24` calls
  it SHA-1, which is wrong. No crate depends on a SHA-1 library; `sha2` uses the ARMv8 instructions
  (`src-tauri/Cargo.toml:104`).
- One server process runs one write at a time (`dispatch.rs:46-50`, `write_checkpoint.rs:64`).
  Nothing serializes two processes.
- `add_relations` returns a time only to a row that sent a matching guard (`add_relations.rs:40-53`),
  so a token never covers text the caller did not see.
- Codes: a stale write is `vault_conflict`, but `conflict` inside `patches` (`patch_batch.rs:33-36`).
  `conflict` also means a duplicate create, a taken rename target (`rename_concept.rs:105-115`),
  identical slugs (`rename_concept.rs:73-77`, `merge_concepts.rs:45-49`) and an existing backup.
  Argument mistakes answer `tool_error` (`patch_batch.rs:99-103`, `finalize_project_meaning.rs:416-418`;
  audit finding 10). `error.rs:22-23`: "a code may be added, and an existing one keeps its meaning."
- Finalize requires `expected_mtime` (`:416-418`) but skips it when `answers` is given
  (`:437-443`), so any number passes (audit finding 12; the brief calls it 11).
- No write has a size cap; `why` claims 300 and is not checked (findings 6, 8). The largest real
  bodies are 12,122 bytes (`docs/ontology/capabilities/companion-memories.md`) and 2,098 bytes
  (`samples/storefront.ko/storefront.md`); the longest title has 43 characters (measured today).
- The server offers protocol 2025-11-25 and 2025-06-18 (`protocol/methods.rs:21-22`). The longest
  description has 2,395 characters (`surface/tools.json`, `add_concepts`), and `tools/list` totals
  64,940 (audit 14).
- Callers of the guard: `.agents/skills/ontology-sync/workflow.md:73,123,133`,
  `.agents/skills/ontology-extract/workflow.md:77`, `.../ontology-extract/guides/wiki-page.md:82`,
  `.agents/skills/security-audit/workflow.md:29`, `src/features/vault-agent/model/system-prompt.ts:35,67`,
  `messages/{en,ko,ja,zh}/projectPages.json` `detail.briefPrompt`, `surface/guides.json`
  (`write_safety`), `docs/AGENT-GRAPH-WORKFLOW.md`, `docs/guide/{connect-agent,growing-vault,studio}.md`.
  No skill or agent branches on an `errorCode` value (grep, 2026-12-16).
- The app's permission review needs a numeric `expected_mtime` or it shows `guard_mismatch`
  (`src/widgets/acp-chat-panel/model/use-task-meaning-review.ts:231-234`). The card lists only
  `confirm`, `expected_mtime` and `expected_into_mtime` (`.../task-review/proposal-guards.ts:12`).
- In flight: `fix/edit-detection-same-mtime` (b007f4d690) and `fix/edit-detection-other-writers`
  (529e20f51c) apply the same bytes rule to the app's own writers (`src-tauri/src/vault/write.rs`,
  `write_vault_text_file_over`, and the WebView save). Their diffs touch no `mcp-server` file. The
  slices `mcp-write-correctness`, `mcp-query-budget` and `mcp-retired-and-docs` hold the files this
  spec changes (their briefs' owned files) and land first on `integration/mcp-audit-fixes-2026-12-16`.

## Patterns that already worked

1. **HTTP conditional requests** ([RFC 9110 §8.8, §13.1.1, §13.2.2](https://www.rfc-editor.org/rfc/rfc9110),
   [RFC 6585 §3](https://www.rfc-editor.org/rfc/rfc6585#section-3)). The server makes an opaque
   validator; a write sends it back in `If-Match`; a mismatch is 412, and a server can demand the
   precondition with 428. `Last-Modified` is a weak validator (§8.8.2). `If-Match` takes precedence
   over `If-Unmodified-Since` (§13.2.2). A PUT answer carries no validator when the stored content
   differs from what was sent (§9.3.4). It fails when a client fetches a fresh validator and sends
   it without looking. **Borrowed:** a strong validator, a demanded precondition, content over time
   when both are sent, and no token after a write that merged unseen text. **New:** a single-file
   refusal carries the current text, so the read and the refusal are one call.
2. **GitHub contents API `sha`** ([docs](https://docs.github.com/en/rest/repos/contents)). Update
   and delete need the file's blob SHA; create sends none and fails if the file exists. It fails
   with 409 loops on busy files. **Borrowed:** required for replace and delete, must-not-exist for
   create.
3. **Racy Git and VS Code's mtime+size check**
   ([racy-git](https://git-scm.com/docs/racy-git),
   `microsoft/vscode` `src/vs/platform/files/common/fileService.ts`, per the research brief). An
   edit inside one clock tick keeps time and size, and the check misses it; Git rehashes entries
   too close to the index write. Our cache does the same for 2 s (`mcp/README.md:27-29`).
   **Borrowed:** bytes decide, never time.
4. **Anchored edits** ([tumf/mcp-text-editor](https://github.com/tumf/mcp-text-editor) `range_hash`).
   An edit names the hash of the range it replaces, and a change elsewhere does not block it. LSP
   versions are optional, and the reference filesystem MCP server has no token (the brief notes
   the sources disagree). **Borrowed:** key-level and anchored edits need no whole-file token.
   Retirement follows the "Deprecated. Use X" answer the research brief cites (Scalekit, Nov 2026)
   and our own `retired_arguments.rs`.

## Problem and alternatives

The cause is that the server cannot tell whether the agent saw the text it replaces. Time is the
wrong witness (patterns 1, 3), and an absent witness is accepted. The six options compared:

| Option | Closes T1/T6 (no guard) | Closes T3/T4 (same time) | Cost | Verdict |
|---|---|---|---|---|
| Status quo: optional `expected_mtime` | no | no | none | loses text; fails the promise |
| Require `expected_mtime` | yes | no | one argument | weak validator (RFC 9110 §8.8.2) |
| Optional content revision | no | yes | one field | T1 is the default agent behaviour |
| **Required revision where content is replaced; refusal carries current text** | yes | yes | one retry on the first write | chosen |
| Server three-way merge | yes | yes | keeps every read's bytes; surprising merges | rejected |
| Leases taken on read | yes | yes | stale leases when a session dies; editors take none | rejected |

**A. Revision token.**

- **Hash.** SHA-256 of the file's raw bytes. The cache computes it already, so a read costs nothing
  more; a write hashes at most 24 KiB at GB/s. Rejected options: SHA-1, which the code does not
  keep and which would add a dependency for a weaker hash; BLAKE3 and xxHash, which would mean a
  second hash and a new crate for no measured need.
- **Encoding.** The first 16 lowercase hex characters (64 bits). The token is opaque and compared
  only to the same file's current bytes, so a false match has odds of 2^-64 per write. The 48
  characters saved per row matter on lists. Full 64 hex was rejected: it only matches
  `expectedSha256`, which is a citation others verify. Schema: `pattern: ^[0-9a-f]{16}$`.
- **Fields.** Reads answer `revision`; writes take `expected_revision`. Merge also takes
  `expected_into_revision` and answers `fromRevision`/`intoRevision`. Rename takes
  `expected_target_revision` with `overwrite: true` and answers `targetRevision`.
- **Where it appears.** Wherever an answer carries a per-file `mtime` today, plus the places a
  write starts from:
  - `get_concepts` rows and `list_concepts` rows;
  - `find_backlinks`: the target at top level, and each match;
  - the dry runs of `delete_concept`, `rename_concept`, `merge_concepts` and `remove_relation`;
  - write answers: `add_concepts` rows, `patch_concept` and its `patches` rows, the `add_relations`
    rows and a `revisions` map beside `mtimes`, `remove_relation`, `rename_concept`,
    `merge_concepts` (`intoRevision`) and `finalize_project_meaning`.

  `query_ontology` and `compile_ontology` rows carry none: they carry no `mtime` today, and
  `mcp-query-budget` is shrinking them.
- **When a write returns one.** A write answers a file's new revision only when the call sent that
  file's current revision, or created the file (RFC 9110 §9.3.4; `add_relations.rs:40-53`). An
  unguarded key patch keeps a body edit the agent never saw, and a token for it would let the next
  body write erase that edit. The descriptions say: "send expected_revision on any write to a file
  you will write again; the answer gives the next one."
- **Batches.** A guard in `patches` or `relations` is compared with the file as the call found it,
  so the call's own earlier rows never make a later row stale.

**Which writes require the guard.**

| Write | Guard | Why |
|---|---|---|
| `patch_concept` with `body` (single or a `patches` row) | required | replaces the whole body (T1) |
| `patch_concept` setting or removing a key whose new or current value is a list or map | required | replaces the whole list; a concurrent `add_relations` would vanish |
| `patch_concept` setting or removing scalar keys only | optional | key-level; T5 kept both concurrent edits |
| `delete_concept` with `confirm: true` | required | T6, T7 |
| `merge_concepts` with `confirm: true` | `expected_revision` (from) required; into optional | the from file is deleted; into gets key edits |
| `rename_concept` with `overwrite: true` | `expected_target_revision` required | replaces the target file |
| `rename_concept` without overwrite | optional | moves the current bytes; the audit kept the edit |
| `finalize_project_meaning` without `answers` | required | certifies the body as the agent reviewed it |
| `finalize_project_meaning` with `answers` | optional, not compared | anchored: replaces only `## Competency answers` (`:437-443`) |
| `add_relations`, `remove_relation` | optional | anchored on one list item |
| `add_concepts`, dry runs | none | create must not exist (`expecting_absent`); dry runs write nothing |

An optional guard that is sent is always compared, except in finalize with `answers`. There the
answer says it was not compared, and the schema drops `expected_mtime` from `required`. This is how
finding 12 closes: the one place the guard proves something requires it and compares exact bytes.
Elsewhere it is not demanded at all.

**Missing or stale guard.** Both are `isError` results, and nothing is written.

- A missing guard answers `guard_required`; a stale one answers `vault_conflict`.
- Both carry `currentRevision` and `current`: the text the write would replace. That is the body,
  the list or map values of the keys sent, or frontmatter and body for a delete or merge.
- `current` is left out when the file is over 24,576 bytes, and the message names the
  `get_concepts` call instead.
- A `patches` refusal lists every row that needs a guard but carries no text: up to 20 bodies would
  pass the client's 25k-token cap. It names one `get_concepts({slugs, body:"full"})` call instead.
- Handing out only a token was rejected. A blind retry with it would be the same loss with one
  more step. With `current`, the agent has the text in front of it.

**`expected_mtime` coexistence.**

- **Next minor (2.16).** `expected_mtime` and `expected_into_mtime` are still compared by today's
  1 ms rule, and they satisfy a required guard, so a caller that guards today keeps working. The
  answer adds a `notice` with the revision.
- **Both sent.** `expected_revision` decides, and `expected_mtime` is ignored with a notice (RFC
  9110 §13.2.2). A touched file with unchanged bytes is not a conflict.
- **2.17.0.** Both join `retired_arguments.rs` as `invalid_arguments` naming `expected_revision`.
- **Rejected.** Retiring them at once breaks the careful callers. Keeping them forever keeps a weak
  validator. Mapping each served `mtime` to its hash in the session would be lost on every restart.

**B. Size limits** (`too_large`, nothing written; a hand-written file over a cap still reads, and
takes key patches).

| Field | Cap | Evidence |
|---|---|---|
| `title` | 200 characters (schema `maxLength`) | the longest real title has 43; every list and backlink row echoes it (finding 8) |
| `body` | 24,576 bytes UTF-8 (in the description; JSON Schema counts characters) | 2x the largest real body (12,122 B). A full `get_concepts` of a capped node is about 30k characters (6k tokens) in English, and about 8.2k Hangul syllables in Korean (about 8k tokens, assumed), below Claude Code's 10k-token warning ([docs](https://docs.claude.com/en/docs/claude-code/mcp)). Bytes track tokens across scripts; characters do not. |
| `why` | 300 characters (already in the schema) | enforced now (finding 6); same code as the other caps |

A separate `too_large` follows HTTP 413 apart from 400. Its recovery, splitting or shortening the
text, differs from fixing a type. Rejected: `invalid_arguments` with a limit field, which leaves
agents to parse the reason.

**C. Error codes: one code per meaning.** Codes are added (`guard_required`, `already_exists`,
`too_large`, `read_only`), and `conflict` stops being sent. Every answer whose code changed carries
`legacyErrorCode` with the 2.15 code for 2.16 only. Nothing in the repo branches on codes (Today),
and MCP sends tool errors for the model to read and correct ([MCP 2025-11-25, Tools, Error
Handling](https://modelcontextprotocol.io/specification/2025-11-25/server/tools)). The alias
therefore serves scripts, not agents. Keeping `vault_conflict` rather than renaming it to
`stale_write` spares the most-documented code any migration. Changing the `error.rs:22-23`
contract needs a decision record (lead).

| Situation | 2.15 | 2.16 |
|---|---|---|
| Stale guard, single or `patches` row | `vault_conflict` / `conflict` | `vault_conflict` |
| Required guard missing (finalize included) | written / `tool_error` | `guard_required` |
| Create or rename target exists; backup exists; name taken | `conflict` | `already_exists` |
| Identical `oldSlug`/`newSlug` or `fromSlug`/`intoSlug`; names differing only in case | `conflict` / `tool_error` | `invalid_arguments` |
| `slug` with `patches`; bad batch size; repeated row; `..` in a slug; ambiguous tail; `organization/` place | `tool_error` | `invalid_arguments` |
| Read-only mode | `tool_error` | `read_only` |
| Title, body or `why` over cap | written | `too_large` |
| `find_backlinks` on an unknown slug | `ok`, 0 matches | `not_found` with similar slugs |
| Dry runs of delete, rename, merge, absorb | `ok:false` | `ok:true, dryRun:true` |
| `remove_relation` on an absent edge | `ok:false` | `ok:true, changed:false, alreadyAbsent:true` |

**Protocol 2026-07-28: a follow-up, not now.** Its changes are in the transport: no `initialize`, a
required `server/discover`, a `resultType` on every result, and no sessions
([changelog](https://modelcontextprotocol.io/specification/2026-07-28/changelog)). They are
independent of this wire. Bundling them would double the change's reach and its red goldens. It
also endorses this design, since cross-call state travels as server-minted handles in tool
arguments.

## Flow

1. When the agent calls `get_concepts`, Atlas answers each node with `mtime` and `revision`.
2. When the agent replaces a body with that `expected_revision` and the bytes still match, Atlas
   writes and answers the new `revision`; the next chained write uses it with no read.
3. When the agent omits the guard, Atlas writes nothing and answers `guard_required` with
   `currentRevision` and `current`; resending with that revision succeeds.
4. When someone edited the file after the agent's read, even in the same millisecond with the time
   restored, Atlas writes nothing and answers `vault_conflict` with what is on disk now; the agent
   merges and retries once, and both edits are on disk.
5. When the agent sends only `expected_mtime`, Atlas behaves as 2.15 and adds a notice naming
   `expected_revision` and its value.
6. When a title, body or `why` is over its cap, Atlas writes nothing and answers `too_large` with
   the measured size, the cap and the next step.
7. When the agent is wrong, for example a `find_backlinks` slug with a typo, Atlas answers
   `not_found` with similar slugs instead of "no referrers", so a delete is not judged safe on a
   misspelling.

## States

| State | Web | macOS app |
|---|---|---|
| Read with revision | Out of scope: the website runs no MCP server and writes no file | The chat's tool row shows the answer; nothing new to do |
| Guarded write done | Out of scope: as above | The permission card lists `expected_revision` beside `confirm`; the meaning review stays available (no `guard_mismatch`) |
| `guard_required` | Out of scope: as above | The tool row shows the refusal sentence; the agent retries; the person approves the retry's card |
| `vault_conflict` | Out of scope: as above | Same as above; the person's own edit stays on disk and in the editor |
| `too_large` | Out of scope: as above | The tool row shows the sizes; the agent splits the text |
| `expected_mtime` notice | Out of scope: as above | Works as 2.15; the review compares the time as today |
| Dry run | Out of scope: as above | The tool row shows `ok:true, dryRun:true` and the revisions; no card |
| Largest measured vault (12k nodes, README) | Out of scope: as above | `list_concepts` pages of 500 rows grow by about 30 characters per row |

## Copy

Agent-facing English sentences in Rust (MCP answers are not in a catalogue). The tool row shows
them verbatim.

| Key | Where | English |
|---|---|---|
| `guard_required` | single write | `{slug} needs expected_revision: this call replaces its {body\|{keys}\|file}. It is at revision {rev} now, and its current text is in current. If your change still fits that text, send the same call with expected_revision: "{rev}".` |
| `guard_required` | `patches` | `{n} patches need expected_revision because each replaces a body or a list: patches[{i}] ({slug}), ... Nothing was changed. Read them with get_concepts({slugs:[...], body:"full"}) and send each revision it returns.` |
| `vault_conflict` | replaces `RECOVERY_AFTER_CONFLICT` (`write_checkpoint.rs:184-186`) | `{slug} changed after revision {sent}; it is at {rev} now. Nothing was changed. Its current text is in current: merge your change into it, then send the call again with expected_revision: "{rev}".` |
| `too_large` body | patch, add | `body is {n} bytes; a node body holds at most 24,576 bytes (UTF-8). Nothing was written. Move detail into linked nodes with add_concepts and keep this body to what defines the node.` |
| `too_large` title | patch, add | `title is {n} characters; a title holds at most 200. Nothing was written. Put the longer wording in the body.` |
| `too_large` why | add_relations | `{row}.why is {n} characters; a why holds at most 300. Nothing was written. Keep the reason to one or two sentences.` |
| notice | `expected_mtime` used | `expected_mtime compares times to the millisecond and is retired in 2.17.0. Send expected_revision: "{rev}" instead; it compares the file's exact contents.` |
| notice | both sent | `expected_mtime was not compared: expected_revision decides when both are sent.` |
| notice | finalize with answers | `expected_revision was not compared: with answers, only the ## Competency answers section is replaced, so edits elsewhere in the file are kept.` |
| `read_only` | any write | `{tool} changes files, and this server runs read-only (OATLAS_READ_ONLY). Nothing was written. Read tools still answer.` |

No catalogue string changes in this release. `detail.briefPrompt` (en, ko, ja, zh) still works
because `expected_mtime` is accepted, so its edit ships with the 2.17.0 retirement (Later 1).
Changing it before the server accepts `expected_revision` would make the briefed write answer
`unknown_argument`. The replacement clause, in English: "Before writing, pass the revision from
get_concepts as expected_revision and change only the body with patch_concept." The Korean, Japanese
and Chinese clauses are written into their catalogues with that edit, since `docs/` prose stays
English.

## Edge cases

- **Zero and one.** An empty body still has a revision, and replacing it needs the guard. An empty
  vault lists no rows.
- **Largest measured count.** A 12k-node vault (README) with 500-row pages; AC 7 bounds the growth.
- **First run.** An agent that never read the file gets `guard_required` with `current`; one retry.
- **Hangul.**
  - The revision covers bytes, so an editor that rewrites NFC as NFD causes a conflict, rightly.
  - The body cap gives Korean about 8,192 syllables against 24,576 English letters: fair by tokens,
    not by characters.
  - The title counts characters.
  - The app hashes decoded text (`task-baseline.ts:144`), so a file with a BOM shows the review as
    unavailable: a safe miss.
- **Moved, renamed or unreadable.** A moved vault root answers `not_found` as today, and an
  unreadable file `tool_error` as today. After a guarded rename the revision is of the moved bytes.
- **Two edits at once.**
  - In one server, writes take turns (`dispatch.rs:46-50`).
  - Across two processes, the byte check at the rename narrows the window to the instant between
    compare and rename (Later 3).
  - A touch that changes only the time is no conflict, and neither is a revert to the exact bytes.
- **Offline.** Nothing leaves the computer; nothing changes.

## Out of scope

- Audit finding 11 (dangling references, kind rules): it decides refusal versus finding per tool,
  not freshness or size.
- Caps on other frontmatter values: none measured over 200 characters yet.
- `destructiveHint` on `patch_concept`: annotations are per tool, and no host is known to act on
  them.
- The app's own writers: the `fix/edit-detection-*` branches cover them.
- The protocol move: Later 2.

## Acceptance criteria

1. **Same-instant red.** Given each required-guard write in the table, and a file edited after the
   read with its `st_mtime_ns` restored, or set 0.4 ms later: when the write sends the read's
   `expected_revision`, it answers `vault_conflict` with `currentRevision` and `current`. The
   planted line is still on disk, and the 2.15 binary run on the same case erases it.
   `src-tauri/crates/mcp-server/tests/write_revision.rs` checks this, as does
   `tests/differential/corpus/safety/same-instant-edit.jsonl`.
2. **Omitted-guard red and one retry.** Given each required-guard write without a guard: it answers
   `guard_required`, the file's bytes are unchanged, and resending with `currentRevision` gives
   `ok:true` and a `revision` equal to the hash of the bytes on disk. Same test file.
3. **Revision everywhere, chain with no re-read.**
   - Every field placed under A equals the first 16 hex characters of the SHA-256 of the file's
     bytes.
   - An unguarded key patch answers no `revision`.
   - `get_concepts`, then a guarded `patch_concept`, then another, then a guarded `delete_concept`
     succeeds using only the revisions each answer returned.

   Same test file.
4. **Coexistence.**
   - `expected_mtime` alone satisfies a required guard and adds the notice.
   - Sent together, a stale `expected_mtime` and a current `expected_revision` write, with the
     "not compared" notice.
   - A stale `expected_revision` with a current `expected_mtime` answers `vault_conflict`.

   Same test file.
5. **Size cap red.**
   - A 201-character title, a 24,577-byte body (8,193 Hangul syllables included) and a
     301-character `why` each answer `too_large`, and nothing is written.
   - At exactly the cap, the write is `ok`.
   - A frontmatter-only patch on a hand-written 40 KB file is `ok`.

   `src-tauri/crates/mcp-server/tests/write_size_caps.rs`.
6. **Code-mapping table.** One table-driven test plants every row of the C table and asserts
   `errorCode`, `legacyErrorCode` (present exactly when the code changed) and `ok`. It also asserts
   that no answer carries `conflict`. `src-tauri/crates/mcp-server/tests/error_code_table.rs`.
7. **Surface check.**
   - `pnpm docs:surface:check`, `pnpm mcp:differential` (each changed golden listed in the PR) and
     `cargo test -p mcp-server` pass.
   - Every description in `tools/list` is at most 4,096 characters, and `tools/list` grows at most
     2,000.
   - No write tool has `readOnlyHint: true`.
   - `list_concepts` on `docs/ontology` grows at most 15%.
   - `rg 'expected_mtime' .agents src/features/vault-agent` finds each line only beside
     `expected_revision`.
8. **Installed-app walk with recovery proof.**
   - In the built app on a scratch copy of `docs/ontology`, Claude Code replaces a node's body
     while the walker appends a line in an editor and restores its time. The agent gets
     `vault_conflict`, merges, retries once, and both texts are on disk.
   - The permission card shows `expected_revision`, and the meaning review is available.
   - The capture stays outside the repository, and the PR cites its path.

## Risks

1. **Agents treat `currentRevision` as a vending token and retry blindly, and the loss returns one
   step later.**
   - First slice: the single-file refusal carries `current`; the batch refusal carries no tokens;
     the message tells the agent to compare.
   - Probe: in AC 8, and in five Claude Code and Codex transcripts on the dogfood copy, count the
     retries that drop the planted line. Above one in five, `vault_conflict` answers withhold
     `currentRevision` until a read.
2. **Answers grow past host limits.**
   - First slice: 16-hex tokens, `current` capped at the body cap, and no text in batch refusals.
   - Probe: the AC 7 measures, and `get_concepts` full on a capped Korean node counted with the
     token-count API (the 8k estimate is an assumption).
3. **Callers break.** These are prompts that body-patch without a guard, the app review that
   expects a time, and scripts that branch on `conflict`.
   - Design: `expected_mtime` still satisfies the guard in 2.16, `legacyErrorCode` is sent for one
     minor, and R5 updates every call site in Today together with the app review.
   - Probe: `pnpm decisions:find`, and the issue tracker for "guard_required" in the two weeks after
     release.

## Later

Build order of this release (each slice updates its own tools' schema, descriptions and goldens).
Everything lands after the three in-flight slices, on one integration branch, and ships as one
minor release, so agents adapt once:

- **R1 (first slice).** `revision` on `get_concepts`; `expected_revision` on `patch_concept` (single
  and `patches`), `delete_concept` and `merge_concepts`; the required guard, `guard_required`,
  `vault_conflict` with `current`, and the coexistence rules. It closes the data loss (T1, T3, T4,
  T6, T7), the money/data risk.
- **R2.** The revision in the other places A lists; the guard on whole lists and maps, on
  `overwrite`, and on finalize; the app review and card accept `expected_revision`.
- **R3.** Size caps, `too_large`.
- **R4.** The code table, `legacyErrorCode`, dry-run `ok`. `mcp-write-correctness` owns
  `find_backlinks.rs` (finding 9); if it lands `exists:false` instead of `not_found`, R4 switches it.
- **R5.** Rollout:
  - `mcp/README.md`, including the SHA-1 line at :24, and
    `docs/ontology/capabilities/mcp-tool-server.md`;
  - `guides.json` `write_safety`, regenerated `docs/.generated/mcp-surface.json`, the skills,
    `system-prompt.ts` and the docs listed in Today;
  - a `mcp/CHANGELOG.md` entry and `pnpm record:new -- --kind=change`;
  - version 2.16.0. It is a minor because schemas are read each session and every changed answer
    names its next call; if the owner wants strict semver, the release PR renames it 3.0.0.

After the release, ranked:

1. **2.17.0.** Retire `expected_mtime`/`expected_into_mtime` to retired answers, drop
   `legacyErrorCode`, change `detail.briefPrompt` in all four locales. It comes next once 2.16 has
   been out one release.
2. **Protocol 2026-07-28** as its own spec. Next when Claude Code or Codex sends 2026-07-28 by
   default (probe: their `protocolVersion`).
3. **Cross-process write lock** (an advisory lock file in the vault). Next if two server processes
   are seen writing one vault.
4. **Section hashes for anchored body edits.** Next if retries show agents resending whole bodies to
   change one section.

## Owner question

None. The guard set, the caps and the version are decided above, each with how to reverse it.

## Revisions

- 2026-12-16: first draft.
