---
title: MCP writes check the revision the agent read
doc_type: spec
status: historical
area: mcp
date: 2026-12-16
decisions: [7b5c2c49-5bd5-43a2-9b53-dc0400bace99, 13cd18ec-b8e6-415d-b593-680a8950fb5d, 7502bc60-a0da-438f-92d8-f155c097f351]
---

# MCP writes check the revision the agent read

**In one minute.** A full read of a vault file answers a `revision`: the first 16 hex characters
of the SHA-256 of its exact bytes. A token is handed out only beside the text it certifies.

- **Guard required:** a write that replaces content an agent could have read stale needs
  `expected_revision`. That covers a body, an existing key's value, a relation's note, a delete, the
  absorbed side of a merge, a rename over a file, with a new body or with another `domain`, and
  finalize once the project has answers.
- **No guard or a stale one:** nothing is written. The refusal comes before any consent card and
  carries the current revision with the whole current text, so one retry succeeds without another
  read.
- **A body longer than a full read shows** (40,000 characters) is never replaced, guard or not.
- **Unguarded writes** (adding a key, anchored relation edits, creates) answer no token at all,
  neither a `revision` nor an `mtime`.
- **`expected_mtime`** stays accepted, with a notice.
- **Size caps:** titles over 200 characters, `why` over 300, and bodies over 24,576 bytes that grow
  the body answer `too_large`.
- **Error codes:** each failure meaning gets one code.

One release, 2.16.0, built in five slices on main after the MCP audit batch (#4628).

## Person and moment

1. **Who.** The core person of decision 1c8b10e1, a developer who hands changes to Claude Code or
   Codex. Their agent writes the map through MCP while they, the app, or a second agent edit the
   same Markdown file. The product promise is "agents write directly, humans make final judgments"
   (`docs/PRODUCT-DIRECTION.md:91-93`). A judgment that is silently erased was never made.
2. **The moment, as measured.** No person has reported a lost edit. The evidence is the lead's
   planted MCP audit of 2026-12-16 (not committed), finding 1:
   - the agent reads a node, someone appends a line, the agent replaces the body, and the line is
     gone (T1, no guard);
   - with a guard, the line is still lost when the edit keeps the file's time (T3) or lands 0.4 ms
     later (T4);
   - delete (T6, T7) and merge lose text the same way.

   The audit ran on 2.15. Since #4626, main refuses T3 and T4 when the time came from a read in
   the same server session (Today, "The guard"). They still lose the line after a restart, or
   when a later read at the same time replaced what the session remembers. T1 is unchanged.
3. **Evidence still missing.** That agents usually omit the guard (T1 as the default behaviour) is
   not observed yet. R1 counts the `patch_concept` calls with a `body`, with and without a guard,
   in the local Claude Code and Codex transcripts on this machine, when there are any. Acceptance
   criterion 8 captures a real session.
4. **For whom, and what Atlas is remembered for.** For the developer whose agent writes while they
   also edit. Atlas never overwrites text that someone wrote after the agent read the file.

## Today

**The guard and the in-call check**

- The guard is optional: `expected_mtime.rs:59-61` returns `Ok` when it is absent.
- Two times under 1 ms apart count as equal (`confined-files/src/modified_time.rs:54-56`).
- Since #4626 (c5c3da6835), the session also remembers, per slug, the time and SHA-256 of the
  version it last handed out or wrote (`served_versions.rs:1-6`):
  - every `get_concepts` and `list_concepts` row records one (`get_concepts.rs:406-407`,
    `list_concepts.rs:204`), and so does every applied plan (`write_checkpoint.rs:159-185`);
  - a sent `expected_mtime` equal to that time is refused when the bytes differ
    (`expected_mtime.rs:62-69`, `served_versions.rs:57-69`);
  - the memory is gone after a restart, a later read at the same time replaces it
    (`served_versions.rs:5-6`), and a time the session never gave is judged by time alone.
- A `body` replaces the whole body (`writes/patch_document.rs:102-104`).
- Within one call the check is partial. The plan records the text it read
  (`patch_document.rs:107-109`, `referrer_rewrites.rs:94-98`). At apply time the plan compares that
  text (`confined-files/src/write_plan.rs:116-124,416-417`). It then reads the file again as
  `before` (`:419-424`), and the rename compares against `before` (`:428-431`,
  `atomic_write.rs:333`). An edit that lands between that compare and the re-read is overwritten.
- How the write paths fail at commit:
  - a changed file at commit, or a create whose target appeared mid-call, is `ChangedOnDisk`, which
    answers `tool_error` (`write_plan.rs:416-417`, `atomic_write.rs:161`,
    `write_checkpoint.rs:202-207`);
  - an `EEXIST` answers `conflict` (`atomic_write.rs:154-157`).

**Hashes and locks**

- The read cache keeps a SHA-256 of each file's bytes (`vault-document/src/loaded_document.rs:67-68`).
  `with_body` copies that digest into a document whose body is not those bytes (`:159-179`).
- The desktop index keeps one per file too (`vault-index/src/lib.rs:776-779`).
- `mcp/README.md:24` says SHA-1. None of our crates depends on a SHA-1 library. `sha2` uses the
  ARMv8 instructions (`src-tauri/Cargo.toml:105-108`).
- The consent card is asked when the permit is made, before the handler reads anything
  (`write_checkpoint.rs:71-87` `Permit::pass`, `consent/mod.rs:81-100`).
- One server process runs one write at a time (`dispatch.rs:46-50`, `write_checkpoint.rs:66,79`).
  Nothing serializes two processes.

**Tokens handed out**

- `add_relations` returns a time only to a row whose guard matched (`add_relations.rs:55-69`).
- `patch_concept` returns `mtime` from a stat taken after the rename, guarded or not
  (`patch_concept.rs:84`, `patch_batch.rs:156`, `patch_document.rs:148`). Decision 7b5c2c49 made
  every write answer carry it.
- A patch whose planned text equals the file writes nothing and answers `changed:false` with the
  current `mtime`, alone or in `patches` (`patch_document.rs:106,140-149`,
  `patch_batch.rs:182-186`; #4628).
- `list_concepts` rows carry `mtime` for `since`, and so do excerpt-mode `get_concepts` rows
  (`concept_row.rs:60`, `get_concepts.rs:133-135`).
- `delete_concept` (`captured`) and `merge_concepts` (`capturedFrom`) return the whole removed body,
  cut at 40,000 characters like a full read (`delete_concept.rs:32-47,142,157`; #4628). The merge
  dry run carries `capturedFrom` too (`merge_concepts.rs:136-139`). The delete and rename dry runs
  show no body (`delete_concept.rs:124-126`, `rename_concept.rs:179-193,433-437`).

**What a write may change**

- `rename_concept` with `newKind` replaces the body with no required guard:
  - with `body` given (`bodyAction: replaced_explicitly`), at `rename_concept.rs:315-319,374-388,453-456`;
  - or with a regenerated starter when the old body holds 800 characters or fewer and still
    contains a starter phrase (`regenerated_starter`, `:262-288`).
- Same-key scalar patches are last-writer-wins. T5 kept a concurrent new key, but `title`,
  `summary_*`, `display_*` and `status` hold a person's prose.
- A frontmatter edit changes only keys at the frontmatter's margin, the keys the vault reads; a
  line indented under a key is part of its value. A nested value is refused as the existing
  `invalid_arguments` (`write_gates.rs:65-71`; #4628).
- Finalize requires `expected_mtime` (`finalize_project_meaning.rs:412-414`) and skips it when
  `answers` is given (`:434-439`), so any number passes (audit finding 12).
- Titles and bodies have no size cap (finding 8). A `why` over 300 characters is refused as
  `invalid_arguments`, in `add_relations` and in `remove_relation`'s `replaceWith.why`
  (`add_relations.rs:30-43,94`, `remove_relation.rs:206`; #4628). The largest real bodies are 12,122 bytes
  (`docs/ontology/capabilities/companion-memories.md`) and 2,098 bytes
  (`samples/storefront.ko/storefront.md`). The longest title has 43 characters (measured today).

**Codes and the protocol**

- A stale write is `vault_conflict`, but it is `conflict` inside `patches`
  (`patch_batch.rs:34-38`).
- `conflict` has other meanings too:
  - a duplicate create, and a slug repeated in one `add_concepts` batch
    (`add_concepts.rs:253-262,309-316`);
  - a taken rename target (`rename_concept.rs:105-119`, `:341-346`);
  - identical slugs (`:73-78`, `merge_concepts.rs:43-48`);
  - a backup that already exists (`absorb_document.rs:243-249`);
  - an absorbed file that moved, or is not the file the card named (`absorb_document.rs:153`,
    `write_checkpoint.rs:112-123`);
  - a sentence `plain_refusal` codes by its words ("already exists", "conflict", "identical";
    `plain_refusal.rs:14,27-39`).
- Argument mistakes answer `tool_error` (`patch_batch.rs:99-107,125-128`, finding 10), and so does
  read-only mode (`write_checkpoint.rs:40-50`).
- `error.rs:22-23` says: "a code may be added, and an existing one keeps its meaning."
- The server negotiates five versions, newest 2025-11-25 (`protocol/methods.rs:20-26`).
- The longest description has 2,395 characters (`surface/tools.json`, `add_concepts`). `tools/list`
  is 64,940 characters (audit 14).

**Landed on 2026-12-16, unreleased** (`mcp/CHANGELOG.md:5-39`)

- #4628 (1e68a6ff67) carries the no-op patch, the `why` caps, the nested-value and indented-key
  refusals, and the whole bodies from delete and merge cited above. It did not touch
  `find_backlinks.rs`.
- It also keeps graph query replies within 48 KiB: nodes are listed once in `nodesBySlug`, and a cut
  reply adds `narrowedToFit` naming a narrower `nextCall`
  (`tools/query_ontology/reply_shape.rs`, `mcp/README.md:1003-1012`).
- Its annotations say `destructiveHint` on every write that can replace or remove what is in a file
  or binding, `patch_concept`, `finalize_project_meaning` and `connect_project_source` included
  (`mcp/README.md:76-88`, decision 5825ae65).
- #4626 (c5c3da6835) moved the app's own writers to the bytes rule, and added the session memory of
  served versions described under "The guard".

**Callers of the guard and of the codes**

- Skills:
  - `.agents/skills/ontology-sync/workflow.md:73,123,133`;
  - `.agents/skills/ontology-extract/workflow.md:77` and `guides/wiki-page.md:82`;
  - `.agents/skills/security-audit/workflow.md:29`.
- App prompts and catalogue:
  - `src/features/vault-agent/model/system-prompt.ts:35,67`;
  - `messages/{en,ko,ja,zh}/projectPages.json` `detail.briefPrompt`.
- User vaults: `templates/starter-vault/en/AGENTS.md:27` and `ko/AGENTS.md:25`, copied into them.
- Guides and docs:
  - `.claude/rules/surfaces.md:90`;
  - `surface/guides.json` `write_safety`, which already calls `ok` "legacy";
  - `docs/AGENT-GRAPH-WORKFLOW.md`;
  - `docs/guide/{connect-agent,growing-vault,studio}.md`.
- App code that reads the guard:
  - the permission review needs a numeric `expected_mtime` or shows `guard_mismatch`
    (`src/widgets/acp-chat-panel/model/use-task-meaning-review.ts:231-234`);
  - the card lists three guard keys (`.../task-review/proposal-guards.ts:12`);
  - the change set hides the same three (`src/entities/knowledge-graph/lib/ontology-change-set.ts:60`).
- `dogfood:release-gate` requires dry runs to answer `ok:false`
  (`scripts/lib/dogfood-walk/run-dogfood-walk.mjs:102-103`, `walk.test.mjs:81-85`).
- No skill or agent branches on an `errorCode` value (grep, 2026-12-16).

## Patterns that already worked

1. **HTTP conditional requests** ([RFC 9110 §8.8, §9.3.4, §13.1.1, §13.2.2](https://www.rfc-editor.org/rfc/rfc9110),
   [RFC 6585 §3](https://www.rfc-editor.org/rfc/rfc6585#section-3)).
   - **Mechanism.** A write sends back an opaque validator in `If-Match`. A mismatch answers 412,
     and 428 demands the precondition. `Last-Modified` is weak (§8.8.2), and `If-Match` wins over
     `If-Unmodified-Since` (§13.2.2). A PUT answer sends no validator when the stored content is
     not what was sent (§9.3.4).
   - **How it fails.** A client re-fetches a validator and sends it without looking.
   - **Borrowed:** a strong validator, a demanded precondition, content over time, and no token
     after a merging write.
   - **New:** the refusal carries the whole text, so the read and the refusal are one call, and
     reads that show partial text carry no token.
2. **GitHub contents API `sha`** ([docs](https://docs.github.com/en/rest/repos/contents)). Update
   and delete need the blob SHA; create sends none. It fails as 409 loops on busy files.
   **Borrowed:** required for replace and delete, and "must not exist" for create.
3. **Racy Git and VS Code's mtime+size check** ([racy-git](https://git-scm.com/docs/racy-git);
   `microsoft/vscode` `src/vs/platform/files/common/fileService.ts`, per the research brief). An
   edit inside one clock tick keeps its time and size, and the check misses it. Git rehashes entries
   too close to the index write, and our cache does the same for 2 s (`mcp/README.md:27-29`).
   #4626's served versions apply the same rule to a time this session handed out.
   **Borrowed:** bytes decide.
4. **Anchored edits** ([tumf/mcp-text-editor](https://github.com/tumf/mcp-text-editor)
   `range_hash`). An edit names the hash of the range it replaces. LSP versions are optional, and
   the reference filesystem MCP server has no token (the sources disagree). **Borrowed:** an edit
   anchored on one list item needs no whole-file token. Retired arguments answer "Deprecated. Use
   X" (Scalekit, Nov 2026, per the research brief), as `retired_arguments.rs` already does.

## Problem and alternatives

The server cannot tell whether the agent saw the text it replaces. Time is the wrong witness, an
absent witness is accepted, and any read can refresh the witness without showing the text.

| Option | Closes T1/T6 | Closes T3/T4 | Cost | Verdict |
|---|---|---|---|---|
| Status quo: optional `expected_mtime`, bytes-checked when this session served the time (#4626) | no | within one session, until a later read or a restart | none | loses text |
| Require `expected_mtime` | yes | as the status quo | one argument | weak validator (§8.8.2) |
| Optional content revision | no | yes | one field | an omitted guard still loses text |
| **Required revision where content is replaced, handed out only beside its text** | yes | yes | one retry on the first write | chosen |
| Server three-way merge | yes | yes | keeps every read's bytes | rejected: surprising merges |
| Leases taken on read | yes | yes | stale leases when a session dies | rejected: editors take none |

### A. Revision token

**Hash.** SHA-256 of the file's raw bytes.

- The guard hashes the bytes `SourceDocument::read` returned. Those are the bytes the plan expects
  at commit, never the cache digest or a `with_body` document.
- The revision a write returns is the SHA-256 of the text that call committed, never a stat or a
  read after the rename.
- R1 makes the commit expectation the entry's own expected text instead of `before`, which closes
  the in-call window described in Today.
- Rejected: SHA-1, which we do not use and which is weaker, and BLAKE3 or xxHash, which would add a
  second hash and a new crate for no measured need.
- The guard does not depend on which lines are keys: both frontmatter readers take only margin
  lines as keys, and the refusal of an edit to a key read from an indented line is retired. The
  revision hashes the whole file, and "a key that exists on disk" in the guard table is whatever
  the vault reads back.

**Encoding.** The first 16 lowercase hex characters (64 bits). The token is compared only with the
same file's bytes, so the odds of a false match are 2^-64 per write. Schema:
`pattern: ^[0-9a-f]{16}$`. Rejected: 64 hex, which only matches `expectedSha256`, a citation that
others verify.

**Fields.** Answers carry `revision`, and writes take `expected_revision`.

- Merge takes `expected_into_revision` and answers `fromRevision`, and `intoRevision` only when
  `expected_into_revision` matched.
- Rename takes `expected_target_revision` and answers `targetRevision`. With `overwrite` the file
  then holds the source's text, so `targetRevision` is answered only when the source's
  `expected_revision` was also sent and matched: a token never certifies text its caller did not
  read.

**Who hands out a revision.** Only answers that show the text it certifies:

- `get_concepts` with `body:"full"`. A body cut at the 40,000-character delivery cap still gets
  one, for the writes that leave the body alone. No guard lets a write replace or finalize such a
  body, because its end was never shown; the refusal is `too_large` and says what still works.
- `guard_required` and `vault_conflict` refusals on one file, which carry the whole text;
- the `merge_concepts` dry run, as `fromRevision` beside `capturedFrom`;
- the `delete_concept` dry run, beside a `captured` that R2 adds to it, the same whole body the
  confirmed delete already returns;
- writes whose guard matched, and creates (`add_concepts`).

Excerpt-mode `get_concepts`, `list_concepts` rows, `find_backlinks` matches and the
`rename_concept` dry run, which shows no body, carry none. A token fetched after the text it covers
lets stale text through (review finding 2b).

The same rule covers `mtime` in write answers. An unguarded write, the no-op patch
(`patch_document.rs:140-149`) included, answers neither `revision` nor `mtime` (§9.3.4). This amends 7b5c2c49, which made every
write answer carry `mtime`. Read rows keep `mtime` for `list_concepts(since)`. The first
`answers` of a project return no revision.

**Batches.** A guard in `patches` or `relations` is compared with the file as the call found it,
so the call's own earlier rows never make a later row stale.

**Which writes require the guard.**

| Write | Guard | Why |
|---|---|---|
| `patch_concept` with `body` (single or `patches` row) | required | replaces the body (T1) |
| `patch_concept` replacing or removing a key that exists on disk with a different value (scalar, list or map) | required | last-writer-wins on a person's prose or a whole list |
| `patch_concept` adding only keys absent on disk, or setting values they already have | optional | nothing on disk is replaced (T5) |
| `delete_concept` with `confirm: true` | required | T6, T7 |
| `merge_concepts` with `confirm: true` | from required; into optional | from is deleted; into gets key edits |
| `rename_concept` with `overwrite: true` | `expected_target_revision` required | replaces the target |
| `rename_concept` with `newKind` whose `bodyAction` is `replaced_explicitly` or `regenerated_starter` | `expected_revision` required | replaces the body (`:262-288`, `:374-388`) |
| `rename_concept` with `newKind` that changes or drops a held `domain` | `expected_revision` required | the key is replaced like any other; the preview's `warnings` name it |
| `rename_concept` without overwrite and without either change | optional | moves the current bytes |
| `finalize_project_meaning` without `answers` | required | certifies the reviewed body |
| `finalize_project_meaning` with `answers`, when the body has a `## Competency answers` section | required | replaces answers a person may have corrected |
| `finalize_project_meaning` with the first `answers` | optional, not compared | no section exists, so no text is replaced |
| `add_relations` with a `why`, `remove_relation` with `replaceWith`, when another note or `domain` goes | required | a note is a person's prose; the answer gives it back as `removedRationale` |
| `add_relations`, `remove_relation` otherwise | optional | anchored on the lines of one edge |
| `add_concepts`, dry runs | none | a create must not exist; a dry run writes nothing |

An optional guard that is sent is compared, except beside the first `answers`, whose answer says it
was not. The schema drops finalize's `required`. This closes finding 12: where the guard proves
something it is required and compares bytes, and elsewhere nothing is demanded.

**What an anchored edit may touch.** Adding, removing, renaming or merging one edge changes the
lines of that edge. The reader carries no comments, notes of several lines or text in another form,
so a key is never written again from what the reader gave.

- Kept as written: comments, every other entry, a note of several lines (it moves with its edge, and
  goes whole, given back in the answer, when its edge is removed), and a value that is not a list
  when an edge is only removed or renamed.
- Refused, with the file named and no file changed: an entry added where text or a map stands in the
  place of a list, or text in the place of the notes; the removal of an item with lines under it; a
  new `why` over a note of several lines; two different notes that a merge or rename would make one.
- A patch skips a key that has the value already. The order of a list is part of its value.
- A patch of a key that holds comments changes it by its entries. A comment that goes with a
  replaced value or a removed key is given back in `notice`, with its line. A patch is refused, with
  the file and line named, where it would drop a map member of several lines, words under an item,
  the lines under a list that is read as one line of text, or a member whose name comes again below
  it, since a read gives the last one.
- A delete, a merge and a rename over a file give back, in the `notice` of the preview and of the
  answer, the frontmatter text of the removed file that no read shows. They refuse nothing for it,
  unless it is over 40,000 characters: then they answer `too_large`, and so does a patch, whose rows
  share the cap as they share the answer. A stale guard answers before that cap.
- A rename over a file answers no body, so its `notice` also names the replaced file and says that
  its body is then only in Git history. It refuses nothing for it.
- A comment under a note that goes stays, unless it would become a line of the `|` note then above it
  or stands under a `|` note that goes. Then it goes too: `remove_relation` gives it back in `notice`,
  with its line, and a move of references in `warnings`.

**Order of checks.** Arguments come first, then `write_path` and `SourceDocument::read`. Only then
can a write tell whether a guard is required, because that depends on the values on disk.

- **Missing guard.** `guard_required` answers before the consent card, so a person never approves
  a call that will be refused.
- **Guard present.** The card is asked. The plan then reads the file again under the write lock and
  compares the guard with those bytes, which can answer `vault_conflict` after the card.
- **`current`.** It is built only after `write_path` and the read succeed, so a refusal never shows
  a file outside the writable vault.

**Single-file refusals.** `guard_required` and `vault_conflict` are `isError` results that carry
`currentRevision` and `current`:

- `current` is the file's frontmatter and body as `get_concepts({body:"full"})` gives them, with
  the same 40,000-character cap;
- it is always the whole text, never only the keys sent. A token beside a part would refresh a
  stale body.

**Batch refusals.** A `patches` refusal (`guard_required` or `vault_conflict`) names every row
concerned by index and slug.

- It carries no `current` and no `currentRevision`: twenty bodies would pass the 25k-token cap, and
  a token without its text is the hole that finding 2 describes.
- It names one `get_concepts({slugs:[...], body:"full"})` call, as `narrowedToFit` names the next
  graph query instead of growing the reply (#4628).

**Coexistence with `expected_mtime`.**

- **2.16.** `expected_mtime` and `expected_into_mtime` are compared as today: by the 1 ms rule,
  and against the bytes this session served with that time. They satisfy a required guard, and
  the answer adds a `notice`.
- **Both sent.** `expected_revision` decides, and the time is ignored with a notice (§13.2.2). A
  touched file whose bytes are unchanged is not a conflict.
- **Known gap.** A read row's `mtime` passed as `expected_mtime` still refreshes stale text: a
  later list or excerpt read at the same time replaces the served bytes, and a restart forgets
  them. Only `expected_revision` closes T3, T4 and finding 2. Later 1 bounds the gap without
  failing any vault.
- **Rejected:**
  - retiring `expected_mtime` at once breaks careful callers and vaults whose `AGENTS.md` teaches
    it;
  - making #4626's served versions the guard: they are lost on every restart, a later read
    replaces them, another process's reads are unseen, and they leave T1 open.

### B. Size limits

The code is `too_large`, and nothing is written. A hand-written file over a cap still reads and
takes key patches.

| Field | Cap | Evidence |
|---|---|---|
| `title` | 200 characters (`maxLength`) | longest real title 43; every list row echoes it (finding 8) |
| `body` | 24,576 bytes UTF-8, refused only when the new body is also larger than the body it replaces | 2x the largest real body (12,122 B). A full read of a capped node is about 6k tokens in English, and about 8.2k Hangul syllables (about 8k tokens, assumed) in Korean: below Claude Code's 10k warning ([docs](https://docs.claude.com/en/docs/claude-code/mcp)). Bytes track tokens across scripts; characters do not. The growth rule keeps a typo fix on a large hand-written node possible. |
| `why` | 300 characters | already refused as `invalid_arguments` in `add_relations` and `remove_relation` (`replaceWith.why`) by #4628; R3 recodes both `too_large` |

A separate code follows HTTP 413 standing apart from 400, because the recovery (split or shorten)
differs from fixing a type. Rejected: `invalid_arguments` with a limit field.

### C. Error codes, one per meaning

- **Added:** `guard_required`, `already_exists`, `too_large` and `read_only`. `conflict` is no
  longer sent.
- **Kept:** `invalid_arguments` is an existing code. #4628 already answers it for a nested value,
  an indented key and a long `why`; 2.16 moves more argument mistakes into it.
- **No alias field.** No code in the repository branches on codes, and MCP sends tool errors for
  the model to read ([MCP 2025-11-25, Tools](https://modelcontextprotocol.io/specification/2025-11-25/server/tools)).
- **`vault_conflict` keeps its name**, so the most-documented code needs no migration.
- **Records:** the `error.rs:22-23` contract change is decision 13cd18ec; the amendment of 7b5c2c49 is
  decision 7502bc60.

| Situation | Today (main) | 2.16 |
|---|---|---|
| Stale guard, single or `patches` row | `vault_conflict` / `conflict` | `vault_conflict` |
| File changed at commit (`ChangedOnDisk`, `write_plan.rs:416-417`, `:451-455`); absorbed file moved or not the one the card named | `tool_error` / `conflict` | `vault_conflict` |
| Required guard missing (finalize included) | written / `tool_error` | `guard_required` |
| Create target appeared mid-call; `EEXIST`; rename target, backup or name taken | `tool_error` / `conflict` | `already_exists` |
| Identical slugs; names differing only in case; a slug repeated in one `add_concepts` batch | `conflict` / `tool_error` | `invalid_arguments` |
| `slug` with `patches`; batch size; repeated row; `..`; ambiguous tail; `organization/` place | `tool_error` | `invalid_arguments` |
| Nested frontmatter value; edit of a key read from an indented line | `invalid_arguments` | `invalid_arguments` (unchanged) |
| Read-only mode | `tool_error` | `read_only` |
| Title or body over cap; `why` or `replaceWith.why` over 300 | written / `invalid_arguments` | `too_large` |
| `find_backlinks` on a missing slug | `isError:false`, matches | unchanged, plus `exists:false` |
| `remove_relation` on an absent edge | `ok:false` | `ok:true, changed:false, alreadyAbsent:true` |

`plain_refusal` codes a sentence `conflict` when its words say so (Today). In 2.16 each such
sentence takes the code of its situation's row; R4 replaces the word match.

`find_backlinks` stays a success for a missing slug. Wiki links to a deleted slug still match
(`vault-document/src/backlinks.rs:189-236`), and they are how an agent repairs dangling referrers
after a delete (`delete_concept.rs:132-137`).

Dry-run `ok` stays `false`:

- `write_safety` already tells agents to decide from `previewReady`, `canConfirm` and
  `blockedReasons`;
- no consumer would gain from the change;
- `dogfood:release-gate` depends on `ok:false`.

### Protocol 2026-07-28: a follow-up

The changes are in the transport: no `initialize`, a required `server/discover`, `resultType` on
every result, and no sessions ([changelog](https://modelcontextprotocol.io/specification/2026-07-28/changelog)).
They are independent of this wire, and bundling them would double the reach and the red goldens.
That revision carries cross-call state as server-minted handles in tool arguments, which is what
this design does.

## Flow

1. When the agent calls `get_concepts` with `body:"full"`, Atlas answers each node with `mtime`
   and `revision`. An excerpt or list row answers `mtime` only.
2. When the agent replaces a body with that `expected_revision` and the bytes match, Atlas asks the
   card, writes, and answers the new `revision`, the hash of what it wrote. The next write uses it
   with no read.
3. When the agent omits a required guard, Atlas answers `guard_required` before any card, with
   `currentRevision` and the whole text. Resending with that revision succeeds.
4. When someone edited the file after the read, even keeping its time, Atlas writes nothing and
   answers `vault_conflict` with the text now on disk. The agent merges and retries once, and both
   edits survive.
5. When the agent sends only `expected_mtime`, Atlas behaves as today and adds a notice.
6. When a title, `why`, or a growing body is over its cap, Atlas answers `too_large` with the
   measured size, the cap and the next step.
7. When the agent is wrong, for example `find_backlinks` on a misspelt slug, Atlas answers
   `exists:false`, so an empty list is not read as "safe to delete".

## States

| State | Web | macOS app |
|---|---|---|
| Full read with revision | Out of scope: the website runs no MCP server and writes no file | The chat's tool row shows the answer; nothing new to do |
| Guarded write done | Out of scope: as above | The card lists `expected_revision` beside `confirm`; the meaning review stays available (no `guard_mismatch`) |
| `guard_required` | Out of scope: as above | No card; the tool row shows the sentence; the agent retries and the person approves the retry's card |
| `vault_conflict` | Out of scope: as above | The tool row shows the sentence; the person's edit stays on disk and in the editor |
| `too_large` | Out of scope: as above | The tool row shows the sizes; the agent splits the text |
| `expected_mtime` notice | Out of scope: as above | Works as today; the review compares the time as today |
| Largest measured vault (50,000 files, `mcp/CHANGELOG.md`) | Out of scope: as above | List rows do not grow; a full read adds about 30 characters per node |

## Copy

These are agent-facing English sentences in Rust. MCP answers are not in a catalogue, and the tool
row shows them as they are.

| Key | Where | English |
|---|---|---|
| `guard_required` | one file | `{slug} needs expected_revision: this call replaces {its body\|{key} on disk\|the file}. It is at revision {rev} now, and its whole text is in current (over 40,000 characters: "its text, the body cut at 40,000 characters, is in current"). If your change still fits that text, send the same call with expected_revision: "{rev}".` |
| `guard_required` | `patches` | `{n} patches replace text on disk and need expected_revision: patches[{i}] ({slug}), ... Nothing was changed. Read them with get_concepts({slugs:[...], body:"full"}) and send each revision it returns.` |
| `vault_conflict` | one file; replaces `RECOVERY_AFTER_CONFLICT` (`write_checkpoint.rs:217-218`) | `{slug} changed after revision {sent}; it is at {rev} now. Nothing was changed. Its whole text is in current: merge your change into it, then send the call again with expected_revision: "{rev}".` |
| `vault_conflict` | `patches` | `patches[{i}] ({slug}) changed after the revision it sent. Nothing was changed. Read the changed nodes with get_concepts({slugs:[...], body:"full"}), merge your changes into them, and send the patches again with the revisions it returns.` |
| `too_large` body | patch, add, rename | `body is {n} bytes; a node body holds at most 24,576 bytes (UTF-8), or no more than it holds now. Nothing was written. Move detail into linked nodes with add_concepts and keep this body to what defines the node.` |
| `too_large` unseen body | a body over 40,000 characters that a patch, rename or finalize would replace or certify | `{slug} has a body of {n} characters and a read shows the first 40,000, so this call replaces its body without the rest having been read. Nothing was changed.` and what still works |
| `too_large` title | patch, add | `title is {n} characters; a title holds at most 200. Nothing was written. Put the longer wording in the body.` |
| `too_large` why | add_relations, remove_relation (`replaceWith.why`) | `{row}.why is {n} characters; a why holds at most 300. Nothing was written. Keep the reason to one or two sentences.` |
| notice | `expected_mtime` sent | `expected_mtime compares times and can miss an edit that keeps the time. Read the node with get_concepts(body:"full") and send its revision as expected_revision.` |
| notice | both sent | `expected_mtime was not compared: expected_revision decides when both are sent.` |
| notice | finalize with the first answers | `expected_revision was not compared: the body had no ## Competency answers section, so the answers replaced no text.` |
| `read_only` | any write | `{tool} changes files, and this server runs read-only (OATLAS_READ_ONLY). Nothing was written. Read tools still answer.` |

R5 rewrites the app's `detail.briefPrompt` in en, ko, ja and zh in the same release, because the
app's agents use the bundled server. The English clause becomes: "Before writing, pass the revision
from get_concepts as expected_revision and change only the body with patch_concept." The other
locales' clauses are written straight into their catalogues in R5, since `docs/` prose stays
English. They are not edited now: before R1 lands, the server answers `unknown_argument` to
`expected_revision`.

## Edge cases

- **Zero and one.** An empty body has a revision, and replacing it needs the guard. An empty vault
  lists no rows.
- **Largest measured count.** 50,000 files (`mcp/CHANGELOG.md`). List pages of 500 rows are
  unchanged.
- **First run.** An agent that never read the file gets `guard_required` with the whole text, then
  retries once.
- **Hangul.**
  - Bytes decide, so an editor that rewrites NFC as NFD causes a conflict, rightly.
  - The body cap gives Korean about 8,192 syllables against 24,576 English letters: fair by tokens.
  - The title cap counts characters.
  - The app keeps the BOM (`task-baseline.ts:143`, `ignoreBOM: true`), so its `contentDigest`
    equals the SHA-256 of the file's bytes, and the review compares the first 16 hex of it.
  - Malformed UTF-8 leaves the review unavailable, as today.
- **Moved, renamed or unreadable.** A moved vault root answers `not_found`, and an unreadable file
  `tool_error`, as today. After a guarded rename, the revision is that of the bytes written.
- **Two edits at once.**
  - Within one server, writes take turns (`dispatch.rs:46-50`).
  - Across processes, R1's commit check against the planned text leaves only the instant between
    compare and rename (Later 3).
  - A touch that leaves the bytes alone is no conflict, and neither is a revert to the exact bytes.
- **Offline.** Nothing leaves the computer.

## Out of scope

- **Audit finding 11 (dangling references, kind rules).** It decides refusal versus finding per
  tool, not freshness.
- **Caps on other frontmatter values.** None is measured over 200 characters.
- **Annotations.** #4628 already marks every write that can replace text `destructiveHint`
  (`mcp/README.md:76-88`, decision 5825ae65); the guard changes no annotation.
- **The app's own writers.** #4626 moved them to the bytes rule.
- **The protocol move.** Later 2.

## Acceptance criteria

All Rust tests run with the `test-hooks` feature, and the planted edits use the `before_entry` and
`before_commit` hooks.

1. **Same-instant red.** For every "required" row of the guard table (`body`, an existing key,
   `patches`, delete, merge, rename with `overwrite`, rename with `newKind` in both body actions,
   finalize without `answers` and over existing ones), the file is edited after the read, then its `st_mtime_ns` is
   restored, or set 0.4 ms later.
   - Sending the read's `expected_revision` answers `vault_conflict`.
   - The planted line survives, where 2.15.3 erases it, and where main's `expected_mtime` erases
     it after a server restart or a later `list_concepts` read at the same time.
   - Checked by `src-tauri/crates/mcp-server/tests/write_revision.rs` and
     `tests/differential/corpus/safety/same-instant-edit.jsonl`.
2. **Omitted guard and one retry.** For each "required" row, a call without a guard (with write
   consent on) answers `guard_required`.
   - No card was asked, and the bytes are unchanged.
   - Resending with `currentRevision` gives `ok:true` and a `revision` equal to the SHA-256 of the
     text that call committed.
   - A planted edit between commit and answer does not change that revision. Same file.
3. **Tokens only beside text, and a chain with no re-read.**
   - Excerpt `get_concepts`, `list_concepts` rows, `find_backlinks` matches, and every unguarded
     write answer (the no-op included) carry no `revision`. Unguarded write answers carry no
     `mtime` either.
   - With a planted edit after a full read, a body write that carries the newest token any
     unguarded answer or list row offered is refused.
   - A full `get_concepts`, two guarded `patch_concept` calls and a guarded `delete_concept` succeed
     on the returned revisions alone. Same file.
4. **Existing-key guard and coexistence.**
   - Changing `title` or `status` to a new value without a guard answers `guard_required`.
   - Adding an absent key, or setting the value it already has, writes.
   - `expected_mtime` alone satisfies a guard and adds the notice.
   - A stale `expected_mtime` with a current `expected_revision` writes, with the "not compared"
     notice.
   - A stale `expected_revision` with a current `expected_mtime` answers `vault_conflict`. Same
     file.
5. **Size cap red.**
   - A 201-character title and a 301-character `why` answer `too_large`, as does a 24,577-byte body
     (8,193 Hangul syllables) replacing a smaller one. Nothing is written.
   - At exactly the cap, the write succeeds.
   - On a hand-written 30 KB node, a guarded body edit that shrinks it by one byte succeeds, and so
     does a frontmatter key add.
   - On a node whose body is over 40,000 characters, a body replacement answers `too_large` without a
     guard, with its revision and with its `mtime`, before any card; a guarded key patch succeeds
     (`write_revision.rs`).
   - Checked by `src-tauri/crates/mcp-server/tests/write_size_caps.rs`.
6. **Code-mapping table.** One table-driven test plants every row of the C table and asserts
   `errorCode` and `ok`.
   - `ChangedOnDisk` and the target that appears mid-call are planted with the hooks.
   - No answer carries `conflict`, and `find_backlinks` on a deleted slug with a wiki-link referrer
     answers that referrer and `exists:false`.
   - Checked by `src-tauri/crates/mcp-server/tests/error_code_table.rs`.
7. **Surface check.**
   - `pnpm docs:surface:check`, `cargo test -p mcp-server` and `pnpm mcp:differential` pass. The
     goldens are regenerated on the integration tree with `--goldens=write` and never merged by
     hand, and each changed golden is listed in the PR.
   - Every description is at most 4,096 characters, and `tools/list` grows by at most 2,000.
   - No write tool has `readOnlyHint: true`.
   - `rg 'expected_mtime' .agents src templates .claude/rules` finds each hit beside
     `expected_revision`.
   - `ontology-change-set.ts` hides the three new arguments.
8. **Installed-app walk with recovery proof.** In the built app on a scratch copy of
   `docs/ontology`:
   - Claude Code replaces a body from the app's brief prompt while the walker appends a line in an
     editor and restores the time. The agent gets `vault_conflict`, merges, and retries once, and
     both texts are on disk.
   - The card shows `expected_revision`, and the meaning review is available.
   - The capture stays outside the repository, and the PR cites its path.

## Risks

1. **Agents retry blindly with `currentRevision`.**
   - First slice: refusals carry the whole text, batch refusals and partial reads carry no token,
     and the message asks the agent to merge.
   - Probe: in AC 8 and in five transcripts, count the retries that drop the planted line. Above one
     in five, `vault_conflict` withholds the token until a full read.
2. **The guard on existing keys makes small edits cost one more call.**
   - First slice: the refusal is the read, and the retry needs no other call.
   - Probe: the R1 transcript count, plus the share of `guard_required` answers on `status`- or
     `title`-only patches. Above half, add an optional per-key `expected_values` (an anchored
     edit).
3. **Callers break.** These are prompts that patch without a guard, the app review, the dogfood
   gate, and user vaults whose `AGENTS.md` teaches `expected_mtime`.
   - Design: `expected_mtime` stays accepted. The slice that breaks a caller updates it (R1: the
     change-set filter; R2: the review and the card; R5: the skills, prompts, templates and rules),
     and dry-run `ok` stays.
   - Probe: AC 7's grep, and `dogfood:release-gate` on the release candidate.

## Later

Build order (each slice updates its own tools' schemas, descriptions and goldens, and its broken
callers). All of it builds on main after #4628 and #4626, and ships as one minor, so agents adapt
once.

- **R1 (first slice).** It closes the data loss (T1, T3, T4, T6, T7) and comes first because it
  risks the person's files.
  - `revision` on full `get_concepts`;
  - `expected_revision` and the required guard on `patch_concept` (`body`, existing keys,
    `patches`), `delete_concept` and `merge_concepts`;
  - `guard_required` before consent, single and batch refusals, and the bytes-hash rules of A;
  - the commit check against the planned text, and the withheld `mtime`;
  - the transcript count, and the two new arguments in `ontology-change-set.ts`.
- **R2.**
  - Rename (`overwrite`, `newKind` body actions), finalize, and the guard on the relation tools;
  - the dry-run revisions, and `captured` on the `delete_concept` dry run;
  - the app review and card accepting `expected_revision`, and `expected_target_revision` in the
    change-set filter.
- **R3.** Size caps and `too_large`, recoding the `why` and `replaceWith.why` refusals from
  `invalid_arguments`.
- **R4.**
  - The code table, including the `plain_refusal` word match;
  - `exists:false` on `find_backlinks`, which #4628 did not touch;
  - `remove_relation` on an absent edge.
- **R5.** Rollout.
  - `mcp/README.md` (the SHA-1 line at :24) and `docs/ontology/capabilities/mcp-tool-server.md`;
  - `guides.json` `write_safety`, and `docs/.generated/mcp-surface.json` regenerated;
  - the skills, `system-prompt.ts`, `detail.briefPrompt` in four locales,
    `templates/starter-vault/{en,ko}/AGENTS.md`, `.claude/rules/surfaces.md:90`, and the docs in
    Today;
  - a `mcp/CHANGELOG.md` entry and `pnpm record:new -- --kind=change`;
  - version 2.16.0. A wire break ships as a 2.x minor, as "33 tools become 23" did
    (`mcp/CHANGELOG.md:156`).

After the release, ranked:

1. **Keep `expected_mtime` without failing old vaults.** Atlas never rewrites a user's `AGENTS.md`,
   so 2.17 keeps accepting `expected_mtime` with the notice and never refuses it. `validate_vault`
   gains a finding that names the `AGENTS.md` line and its `expected_revision` wording, for the
   person to apply. Removing it needs its own decision. It comes next once 2.16 has shipped.
2. **Protocol 2026-07-28** as its own spec. It comes next when Claude Code or Codex sends
   2026-07-28 by default (probe: their `protocolVersion`).
3. **Cross-process write lock** (an advisory lock file). It comes next if two server processes are
   seen writing one vault.
4. **Per-key or section anchors** (`expected_values`, section hashes). They come next if Risk 2's
   probe passes its line.

## Owner question

None. The version follows the 2.x precedent, and each choice above says how to reverse it.

## Revisions

- 2026-12-16: first draft.
- 2026-12-16: review fixes.
  - The guard now covers `rename_concept` with a `newKind` body change and any existing key on disk.
  - Revisions are handed out only beside the text they certify, and unguarded write answers drop
    `mtime`, which amends 7b5c2c49 (decision 7502bc60).
  - The revision is the hash of the bytes committed and read, and the commit check compares the
    planned text.
  - Dropped: `legacyErrorCode` and the dry-run `ok` change.
  - `find_backlinks` answers `exists:false`.
  - Added: the body-growth cap, the order against consent, and the batch conflict copy.
  - Completed: the code table and the callers.
  - Fixed: the BOM, vault-size, protocol and SHA-1 citations.
- 2026-12-16: refreshed against main after #4628 (1e68a6ff67) and #4626 (c5c3da6835).
  - Today cites main: re-anchored lines, the no-op patch, the `why` caps, the whole bodies from
    delete and merge, the annotations, the query budget, and #4626's served versions, which
    close T3 and T4 within one session only.
  - The code table's left column is main. It keeps `invalid_arguments` for nested values and
    indented keys, and adds the `conflict` sites the draft missed (absorb, a repeated create
    row, `plain_refusal`).
  - The guard does not depend on `EditRefusal::IndentedKey`.
  - Dry-run tokens follow the token rule: merge beside `capturedFrom`, delete beside a `captured`
    R2 adds, rename none; `intoRevision` only after a matched into guard.
  - The `error.rs` contract change is decision 13cd18ec.
- 2026-12-16: `targetRevision` after an overwrite needs the source's matched guard too. The target's
  guard says nothing about the text that replaces it, and a token answered for it would let the next
  write erase an edit to the source that nobody read.
- 2026-12-16: security review of the batch. Each item erased a person's text with `ok:true`.
  - A body cut at 40,000 characters was certified as read. It is no longer replaced or finalized,
    whichever guard is sent; acceptance criterion 5 uses a 30 KB node.
  - The guard also covers the `domain` a `newKind` changes or drops, the note a `why` replaces, and
    finalize with `answers` over a section that exists. The last replaces "optional, not compared"
    and its notice (lead's decision, the safe side); a first finalize is unchanged.
  - Relation edits, renames and merges change the lines of their own edge, or are refused, where they
    wrote the key again from parsed values.
  - A patch skips keys that have the value already.
- 2026-12-16: a guarded `patch_concept` that set a whole list or map dropped the comments and block
  notes inside it, which no read shows. It now keeps them, gives them back or is refused, as "What an
  anchored edit may touch" says. A text where a list belongs that a read shows whole stays
  replaceable: the patch is how an agent repairs it.
- 2026-12-16: `delete_concept`, `merge_concepts` and an overwriting `rename_concept` dropped the same
  text with the file they remove. They now give it back in `notice`, in the preview too.
  The rename also says there that the replaced body is only in Git history.
- 2026-12-16: `remove_relation` left the comment under a removed note as a line of the `|` note above
  it. The comment now goes with the note and is given back.
- 2026-12-19: status set to historical. Built: the Rust MCP server checks targetRevision (crates/mcp-server writes); mcp/README.md documents it.
