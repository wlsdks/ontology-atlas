---
title: "Search filters: answer \"which of these still needs me?\" in the box people already open"
doc_type: spec
status: draft
area: design-system
date: 2026-12-21
decisions: [8694f9ee-00e1-4a13-9b4b-1f05ce6bd5e6]
---

# Search filters: answer "which of these still needs me?" in the box people already open

**In one minute.** The map's `⌘K` gets six filter pills under its field:
Domain, Kind, Review, Created by, Changed, Relations. An active pill shows
its value and its ×. A typed word that names a filter value ("payments",
"7d", "not checked yet") is offered in the first row with the count it
would leave. Enter still opens the first result as it does today; ArrowUp
once reaches the offered row, and Enter there turns it into pills. The
count of what is left and Clear filters head the results. Rust decides what
each filter keeps and counts it; the page draws. Every choice is decided
against the criteria below, and none waits for the owner (owner,
2026-12-21: the planner decides from the side of the person who will use
it, with the criteria stated). The designer's final frames are the picture
this spec builds.

Evidence marks: **owner**; **counted** (`samples/storefront`, 125 concepts;
this repository's `docs/ontology`, 87); **code** (`path:line`); **record**
(a decision id); **S1-S24**
(`docs/research/2026-12-21-narrowing-search-results.md`, citation-checked
2026-12-21); **picture** (the designer's frames F01-F10 and the scale sheet
"Search filters: scale sheet (direction A2, final)", attached to the pull
request, not committed); **assumption**.

**The build's measure** is that scale sheet: sizes, tokens, the
`FilterPill` compound, states and motion. Where this spec and the sheet
differ (D9 and D12 below), the spec wins and the sheet is corrected.

## The criteria every decision is scored on

1. **Fewest presses, same place.** The person reaches the answer in the
   fewest presses without leaving the screen where they asked.
2. **No surprise.** An ordinary control does what it does elsewhere: a
   filter narrows; it does not navigate; a habit that worked yesterday
   still works.
3. **The map stays readable.** The dialog covers no more of the map than
   the answer needs.
4. **Every number is true and says what it counts.**
5. **One fact, one word**, on every screen and in every language.
6. **It holds in Korean at 1024 px wide.**
7. **A plain typed search is unchanged where it counts:** with no filter
   active, the same result list in the same order, replying as fast, in
   the same presses.

A choice that fails 4 loses whatever it wins elsewhere; otherwise the
lower number wins a tie (1 outranks 3).

## Decided

**D1. Review with nothing else active narrows in place** (record
`8694f9ee`, overturning `11505f44` in part). Open Review on that group:
2 presses, but the person leaves the place (fails 1) and a filter value
that navigates is a surprise (fails 2). Narrow in place: 2 presses, stays
(1 and 2 pass); Account Closure, 1 of 125, listed in the box (picture
F08). While any Review value is active, the head carries **Open in
Review**, so acting on the list (confirm, see the commit that changed it)
is one press away. Dissent: two places list what is due again. Falsifier:
a person who filtered by Review cannot say within one minute where to
confirm a concept, or triage moves out of Review into `⌘K`.

**D2. The dialog is 40rem (640 px); active pills may wrap to a second
row.** Today's sheet is 36rem for every `⌘K`
(`app/styles/base-root-alpha.css:277`,
`--topology-search-sheet-floating-width`).

| Option | 1 | 2 | 3 | 6 | 7 |
|---|---|---|---|---|---|
| Widen to 880 px | pass | pass | fails: covers the map's middle | pass | pass |
| Fold the filters into one menu | fails: one more press per filter; S19 never puts several categories in a menu | pass | pass | pass | pass |
| Drop the filter name from active pills | pass | fails: the Korean "An agent" alone does not say it wrote the concept (S1, S4: a label stands alone) | pass | pass | pass |
| Two rows always | pass | pass | fails: 36 px of list lost on every search | pass | fails |
| **40rem, one idle row, wrap only on the person's own press** | pass | pass | pass: +64 px | pass idle; three active Korean pills wrap (F10) | pass |

Why 640: the narrowest width at which the six idle pills fit one row in
both languages at 1024 (measured, scale sheet §2: en 543 of 606 px, ko
432). Every other `⌘K` user gets a sheet 64 px wider and nothing else. An
active value is cut at 16 characters with an ellipsis, whole on hover and
to a screen reader (F10). The list moving down when a pill wraps follows
the person's own press (assumption: browsers' layout-shift measure
excludes shifts within 0.5 s of input). Dissent: the second row appears
when there is most to read. Falsifier: in the walk, a person loses their
place in the list after a wrap.

**D3. "Not checked yet" is a Review value, and Q10 stays.** The vault
answers it truthfully: `review_currentness` returns not-confirmed whenever
`review_state` is not `confirmed`
(`src-tauri/crates/vault-document/src/schema.rs:298-313`). The
content-designer's "Never checked" was refused (by the lead, agreed):
the file holds only the present state, so "never" claims a history
nothing records (criterion 4).

| Value (`filters.*` key) | What it counts |
|---|---|
| Needs a decision (`reviewNeedsDecision`) | `review_state: human_decides` (`schema.rs:253`) |
| Changed after review (`reviewChangedAfter`) | confirmed, and the recorded digest differs (`schema.rs:310-311`) |
| Checked (`reviewChecked`) | confirmed, and the digest matches or none was recorded |
| Not checked yet (`reviewNotChecked`) | neither confirmed nor reserved for a person |
| Code changed (`reviewCodeChanged`) | the Git walk marks its code changed after its document |

Values of one filter combine with OR, filters with AND (S1, S8). Counted
on Storefront: 122 Not checked yet, 1 Checked (Shopping Cart), 1 Changed
after review (Refund Processing), 1 Needs a decision (Account Closure).
This repository: 87 Not checked yet.

**D4. Every value is always listed, in a fixed order, with its true count;
a value that would leave nothing is disabled; no value says "all".**
Hiding values moves the list whenever the words change (fails 2). "All" is
not a number (fails 4). Choice: the number ("An agent 86"); beside a head
reading "86", it shows the value keeps everything, which in this
repository is the answer to Q5. A value at 0 is disabled with "0", so no
press ends in an empty list (S12, S16, S20). A value whose fact is unknown
says why, never 0: Code changed reads **Not compared yet**; Changed reads
**No Git history** (Storefront) or **Reading Git…** while Git answers.

**D5. Keeping a filter is a Concept set with a rule, in Later 2.** Later 1
(with the reopen spec) brings the last filters back per folder, which
covers the second visit with no new object. A named filter then reuses
Concept sets (record `6ae6141b`): a set holds a `rule` beside its members
in the same `library-collections/v1` file, and what is sent to an agent is
frozen at sending. Next when the owner's walk shows the same filters
rebuilt a third time; nothing is counted or collected. Falsifier: no walk
ever shows a repeat.

**D6. Typed `key:value` conditions: never in the field.** The offered row
already turns plain words into filters (S3). A `domain:payments` is a
pasted domain id (`src-tauri/crates/name-match/src/node_name.rs:313-324`),
so text holding `:` or `/` is matched as an id, as today, and never
offered. Developers have syntax where agents work: MCP `list_concepts`
`filter` (`src-tauri/crates/vault-document/src/query_filter.rs:1-25`).
Falsifier: the walk shows daily users typing `key:value` into `⌘K`.

**D7. Counts show before a filter is applied, and only then.** In the
offered row when typed; beside every value when its pill is opened; idle
pills show no numbers; while anything is active the head reads "{shown} of
{total}" (nine of nine readers read "3 of 87" as 3 results of 87; the
designer's persona panel).

**D8. Project is a pill only in a folder with two or more projects**,
standing first. Today's row offers Storefront's single project, a press
that changes nothing.

**D9. After typing, the current row is the first result, as today; the
offered row stands above it.** The lead's ruling, kept. Making the offered
row current would turn every "type, Enter" into a filter (fails 2 and 7
for every existing habit). The alternative rule, offered row current only
when no result's title equals the query, fails 2 too: "payment" would open
a result and "payments" would make a filter, an outcome the person cannot
predict from the screen. ArrowUp once, or a click, reaches the offered row;
Enter there makes the pills. So a filter by typing costs 4 presses (open,
type, ArrowUp, Enter) and by pills 3 (open, pill, value); acceptance 1
names the path of each walk. Dissent: the offered row, first on screen, is
not where Enter goes. Falsifier: in the walk, a person presses Enter after
typing a filter word expecting the filter, twice or more.

**D10. Pills carry no chevron.** With chevrons the six idle English pills
need 653 of 606 px (scale sheet §2). A pill still reads as something that
opens: the pill shape and its hover lift are the app's pressable control
(`controlClass` pill), it is announced "button, collapsed", and once
pressed the list it opens is headed with its name. Acceptance 7 tests the
reading. If people do not take the pills for something to press, the fix
that fits 640 px is a leading filter glyph at the start of the row, not a
chevron on each pill.

**D11. In English, with a Project pill, the idle row wraps by 8 px, and
that is accepted.** It occurs only in a folder with two or more projects;
Relations stands alone on the second row from the first paint, so nothing
moves under a press (F09). Shortening a filter name breaks the words that
passed the five-second test; a one-off padding breaks the primitive
(scale sheet §2). Korean fits at 507 px.

**D12. An action never sits inside a list option.** An unknown value is a
disabled option whose name carries its reason ("Code changed, Not compared
yet"); its action, **Connect code folder**, is the next row, an option of
its own whose name is the action. Arrows reach it like any value and Enter
runs it; nothing in the list nests a control (a listbox option cannot carry
one accessibly). This replaces the scale sheet §5 "Unknown" row, where the
action was a link inside the disabled row.

## First slice: six filters on the map's `⌘K`, code map only

**What the person gets.**
1. Six pills under the field, idle without numbers: Domain, Kind, Review,
   Created by, Changed (Last 1d, 7d, 30d, the INDEX's windows), Relations
   (Depends on and Used by of the concept selected on the map: one hop, the
   same counts as the concept panel's).
2. Opening a pill lists every value with the count it would leave (D4).
3. Typed words that name values are offered in one first row holding every
   value they name, with its count (F04); the first result stays current
   (D9).
4. The head: "{shown} of {total}" and Clear filters. Delete or Backspace on
   a focused pill removes it; its × does the same by pointer; Backspace in
   an empty field removes the last active pill.
5. Nothing changes on the organization map, the project page's palette or
   any other search field.

**Rust answers that must exist.** None does today: `open_vault_search`
takes kinds and projects only (`src-tauri/src/open_vault/search.rs:36-48`).

- `SearchRequest.filters`: domains, kinds, projects, Review values,
  Created by (agent, person, unknown), Changed days, relation (concept,
  direction). The page names values; Rust decides membership.
- Per-node facts in the search snapshot: domain, review currentness
  (`schema.rs:298`), the `created_by` class (`agent:` prefix, `human`,
  absent), one-hop relations. Code changed and Changed come from the Git
  answers the map already asks for (`recentConceptsOfOpenVault`, read by
  `src/features/vault-ontology/model/use-recent-changes.ts`; the recheck
  walk counted in
  `src/views/home/ui/map-readouts/recheck-line-counts.ts:21-37`), each with
  its unknown states (reading, no history, not compared).
- `SearchReply.counts` for one requested key (the opened pill): per value,
  the rows left with every other filter applied. Computed only when asked,
  so a plain search costs what it costs today (criterion 7).
- `SearchReply.offered`: the values the typed words name (domain and kind
  names through the same Hangul-aware matcher; the fixed values by their
  shown names, which the page hands Rust once per language from
  `messages/`), the count, and the query left after them; nothing when the
  query holds `:` or `/`.
- One Rust predicate per key, shared with `query_filter.rs` for the keys
  both know (`kind`, `domain`, `created_by`), so "An agent" means the same
  in `⌘K` and in an agent's filter.

**Files a build touches.** `src/widgets/global-search/ui/GlobalSearch.tsx`
(pills, offered row, head); `src/widgets/global-search/model/use-ontology-search-page.ts`;
`src/widgets/global-search/lib/project-chips.ts` (becomes the Project
pill); `src/shared/ui/controls/filter-pill.tsx` (new compound, scale sheet
§3); `src-tauri/src/open_vault/search.rs` and `snapshot.rs`;
`src-tauri/crates/name-match/` (filters, counts, offered values);
`src-tauri/crates/vault-document/src/query_filter.rs` (shared predicates);
`app/styles/base-root-alpha.css:277` (36rem to 40rem, with
`docs/DESIGN-SYSTEM.md`); `messages/{en,ko,ja,zh}/searchWidgets.json`.

**Strings.** The new keys are written in every catalogue under
`searchWidgets.globalSearch.filters` (Copy). The same pull request changes
these existing strings so one fact has one word (the content-designer's
list; its Korean words are given here by the key that already holds them,
since this English document carries no Hangul):

- `automations.outcomeNotCompared`: ko takes the "compare" verb of
  `filters.codeNotCompared`;
- `vaultWidgets.json` impactMode Upstream/Downstream → Depends on/Used by,
  ko the words of `conceptReach.needs`/`neededBy`, and line 81 ko;
- `atlasGit.bearingDependsOn`/`bearingUsedBy` ko, the same two words;
- `changeBriefing.recheck.changedPlain` and `changedBy` plus the same keys
  under `vaultWidgets…review`: en "confirmed" → "checked";
- `topology.index.freshTitle`: Recently changed, ko as the
  content-designer's brief gives it;
- remove `globalSearch.filterAriaLabel` and `emptyNoMatchFiltered` where
  the new keys replace them.

The planner adds one: `topology.legendNeeds`, `topology.tooltipFacts` and
`topology.focusFacts` use a shorter Korean form of "depends on" than the
concept panel's `conceptReach.needs` (`messages/ko/conceptReach.json:2`);
they take the panel's form.

**Out of this slice.** The organization map (Unit, Type, Said by);
filters in INDEX, the documents tree or the Library; bringing filters back
or keeping them; handing filters to an agent; the text-match caps of 15
files and 8 concepts (`docs/features/cross-cutting/search-palettes.md:17-31`).

## Later, in order

1. **Bring the last filters back** per folder with the reopen spec, kept
   as a preference on this computer; next as soon as both exist.
2. **Kept filters as Concept sets with a rule** (D5).
3. **`review=` in MCP `list_concepts`**, so an agent asks what a person
   filters: a public MCP contract change with its own record.
4. **The organization map's Find gets Unit, Type and Said by** (Q14, Q15);
   next once slice 1's walk passes.
5. **One palette for the project page and the map**; next when a record
   decides the pair.

## Flow

1. When the person presses `⌘K` on the map, the field has focus and six
   idle pills sit under it, Relations reading "select on map".
2. When they type "payments", the first row offers "Domain: Payments 15";
   under it the results rank as today, and the first result is current.
3. When they press ArrowUp and Enter, the pill reads "Domain: Payments ×",
   "payments" leaves the field, and the head reads "15 of 125". (By
   pointer: open Domain, press Payments.)
4. When they open Review, each value counts within Payments: Not checked
   yet 14, Changed after review 1, Needs a decision 0 and disabled.
5. When they press Not checked yet, the list narrows in place and the head
   adds Open in Review.
6. When they open Relations with no concept selected, the list says to
   select a concept on the map first, and Esc returns to the results.
7. When the filters leave nothing (reached by removing a word), the empty
   line names the value whose removal brings rows back, with its count, and
   one press removes it; the typed words stay.
8. When Code changed is opened and no code folder is connected, its row
   reads Not compared yet, disabled, and the row under it is Connect code
   folder.

## Keys and what a screen reader hears

Copied from the scale sheet (§9, §10), corrected for D9 and D12. Tab order:
field, the pill row (one stop, roving), then out; the list is not a tab
stop.

| Where | Key | Result |
|---|---|---|
| Field | Down, Up, Enter | today's: move in the list; Enter opens the current row, the first result after typing (D9); on the offered row it makes the pills |
| Field | Tab | to the pill row, at the last pill used, else the first |
| Field, empty | Backspace | removes the last active pill |
| Field | Esc | the text, then the sheet (today's rule) |
| Pill | Left, Right, Home, End | moves between pills |
| Pill | Enter, Space, Down | opens its values; focus returns to the field with the first enabled value current |
| Pill, active | Delete, Backspace | removes the value; focus stays on that pill |
| Pill | Esc | to the field |
| Value list | Up, Down | moves, skipping disabled values |
| Value list | Enter, Space | applies or removes the value and closes; on an action row, runs it |
| Value list | Esc | closes, focus to the pill that opened it |

| Thing | Heard |
|---|---|
| Group | "Search filters, group" |
| Idle pill | "Domain, button, collapsed" |
| Relations idle | "Relations: select on map, button, collapsed" |
| Active pill | "Review: Needs a decision, button, collapsed", then "Remove Review: Needs a decision, button" |
| Value with count | "Checked, 1, option" |
| Applied value | "Needs a decision, 1, option, selected" |
| Disabled value | "Changed after review, 0, option, unavailable" |
| Unknown value | "Code changed, Not compared yet, option, unavailable" |
| Action row | "Connect code folder, option" |
| Offered row | "Filter by Domain: Payments, 15, option" |
| Head | a polite live region reading "1 of 125", once per change; "Open in Review, link" |

## States

| State | Web | macOS app |
|---|---|---|
| No concepts | Out of scope: the website opens no folder | today's `emptyNoCorpus`; no pills |
| Git still answering | Out of scope: no Git on the website | Changed and Code changed read `filters.reading`, disabled; the rest count |
| No Git history | Out of scope: no Git on the website | Changed reads `filters.changedNoHistory`, disabled |
| Code not compared | Out of scope: no code folder on the website | Code changed reads `filters.codeNotCompared`, disabled; the next row is `filters.connectCode` (D12) |
| Search failed | Out of scope: no folder | today's `searchFailed` and Search again; pills kept |
| Filters leave nothing | Out of scope: no folder | `filters.emptyFiltered` and `filters.removeValue` |
| Largest measured folder | Out of scope: no folder | 125 concepts measured; a Rust bench measures 5,000 |

## Copy

Names: the content-designer's brief of 2026-12-21 with the lead's one
refusal (D3). Keys under `searchWidgets.globalSearch.filters`, written in
en, ko, ja and zh:

| Key | Where | English |
|---|---|---|
| `ariaLabel` | the pill row's accessible name | Search filters |
| `domain` | pill | Domain |
| `review` | pill | Review |
| `reviewNeedsDecision` | value | Needs a decision |
| `reviewChangedAfter` | value | Changed after review |
| `reviewChecked` | value | Checked |
| `reviewNotChecked` | value | Not checked yet |
| `reviewCodeChanged` | value | Code changed |
| `createdBy` | pill | Created by |
| `createdByAgent`, `createdByPerson`, `createdByUnknown` | values | An agent; A person; Unknown |
| `changed` | pill | Changed |
| `changedDays` | value | Last {days}d |
| `relations` | pill | Relations |
| `relationsNone` | idle Relations value | select on map |
| `relationsSelectFirst` | Relations opened, nothing selected | Select a concept on the map first. |
| `dependsOn`, `usedBy` | values | Depends on; Used by |
| `pill` | active pill, offered row | {filter}: {value} |
| `offered` | offered row's accessible name | Filter by {filter}: {value} |
| `remove` | × accessible name | Remove {filter}: {value} |
| `shownOfTotal` | head | {shown} of {total} |
| `openInReview` | head, Review active | Open in Review |
| `reading` | value, Git answering | Reading Git… |
| `changedNoHistory` | Changed value | No Git history |
| `codeNotCompared` | Code changed value | Not compared yet |
| `connectCode` | action row | Connect code folder |
| `emptyFiltered` | filters leave nothing | Nothing is left with these filters. Without {value}, {count, plural, one {# concept shows} other {# concepts show}}. |
| `removeValue` | button beside it | Remove {value} |
| `shortcutFilters` | footer | Tab filters |

Kind keeps `kindLabel`; Clear filters keeps `clearFilter`.

## Edge cases

- Zero concepts: no pills. One concept: counts are 0 or 1; a value at 0 is
  disabled.
- Hangul: the domain's Korean name and its initials offer Domain › Payments
  through the same matcher; Not checked yet typed in Korean offers its
  value.
- A 40-character domain name: the pill cuts at 16 characters (F10).
- A pasted `domain:payment` id: matched as an id, never offered (D6).
- The selected concept is deleted while Relations is active: the pill goes
  back to "select on map" and the results widen.
- An agent writes while the dialog is open: counts follow the next
  snapshot revision (`search-palettes.md:102-119`).
- Changing folders clears the filters (until Later 1 restores them).

## Acceptance criteria

1. **Before and after walk on Storefront, installed app.** Given the
   Storefront sample, when one person runs these five on today's build and
   on the slice, then presses and seconds are logged in the pull request,
   each with its path. W1 open Payment Authorization by typing (Q1, the
   control): the same 3 presses as before. W2 everything in Payments, by
   pills: 3. W3 what uses Payment Authorization, selected on the map
   before the walk, by pills: 3. W4 what in Payments is not checked yet,
   by typing "payments not checked yet", ArrowUp, Enter: 4. W5 what changed
   after someone checked it (Refund Processing), by pills: 3. Each of W2 to
   W5 without leaving `⌘K` and under 10 seconds.
2. **A plain search is unchanged.** Given no filter active, for the thirty
   queries of `search-palettes.md`'s match measure, the result rows and
   their order equal today's; the reply is within 2 ms of today's at p95 on
   125 and 5,000 concepts (a new `cargo bench` in `name-match`, both
   heads); typing then Enter opens the first result (e2e).
3. **Counts before applying, never idle.** Given "payments" typed, the
   offered row shows the count it would leave; given a pill opened, every
   value shows its count, 0 included and disabled; given idle pills, no
   number shows (component test and capture).
4. **Every count is true.** Given Storefront: Review counts 122 Not checked
   yet, 1 Checked, 1 Changed after review, 1 Needs a decision; Changed
   reads No Git history and Code changed reads Not compared yet, neither
   with a number. Given this repository: Created by › An agent equals the
   total, and Changed › Last 7d equals the INDEX's Last 7d count (Rust test
   over both vaults; e2e for the INDEX equality).
5. **Review narrows in place.** Given Review › Needs a decision alone, the
   dialog stays open, lists Account Closure and shows Open in Review (e2e).
6. **Korean at 1024, and no nested control.** Given ko at 1024 px, the six
   idle pills fit one row and three active pills at most two rows; the
   value list's options hold no button or link (capture with
   `pnpm ui:look`; an axe check on the opened Review list).
7. **Five-second test, the idle row.** Shown the idle row for five seconds,
   at least 2 of 3 people say the pills can be pressed and that Relations
   needs a concept selected on the map.
8. **Five-second test, the head.** Shown three active filters for five
   seconds, at least 2 of 3 people say how many results are left and remove
   one filter when asked. People, not agent personas; the owner may be one.

## Risks

1. **The offered row goes unused** because Enter opens a result (D9).
   Action: it stands first, with the filter glyph; the walk counts its use.
2. **A Review value reads as work owed** ("Not checked yet 87"). Action:
   no colour or warning on Review values; counts only.
3. **Git answers arrive late and counts change under the eye.** Action:
   Changed and Code changed read Reading Git… until answered, never a
   provisional number.

## Owner question

None: the owner asked the planner to decide (2026-12-21).

## Appendix: the questions, and the answer today and after slice 1

Presses from an open map; typing counts one. **no**: no screen answers it.

| # | Reader, map | Question | Today | Slice 1 (path) |
|---|---|---|---|---|
| Q1 | dev, code | "Where is payment authorization?" | 3 | 3 (typing) |
| Q2 | dev, code | "What breaks if I change Payment Authorization?" | 3, read in the panel | 3 (pills), listed |
| Q3 | dev, code | "Show me everything in Payments." | 4-5 (`⌘K` "payment" finds 7 of its 15 by name) | 3 (pills) |
| Q4 | dev, code | "Which capabilities in Orders use stock tracking?" | no | 6 (pills, then typing), concept selected |
| Q5 | dev, code | "What did my agent write that no person checked?" | no | 4 (typing) |
| Q6 | dev, code | "Which payment concepts' code changed?" | 2 in Review, not narrowable | 4 (typing) |
| Q7 | dev, code | "What changed in Payments this week?" | 3-5 in INDEX | 4 (typing) |
| Q8 | dev, code | "Which elements have no domain yet?" | no list | no |
| Q9 | non-dev, code | "Anything about refunds?" (Korean too) | 2 | 2 |
| Q10 | non-dev, code | "What have I not checked that touches payments?" | no | 4 (typing) |
| Q11 | non-dev, code | "What needs my decision?" | 2 in Review | 3 (pills), in place |
| Q12 | non-dev, code | "What changed since yesterday?" | 2-3 in INDEX | 3 (pills) |
| Q13 | dev, org | "Who decides refunds above 500?" | 3 | 3 |
| Q14 | dev, org | "What did the claims team lead say?" | no | Later 4 |
| Q15 | dev, org | "Which answers rest only on what was said?" | no | Later 4 |
| Q16 | non-dev, org | "What does nobody own?" | 2 | 2 |
| Q17 | non-dev, org | "Where do people disagree?" | marks only | marks only |
| Q18 | both | "Where was I yesterday?" | no | the reopen spec |

**Why these facts and not others.** Counted: no concept carries `tags:` in
either vault, so there is no tag filter. This repository holds 0 review
marks, 88 `created_by` (87 `agent:<name>`) and 80 `path:`; Storefront holds
115 `domain:`, 42 `dependencies`, 3 review marks, no `path:` and no Git
history. At least eleven fields search today; they stay separate where they
narrow a list already on screen (INDEX, the documents tree, Search here,
the seat find; S2) and share each filter's words and the one Rust matcher
(`search-palettes.md:92-100`); S13 found fourteen services whose own
filters differed in behaviour.

## Revisions

- 2026-12-21: first draft.
- 2026-12-21: the owner gave the open choices to the planner. D1 to D8 are
  decided against stated criteria, from the content-designer's names, the
  research file and the designer's A2 pictures: Review narrows in place,
  overturning `11505f44` in part; the dialog becomes 40rem; Not checked
  joins Review; the first slice, its Rust answers and its criteria are
  written. Status stays `draft` until built, as specs here become `current`
  when built.
- 2026-12-21: before the build. Words settled (Not checked yet, select on
  map, Open in Review, Reading Git…), the content-designer's existing-string
  list folded into Strings; D9 (the first result stays current after
  typing, the lead's ruling), D10 (no chevrons), D11 (the English Project
  wrap accepted), D12 (an action is its own option row, replacing the scale
  sheet's link inside a row); criterion 7 and acceptance 2 say what is
  measured instead of "exactly as today"; acceptance 4 asserts No Git
  history on Storefront; the keys and screen-reader tables copied in;
  record `8694f9ee` filed.
