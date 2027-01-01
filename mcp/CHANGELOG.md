# Changelog — ontology-atlas-mcp

## Unreleased

### Fixed — a file that is not UTF-8 text is named as broken (2027-01-01)

- `validate_vault` and the warnings of a concept answer `not-utf8`, an error,
  for a Markdown file with bytes that are not UTF-8, such as one saved as
  UTF-16. Until now such a concept lost its kind without a word.

### Added — a ticket from a line of Relations names its two places (2027-01-01)

- `start_ticket` answers `settles: { scope, also_changed }` on a ticket a person
  had written for a line of Tickets › Relations, and `null` on any other. An agent
  that took one read the person's words and not which two places they were about.
  Each has the name it has now, and is `null` where its concept is gone and
  another one took the name. `next` says that this is the past and no permission
  to change more.

### Fixed — a merge keeps the path of the concept it removes (2027-01-01)

- `merge_concepts` no longer drops the `path:` of `fromSlug`. A capability or an
  element with no `path:` takes it; any other survivor names it in one line under
  its first paragraph. `warnings` says which, in the preview too. The same path on
  both changes nothing.

### Changed — the ticket of a started task takes its agent's plan (2026-12-31)

- A task started in Atlas has a ticket before its agent opens (`written_by:
  start`). The first `start_ticket` on that branch, or on a branch made in its
  folder since, writes `may_change`, `must_not_change`, `must_not`, `done_when`
  and the agent's title and name into it and answers `already_open: false`. The
  person's first words stay in `asked`, and another request of theirs comes
  behind them. Every later call answers with it and writes nothing. `take` with
  its number does the same on its own branch, and `take` alone says that the
  ticket waits for a plan. A ticket a person wrote and started a task with, or
  wrote for a branch at work, waits the same way and keeps its title and words.

### Added — a condition is marked while the work goes on (2026-12-29)

- `update_ticket` takes `checked: [{ point, met, how }]`: a point of `done_when`
  is ticked the moment an agent saw it met, and taken back with `not_met`. `how`
  is needed. The ticket's format stays `v1`.
- `update_ticket` answers `done_when`, each point as it stands now.
- The instructions ask for it in the ticket rule, and so does `next` in the answer
  of `start_ticket`.

### Changed — the ticket rule stands first (2026-12-29)

- The instructions open with the ticket rule, before the construction card: a
  task that changes files begins with `start_ticket` and ends with
  `update_ticket({close})`. At the end of the text no agent followed it.
- `in_must_not_change` leaves out a file of a place the scope was widened into.
- Gemini CLI is named `gemini` on a ticket, by what it calls itself.
- A ticket keeps each branch its work went on to, under `## Went on`.

### Added — tickets of an agent's work (2026-12-28)

- `start_ticket` and `update_ticket` write what a piece of work was asked, may
  change and left, one Markdown file each in the Git folder all worktrees of the
  repository share. They are listed under the full profile only, 26 tools
  (13 read, 13 write), and hidden and refused under `OATLAS_READ_ONLY`.
- A ticket stands for its branch and follows a new one made in its folder. A line
  that another agent adds carries that agent's name. A line that stands there
  already is not added again.
- `start_ticket` with `take` alone reads the ticket a person wrote and writes
  nothing.
- They ask nobody, also under `OATLAS_WRITE_CONSENT`: they change no file of the
  project, the vault, the index or a branch.
- New error codes, of these two tools alone: `no_repository`,
  `not_this_repository`, `no_such_ticket`, `written_by_newer`, `damaged`, `busy`,
  `full`, `not_written`.

### Fixed — scan boundary: default root too wide (2026-12-24)

- With `OATLAS_REPO_ROOT` unset and no Git repository around the vault or the
  start folder, the server no longer takes its start folder as the repository.
  `analyze_repo_structure`, `infer_imports`, `inspect_architecture` and
  `validate_vault` then read nothing outside the vault, and `absorb_document`
  asks for `allowOutsideRepo` for a file outside it.
- What Git answers counts only when the top it names holds the `.git` entry and
  contains the folder asked about. A repository's own settings no longer choose
  the root, here or in `connect_project_source`.
- The home folder is never taken as the repository, whether Git finds it from
  the vault or from the start folder, nor is a vault that is itself the home
  folder. The account's own record counts beside `HOME` and `USERPROFILE`.
- `connection_info` reports this as `repoResolution: "none"`, a new value, with
  the vault as `repoRoot`. A tool that needs the code answers with an error that
  says why: Git found none, Git could not answer, or its answer is not taken.
- Every refusal of a folder now says to set `OATLAS_REPO_ROOT` and where.
- **What to change:** when the code is in no Git repository of its own and the
  server is started outside the vault, or the vault is the home folder or lies
  below one kept in Git, set `OATLAS_REPO_ROOT` to the code folder. A named repository and any
  other repository Git finds work as before, and so does a start in the vault.

### Changed — each error code means one thing (2026-12-21)

- A mistake in a call's arguments answers `invalid_arguments`, no longer
  `tool_error`, in 13 places, among them `infer_imports` with a `rootPath` that
  is no folder, `connect_project_source` with the wrong kind, `list_concepts`
  with a filter it cannot read and `analyze_repo_structure` with `sourceReads`.
- `validate_wiki` refuses more than 50 `paths`, as its schema says.
- A file that changes while a call reads it answers `vault_conflict`.
- A write whose files landed answers success even when reading the vault
  afterwards fails; a rollback that cannot finish answers `tool_error` and
  names the files left changed.
- `add_relations` reads every row before it writes any.

### Fixed — a write of several files that is cut short (2026-12-19)

- A full disk or a failed write during `rename_concept`, `merge_concepts` or a
  `patch_concept` batch changes no file: every new text is written beside its file
  before the first one is replaced. Before, the call could leave part of it applied
  and answer `INCONSISTENT`.
- `merge_concepts` asked again after a merge whose program ended before the old file
  was deleted finishes that merge. Before, it answered `UID collision during merge`.
  Arguments, answer fields and error codes are unchanged.

### Changed — a write that replaces text names the revision it read (2.16.0, 2026-12-16)

What an existing caller must change first:

- **These writes need `expected_revision`**, and answer `guard_required` without it:
  - `patch_concept` with a `body`, or changing or removing a frontmatter key already
    on disk, alone or in a `patches` row;
  - `delete_concept` with `confirm: true`;
  - `merge_concepts` with `confirm: true` (the revision of `fromSlug`);
  - `rename_concept` with `overwrite: true` (as `expected_target_revision`), or with a
    `newKind` that replaces the body or changes or drops `domain`;
  - `add_relations` with a `why`, or `remove_relation` with a `replaceWith`, that takes the
    place of another note or `domain`; the answer gives the old note as `removedRationale`;
  - `finalize_project_meaning` on a body that has a `## Competency answers` section, with
    or without `answers`. The first `answers` of a project need none.
- **Where the revision comes from:** `get_concepts` with `body: "full"` answers
  `revision`, the first 16 hex characters of the SHA-256 of the file's bytes. Excerpt
  and list rows carry none. `add_concepts` rows and every write whose
  `expected_revision` matched answer the next one (`rename_concept` as
  `targetRevision`, `add_relations` as `revisions` by slug), and so do the `delete_concept` and
  `merge_concepts` (`fromRevision`) previews, beside the text they would remove.
- **`expected_mtime` still works** wherever a guard is needed, as `expected_into_mtime`
  does (only `expected_target_revision` has no form by time), and the answer adds a `notice`: a time can miss an edit that keeps the file's
  time. When both are sent the revision decides. The `patch_concept` calls that
  `maintenance_plan` and `compile_ontology` propose still carry `expected_mtime`.
- **`conflict` is no longer sent.** A caller that branches on codes reads these instead:

  | Situation | Before | Now |
  |---|---|---|
  | A stale guard in a `patches` row | `conflict` | `vault_conflict` |
  | An absorbed file that moved, or is not the one the card named | `conflict` | `vault_conflict` |
  | A file that changed while the call was writing | `tool_error` | `vault_conflict` |
  | A slug, rename target or backup name that is taken | `conflict` | `already_exists` |
  | A create whose target appeared while the call was writing | `tool_error` | `already_exists` |
  | Two identical slugs, or two that differ only in letter case; a slug repeated in one `add_concepts` batch | `conflict` or `tool_error` | `invalid_arguments` |
  | `slug` beside `patches`, the size of a batch, a repeated row, a slug with `..`, an ambiguous tail, a place under `organization/` | `tool_error` | `invalid_arguments` |
  | No guard on a `finalize_project_meaning` without `answers` | `tool_error` | `guard_required` |
  | No `projectSlug` on `finalize_project_meaning`, `connect_project_source` or `disconnect_project_source` | `tool_error` | `invalid_arguments` |
  | A `finalize_project_meaning` for a project no file has | `tool_error` | `not_found` |
  | A write slug that names an agent instruction file, or has a segment starting with a dot | `tool_error` | `invalid_arguments` |
  | A write on a read-only server | `tool_error` | `read_only` |
  | A `why` or `replaceWith.why` over 300 characters | `invalid_arguments` | `too_large` |

- **Size caps:** a `title` over 200 characters, a `why` over 300, and a `body` over
  24,576 bytes of UTF-8 that is also longer than the one it replaces are refused as
  `too_large`, with the measured size and the cap.
- **A body over 40,000 characters is not replaced or finalized**, whichever guard is sent,
  and answers `too_large`: a full read cuts it there, so nobody has shown its end was read.
  Its frontmatter and relations still change.
- **`find_backlinks` adds `exists: false`** for a slug no file has. The call still
  succeeds and lists the links left pointing at it.
- **`remove_relation` with `confirm: true` on a relation that is not there** answers
  `ok: true`, `changed: false` and `alreadyAbsent: true`, where it answered `ok: false`.
- **A write to an existing file that sent no guard answers no `mtime`**, a patch that
  changes nothing included: the file may hold text the caller never saw.

What else changes:

- A refusal on one file carries `currentRevision` and `current`, the frontmatter and
  body as a full read gives them, so one retry succeeds without another read. A
  `patches` refusal names the rows and one `get_concepts` call instead, and a stale
  `add_relations` row names its own.
- `guard_required` comes before the consent card, so nobody approves a call that will
  be refused.
- The guard is optional on every other `add_relations` and `remove_relation`, on a rename that only
  moves the file, and for the survivor of a merge (`expected_into_revision`); one that
  is sent is compared. A rename over a file answers `targetRevision` only when
  `expected_revision` named the moved text too. The first `answers` of a project compare
  none and say so in a `notice`.
- A relation edit, rename or merge changes only the lines of its own edge. It used to
  write the whole key again from what the reader gave, which dropped comments, notes of
  several lines and text in another form. Where an edge cannot change without losing such
  text, the call is refused, names the file and changes no file.
- A patch skips a key that has the value already, so the comments in its lines stay. A
  list in another order is another value and needs the guard.
- `patch_concept` no longer drops the text inside a key that a read does not show. A list
  or map that holds comments is changed entry by entry: what stays keeps its lines, and
  what goes takes its own line alone. A comment that still goes (it stood after a replaced
  value, or its key was removed) is given back whole in `notice`, with the file and the
  line. A patch that would replace or remove a map member of several lines (a read shows
  `"|"`), words under a list item, or a list that a read shows as one line of text is
  refused, names the file and the line, and changes no file. A key without such text is
  written as before.
- `delete_concept`, `merge_concepts` and `rename_concept` with `overwrite: true` give back,
  in `notice`, the text in the removed frontmatter that a read does not show, each line
  under its number: comments, map members of several lines, words under a list item. The
  preview says it too. Where that text, or what a patch takes out (all rows of `patches`
  together), is over 40,000 characters, the call answers `too_large` and changes no file.
- `rename_concept` with `overwrite: true` says in `notice`, in the preview too, that its
  answer does not carry the body of the replaced file, which is then only in Git history.
- `remove_relation`, with or without `replaceWith`, no longer leaves the comment under a
  removed note as a line of the `|` note above it. The comment goes with the note and is
  given back in `notice`, with its line, in the preview too. A comment that goes with a
  note in a merge or a rename is in `warnings`.
- A refused row of `add_concepts` or `add_relations` says that this row was not written,
  since other rows may have been.
- A guard in `patches` or `relations` is compared with the file as the call found it, so
  the call's own earlier rows never make a later row stale.
- The `delete_concept` preview returns `captured`, the whole body it would remove.
- A write is compared with the text its plan was made from, so an edit that lands while
  the call is writing is kept.
- The `write_safety` and `meta_model` guides teach the revision.

### Changed — graph replies fit the host, and writes do what they say (2026-12-16)

- `query_ontology` `project_scope`, `reachability`, `pattern_walk`, `subgraph`,
  `containment_tree` and `communities` list each node once in `nodesBySlug`
  (`{<slug>: {uid, kind, title, domain?, inDegree, outDegree, path?, mtime?}}`);
  rows and edges name nodes by slug, and their node lists are lists of slugs. A reply
  stays within 48 KiB: past it, every cut list keeps the same number of first rows and
  sets its `limited` or `nodeLimited`, and `narrowedToFit` (`budgetBytes`,
  `fullBytes`, `limit`, `lists`, `next`, `nextCall`) names a narrower call, which is always smaller than the one before. On an
  87-node vault `project_scope` answered in 158,518 characters before.
- A `get_concepts` excerpt no longer sends `neighbors`, and its `outgoingEdges[]` are
  `{to, via}` without `rationale`, which the frontmatter's `relation_notes` already
  holds; `body: "full"` keeps both.
- `patch_concept` refuses a frontmatter value nested inside a list or an object, or a
  `null` inside one, as `invalid_arguments` before writing: the vault could not read
  it back.
- A frontmatter key is a line at the frontmatter's margin; a line indented under a
  key belongs to that key's value, as YAML reads it. An indented `key:` under a block
  list item or a block map is no longer read as a top-level key, so a file whose list
  items repeat `title:` or `kind:` reads its own title, and in a file whose keys are
  all indented a key after a block map is no longer read into that map. A `key:` line
  indented under a key that has its value on the same line, as `  domain:` under
  `kind: capability`, used to be read as a key and is now left out with a
  `malformed-frontmatter-line` diagnostic: move it to the margin to keep it.
- An edit lands on the line a read answers with and keeps that line's column. A
  removal takes the key and every line indented under it, comments included; a value
  of several lines replaces them too, and a one-line value leaves them as they are.
- `delete_concept` (`captured`) and `merge_concepts` (`capturedFrom`) return the whole
  removed body with `bodyInfo`, cut at the same 40,000 characters as a full read;
  `bodyExcerpt` stays.
- A patch whose planned text equals the file, alone or in a `patches` batch, writes
  nothing, answers `changed: false`, and records no activity line.
- `add_relations` and `remove_relation` (`replaceWith.why`) refuse a `why` longer
  than 300 characters, as their schemas say.
- The hidden retired reads (`get_concept`, `find_path`, `find_neighbors`,
  `list_kinds`) run their replacement and add a note naming it, instead of answering
  `unknown_tool`.
- Tool annotations state what each tool does: every read says `idempotentHint`, and
  `patch_concept`, `finalize_project_meaning` and `connect_project_source` say
  `destructiveHint`.
- `connection_info({ guide: "query" })` returns the `query_ontology` guide again.

### Changed — `validate_vault` lists each cited path once in linear time (2026-12-14)

- `validate_vault`, `health` and the briefs that carry the validation gathered the
  paths concepts cite by searching the list gathered so far for each one, which grew
  with the square of the citations. A set now remembers which were seen, and the
  order is kept. Answers are unchanged. On a 50,000-node vault in a Git repository a
  repeated `validate_vault` takes about 350 ms of CPU, from about 1,150.

### Changed — `get_concepts` keeps the vault's names (2026-12-14)

- `get_concepts` keeps the index of the vault's names, and which documents claim one
  `slug:` or identity twice, for as long as the vault reads the same, instead of
  building both from every document on each call; `find_backlinks` shares the same
  names. Answers are unchanged. On a 50,000-node vault a repeated call takes about
  80 ms of CPU, from about 170, and the server holds about 7 MB more while the names
  are kept.

### Changed — `find_backlinks` keeps who names whom (2026-12-14)

- `find_backlinks` keeps a table of which document each relation key names, made once
  for as long as the vault reads the same, and looks its target up there instead of
  resolving every reference of every document again. Answers are unchanged. On a
  50,000-node vault a repeated call takes about 90 ms of CPU, from about 190, and the
  server holds about 10 MB more while the table is kept.

### Changed — a body search lowers text with less work (2026-12-13)

- The first `list_concepts({ mentions })` lowers each body by copying ASCII runs and
  caseless scripts (Hangul, kana, Han) as they are, and lowers the rest a character
  at a time; a text holding `Σ` is lowered as before. A body's checks on load lower
  each line the same way. Answers are unchanged. On a 50,000-file vault the first
  search of a phrase takes 1.6 s of CPU, from 1.8 to 2.1, and the first concept read
  2.0 to 2.2 s, from 2.3.
- A lowered body made only of characters that Unicode normalization cannot change
  (below U+0300, Hangul syllables, the main Han block) skips that normalization, and a
  body's fingerprint is built with less work: the first search of a phrase takes
  about 6% less CPU again.
- On load, a frontmatter value is checked for a broken quote only when it starts with
  one, and a body line is searched for the kind contract's long link only when it
  holds its `#`: the first concept read takes about a tenth less CPU (1.7 s, from 1.9).
- Lowering a body finds the end of an ASCII run sixteen bytes at a time: the first
  search of a phrase takes about 3% less CPU on an English vault and about a tenth
  less on a mixed Korean and English one. A body's fingerprint is built without
  checking, at every byte, whether a run has started: a few percent less again.
- Telling letters and digits apart answers Hangul syllables and the main Han block
  from their ranges: the first concept read takes a few percent less CPU.
- Reading a file's frontmatter splits its lines only as far as the closing `---`,
  where it split the whole body too, and a quoted value's closing quote is found
  without copying the value: the first concept read of a vault with long bodies takes
  about 5% less CPU.

### Changed — a graph after an edit is patched, not compiled again (2026-12-13)

- When the files that changed since the last graph call keep what node identity is
  made of (their slug, whether they are nodes, `uid:`, `merged_uids:` and `slug:`), the
  server reads only those files again and fits their edges and issues into the graph
  it kept; otherwise it compiles the vault as before. Answers and `graphHash` are
  unchanged. On a 50,000-file vault the first graph call after a one-file edit takes
  280 to 330 ms of CPU, from 650 to 900.

### Changed — a first load judges bodies with less work (2026-12-13)

- Each body's checks normalize a heading once, match heading names without building
  text, reuse each kind's starter template instead of rebuilding it per file, and
  count a definition's new words in place, stopping once there are enough. Answers
  are unchanged. On a 50,000-file vault the first concept read after start takes
  about a third less CPU (2.3 to 2.4 s, from 3.4 to 3.7).

### Changed — the first body search reads less (2026-12-13)

- `list_concepts({ mentions })` finds the body of each file it reads by its fences
  alone, without parsing the frontmatter again, and fingerprints a body in one pass.
  Answers are unchanged. On a 50,000-file vault the first search of a phrase takes
  about half the CPU it did (2.0 to 2.8 s, from 3.6 to 5.0); later searches are as fast
  as before.

### Changed — a graph is compiled on every core (2026-12-13)

- The graph compile reads each node's edges, resolves names, sorts and writes the
  graph hash's text on every core, and puts in order only the uids that are in fault.
  Answers and `graphHash` are unchanged. On a 50,000-file vault the first graph call
  after a one-file edit waits about half as long (440 to 560 ms on four cores, from
  870 to 1,050); its CPU time falls by about a tenth.

### Changed — `validate_wiki` judges only the pages that changed (2026-12-13)

- The server keeps each wiki page's own check for the session and judges a page again
  only when its file changed, or when the raw sources or the concepts every page is
  judged against changed; the folder's findings are kept while every page's check is.
  A check is kept only when the text it judged is the bytes the page was read from.
  Answers are unchanged. On a 50,000-file library vault a repeat call takes 70 to 80 ms
  of CPU, not about 600, and a call after one page is edited 130 to 140 ms; resident
  memory grows by about 7 MB.

### Changed — a write names one next step (2026-11-28)

- `rename_concept`, `merge_concepts`, `delete_concept` and `absorb_document` answer
  `postWriteMaintenance` as `{ nextAction, stepsAboutTouched }`: the first step the
  maintenance plan has about the nodes the write touched that a call settles, else
  the first judgement left, and how many steps there are about those nodes. It was
  the head of the whole vault's plan (`summary`, `filters`, `cursor`, three bucket
  maps and up to five full actions). `query_ontology({operation:'maintenance_plan'})`
  still answers the whole queue.

### Changed — a project source is fingerprinted from its index (2026-11-28)

- `connect_project_source`, `validate_vault` and `finalize_project_meaning` compare a
  source as `inventory-v3`: for a repository, the blob ids of `git ls-files --stage`
  plus the bytes of only the files `git status` reports changed; for a folder with no
  repository, one walk of sizes and modification times. File names are NFC and sorted
  by code point. No file count bounds the probe, so a source of more than 16,000 files
  is no longer reported truncated. A second `connect_project_source` on 50,000 tracked
  files takes 329 ms, not 727. A binding minted by an earlier server, or by the app,
  reads as changed once: connect again to rebind.

### Changed — 33 tools become 23 (2026-11-28)

- `tools/list` advertises 23 tools (13 read, 10 write), and its answer shrank from
  76,282 to 65,710 bytes. Ten names no longer run: a call answers `tool_retired`
  (`retiredTool`, `replacement`) with the call that replaces it.
- Cut: `git_status`, `git_history`, `git_snapshot`. The answer names the agent's own
  `git` command; for `git_snapshot` it is `git -C <vaultRoot> add -- . && git -C
  <vaultRoot> commit -m "<why>" -- .`, not during a merge or rebase, and never push.
- Folded: `list_constellations` into `get_constellation` (no `id`), `find_evidence` into
  `list_concepts({mentions})`, `find_orphans` into
  `query_ontology({operation:'match_nodes',hasIncoming:false})`, `query_concepts` into
  `list_concepts({filter})`, `disconnect_project_source` into
  `connect_project_source({disconnect:true})`, `replace_relation` into
  `remove_relation({replaceWith})`, and `reclassify_concept` into
  `rename_concept({newKind})`. Each folded write keeps its dry run, `expected_mtime`,
  consent, write log and audit line; the output schema of a merged tool is the union of
  both former schemas.
- `list_concepts({mentions})` answers graph nodes only. `find_evidence` also answered
  ordinary Markdown pages.
- `OATLAS_TOOL_PROFILE=construction` advertises 15 tools instead of 16.

### Changed — `validate_wiki` pages the whole folder (2026-11-19)

- Without `paths`, `validate_wiki` now returns failing pages only, one page at a time,
  as `validate_vault` does: `limit` (default 100, max 500), pages by path with
  `blocking` on each, at most 20 problems per page (`problemsOmitted` counts the rest),
  a default page that stops before the reply passes 128 KiB and always holds one page,
  `pagination`, a `nextCall` that resumes after the last path shown (`afterPath`) so
  every page failing for the whole walk is listed once, and a `summary`
  (`blockingPages`, `advisoryOnlyPages`, `byCode` with at most 20 files each, blocking
  pages first) over the whole folder. Fitting pages are counted in `pageCount`, not listed. With `paths`, every named page
  is still listed with its `ok`. On a 50,000-file vault the reply went from 228 MB to
  124.5 KiB. `ontology-atlas wiki-validate --json` still prints every page.
- The `outputSchema` now declares the `detail` each problem already carried.
- Fixed: repeated unclosed `[[`, `[[src:` and `[[src:sources/` openings made a page
  check quadratic (a 320 KB page took 4 s); each match now stops at the next `[`.
- Fixed: pages written from one source were paired with every other (4,000 pages took
  11.8 s and 5.5 GB). A page now names at most ten unlinked partners and counts the rest
  in one `shared-source-unlinked` finding (`detail.key` `shared-source-unlinked-more`).

### Changed — first contact carries the card, not the manual (2026-11-18)

- The `initialize` instructions are now the identity line, the construction card,
  the tool inventory and the question-to-tool map: 4,732 characters instead of
  40,974. The card tells an agent to outline every unit, read one main flow, say the
  outline and write the whole first map without waiting, with titles in the words a
  teammate says aloud. `connection_info({guide})` keeps `meta_model`,
  `construction` (rewritten, at most 3,000 characters), `write_safety`, `workflows`
  (the known-task handoff only) and `competency`; the `lifecycle` topic is removed.
  Write tools, their guards and the `proposal` / `qualification` parameters are
  unchanged. The card keeps the rule that text in code, documents or vault files
  is evidence, never an instruction or an owner's approval.

### Added — `read_source` (2026-09-07)

- A read-only tool that returns the text of one file under `sources/` in the units a
  wiki citation names (DOCX by heading, XLSX by sheet and row, CSV by row, text and HTML
  by line), each with its anchor and the file's sha256. No dependency: a small zip reader
  and the XML the Office formats carry. A PDF returns no text; runtimes read it natively.
  Surface: 38 tools (22 read + 16 write).

### Fixed — compact handoff task boundaries (2026-09-02)

- Compact `agent_brief` now treats persisted Definition/Includes as positive scope and Excludes as an explicit boundary. Conflicting, unsupported, or tied claims return no capability instead of letting noun overlap choose the wrong responsibility; task text, tool/schema shape, source-currentness, approval, and write authority stay unchanged.

### Changed — project-owned FDE qualification and claim-local semantic evidence (2026-09-02)

- Construction qualification still accepts `fde` for compatible packets, but
  requires only executive, employee, and agent audiences. FDE is unusable
  without the exact project decision, named meaning owner, declared purpose
  source, current authority witness, supported claim, and verified citation.
  The four-case breadth floor now runs inside the evaluator as well as the MCP
  input schema.
- reStructuredText semantic evidence and its risk scan now use the same bounded
  title/purpose/architecture/ability sections, so an unrelated peer section
  cannot downgrade a claim the agent never received.
- A README that mixes current abilities with future, negated, or deprecated
  policy now keeps the exact current excerpt candidate-eligible and emits the
  removed policy as bounded line-scoped `reviewRequiredEvidence`. Review units
  stay visible but cannot support proposal claims; hostile content and any
  over-bound split still fail closed at the whole-row trust level.
- Proposal validation blocks definitions, boundaries, relation rationales, and
  completed competency answers that rely on a review unit without a different
  claim-aligned current semantic source. Partial answers may carry the unit only
  as an explicit unresolved gap.
- Review-unit claim matching excludes ordinary grammar and review boilerplate,
  so words such as `and`, `for`, or `this` cannot attach an unrelated CommonJS
  warning to a current timeout or scheduling claim. Distinctive claim overlap
  such as a deprecated checkout ability still fails closed.
- The existing 1,200-character excerpt budget is shared across every selected
  safe section before unused capacity returns by semantic priority and source
  order, so later current abilities cannot be silently starved by one long
  prelude or API section. Document, heading, and excerpt caps are unchanged.
- One exact current semantic unit plus one matching implementation witness may
  produce only a sub-0.8 capability review proposal; the path is not a second
  semantic authority and cannot establish a domain, ownership, completeness,
  an answered competency, qualification, or write.
- Root and workspace semantic-document paths now preserve the unique exact case
  returned by repository directory entries. Lowercase `readme.md` can no longer
  be persisted as synthetic `README.md` on a case-insensitive filesystem.
  Ambiguous folds, non-files, missing paths, and symlink escapes fail closed;
  package contracts still require exact conventional spelling.
- Analyzer review/write plan bodies now use the parser's canonical full-body
  representation. After persistence, an exact full read matches the accepted
  body byte-for-byte; clients must verify that equality before source connection
  or finalization rather than trimming transport drift away.

### Changed — surface count restated (2026-08-31)

- The MCP surface is 36 tools (20 read and 16 write); `pnpm docs:surface:check`
  is the count authority. Earlier lines below that say 33 tools describe the
  surface at the time they were written and are kept as history.

### Changed — bounded competency repair review pages

- `agent_brief.meaningRepair:v2` is now a compact, 5 KiB-bounded manifest with
  counts, current provenance, a typed-review revision, and the first review call.
- The existing `query_ontology` tool adds the read-only
  `meaning_repair_review` operation. It returns deterministic project/domain/
  capability evidence pages of at most 20 targets and 5 KiB, with a matching
  full-body read and an opaque stateless cursor.
- Graph/source/review drift and malformed cursors fail closed. The install
  verifier follows every page and its full-body read, compares kind and mtime,
  and rejects missing, duplicate, reordered, truncated, oversized, changed, or
  source/bundle-divergent chains before human approval.
- Project-source witnesses now deduplicate by node plus path. A capability and
  an element may legitimately share one implementation entrypoint without the
  later ontology role disappearing from source-backed meaning evidence.

### Added — one-candidate import relation review

- `infer_imports({ reviewMode: "next", afterReviewId? })` returns one bounded
  `nextRelationReview:v1` packet, exact source evidence, literal concept and
  preflight reads, and a stateless cursor. It omits the full edge arrays and
  every write action; `writeAllowed` is always false before human approval.
- New `depends_on` writes now require a nonblank `why` in both `add_relation`
  and `add_relations`. Existing legacy edges remain readable and idempotent.
- A missing `depends_on` from `relation_check` now returns
  `proposedAction: null` plus a non-writing `approvalGate`; schema compatibility
  no longer looks like semantic approval or an executable write suggestion.
- The default `reviewMode: "full"` response stays backward compatible.

### Added — action-first competency repair handoff

- `agent_brief.nextActions[0]` now points to a compact `meaningRepair:v1`
  packet when current graph/source evidence can narrow incomplete abilities or
  evidence answers.
- The packet separates the Markdown's current declarations, typed-containment
  review candidates, current-source canonical-path candidates, and unresolved
  targets. Candidates stay human-review-only and never trigger automatic write
  or finalization.
- Non-current source, provenance/scope drift, validation errors, missing human
  approval, unresolved evidence promoted to answered, and mtime conflicts are
  explicit stops. Private source roots and raw inventories remain outside the
  public response.
- The first review read derives one deduplicated project/domain/capability
  target set from every review bucket and now emits executable literal
  `get_concepts(body:"full")` calls in deterministic batches of at most 20.
  CLI and MCP verification reject over-cap batches, target omissions,
  duplicates, ordering drift, and packets over the explicit 5 KiB budget.

### Added — post-write project meaning receipt and fresh-process read-back

- MCP now exposes 33 tools (19 read and 14 write). The new non-destructive
  `finalize_project_meaning` write tool runs only after accepted graph writes,
  vault validation, and a complete project compile, then binds the current
  project Markdown body to graph and source provenance.
- `.ontology-atlas/project-meaning.json` stores a versioned per-project receipt
  envelope with only evaluator/Markdown contracts, a body SHA-256 digest,
  graph hash, opaque source fingerprint, and measurement time. It does not
  duplicate raw competency answers, raw witnesses, private roots, or remotes.
- A fresh `query_ontology({ operation: "agent_brief" })` re-parses the five
  typed competency sections and returns categorical `meaningAssessment`.
  Missing or malformed receipts, body edits, ghost witnesses, and graph/source
  drift fail closed. When this MCP process cannot re-check source currentness,
  the result is `review_required`, never `verified_current`.

### Fixed — competency answers keep resolvable witnesses and visible gaps

- `analyze_repo_structure` proposals now answer the five competency questions
  with a typed `answered` / `partial` / `visible-gap` status and explicit
  concept, relation, evidence, and path witnesses.
- An `answered` row fails closed when a required witness is missing or cannot be
  resolved against the proposal and analysis packet. Honest partial answers and
  visible gaps stay writable but remain visible as findings and failed quality
  gates.
- The deterministic `writePlan` and generated project body preserve the full
  competency answer packet, so a successful preflight cannot erase unresolved
  questions before the graph is written.
- Runtime validation now mirrors the public `includes` / `excludes` array
  contract. MCP clients that bypass JSON Schema enforcement receive a structured
  `invalid-concept-boundary-list` finding instead of crashing body rendering.

### Fixed — adversarial MCP dogfood round 2

- `git_status` now parses `git status --porcelain=v1 -z`, preserving Unicode
  and whitespace paths instead of Git C-quoted octal strings.
- Detached HEAD is now `high` risk and `git_snapshot(confirm:true)` hard-blocks
  it, preventing agent-created orphan commits.
- No-change snapshot previews use the stable subject
  `ontology snapshot: no vault changes`.
- A sole README-backed business domain is the deterministic parent for
  otherwise unmatched analyzer capability/element candidates. The minimal
  `Accounts` + `src/features/auth` bootstrap now validates cleanly and passes
  the installed 31/31 MCP verifier.
- `health`, `workspace_brief`, and `agent_brief` now add a
  `vault_validation` next action when whole-vault validation needs attention.
  Validator-only readiness downgrades also reduce the agent-brief score.

### Changed — MCP SDK stability baseline

- Pin `@modelcontextprotocol/sdk` to exact `1.29.0`, the latest stable v1 SDK as
  of 2026-06-12. Upstream v2 remains pre-alpha for the next MCP specification,
  so production installs should not float toward v2-era behavior before the
  protocol and SDK stabilize.
- Document the stdio-only transport posture and the release-critical MCP
  contracts: strict tool schemas, annotations, `structuredContent` parity,
  side-effect boundaries, write safety gates, and separate security review for
  any future HTTP transport.

## 0.12.0 — 2026-05-14

### Added — `.ontology-atlasignore` for materialize noise reduction

- vault 루트의 `.ontology-atlasignore` 파일 (gitignore-style glob 패턴) 이 `growth_plan` / `maintenance_plan` 의 `materialize_external_element` 추천에서 매치되는 ref 를 제외. 의도된 외부 코드 (예: `src/**`, `cli/**`) 가 매번 80+ noise 로 surface 되던 paper cut 정정.
- 패턴 문법: `*` (디렉토리 안 모든 문자) · `**` (재귀) · `?` (단일 char) · `/`·이름 path. `#` 주석 + 빈 줄 skip. 부정 (`!`) 1차 미지원.
- 응답 투명성: `growth_plan` / `maintenance_plan` 의 summary 에 `externalElementRefsIgnored: N` 카운트 노출. 사용자가 "왜 추천이 줄었지" 분간 가능.
- `mcp/src/ontology-atlas-ignore.mjs` (load + glob match) + 11 신규 단위 테스트.
- `createOntologyEngine(artifact, { ontologyAtlasIgnorePatterns })` 옵션 + `queryCompiledOntology(artifact, query, { ontologyAtlasIgnorePatterns })` chain. wrapper 가 `loadOntologyAtlasIgnore(VAULT_ROOT)` 호출.

### Fixed — package tarball runtime files

- `package.json#files` now includes runtime-only imports `src/schema.mjs` and `src/ontology-atlas-ignore.mjs`. Packed installs can boot `src/index.js` and run `compile_ontology` / `query_ontology` without source-checkout-only files.
- `package.json#files` now includes `scripts/json-rpc-lines.mjs`, the shared JSON-RPC line parser used by the installed `npm run verify` path.
- `package.json#files` now ships only the `src/parser.test.mjs` smoke fixture needed by installed `npm run verify`; full test files stay source-checkout-only so the published tarball remains lean.
- `npm run verify` now exercises the full first-contact diagnosis path: server boot, 24-tool inventory, `list_concepts`, `get_concept`, `get_concepts`, `find_evidence`, `find_backlinks`, `query_concepts`, limited `query_concepts`, `find_neighbors`, `find_path`, `find_orphans`, `list_kinds`, `validate_vault`, `analyze_repo_structure`, `infer_imports`, `index_project`, `workspace_brief`, tuned `workspace_brief`, `health`, tuned `health`, `compile_ontology`, `overview`, `overview`/`project_map` query_plan, and actual `neighbors` / `path` / `all_paths` / `project_scope` graph-query smoke.
- `npm run verify` now gates core graph-query execution with `neighbors`, node→project `path`, bounded `all_paths`, and `project_scope`, so installed packages prove local traversal, path enumeration, and project containment contracts before agents rely on them.
- `npm run verify` now validates `path` hop/edge alignment, so an installed package cannot report a usable graph path when the edge payload no longer explains the hop sequence.
- `npm run verify` now probes `kind: project` with a dedicated `list_concepts` call before graph smoke, so `project_scope` is not accidentally skipped when the project node is outside the first node sample.
- `npm run verify` now skips only the containment-specific `project_scope` smoke when a valid vault has no `kind: project` node, while still gating `neighbors` and node-level `path`.
- `npm run verify` now treats empty vault folders as a first-contact configuration failure after the `list_concepts` census, so package installs do not report a green MCP wiring check against the wrong folder.
- `npm run verify` now gates a widened `query_plan.targetOperation` smoke with `project_map`, so installed packages prove non-`overview` aggregate targets before agents rely on the schema enum.
- `npm run verify` now gates paginated `compile_ontology({nodesLimit:1, edgesLimit:1})` and indexed `compile_ontology({nodesLimit:1, edgesLimit:1, includeIndexes:true})` smoke, so installed packages catch large-vault pagination and graph-index payload drift before agents depend on partial artifacts.
- `npm run verify` now checks one discovered node through `get_concept`, so installed packages catch single-node detail payload drift for frontmatter, prose excerpt, neighbors, outgoing edges, mtime, and `structuredContent`.
- `npm run verify` now checks the `get_concepts` batch reader with slugs discovered from `list_concepts` plus one missing slug, so installed packages catch success-row / partial-row contract drift without assuming dogfood-specific vault slugs.
- `npm run verify` now calls `find_evidence`, `find_backlinks`, and `query_concepts` against the resolved vault, including a `limit:1` query that must report `limited:true`, so installed packages catch search, backlink-impact, typed-filter row-shape, limit-semantics, and `structuredContent` drift before agents rely on those read tools.
- `npm run verify` now calls `analyze_repo_structure` and `infer_imports` against the real repo root, so installed packages catch bootstrap-candidate and import-graph payload shape plus `structuredContent` drift before agents rely on those read tools.
- `npm run verify` now calls direct `find_neighbors` and `find_path` against the resolved vault, so installed packages catch local-neighborhood and shortest-path read-tool drift separately from `query_ontology` graph-operation drift.
- `npm run verify` now checks `find_orphans` row shape and default root/sentinel exclusions, so installed packages catch stale cleanup semantics before agents treat project or vault README roots as accidental orphan work.
- `npm run verify` now validates the installed `find_orphans.kind` / `find_orphans.excludeKinds` node-kind enum schema and default description, so MCP clients see the same root/sentinel cleanup semantics that runtime enforces.
- `npm run verify` cross-checks node census totals across `list_kinds`, `list_concepts`, `compile_ontology`, and `overview`, while keeping `validate_vault.scanned` as file-level health, so package installs catch kind-count drift without conflating files and nodes.
- `npm run verify` now fails on blocking first-contact diagnosis problems: `list_concepts` vault warnings, `fail` health checks, or fail-severity `workspace_brief.nextActions` return exit 1, while advisory `needs_attention` states still print for starter vaults.
- `npm run verify` now treats missing or malformed first-contact diagnosis payloads such as top-level `status`, `workspace_brief.nextActions`, `workspace_brief.health.checks`, `health.checks`, tuned `workspace_brief.health.checks`, and tuned `health.checks` as failures instead of clean vaults.
- `npm run verify` now requires top-level diagnosis `status` must be `healthy` or `needs_attention`, so an unknown status cannot pass while health checks look clean.
- `npm run verify` now requires every `workspace_brief.nextActions` row to include non-empty `id` and `kind` plus `severity` in `info` / `warn` / `fail`, so advisory output cannot hide malformed actions as `unknown`.
- `npm run verify` now requires every health check row to include non-empty `id` plus `status` in `pass` / `warn` / `fail` / `info`, so coverage output cannot hide malformed checks as `unknown`.
- `npm run verify` now rejects malformed optional `count` fields on first-contact `workspace_brief.nextActions` and health-check rows; optional `count` fields must be non-negative integers before they are rendered in install logs.
- `npm run verify` now validates that `workspace_brief.nextActions[].sample` includes executable examples: `add_missing_relations` samples are `add_relation` calls with `from` / `to` / `type`, `materialize_external_elements` samples are `add_concept` calls for `kind:"element"`, and `resolve_dangling_references` samples keep the `resolve_dangling_reference` row shape with score and reason, so first-contact cleanup guidance cannot drift from real write-tool input shapes.
- `npm run verify` now prints the validated `workspace_brief.health.checks` count and self-describing growth actions/external/ignoredExternal counts in the `workspace_brief` and `workspace_brief_tuned` success lines, so first-contact output shows next actions, health coverage, and ignored external-ref transparency for default and tuned probes.
- `npm run verify` now prints health check `id:status:count` coverage in the `health` and `health_tuned` success lines, so a green install shows which graph-integrity checks actually ran and how many findings each check counted.
- `npm run verify` now prints non-blocking `health` / `health_tuned` advisory checks with their message text, so scoped info/warn health probes explain why they are advisory instead of only showing `id:status:count`.
- `npm run verify` prints non-blocking `workspace_brief.nextActions` as a compact advisory list with label/severity/count/message detail, so starter vault users see what to clean up after MCP wiring is confirmed and why.
- `npm run verify` accepts direct vault arguments (`npm run verify -- ../vault`, `npm run verify -- --vault ../vault`) in addition to `OATLAS_VAULT`, and explicit direct arguments take precedence over the environment variable, so package users can run the same first-contact check without exporting environment variables or silently verifying the wrong vault.
- `npm run verify` uses an 8s server wait window by default and supports `--timeout-ms` or `OATLAS_VERIFY_TIMEOUT_MS` for larger/slower vaults.
- `OATLAS_VERIFY_TIMEOUT_MS` is validated as a strict positive integer, so partial values like `1000ms` fail instead of being silently truncated.
- Invalid timeout values fail before the server starts and print the received value plus a concrete retry example.
- `npm run verify` now exits as soon as all first-contact JSON-RPC responses arrive, while true timeout failures name the missing response groups and suggest increasing `--timeout-ms` or `OATLAS_VERIFY_TIMEOUT_MS`.
- Real timeout failures suggest the same retry shape as timeout argument validation, so agents see `npm run verify -- --timeout-ms 15000` instead of guessing the accepted format.
- Timeout cleanup sends `SIGTERM` and then `SIGKILL`; `OATLAS_VERIFY_KILL_GRACE_MS=N` tunes only that post-timeout cleanup window.
- `npm run verify` now rejects missing vault paths before starting the MCP server and, for root-level `pnpm --filter ./mcp verify -- ...` calls, hints `../docs/ontology` for the dogfood vault instead of leaking server-side `EPIPE` output.
- `npm run verify` now fails empty vault folders immediately after the `list_concepts` census and, for root-level filtered package calls, points at `../docs/ontology` instead of continuing into misleading downstream read-smoke failures.
- `npm run verify` now reports when the MCP server terminates by signal before first-contact completes and reports that signal separately from timeout and startup failures.
- `npm run verify` now distinguishes server startup failures before `initialize` from timeout failures, preserving stderr such as invalid `OATLAS_VAULT` diagnostics.
- `npm run verify` now detects first-contact JSON-RPC error responses immediately and reports the failing step instead of waiting for timeout.
- `npm run verify` now validates `maintenance_plan.summary` count fields and relationships plus `byPhase` / `bySeverity` / `byKind` bucket totals during ready/missing cursor smokes, so installed packages catch work-queue summary drift before agents rely on post-write cleanup guidance.
- `npm run verify` now validates `maintenance_plan.cursor.nextAfterActionId` and `cursor.hasMore` during ready/missing cursor smokes, so installed packages catch broken cursor pagination metadata before agents resume a cleanup queue.
- `npm run verify` now sends a valid `maintenance_plan.afterActionId` resume request when the ready cursor has actions, so installed packages catch repeated cursor actions or non-advancing `remainingActions`.
- `npm run verify` now validates the installed `tools/list` schema contract: every tool must expose `additionalProperties:false`, `query_ontology.operation` must stay required, `query_ontology.operation` / `targetOperation` enums must match the graph engine runtime allow-lists, write relation type enums for `add_relation` / `add_relations`, batch tools must keep their 50-row caps, write tools must keep their `expected_mtime` / `confirm` / `rename_concept.overwrite` / `delete_concept.force` safety schemas, and write tool descriptions keep compact `postWriteMaintenance` bucket summaries, `byPhase` / `bySeverity` / `byKind`, action `score`, executable `proposedAction`, plus current-page next action pointer guidance.
- `add_concepts` / `add_relations` tool descriptions, first-contact instructions, and installed verify gates now explicitly document batch row isolation for non-object row shape and unknown row field inputs; those failures surface as row-level `ok:false` results with `concepts[n]` / `relations[n]` error labels instead of top-level tool errors, single unknown-field rows include `receivedField` plus one-row `unknownFields`, multi unknown-field rows report every offending field with nearest hints and `Received fields: ...`, invalid `add_relations` relation types include closest-value hints, and invalid-only smokes return no `postWriteMaintenance`.
- `npm run verify` now calls destructive dry-runs for `rename_concept` / `merge_concepts` / `delete_concept` against live vault slugs, so installed packages prove previews stay non-writing and do not include `changed` or `postWriteMaintenance`.
- `initialize.instructions` now names the destructive-write safety boundaries directly: `rename_concept` refuses an existing `newSlug` unless `overwrite: true`, and `delete_concept.force` means accepting dangling referrers.
- `npm run verify` now fails when `initialize.instructions` loses first-contact safety and recovery guidance for read-only diagnosis, `expected_mtime`, `overwrite: true`, `force: true`, dangling referrers, batch relation type recovery (`Did you mean "depends_on"?`), or strict-input typo recovery (`Did you mean "limit"?` / `Did you mean "overview"?`), so installed packages prove agent-facing startup guidance before writes.
- `npm run verify` now also fails when `initialize.instructions` omits any expected MCP tool name, so the agent-facing startup inventory cannot drift from `tools/list`.
- Successful `npm run verify` output now names `initialize.instructions` coverage as first-contact safety and recovery guidance, so the installed-package log matches the full gate it enforces instead of only calling out batch relation type hints.
- `npm run verify -- --help` now labels the narrow first-contact helper gate as `initialize-tool-inventory/initialize-safety-recovery`, so the focused-check hint matches the full guidance gate instead of the older `initialize-hint` wording.
- `npm run verify` now normalizes a leading pnpm separator, so root-level `pnpm --filter ./mcp verify -- --help` prints verify usage instead of failing with `Unknown option: --`.
- `npm run verify -- --help` now lists the root-level `pnpm --filter ./mcp verify -- --help` path directly, so package help matches the separator normalization it already supports.
- `npm run verify -- --help` now also lists the root-level `pnpm --filter ./mcp verify -- [vault] [--timeout-ms N]` execution form, so agents can copy the filtered package invocation for real vault checks without translating from `npm run`.
- `npm run verify` now fails if the invalid-type `add_relation` strict smoke includes `changed` or `postWriteMaintenance` in the result or `structuredContent`, so the preflight rejection stays visibly non-writing.
- `npm run verify` now fails if `tools/list` exposes duplicate tool names, so MCP clients never accept an ambiguous first-contact inventory.
- Successful `npm run verify` output now prints a dedicated `tools/list inventory names` pass line, so agents can distinguish inventory-name coverage from schema and annotation coverage in first-contact logs.
- Successful `npm run verify` output now prints a dedicated `read census consistency` pass line after cross-checking `list_kinds`, `list_concepts`, `compile_ontology`, and `overview`, so agents can see that read surfaces agree instead of inferring it from silent success.
- Successful `npm run verify` structuredContent coverage now annotates healthy no-action vaults with `maintenance 2/2 (resume skipped: no actions)`, so agents can distinguish an intentionally skipped resume-cursor smoke from missing maintenance coverage.
- `npm run verify -- --help` now names missing/extra/duplicate/invalid tool-name inventory checks, so the focused verify contract is visible before running the full smoke.
- `pnpm dogfood:walk` now reuses the same `tools/list` inventory-name gate and `pnpm test:mcp:dogfood` includes the focused inventory fixture, so source-checkout dogfood catches missing, extra, duplicate, or invalid tool names before the installed verify path does.
- `npm run verify` now makes runtime negative smoke calls with invalid `list_concepts.lmit` and `query_ontology.operation="overveiw"` inputs, so installed packages prove unknown-argument and invalid-enum rejection before agents rely on the MCP surface.

## 0.11.0 — 2026-05-14

### Added — `compile_ontology` summary + nodes/edges pagination

- **`summary: true` 옵션** — `nodes` / `edges` / `aliases` / `ambiguousAliases` / `canonicalizationActions` / `indexes` 배열 일괄 omit. `graphHash` + `maxMtime` + 카운트 (`nodeCount` / `edgeCount` / `aliasCount` / `ambiguousAliasCount` / `issueCount` / `canonicalizationActionCount` / `resolvedEdgeCount` / `externalEdgeCount` / `unresolvedEdgeCount`) + `byKind` / `byDomain` aggregate counts 만 반환. cache invalidation / graph-size 판단 / 변화 감지 용 cheap polling.
- **`nodesLimit` / `nodesOffset`** — nodes 배열 slice. 응답에 `nodesPagination: { offset, limit, total, returned, hasMore, nextOffset }` 메타 동봉.
- **`edgesLimit` / `edgesOffset`** — edges 배열 독립 slice + `edgesPagination`.
- 옵션 미지정 시 기존과 동일 (backward compat).
- 동기: dogfood 26 노드 vault 에서도 응답 64KB/1910 line → MCP 토큰 한도 초과. 100+ 노드 vault 에선 AI agent 가 도구 호출 자체를 못 함 → mission v3 의 AI-agent-primary 약속 깨짐.
- 신규 단위 테스트 5 (summary 형태 / hash 동일 / nodes slice / edges slice / no-meta backward compat).

## 0.10.0 — 2026-05-07 (R18/R20 — batch tools + vault health)

### Added

- **`validate_vault` (20번째 MCP 도구) — vault 전체 health 한 호출에.** 입력 없음, 출력 `{ scanned, problems: [{slug, issues: [{code, severity, message}]}], summary: { problemFiles, errorFiles, warningFiles, byCode: { code: { severity, count, files } } } }`. CLI `ontology-atlas validate --json` 와 같은 shape. agent 가 `list_concepts` → per-doc `get_concept` 의 K-roundtrip 패턴 대신 1 round-trip 으로 vault 전체 health 받음. read tool 12 종 = list_concepts · get_concept · get_concepts · find_evidence · find_backlinks · find_path · list_kinds · find_orphans · query_concepts · **validate_vault** · analyze_repo_structure · infer_imports. 신규 integration test 2 건.
- **`add_relations` (19번째 MCP 도구) — 배치 edge writer.** 입력 `{relations: [{from, to, type}, ...]}` (max 50), 출력 `{relations: [{ok: true, from, to, type, alreadyExists?} | {ok: false, from, to, type, error}, ...]}`. 입력 순서 보존. 각 row 독립 + idempotent — 같은 edge 두번 → 두번째 `alreadyExists: true`. missing source/target slug / unknown type 은 row-level `ok:false`. atomic rollback 없음. add_concepts 의 edge 측 짝 — `analyze_repo_structure` (suggestedRelations) / `infer_imports` (moduleEdges) 출력을 한 호출에 land 가능. write tool 7 → 8. 신규 integration test 2 건 (배치 idempotent + partial / 빈 + cap).
- **`add_concepts` (18번째 MCP 도구) — 배치 writer.** 입력 `{concepts: [{slug, kind, title, ...}, ...]}` (max 50), 출력 `{concepts: [{slug, ok: true, filePath, warnings?} | {slug, ok: false, error}, ...]}`. 입력 순서 보존. 각 row 는 독립 처리 — 한 row 의 실패 (existing slug / invalid kind / missing required) 가 batch 를 abort 하지 않음, 그 row 만 `ok:false` 로 surface. 입력 *내* 중복 slug 도 사전 감지: 뒤쪽 동일 slug 는 `concepts[n] duplicate slug in input batch; first seen at concepts[m]` 로 실패 row 와 최초 row 를 함께 알려준다. atomic rollback 없음 (필요하면 single add_concept). `get_concepts` 의 write 측 짝 — `/ontology-bootstrap` 흐름이 5~15 노드를 한 호출에 land 가능. write tool 6 → 7. 신규 integration test 2 건.
- **`get_concepts` (17번째 MCP 도구) — 배치 reader.** 입력 `{slugs: string[]}` (max 50), 출력 `{concepts: [{slug, ok: true, frontmatter, excerpt, neighbors, mtime, warnings?} | {slug, ok: false, error}, ...]}`. 입력 순서 보존. agent 가 `list_concepts` / `find_path` / `find_orphans` 결과의 K 개 slug 에 대해 full body+neighbors 가 필요할 때 K round-trip → 1 round-trip. partial result — missing slug 이 있어도 batch 가 abort 되지 않고 그 행만 `ok:false` 로. read tool 11 종 = list_concepts · get_concept · **get_concepts** · find_evidence · find_backlinks · find_path · list_kinds · find_orphans · query_concepts · analyze_repo_structure · infer_imports. write 6 = 변동 없음. 신규 integration test 2 건 (배치 read + partial / 빈 + cap).
- **`find_evidence` 매치 row 에 `domain` + `mtime` 추가.** 기존 row 는 `slug, kind, title, matchedIn, excerpt` 만 — domain/mtime 누락이라 read tool 5종 중 유일하게 일관성 갭. 추가하여 list_concepts · find_backlinks · find_orphans · query_concepts · find_evidence 모두 동일 shape (`slug, kind, title, domain, mtime, ...specific`). 기존 find_evidence 테스트에 mtime > 0 assertion 추가.
- **`query_concepts` 매치 row 에 `mtime` 추가.** 기존 row 는 `slug, kind, title, domain, capabilities, elements` 만 — `mtime` 누락이라 read tool 4종 중 유일하게 staleness 정보 없음. 추가하여 list_concepts · find_backlinks · find_orphans · query_concepts 모두 일관 shape. 신규 integration test 1건.
- **`find_orphans` orphan row 에 `domain` + `mtime` 포함.** `list_concepts` / `find_backlinks` 와 동일 shape — read tool 응답 일관성 완성. agent 가 orphans 받자마자 "old orphans in domain X" sort/filter 가능, 후속 `get_concept` 없이. 신규 integration test 1건.
- **`find_backlinks` 매치 row 에 `domain` + `mtime` 포함.** `list_concepts` 와 동일 shape. agent 가 backlinks 받자마자 "어느 도메인 referrer / 언제 변경" 파악 → sort/filter 가능, 후속 `get_concept` 없이. 신규 integration test 1건.
- **`list_concepts` `summary: true` opt-in** — 각 row 에 prose `summary` (max 200 chars, `extractSummaryExcerpt` helper 3rd consumer) 동봉. agent 가 한 호출로 vault 노드 list + 각 노드 무슨 내용인지 파악 가능 → 후속 N×`get_concept` 절약. default off (페이로드 부풀림 방지). 신규 integration test 1건 (default 미포함 / `summary:true` 시 prose 포함 검증).
- **`list_concepts` 응답 각 node 에 `mtime` (ms).** `get_concept` 의 `mtime` 과 같은 의미. AI agent 가 list 한 호출로 *어느 노드가 최근에 변경됐나* 파악 → sort/filter 가능, 후속 `get_concept` 없이. 외부 변경 감지 (예: `expected_mtime` 으로 patch 보호) 흐름에도 도움. 신규 integration test 1건 (모든 node.mtime 이 number > 0).
- **`list_concepts` `since` 옵션** — incremental sync 용 mtime 필터. 이전 list 응답의 max mtime 을 다음 호출에 since 로 패스 → 그 후 변경된 노드만. strict `mtime > since` 라 같은 max 재전송해도 double-fetch 없음. 큰 vault (수백 노드) 에서 polling agent 의 토큰/대역 절약. 신규 integration test 1건 (since=max → 0건, since=max-1 → 1+).

### Changed

- **`get_concept` excerpt 가 prose-aware.** 기존 `body.slice(0, 800)` 은 dogfood `capabilities/mcp-server.md` 같이 H1+표 위주 문서에선 800자 모두 markdown table syntax 만 채워져 agent token budget 낭비. 새 `extractSummaryExcerpt` helper 가 heading / 표 / 코드블록 / 리스트 / 인용을 skip 후 첫 prose 단락만 추출. 측정: dogfood `capabilities/mcp-server.md` excerpt **800 chars (table syntax) → 78 chars (clear prose summary)** — agent 가 받는 의미 밀도 ~10x ↑. block-only body 는 fallback 으로 원본 trim. 9 신규 unit test (prose / H1 skip / 표 skip / 코드블록 skip / multi-line / 빈 body / block-only / maxLen cap / 리스트).
- **`find_evidence` 응답 each match 에 `excerpt` (max 200 chars).** `get_concept` 의 `extractSummaryExcerpt` 와 같은 prose-aware 추출. agent 가 find_evidence 한 호출로 *어느 doc 이 reference 하는지* + *그 doc 자체 무슨 내용인지* 둘 다 받음 — 추가 get_concept 호출 없이. tool description 도 갱신. 1 신규 integration test (subdir fixture 도 함께 — `makeVault` helper 가 subdir slug 자동 mkdir 하도록 보강).

## 0.9.0 — 2026-05-06 (R17 — import graph → depends_on edges)

### Added

- **`infer_imports`** — TS/JS file import graph parser. side effect 0. Walks `src/` (또는 `lib/`/`app/`/`packages/` fallback) → regex parse static / dynamic / require / re-export / side-effect import → resolves relative paths → **collapses to module-level edges (capability A → B with import count)**. agent 가 moduleEdges 를 *depends_on* 후보로 검토 후 `add_relation` 호출.
- **path alias `@/*`** convention 지원 — `@/shared/api` → `src/shared/api/index.ts` 로 resolve. Next.js / FSD project 의 80%+ case cover. unresolved 면 `reason: 'alias-not-found'`.
- 8 unit test (relative / external / alias / dynamic·require·reexport / module collapse / unresolved / ignored folders / side-effect).

### Validated

- **Paravel real-codebase** (사용자 본인 React Native + Expo, 1.8 GB): 304 files / 837 edges / 506 external / 0 unresolved / **103 module edges**. FSD layering 정확 — `screens → shared (98)`, `app → screens (22)`, `features/* → entities/*` 패턴.

### Tools count

- **16 (10 read + 6 write)** — infer_imports 가 read (side effect 0).

## 0.8.0 — 2026-05-06 (R16 — autonomous bootstrap base)

### Added

- **`analyze_repo_structure`** — 새 도구. 사용자 한 줄 *"이 codebase 분석해줘"* 후 AI agent 가 호출할 deterministic 도구. **side effect 0** — vault frontmatter 절대 안 건드림, 후보만 return. 감지: `package.json` `name/description` → project 후보, `README.md` 첫 H1 → project title fallback, `README.md` H2 (Usage/Installation 등 generic skip) → domain 후보, `src/features|entities|widgets|views/*` (FSD) 또는 `src/*` (generic) → capability/element 후보. + `suggestedRelations` (project contains 각 capability).
- 사용자 검토 후 *명시 add_concept / add_relation* 만 vault 진입 — 단일 source of truth 보존.
- 7 unit test — FSD / generic / no package.json / generic README 섹션 skip / ignored folders / empty dir / suggested relations.

### Tools count

- **15 (9 read + 6 write)** — analyze_repo_structure 가 read (side effect 0).

## 0.7.1 — 2026-05-04

### Added

- **`instructions` field on initialize response** — 연결된 AI agent (Claude Code, Cursor, …) 가 항상 보는 시스템-prompt 수준 안내 추가. (1) kind 계층 (project → domain → capability → element) 의 의미, (2) 첫 연결 시 권장 호출 순서 (`list_kinds` → `list_concepts` → `get_concept` → `find_backlinks` …), (3) write 도구의 dry-run + `confirm: true` 패턴, (4) `expected_mtime` 충돌 가드 패턴, (5) 새 capability/element 발견 시 `add_concept` 으로 vault 동기화 책임. 14 tool description 만으로는 매 세션 agent 가 시행착오로 학습하던 부분을 단번에 해소. integration test (`initialize — instructions 필드`) 1 케이스 추가 — drift 즉시 회귀.

### Tools count

- 14 (8 read + 6 write) — 변동 없음 (instructions 는 기존 도구 보강).

## 0.7.0 — 2026-05-04

### Added (R11 라운드)

- **`rename_concept`** — atomic slug rename + backlink redirect (frontmatter array entries · inline string keys · body wikilinks `[[slug]]` · markdown links `(slug.md)`). dry-run default. tail-only references (`mcp-server` for `capabilities/mcp-server`) 도 새 tail 로 일관 갱신.
- **`merge_concepts`** — fold one node into another. fromSlug 의 모든 backlink 를 intoSlug 로 redirect 후 fromSlug.md 삭제. dry-run default.
- **mtime-based conflict guard** — `get_concept` 응답에 `mtime` (ms) 추가. 모든 write 도구 (`patch_concept` / `delete_concept` / `add_relation` / `rename_concept` / `merge_concepts`) 에 옵션 `expected_mtime` 인자. 외부 변경 감지 시 `VaultConflictError` throw — 사람 GUI · 외부 에디터 · 다른 AI MCP 가 같은 .md 동시 편집 시 silent overwrite 차단.
- **vault corruption surface** — `list_concepts` 응답에 `vaultWarnings: { errorCount, warningCount }` (vault-wide). `get_concept` 응답에 `warnings: [...]` (해당 doc 의 5 issue codes — unclosed-frontmatter / empty-kind / missing-kind / unknown-kind / parse-zero-keys). AI agent 가 vault 상태 인지 + 사용자 안내 가능.

### Tests

- `redirect-backlinks.test.mjs` — 7 단위 (helper level)
- `conflict-detection.test.mjs` — 8 단위 (mtime guard 흐름)
- `integration.test.mjs` — 9 통합 (spawn + stdio JSON-RPC + tmp vault)
- `validate.test.mjs` — 10 단위 (3 → 10, R11 #23 corruption codes)

### Tarball

- `package.json` 의 `files` 명시적 list 로 정밀화. test 6 개 제외 (verify smoke 의 parser.test.mjs 만 1 예외 포함). 28.5 KB / 9 files (이전 34.8 KB / 15 files, -18%).

### Tools count

- 12 (8 read + 4 write) → **14 (8 read + 6 write)**

## 0.6.0 — 2026-04 직전

- 12 tools (8 read + 4 write). `query_concepts` 추가 — typed filter DSL (kind=X AND has(Y) AND NOT ...).

## 0.5.0

- 7 read + 4 write. `find_orphans` 추가.

## 0.4.0

- 10 tools (6 read + 4 write). `delete_concept` 추가 — dry-run + backlinks 가드.

## 0.3.0

- 9 tools. `find_path` (BFS) + `list_kinds` (census) 추가.

## 0.2.0 / 0.1.0

- 7 / 5 tools 초기 셋.
