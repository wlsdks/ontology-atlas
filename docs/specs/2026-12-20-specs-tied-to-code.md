---
title: "Specs tied to code: found links, marked changes, and the contracts a project holds"
doc_type: spec
status: draft
area: product
date: 2026-12-20
decisions: []
---

# Specs tied to code

First slice of the planner's 2026-12-20 draft (Atlas keeps specs anchored to code). The owner
asked how Atlas serves spec-driven development and connects API contracts such as Swagger.
Mockups: the designer's Part A and Part B plates (session scratch, `design-connections/`).

## Person and moment

- **Who** (decision 1c8b10e1): a developer who hands changes to Claude Code or Codex and keeps
  specs and decision records in the repository for agents to read.
- **Moment A.** Before handing off a change: "which specs govern this capability, and is any older
  than the code?" **Moment B.** In the morning, Review names the specs the night's commits left behind.
- **Observed.** Nothing yet. Criterion 1 captures these moments before the build.
- **Remembered for.** One look at a concept shows the specs that govern its code, and which of
  them the code has moved past.
- **Two people.** First visit: the project panel lists what was found, and each row acts in
  place. Daily: a spec behind its code is the first row of the concept's Specs section and a
  Review row.

## Today

- No policy brief was read. `decisions:find` has nothing on "document path" or "openapi"; "Changes
  is the one place that lists what to recheck" puts the mark in Review.
- This repository, measured 2026-12-20. `docs/specs/` holds 103 specs: 39 draft, 4 current,
  54 historical, 7 superseded. 74 of them cite `src/`, `src-tauri/` or `mcp/` paths in
  backticks. 80 vault concepts carry `path:`, all files. Only 3 concepts cite a spec or record.
- **Exact file join** (a spec cites the file in a concept's `path:`): 17 specs and 24 pairs in
  all. With historical and superseded specs excluded, that leaves **7 specs, 11 pairs and
  9 concepts**; 10 historical specs also match.
- **Module join** (same `src/<layer>/<slice>` and similar): 64 specs and 360 pairs; with a cap of 5
  concepts per spec, 102 pairs. In a random sample of 14 non-historical weak pairs, the planner
  judged 6 related, 2 doubtful and 6 noise. Five of the six noise pairs came from one shared module
  (`src/shared/lib/map-canvas`, the map camera).
- A `document` node has only `describes`, `relates` and `relation_notes`
  (`docs/ONTOLOGY-ATLAS-SPEC.md:317-327`). `evidence_checked` is for domain, capability and
  element; a person's **Still true** on Review writes it (`messages/en/changeBriefing.json:52,62`;
  `src/views/change-briefing/model/recheck-settle.ts:4-7`).
- To review has "Code changed after its document" (`docs/features/change-briefing.md:48-60`); the
  datasheet binds one code folder and seats agent requests (`docs/features/map/node-datasheet.md:12-29`);
  manual writes land with **Undo** (`docs/features/map/meaning-editor.md:10-14`). Nothing reads
  OpenAPI, Swagger, AsyncAPI, GraphQL or proto today.
- Unknown: whether the code-folder grant covers reading Markdown and contract files there, or
  whether `surface-exceptions.md` needs a section. The work-splitter settles it first.

## Patterns that already worked

1. **Sentry suspect commits** ([docs](https://docs.sentry.io/product/issues/suspect-commits/)) join
   errors to code by exact file path. Borrowed: the exact join.
2. **GitHub autolinks** ([docs](https://docs.github.com/en/repositories/managing-your-repositorys-settings-and-features/managing-repository-settings/configuring-autolinks-to-reference-external-resources)):
   confirm once, then references link. Borrowed: propose, confirm once.
3. **CodeRabbit with oasdiff** ([docs](https://docs.coderabbit.ai/tools/oasdiff)) reports only
   error-level findings by default. Borrowed: amber only for a spec behind its code.
4. **Spec tools** ([Böckeler](https://martinfowler.com/articles/exploring-gen-ai/sdd-3-tools.html))
   leave maintenance "vague or totally open". New: the spec stays anchored to code Git can date.

## Problem and alternatives

The cause is not missing specs: spec, concept and code are joined only in prose, so nobody sees
which spec governs a capability or that the code moved past it.

| Option | Value | Cost | Verdict |
|---|---|---|---|
| Status quo: the agent greps specs, the person reads by hand | none new | none | loses: no glance answer |
| Write the link into the spec's frontmatter | link lives with the spec | writes into the code repository, outside the vault | rejected |
| Module (weak) proposals beside exact ones | more concepts covered | about half noise in the sample; a row that asks a decision and is wrong half the time teaches "Not related" | **cut from slice 1** (Later 4) |
| **A vault `document` node per linked spec**: `path:` to the spec, `describes:` the concept; exact cites of current specs only | Git dates both ends; agents read it via MCP | `path` and `evidence_checked` on `document` change the vault contract | **chosen**; decision record first |

The weak tier (the planner's cap of 5) goes: the designer judged it noise and the sample agrees;
recall drops to 7 specs here (Risk 1). Departure from the owner's idea: this slice connects what
the repository holds, no service. Falsifier: the 10-second check shows nobody anything new.

## Flow

1. When the code folder is bound, Atlas reads in Rust, on this computer only: Markdown under
   folders named `specs`, `adr`, `adrs`, `decisions` or `rfcs`, and contract files (top-level
   `openapi:`, `swagger:` or `asyncapi:`, `*.graphql`, `*.proto`). It skips dot-folders,
   `node_modules` and build output. Only cites of a whole file count; a folder cite is ignored.
2. When reading finishes, the project panel shows **What this project already points to**. Rows
   act in place, with no sheet. A kind with nothing found draws no row; one closing line names
   what else was looked for.
3. When the person selects a concept whose file a spec cites, its panel shows **Specs · N** under
   **Code** and above **Depends on**, in this order:
   - **Behind code** (amber dot, top): the changed file, date and commit, with **Ask the agent to
     check** (seats a request naming the spec, the file and the commit) and **Still true**.
   - **Proposed** (dashed ring): a current or draft spec citing the concept's exact file, with
     **Link** and **Not related**.
   - **Linked** (neutral dot): no verb; pressing the row opens the spec in the reader the Code row
     uses.
   - **One count line** for historical and superseded specs citing the file. They are never
     proposed; pressing the line lists them.
   A row that asks a decision takes a third line for its verbs in the 352px panel. The section is
   not drawn when no spec cites the concept's file.
4. When they press **Link**, the verbs read "Linking…". Atlas writes one `document` node through
   the manual write path, with `path:` set to the spec, `describes:` set to the concept, and the
   spec's title, or adds the concept to an existing node for that spec. The row becomes linked
   and names the node written. A toast offers **Undo**. The spec file is never written.
5. When the node changed on disk after Atlas read it, nothing is written: **Read again and link**.
6. When the guess is wrong, **Not related** hides the pair for this folder, as a preference in
   local storage, never in the vault: it is a display choice about a guess, not meaning.
7. When a concept's code file is committed after its linked spec's last commit, the spec is
   behind: first row of the section, and a row in Review › To review under **Code changed after
   its spec**. **Still true** writes `evidence_checked` on the spec's node through Review's own
   writer, with Undo. Committing the spec also clears the mark. Amber is used only for this row.
8. When a linked spec is gone, its row says so, with **Unlink** (and Undo); the node stays until then.
9. When a concept's `path:` names a contract file, its panel shows **API · N**: endpoints grouped
   by the path's first segment, 5 rows and a remainder, methods as plain mono text. In the project
   panel, a contract that no concept names offers **Ask the agent to place it**, or **Copy the
   request** when no agent is ready.

## States

Every website cell: "Out of scope — the website opens no folder".

| State | macOS app: what shows · next action |
|---|---|
| No code folder | No Specs section; the project panel keeps **Connect code folder** |
| Reading | Specs header with `specLinks.reading` (n of total), same height as a row · none |
| Found | Project rows `pointers.specs`, `pointers.contract*`, then `pointers.alsoLooked` · each row's verb |
| Nothing found | Only `pointers.none` · none |
| Contract unreadable or over the size cap | `pointers.contractUnreadable`; other rows stay |
| Section rows | behind + Ask / Still true · proposed + Link / Not related · linked · historical count |
| Linking · refused · gone | "Linking…" · `row.refused` + **Read again and link** · `row.gone` + **Unlink** |
| Review group | `review.group`, rows `review.row` · Open spec, Show on map |
| API section | `api.title`, groups, `api.more` |
| Largest measured | 581 Markdown files (specs and records): `reading` counts them; one concept here has at most 3 exact specs |

## Copy

Namespace `specLinks`, added with the build (Korean in the planner's scratch, without particles
after placeholders). `Still true`, `Show on map` and `Undo` reuse existing strings.

| Key | Where | English |
|---|---|---|
| `pointers.title` | Project panel | What this project already points to |
| `pointers.lede` | Project panel | Read from this project's code folder on this computer. Nothing was sent. |
| `pointers.specs` | Row | {specs, plural, one {# spec cites} other {# specs cite}} a file that {concepts, plural, one {# concept explains} other {# concepts explain}} |
| `pointers.specsNote` | Row, second line | {folder} · only citations of a whole file count |
| `pointers.showConcepts` | Row verb | Show the {count} concepts |
| `pointers.contract` | Row | {file}: {count, plural, one {# endpoint} other {# endpoints}}, under no concept |
| `pointers.contractPlaced` | Row | {file}: {count, plural, one {# endpoint} other {# endpoints}}, under {concept} |
| `pointers.contractName` | Row | {file} · {format} |
| `pointers.contractUnreadable` | Row | {file} could not be read: {reason}. The other files are listed. |
| `pointers.place` / `pointers.copy` | Row verbs | Ask the agent to place it / Copy the request |
| `pointers.alsoLooked` | Closing line | Atlas also looks for OpenAPI, AsyncAPI, GraphQL and proto files. This project has none. |
| `pointers.none` | Project panel | No specs or API contracts were found in {folder}. Atlas looks in folders named specs, adr, decisions and rfcs, and for OpenAPI, AsyncAPI, GraphQL and proto files. |
| `reading` | Section | Reading specs in the code folder · {done} of {total} |
| `title` | Section header | Specs |
| `row.behind` | Behind row | {file} changed after it · {date} · {commit} |
| `row.ask` | Behind verb | Ask the agent to check |
| `row.proposed` | Proposed row | {status} · cites {file} |
| `row.link` / `row.notRelated` | Proposed verbs | Link / Not related |
| `row.linked` | Linked row | {status} · written after the last code change |
| `row.linkedNow` | After Link | Linked · written to {node} |
| `row.refused` | Refused | Not linked: {node} changed on disk after Atlas read it. Nothing was written. |
| `row.readAgain` | Refused verb | Read again and link |
| `row.historical` | Count line | {count, plural, one {# historical spec also cites} other {# historical specs also cite}} {file} |
| `row.gone` / `row.unlink` | Gone row | No longer in the code folder / Unlink |
| `review.group` | Review › To review | Code changed after its spec |
| `review.row` | Review row | {spec}: {file} changed {age} ago, after the spec was last edited |
| `api.title` / `api.more` | API section | API · {count} / {group} · {count} more |

## Edge cases

- **Zero:** no section; `pointers.none`. **One:** one row. **Largest measured:** 581 Markdown files
  read; at most 3 specs on one concept. **First run:** the read starts once a folder is bound.
- **Hangul:** a spec's title is its frontmatter `title`, else its first heading; matching uses paths.
- **Moved or unreadable spec:** `row.gone`; a moved code folder: the panel's rebind state.
- **Two edits at once:** an agent writes the node while Link is pressed: `row.refused`. **Offline:** all works.

## Out of scope

- Module proposals; proposals from historical or superseded specs (counted instead).
- Any service (pull requests, issues): a new outbound path. Writing into the code repository.
- Endpoint-level placement; operation counts for AsyncAPI, GraphQL and proto (listed by name).
- Contract changes on a branch, the before-PR view and acceptance-criteria checks (Later 1, 3).

## Build order

1. Decision record (lead): `document` gains optional `path` and recheck-owned `evidence_checked`
   (schema, table, writers, path drift). Falsifier: a check reads a document's `path:` as code evidence.
2. Rust: read spec and contract files in the bound code folder; exact join; status filter.
3. Specs section: rows, Link with Undo, Not related, Still true and Ask, through existing writers.
4. Review group beside "Code changed after its document". 5. Project panel rows and API section.

## Acceptance criteria

1. **Given** this repository bound in the installed app, **when** the core person picks a
   capability to brief an agent, before and after the build, **then** captures show where they
   look for specs. Checked by an installed-app walk; captures attached to the PR.
2. **Given** a fixture with a draft spec citing `src/a/b/x.ts`, a historical spec citing it, a spec
   citing only the folder `src/a/b/`, and a concept with that `path:`, **when** the join runs,
   **then** there is one proposal, one historical count, and nothing from the folder cite. Checked
   by a Rust unit test beside the join.
3. **Given** a proposal, **when** Link is pressed, **then** one `document` node has `path:` and
   `describes:`, and the spec's bytes are unchanged. **When** Undo is pressed, **then** the vault
   returns to its prior bytes. Checked by a Vitest on the write model and a Rust test that the
   spec file is never opened for writing.
4. **Given** a proposal, **when** Not related is pressed, **then** it stays hidden after reload and
   Git shows no vault change. Checked by a Vitest.
5. **Given** a linked spec in a temporary Git repository, **when** the concept's file is committed
   after it, **then** the section's first row is behind and To review lists it. **When** Still true
   is pressed, **then** both clear; **when** Undo is pressed, **then** they return. Checked by a Rust test.
6. **Given** `api/openapi.yaml` (3 operations), `swagger.json`, `node_modules/x/openapi.yaml`, and
   a `.yaml` without a contract key, **when** discovery runs, **then** there are two contract rows,
   and the first reads 3 endpoints. `outbound-inventory.contract.test.ts` passes with no new row.
   Checked by a Rust test.
7. **Ten seconds:** **given** this repository in the installed app, **when** a person new to the
   feature looks at one capability's panel for ten seconds, **then** they can say which spec
   governs it and whether code changed after it. Passes if 2 of 3 can. Checked by an installed-app walk.
8. **Recovery:** **given** a linked spec deleted from disk, **when** the panel opens, **then** it
   shows `row.gone`, and Unlink drops only that `describes` entry, with Undo. Checked by a Vitest
   and an installed-app walk.

## Risks

1. **Few current specs cite exact files** (7 specs, 9 concepts here). Action: the API section
   widens what shows. Probe: the exact join on 10 public repos holding `specs/` or `adr/`.
2. **Rows feel like noise.** Action: exact cites of current specs, amber on one row kind. Probe:
   Not related against Link in the walk.
3. **`path` on `document` read as code evidence** by checks or agents: build order 1 comes first.

## Later

1. Before-PR view: specs, decisions and criteria a branch touches. Next once links exist here.
2. Pull request reasons on a concept and on Review rows. Next after the outbound-path decision.
3. Contract changes on a branch, then endpoint placement. Next when contract rows get used.
4. Module proposals that exclude shared modules. Next if a labelled sample of 30 reaches 80% related.
5. One-press agent brief; invitations; one pack for many projects (draft Parts C, D).

## Owner question

None. The `document` schema change needs the lead's decision record (build order 1). To reverse
it, drop the fields and keep links as `describes` only, which loses the change mark.

## Revisions

- 2026-12-20: first draft.
- 2026-12-20: designer's Parts A and B folded in: Specs · N under Code; behind, proposed, linked
  and historical-count rows; project-panel rows act in place. The module tier is cut (a 14-pair
  sample was about half noise); historical specs are counted, never proposed; Still true writes
  `evidence_checked` on the spec's node, widening build order 1.
