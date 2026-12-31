---
title: Search palettes
doc_type: feature
status: current
area: design-system
routes: []
---

# Search palettes

### Search palettes
- **`⌘K` `MountedGlobalSearch`** — ontology nodes + projects unified (`cmdk`-based, kind/project filter chips, virtualized). The map mounts its own (a pick selects on the canvas); every other screen with the rail gets the shell's (`ShellKeyboardSurfaces`, 2026-09-26), mounted on the first ⌘K. Only the map's mount (`onMap`) calls itself "Search this map"; elsewhere the dialog is named for what it searches ("Search concepts"; a project is one), and its empty state and footer name the loaded project, or "this folder" when there are several. Shift is accepted and changes nothing, so the shortcut sheet lists ⌘K once. The ontology documents workspace keeps ⌘K for its unified palette.
- **The map's `⌘K` narrows by filter pills** (2026-12-21, `docs/specs/2026-12-21-search-narrowing.md`). Under the field: Project (only with two or more projects), Domain, Kind, Review, Created by, Changed and Relations, idle without numbers; Relations reads "select on map" until a concept is selected. Opening a pill lists every value with the count Rust gives it, a 0 disabled, and an unknown Git value with its reason (Not compared yet, No Git history, Reading Git…); Connect code folder is its own row. Typed words that name values are offered in a first row with their count, while Enter still opens the first result; ArrowUp then Enter turns them into pills. While a filter is active the head reads "{shown} of {total}" with Clear filters, and Open in Review while a Review value is active; Review narrows in place. Rust decides every membership and number (`open_vault_search` `filters`, `count`, `offer`). Off the map the palette keeps its kind and project chips. The sheet is 40rem.
- **`⌘K` finds screens** (2026-12-24). After the concepts, at most three screens whose name, or a word for the work done there, begins with what is typed (two letters or more, spaces aside, initials and half-typed syllables too); the row shows the word that found it. The list is the destinations the open folder has, tile or not, plus This computer, Conflicts, Unverified and Workarounds, which stand inside one; the bundled example lists its own three, and with no folder the list is the destinations that need none. A folder with no concept finds its screens too; on a customer's folder an empty answer sends the person to the Wiki, which searches the words of notes and documents. Enter opens a screen only when no concept, project or document matched, and waits for the document search to say so. Names come from `navRail`, words from `searchWidgets.globalSearch.screens`; no screen is offered while a filter is active.
- **`⌘K` finds tasks** (2026-12-31). The tasks of Work whose name, branch or project holds what is typed, five at most,
  the newest first, of every project; initials and half-typed syllables count as they do elsewhere. A row shows the task's
  name and project, and the branch where only that matched. On Work they stand first and Enter opens the first; elsewhere
  they follow the concepts and projects. Opening one goes to it in Work and leaves the open folder as it is. The list is
  read as the palette opens. A filter leaves tasks out.
- **The map's `⌘K` with no match offers Ask the agent** while something beside the map can answer: it opens the conversation with the question in the message box, unsent, with the caret in it. Words the person had written there wait beside it ([agent panel](../map/agent-panel.md)).
- **A search that failed** says so and that the files are unchanged, with Search again. The failure's code stands only in `data-code`, here as in the map's list, the documents tree and the notice of a map that could not be arranged.
- Keyboard: `↑↓` navigate · `↵` select · `Esc` close.

**The documents palette searches inside every document in the installed app** (2026-11-19).
The app keeps a search index of every Markdown file in the OS cache folder
(`src-tauri/crates/vault-index`, `docs/ARCHITECTURE.md`, "Derived index"). Typing in the
ontology documents palette asks it for the best 15 files, reads only those files to show
the matching line, and ranks them beside title, summary and tag matches. A Korean term
is found inside a word that carries a particle or sits in a compound, and a term that joins
Latin letters to Hangul, such as `MCP` written against a Korean noun, matches as one phrase.
While the first build runs, a line under the field counts it up ("Indexing 12,400 of
50,000 documents") and the results so far are shown; when the index is off, deleted,
cannot be opened, or the folder cannot be read, the same line says search covers titles,
summaries and tags only; a search the index refused says the text inside documents could not be
searched, on screen and to a screen reader, and offers Search again; and past the app's 100,000-file or 12-level limit it says how
many documents it searches inside. The map's and the shell's `⌘K` ask the same index: concepts whose
document holds the words but whose name, id and summary do not follow the other results in
their own group, at most eight, and Enter opens the first when nothing else matched; the palette says nothing matches only after the index answered, and keeps that sentence while a longer query is searched. The
Library's wiki list asks it too, so a page
is found by its text there too, and so is a Markdown file under `sources/`; the Library's
source search reads only the other formats (CSV, DOCX and the like; a PDF's text is not read), so no Markdown
file is searched twice. Without the index a Markdown source matches by its name. Settings › Privacy · data, "Stored on this computer",
says the index holds file paths and modified times, each document's words with their
positions, so its text can be read back by anyone who can read the account's cache folder,
and each document's frontmatter, title, short first paragraph and the documents it links
to, which let a folder
opened before open without reading every file again; it says all of it is rebuilt from
the folder's files. It shows the open folder's index
size, deletes that index, and turns indexing off (off leaves no index file). A folder's
index is also deleted when the folder is taken off the folder list, or at launch when the
folder is gone or was left unopened for fourteen days; an index being built or that cannot
be read is kept. Without the index (indexing off, or none built yet) the palette searches titles, display names,
slugs, tags and summaries (a description, else a concept's definition preview), and its
zero-result note says exactly that. A page is no longer found by a word that only its
first paragraph holds, except in the app with the index on: the documents palette finds
it when the page is among the index's 15 best files, and the Library's wiki list when
the index matches it.

**The palette reads a Korean keyboard** (2026-09-19). Matching used to be normalised
substrings only, so the two things a Korean typist does first found nothing on the
Storefront sample: initials alone (the four consonants of a four-syllable
capability), and any name mid-syllable — which every Korean word passes through,
because the IME emits one jamo at a time, so the list blinked empty on most
keystrokes. The name matcher (Rust's `name-match` crate since 2026-12-15; before, a
TypeScript copy) adds exactly two rules, no general fuzziness:
consonant initials matched in order with spaces ignored on both sides, and a trailing
partial syllable whose jamo must prefix the syllable it lands on, or that syllable plus
the next one's initial, which a two-set keyboard shows as a final until a vowel moves it
on (a compound final keeps its first half and moves the second), with compound medials
and final clusters split into the keys that type them.
A third rule, since 2026-12-24, holds in every language: a name is found when the query puts
its spaces elsewhere, so "mapcheck" finds "Map check" and "map check" finds "Mapcheck". Each
word a space parts must say something of its own (two letters, one syllable or a whole word),
so "to" does not find "project overview" and "projects" does not find "Project source"; the
price is that "mapc" finds nothing until its next letter. It costs under 1 ms a keystroke at
10,000 concepts. A concept's summary, id and document text, and the document rows of a project
page's palette, are still matched with their spaces as written.
These rank **below** every literal name tier and above a description match, so a name
that really contains what was typed still wins. The match is marked in the row, including when it spans a
space, and a description match now opens at the match with a leading ellipsis rather
than highlighting past the truncation — measured live: rows whose mark rendered
outside its own box went from 1-2 per English query to 0. The WebView keeps the same
three rules in `shared/lib/search-match/hangul-match` only to cut the mark inside a row
already listed, the first two to filter the fixed list of settings, and all of them to find the person's
tasks in Work, which the page holds; both copies answer
`parity-corpus.json`, and `spacing-cases.json` for the third rule, in
`src-tauri/crates/name-match/tests/fixtures/`.

**Every result row says what it matched** (2026-09-19). Matching deliberately looks
wider than the row draws — every one of a concept's names (the canonical `title` and
each `display_<locale>`), the summary, and the id — but the row drew only the
localised name and the summary, so a match on anything else arrived with nothing to
see. Measured on the Storefront sample over thirty English queries: **97 of 317 rows
(30.6%) carried no highlight at all.** Two changes close it. The id now matches on its
slug and not its `kind:` prefix, because typing "element" returned twenty rows that
were all just the kind — which the filter chips already select, properly; a query
containing a colon is someone pasting a real id, and for that the whole id still
answers. And a line under the name holds the row's evidence: the summary when the name
on screen carried the match, that other name when a name the screen is not showing
did, the summary opened at the match when the description did, and the id's slug in
mono when the id did. A mark therefore means exactly one thing — *this is what you
typed* — which is why the context summary is drawn plain. Project rows use the same
seat for the same job. Re-measured over the same thirty queries plus three Hangul
ones: **0 of 276 rows unexplained, 0 marks clipped**. Since 2026-12-23 that line takes the
row's whole width under the name (it was a 14rem column that cut most descriptions), the count is
said once, in the footer, and so is Escape.

**One answer to the same typing, in every box** (2026-09-19). The map draws INDEX
and the `⌘K` palette on the same screen, and the docs tree has a third field; each
kept its own match rule. Measured on the Storefront sample: INDEX answered "no matching
concept" to a chosung query and to a half-typed syllable that the palette resolved
against the same vault, and it pulled every element for the word "element" because it
compared the whole `kind:slug`. All three now ask Rust: the palette ranks with
`open_vault_search`, and INDEX and the docs tree ask `open_vault_name_filter` which
entries a query keeps, so every box answers from one matcher and no TypeScript copy
ranks or filters the folder.

**Every search box draws only the last answer** (2026-12-15). Since Rust answers,
an answer can arrive after the next key. Each name search (the `⌘K` palette, a
project page's palette, INDEX and the realm ledger, the documents tree) keeps the
rows, marks and count of its last answer until the typed text is answered, marks
its list `aria-busy`, and never draws a reply to an older query. Behind for 400 ms,
it says "Searching…" in the count's place, or in the empty slot when no row is
listed. Enter pressed on an unanswered query opens the answer's first row when it
arrives, unless another key, a pointer press or closing came first; a row picked by
arrow or pointer opens at once. When Rust cannot answer (or 10 s pass with no
reply, `no-answer`) the box says "Search could not run (code). Your files are
unchanged." — a tree says "The list is shown without it." and shows the whole list
— with a "Search again" button, until the next answer. When only the projects cannot
be ranked, the `⌘K` palette keeps its concept rows and says "Projects could not be
searched (code). Your files are unchanged." in the projects' place, and never that
nothing matches. Rust ranks the projects of the folder it already holds, so a key
sends the typed text alone and a folder has no project limit. When Rust has moved
past the snapshot a search names while the page still shows it, the page sends it
once more and asks once more; switching the language and back needs no restart.
Changing folders drops the
last folder's rows at once. Each box has one live region, which reads the failure,
the wait, or the count, in that order. Before a create, the near-title check asks
Rust too, the new-document dialog among document titles and the map's card among every
name a concept is shown by, its title and each language's: the new-concept card keeps its hint while the next title is asked, and
the new-document dialog waits 400 ms for it, then creates without asking.

**INDEX marks where the query landed** (2026-09-19). The panel's own search field
filtered 125 concepts down to two and marked nothing in either, on an 11px label,
while the palette on the same screen had been marking its rows for months — the
filter said which rows survived, nothing said where. Both index panels now hand their
trimmed query to `TopologyIndexTreeRow`, which draws the name through
`HighlightedText`, so a chosung query marks there too (`shared/lib/search-match/highlight-match`
already reads a Hangul keyboard). Measured on the map panel's own surface: the mark's
ink clears **8.59:1** against its composited background. Rows kept only as the path to
a match stay unmarked, which is what they are; telling a match apart from the path it
sits on is a separate open question.

**The palette says how many it found, not how many fitted** (2026-09-19). Each group
draws at most 20 rows, and both the group heading and the footer counted the drawn
array — so the limit stood in for the answer. The footer is the one place that names
the scope it searched ("N matches · Online Store"), which makes its number read as a
fact about that folder. Measured on the Storefront sample: typing `the` showed "match ·
20" and "21 matches" where 120 actually matched, and one common Hangul initial showed
20 where 52 did. The
matchers now return the page **and** the size of what was found, the heading uses the
"shown / found" shape the empty state already used ("20 / 119"), and the footer
carries the real total. Below the limit nothing changes — a query with 11 matches
still reads "11".

**Enter belongs to whichever control has focus** (2026-09-19). cmdk's root listens
for Enter across the whole palette and turns it into "open the highlighted row",
`preventDefault` included, so it also swallowed Enter pressed on a control. Measured
live: tabbing to a kind filter chip and pressing Enter left the chip
`aria-pressed="false"` and instead closed the palette and flew the map to whichever
concept happened to be highlighted; the close button did the same, navigating instead
of closing. Space was unaffected, so the two keys disagreed about what the focused
control does. Enter now stops at the control's own row in the bubble phase — the
button still receives it — leaving cmdk's root only the Enter that comes from the
search field, which is the one place "open the highlighted row" is what a person
means.

**The reason survives a phone** (2026-09-19). The reason column was `md:`-only, so
below that breakpoint the class that hid it took the whole answer with it — measured
at 390x844 on the Storefront sample: `policy` showed 4 rows with **0** marks, `order` and
`shopper` 20 rows with 0, while the desktop layout explained every one of them. A
reason that **carries a mark** now drops to a line of its own under the name there
(rows grow 44 → 58px, and only those rows do); a reason with no mark is the summary
standing in as context, and giving that a second line would double every phone row to
repeat something the row is not there for, so it stays a `md`-and-up column. From `md`
up nothing moved: one fixed-width column, one text start line. The same pass fixed the
project chip's scroller, a hardcoded `height: 24` around a chip that the touch floor
makes 44px tall — `overflow-x: auto` clips the other axis too, so the finger got 24.
The box now reads `--control-h-sm`, and the gate for it asks the document what is at
the chip's top and bottom edge, because a clipped control still measures full size.
