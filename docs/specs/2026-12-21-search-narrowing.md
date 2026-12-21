---
title: "Search narrowing: answer \"which of these still needs me?\" in the box people already open"
doc_type: spec
status: draft
area: design-system
date: 2026-12-21
decisions: []
---

# Search narrowing: answer "which of these still needs me?" in the box people already open

**In one minute.** This is the problem definition the designer draws against,
not a build order. Atlas's `⌘K` finds a concept by its words well, in Korean
too. It cannot narrow by what the folder knows about a concept: its domain,
whether a person confirmed it, whether its code moved since, who wrote it,
when it changed, what leans on it. Those facts exist, but each lives on its
own screen, so "what in Payments did my agent change that no one confirmed?"
takes three screens and a mental join, or cannot be asked at all.

Evidence marks: **owner** (their words, 2026-12-21), **counted** (measured
here on `samples/storefront` or this repository's `docs/ontology`), **code**
(`path:line`), **record** (a decision id), **assumption** (not verified).
No policy brief was read: the repo-inspector was not named in the brief, so
`pnpm decisions:find` was run here and its binding records are cited inline.

## Person and moment

The core person (record `1c8b10e1`): a developer who hands changes to Claude
Code or Codex and wants to see the project's structure fast. The moment: an
agent just finished, or a teammate asked something, and the person presses
`⌘K` on the map wanting an answer in the next ten seconds, without leaving
the map. The second reader is a non-developer (a planner, an FDE's client
lead) on the same map, who knows the business words but not the kinds.
Owner: "the function is powerful but it must be easy to use"; things "must
be grasped at once".

Nothing observed exists for this moment: no capture, no walk. The first
acceptance criterion is the measured walk below.

The questions, in the person's words. "Today" counts presses from an open
map (open, type, pick, press a tab); **no** means no screen answers it.

| # | Reader, map | Question | Today | Facts it needs |
|---|---|---|---|---|
| Q1 | dev, code | "Where is payment authorization?" | yes, 3: `⌘K`, type, Enter | name |
| Q2 | dev, code | "What breaks if I change Payment Authorization?" | yes, 3 + read: select, panel's Used by (6) | `dependencies` |
| Q3 | dev, code | "Show me everything in Payments." | partly, 4-5: select the domain, Show only what is inside, then Search here; `⌘K` "payment" finds 7 of its 15 by name (counted) | `domain:` |
| Q4 | dev, code | "Which capabilities in Orders depend on stock?" | no: kind chip yes, domain and relation no | kind, domain, relation |
| Q5 | dev, code | "What did my agent write that no person confirmed?" | no screen; agents can (`created_by=` in MCP) | `created_by`, `review_state` |
| Q6 | dev, code | "Which payment concepts' code changed after their document?" | partly, 2: Review lists all of them, not narrowable by a word or domain | Git walk, `domain:` |
| Q7 | dev, code | "What changed in Payments this week?" | partly, 3-5: INDEX Last 7d, then expand Payments; not in `⌘K` | modified time, domain |
| Q8 | dev, code | "Which elements have no domain yet?" | no list: a gap count and an agent prompt (`ask=missing-domain`) | meaning gaps |
| Q9 | non-dev, code | "Is there anything about refunds?" (also typed in Korean, or as initials) | yes, 2 | name, text |
| Q10 | non-dev, code | "What have I not checked yet that touches payments?" | no: Review lists due items only, without a word | review state, domain |
| Q11 | non-dev, code | "What needs my decision?" | yes, 2: Review, Needs a decision | `human_decides` |
| Q12 | non-dev, code | "What changed since yesterday?" | yes, 2-3: INDEX Last 1d, or View › Keep recent changes bright | modified time |
| Q13 | dev, org | "Who decides refunds above 500?" | yes, 3: Find, type, read the panel | title, claims |
| Q14 | dev, org | "What did the claims team lead say?" | no: no screen narrows claims by speaker | claim `by` |
| Q15 | dev, org | "Which answers rest only on what someone said?" | no list: line style only (seen solid, said dotted) | claim `basis` |
| Q16 | non-dev, org | "What does nobody own?" | yes, 2: the tray, Held by no one | standing claims |
| Q17 | non-dev, org | "Where do people disagree?" | yes as marks (≠), no as a narrowed list | differing claims |
| Q18 | both, either | "Where was I yesterday?" | no | not search: the reopen spec |

Seven of 18 are answered in three presses or fewer; six have no screen.
Every "no" needs a fact the folder already holds; none needs a new one.

## Today

**What the concept search narrows by.** The request carries a query, kinds
and project ids, nothing else (`src-tauri/src/open_vault/search.rs:36-48`).
The dialog shows Kind and Project chips and Clear filters
(`messages/en/searchWidgets.json:10-13`). An id matches by its slug, and a
query holding a colon matches the whole `kind:slug` id
(`src-tauri/crates/name-match/src/node_name.rs:313-324`), because typing
"element" once returned twenty rows that were only the kind
(`docs/features/cross-cutting/search-palettes.md:79-83`).

**Facts the folder holds that a narrowing could use** (code and counted):

| Fact | Where it is | Storefront (125) | This repo (87) |
|---|---|---|---|
| kind | `vault-document/src/schema.rs:11-21` | 125 | 87 |
| domain | `domain:` (`schema.rs:104-110`) | 115 | (not counted) |
| relations | `dependencies`, `relates`, ... (`schema.rs:61-71`) | 42, 19 | 23, 5 |
| review state | `review_state`, `reviewed_digest` (`schema.rs:198-254`); currentness (`schema.rs:257-313`) | 2 confirmed, 1 needs a decision | 0 |
| due for recheck | `ReviewQueueReason`: raised, changed-since-review, unverifiable (`src/shared/lib/open-vault/validation-protocol.ts:105-109`) | 1 | 0 |
| code changed after its document | the map's Git walk over `path:` (`src/views/home/ui/map-readouts/recheck-line-counts.ts:21-37`) | 0 `path:`, so never | 80 `path:` |
| who wrote it | `createdBy`, "absence is unknown, never human" (`src/entities/knowledge-graph/model/knowledge-graph.ts:49-50`) | 1 | 88 (87 `agent:<name>`, 3 of them `agent:unknown`; 1 `human`) |
| modified time | index `files.mtime_ns` (`vault-index/src/lib.rs:467`) | every file the install date | real |
| tags | `tags:` | 0 | 0 |
| meaning gaps | definition, domain (`validation-protocol.ts:92-100`) | (not counted) | (not counted) |

Organization folders hold `type`, and per claim `basis` (written, said,
seen), `by`, `when`, `source` (`templates/organization/_template.md:15-77`).

**A shared filter language already exists, for agents only.** MCP
`list_concepts` takes `key=value`, `key!=value`, `has(relation)` with
AND/OR/NOT over `kind, domain, slug, title, created_by`
(`src-tauri/crates/vault-document/src/query_filter.rs:1-25`). No screen
writes or reads it.

**Where narrowing lives instead.** Each is its own screen or menu:

- INDEX: a name filter and All / Last Nd with Auto, 1, 7, 30 days
  (`messages/en/topology.json:256`, `:271-278`).
- The map's query keys `impact` (upstream, downstream, network), `pulse`,
  `recent`, `lens` (`src/shared/lib/navigation/screen-searches.ts:14-49`).
- Review › To review: Needs a decision, Changed after review, Could not be
  checked, code changed (`messages/en/changeBriefing.json:12-19`); no word
  or domain narrowing (read, none found).
- A selected concept's panel: Depends on, Used by
  (`messages/en/conceptReach.json:2-3`).
- Concept sets: saved member lists, not rules (record `6ae6141b`;
  `messages/en/searchWidgets.json:226`).

**Places that find a concept or document by typing: at least eleven, not
seven.** Map and shell `⌘K`; a project page's palette (Layer All / Hub /
Other, `searchWidgets.json:54-56`); the documents palette with `>` command
and `#` tag modes (`src/widgets/docs-vault/ui/DocsVaultUnifiedPalette.tsx:175`,
`:208-210`); the documents tree filter (`messages/en/vaultWidgets.json:9`,
`:234`); INDEX (`topology.json:256`); the "Showing only" ledger's Search
here (`topology.json:334`); the concept set editor
(`messages/en/constellations.json:35`); the relation picker
(`messages/en/meaningEditor.json:45`); the Library's one search over
sources and pages (`messages/en/library.json:871`); the Wiki question desk
(records `9385eee9`, `e4505512`); the organization map's Find on `/` and the
Before a meeting seat find (`docs/features/organization.md:320-331`,
`:711-716`). All name matching already comes from one Rust matcher
(`search-palettes.md:92-100`).

**Separate by design.** The feature document says so
(`search-palettes.md:11`) but `pnpm decisions:find` returns no record that
made the palettes separate. Binding records found: `11505f44` (Review is the
one place that lists what to recheck), `6ae6141b` (concept sets: UID
members, never an edge, frozen when sent to an agent), `183a2c12` (the
derived index is rebuildable, never canonical), `e4505512` (meaning vectors
stay on this computer), `18ea6278` (narrow map selections fold the index).

**Restart.** Nothing about a search survives a restart; that is the reopen
spec's (not yet written, worktree `feat/reopen-where-left`).

## Patterns that already worked

1. **Filter versus search, one structured control for several qualifiers**
   ([Primer, Filter](https://primer.style/product/scenario-patterns/filter);
   [Primer, Search](https://primer.style/product/scenario-patterns/search)).
   Mechanism: filtering narrows what is already on screen; search finds what
   is not; when a search combines qualifiers (author, status, label) one
   filter control writes them, with suggestions, instead of a bespoke bar.
   Fails: Primer's own filter input is still a draft and unreviewed for
   accessibility, so the typed form has no proven accessible shape. Atlas
   borrows the split (INDEX, tree, ledger and seat find narrow what is shown
   and stay; `⌘K` is the search that takes qualifiers).
2. **Saved views from filters** ([Linear, Custom
   views](https://linear.app/docs/custom-views); [GitLab, Saved
   views](https://docs.gitlab.com/ee/user/work_items/saved_views.html)).
   Mechanism: apply filters first, then one press turns them into a named
   view that can become the default page. Fails: views multiply until no one
   knows which is current (assumption). Atlas borrows "save after narrowing",
   kept as a file in the folder an agent can read, which neither offers.
3. **Values in the person's words, counts beside them**
   ([NN/g, Filter categories vs. filter
   values](https://www.nngroup.com/articles/filter-categories-values/)).
   Mechanism: categories and values predictable and free of jargon; counts
   show what a press yields before it is made (the count claims are second
   hand, assumption). Fails: a value that keeps every row teaches nothing
   (counted: "not reviewed" would keep 87 of 87 in this repository).

New in Atlas's combination: the narrowing a person presses is the same
filter an agent runs through MCP, so a person's view and an agent's
question can be the same text.

## Problem and alternatives

**The problem.** A person who opens `⌘K` asks about a part of their project
("payments", "what my agent did") and about its state ("not checked",
"changed", "depends on"), in one breath. Atlas answers the first part in the
box and the second part on other screens, each with its own control and
words, so the join happens in the person's head; and in one case (agent
wrote, no one confirmed) on no screen at all, though the facts are on disk
and an agent can ask for them in one call. A word is also a poor stand-in
for a place: typing "payment" finds 7 of the 15 concepts of Payments
(counted). The fix is not more boxes but letting the box people already open
narrow by the facts the folder already holds, in words they already know,
without turning it into a second review queue.

**A solution must make these true:**

1. Q3-Q7 and Q10 answer from the map's `⌘K` in at most four presses each,
   without leaving it (today: six of them need another screen or none).
2. Without typing, the open dialog shows which narrowings exist and how
   many concepts each keeps for the current words; a narrowing that keeps
   nothing, or everything, says so instead of hiding.
3. Every active narrowing is visible as one plain line, removable one at a
   time, and the same line can be handed to an agent as its filter.
4. A first-time reader never has to type syntax; an everyday reader can
   repeat a narrowing in one press (saved, or recalled).

**Options.** Each answers the "no" rows above unless noted.

| | Shape | Answers | Costs | Verdict |
|---|---|---|---|---|
| A | Status quo: keep the facts on their screens, add a link from `⌘K` to each | Q6, Q7, Q11, Q12 only | the join stays in the head; nothing for Q4, Q5, Q10 | no |
| B | Chips with counts under the field: Domain, Kind, State, Written by, Changed within, Relation to the selected concept; one condition line shows what is active | Q3-Q7, Q10 | the request grows (`search.rs:36-48`); counts per key in Rust; the dialog needs a second row at tablet width | **recommend** |
| C | Typed conditions the chips write (GitHub style), typed by hand too | B's, faster for daily use | `domain:payments` equals a pasted id (`node_name.rs:313-324`); syntax to teach; Primer's control unproven for accessibility | not first; the condition line borrows its text, typing waits |
| D | Saved narrowings as files: a concept set whose members are a rule | repeats, not first answers | widens record `6ae6141b`: a rule's members change with the folder | second slice |
| E | One search with scopes replacing the eleven places | none new | reverses a working split (pattern 1); fields that narrow what is on screen lose their place | no |

**Recommendation: B first, its condition line in the MCP filter's terms, D
second.** B answers the most "no" rows for the reader who types least; the
condition line makes C's benefit (repeatable, agent-readable text) free
without asking anyone to type it. What I would not do: merge the places (E);
add a tag narrowing (0 tags in either vault, counted; tags stay in the
documents palette's `#` mode); offer "Not reviewed" as a value where it keeps
everything; raise the 15-file and 8-concept text caps
(`search-palettes.md:17-31`) as part of this, since narrowing, not more rows,
is what makes an answer graspable.

**Fitting record `11505f44`.** The State narrowing must not become a second
list of what to recheck. Rule: with no words and no other narrowing, a State
value shows its count and opens Review on that group; combined with words or
another narrowing it narrows the results. The falsifier: if the walk shows
people miss the in-box list, this rule is wrong.

**Where the places stay separate and where they share.** Stay separate:
INDEX, the documents tree, the ledger's Search here, the seat find, the
relation picker and the set editor narrow a list already on screen (pattern
1). The Library search and the Wiki desk search another corpus (sources,
pages, meaning) under records `9385eee9` and `e4505512`. Share: the words of
each narrowing (one State, one Changed within with the INDEX's 1, 7, 30
days, one Written by) wherever a list offers it, and the matcher, which is
already one. The project page's palette and the map's `⌘K` are the one pair
whose separation no record explains; merging them is Later.

**Where I depart from the lead's reading.** (1) Not seven places but at
least eleven, and their number is not the cause; the cause is that state
facts live on destinations, not in the search. (2) Tag filtering is not
worth a control: no concept carries tags. (3) "Unreviewed" is the weakest
state value (0 marks in this repository); "changed after review", "needs a
decision", "code changed" and "written by an agent" carry the signal. (4)
Typed conditions collide with ids and are not the first slice. Falsifier:
the before walk shows people do type `kind:`-style text into `⌘K`.

## Flow

1. When the person presses `⌘K` on the map, Atlas shows the field, then one
   row of narrowings, each with its count over the whole map.
2. When they type "payment", each count updates to what the words keep, and
   Domain offers Payments first because most matches sit in it.
3. When they press Domain › Payments, the rows become the 15 concepts of
   Payments ranked by the words, and the condition line reads, for example,
   `Payments · "payment"`, with a remove mark on each part.
4. When they press State › Changed after review with nothing else active,
   Atlas opens Review on that group (record `11505f44`).
5. When a concept is selected and they press Relation › Used by, the rows
   are the concepts that depend on it (Payment Authorization: 6).
6. When Code changed is pressed and no code folder is connected, the value
   says code has not been compared yet and offers to connect, never 0.
7. When a narrowing keeps nothing, the empty line names the narrowing to
   remove that would bring rows back, and keeps the typed words.

## States

| State | Web | macOS app |
|---|---|---|
| Empty folder | Out of scope: the website opens no folder | today's `globalSearch.emptyNoCorpus`; no narrowing row |
| Loading (index building) | Out of scope: no index | counts that need the index read "counting…"; name narrowing works |
| Error (search failed) | Out of scope | today's `globalSearch.searchFailed` with Search again; narrowings kept |
| Partial (code not compared) | Out of scope | Code changed shows "not compared" and Connect, never a count |
| Keeps nothing | Out of scope | names the narrowing to remove; words kept |
| Largest measured vault | Out of scope | not measured; to measure: counts for 5,000 concepts in under 50 ms |

## Copy

None yet: the content-designer was not reachable on 2026-12-21, so no
string is written to `messages/`. Candidates from words already shipped,
for the designer's pictures only, each with its Korean twin in the same
key of `messages/ko/`: Kind (`searchWidgets.json:11`), Project, Clear
filters, Needs a decision and Changed after review
(`changeBriefing.json:17-18`), Last {days}d (`topology.json:272`),
Depends on / Used by (`conceptReach.json:2-3`), Concept sets
(`searchWidgets.json:226`). Unnamed: the row's
label, Domain on an organization map (unit), Written by, and whether a saved
narrowing is a Concept set.

## Edge cases

- Zero concepts: no row. One concept: the row shows, each count 0 or 1.
- Hangul: counts follow the same matcher, consonant initials included.
- The bundled sample: every file has the install date, so Changed within
  says nothing changed; the sample must not claim a recent change.
- A folder moved or unreadable mid-search: today's failure line; kept
  narrowings re-apply when it opens again.
- An agent writes while the dialog is open: counts follow the next snapshot
  revision (`search-palettes.md:102-119`).
- Organization map: kinds are types, domain is unit, State is basis.

## Out of scope

- Restoring the last search after a restart: the reopen spec's; it meets
  this one only by keeping the active narrowing per folder as a preference.
- Changing the text-match caps: a ranking question with its own measure.
- Narrowing in Library and the Wiki desk: another corpus, other records.
- Typed conditions in the field: Later, after the collision is designed.

## Acceptance criteria

1. Given Storefront and this repository's vault, when the before walk runs
   Q3, Q4, Q5, Q6, Q7 and Q10 on the installed app, then presses and seconds
   per question are recorded (capture: walk log in the pull request).
2. Given the build, when the same walk runs, then each of those questions
   answers inside `⌘K` in at most four presses (same walk).
3. Given `⌘K` open with no words, then every narrowing and its count is
   visible without scrolling at 1024 px wide (capture, `pnpm ui:look`).
4. Given State › Changed after review with nothing else active, then Review
   opens on that group (e2e spec).
5. Given no code folder, then Code changed shows "not compared" and never
   0 (component test).
6. Given active narrowings, then the condition line parses as an MCP
   `list_concepts` filter returning the same concepts (Rust test).

## Risks

1. **The row crowds the dialog** and a first-time reader sees controls
   before answers. Action in slice 1: values fold behind each chip; counts
   only on open.
2. **State words read as blame or as work owed** ("not reviewed" on 87 of
   87). Action in slice 1: offer only values that keep fewer than all.
3. **A second review queue grows** against `11505f44`. Probe: the walk
   counts whether people start in Review or `⌘K` for Q11.

## Later

1. Save a narrowing as a concept set with a rule (option D); next once the
   walk shows the same narrowing repeated three times.
2. Typed conditions with keys that cannot be a pasted id; next if the walk
   shows daily users typing.
3. One palette for the project page and the map; next once a record decides
   the pair.
4. Organization claims by speaker and basis (Q14, Q15); next after the code
   map slice proves the row.

## Owner question

None for the build: the choices below are made from the designer's pictures.

## Open for the owner

1. **Where the narrowings sit**: a row under the field (recommended: it
   keeps the dialog's width at tablet size) or a column beside the results.
2. **State with nothing else active opens Review** (recommended: it keeps
   `11505f44`) or lists in the box, overturning it.
3. **A saved narrowing is a Concept set with a rule** (recommended: one
   name, one place, agents already read sets) or a new "saved search".
4. **Typing conditions**: later and collision-free (recommended) or never.

## Revisions

- 2026-12-21: first draft.
