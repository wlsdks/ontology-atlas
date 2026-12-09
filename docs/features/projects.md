---
title: Projects
doc_type: feature
status: current
area: projects
routes: [/projects, /project/new, /project/fallback]
---

# Projects

The rail calls this destination **Overview**, in each locale's own word, since 2026-12-08, decision
"The Projects tab becomes Overview": almost every folder holds one project, so the tab is that
project's overview. The routes keep their names (`/projects`, `/project/...`).

### `/projects` — Project list (rebuilt 2026-07-18)

**The door opens the selected project** (2026-09-19, decision "With one project, the Projects door opens that project", widened 2026-11-17; the door is the Overview tab since 2026-12-08): the rail, its keyboard shortcut and the mobile tab bar open the selected project's page. The selected project is the one whose page was opened last in this app session for the open folder, while it still exists; otherwise the folder's only project; with several projects and none opened yet the door opens this list. The selection is kept in memory only, per open folder, so a folder switch or a reload does not carry it. With several projects the list stays one press away from every project page through the control at its top right; with one project nothing on the project page leads to it, and a project is added from the page's "More" menu. One hook answers for all three doors (`useProjectsDoorHref`), so the rail and the tab bar cannot disagree.


The project index uses the shared page frame and compact rows so several project
documents can be scanned by name and authored purpose. There is currently no
in-page filtering.

#### Header
- The shared header bar: the title, which is the tab's name (Overview), the project count on its baseline (hidden below 640px, kept for screen readers); adding a project lives in the section under the cards, or on the stage while no project exists
- The lede says what choosing does: with several projects that the Overview tab opens the one picked, with one that the folder has one project and the tab opens it
- With one project or more the lede, the cards and the add section start under the bar; only a folder with no project is a centred stage. While a folder opens, a centred wait names it

#### Rows (one `<article>` per project, sorted by `updatedAt` desc, the selected project first)
- The selected project's card carries a "Selected" tag beside its name and the strong border at rest, and its name link is `aria-current`. With one project that project is the selected one; with several, a card is marked only after its page was opened in this session
- Project name linked to its detail page. The name is the locale's `display_<locale>` when the document carries one, the canonical `title`/`name` otherwise (`projectDisplayName`, 2026-09-19, decision "A project is drawn by its locale display name on every screen"): the map, the INDEX and the Library already drew the project by that word, and the list and the page said the canonical title beside them
- One-line explicitly authored frontmatter description, with neutral fallback when missing
- Relative last-updated time
- Clearly labelled "View details" and "View on map" actions, both secondary: the page has at most one indigo action, "New project", and only while no project exists (2026-10-15 — N cards gave N indigo chips beside the tile's own). "View on map" opens the project's own node (`?p=project:<slug>`), whose datasheet carries the code evidence and the control that connects the code folder (2026-09-25 — it sent the bare slug, which opens the project drawer, where neither exists)

- Adding a project: one line under the grid, separated by a hairline and not drawn as a card, named "Add a project" for assistive technology: the outline "New project" action, which opens the form, then the quiet "Copy the request for your agent" text button. No heading and no explaining sentence: the owner found two half-width columns of prose odd for one action (2026-12-08). It wraps to a second line only when the column is too narrow. The grid holds project cards only; an odd last card leaves its partner cell empty
- A project added on its own page rises 8px and fades in over `--motion-base` when the list reopens, and the add section glides on the surface spring; a reload or a folder switch shows every card still. Reduced motion fades in place over `--motion-fast` (2026-10-16)

#### Empty state
- No projects at all → one centred stage in place of the lede and the add section: artwork of a project card being composed (name, definition line, domain rows whose bars fill once on arrival), the primary "New project" action, the secondary request to copy for an agent, and the `kind: project` note. When the first project appears the stage fades out where it stood and the card rises; reduced motion shows the composed card still

### `/project/fallback/?slug=<slug>` — Project detail (the one-page picture of the ontology, reworked 2026-12-09)

One page, no tabs, one level below `/projects`. It is the one-page picture of
this project's ontology and answers, in order: what the project is, what to do
first and why, what changed lately, how the ontology is organised, and where to
go next. A person who does not read code and a developer read the same page:
the first sees a sentence to start with and one named action per row, the
second the file that changed and the concept it opens. The 2026-11-15 decision
"The project page reads as a brief" set the order; the 2026-11-17 decision "The
project page sets what to check and what changed beside the brief" filled the
right half. The 2026-12-09 rework answered the owner's "the proportions, the
content and the composition are lacking": rows say what to do, every mark is a
word, and the composition is drawn as a proportional structure instead of bars
beside a list of dots. Sections are separated by spacing and a hairline;
nothing on the page unfolds in place: no `<details>`, no chevron row.

#### The band beside the brief
- Under 64rem of page column everything is one column: name, lead text, actions, "To check", "Changed". From 64rem the brief and "Changed" stack in the left column and "To check" runs beside both; from 90rem the brief, "To check" and "Changed" sit side by side (4 : 5 : 3). The arrangement changes by container width only; nothing animates between them
- **To check** lists at most three concepts of this project, each once, under the highest-ranked of its typed reasons: raised for a person, changed after a person checked it, a source file changed after the document was written, could not be checked, no definition sentence. A concept with no document of its own gets no "no definition" row. No reason takes more than two slots while another has a row waiting
- One sentence under the heading says what to do first, from the highest-ranked row's reason (for a stale capability: see what changed in the code, then update the document or confirm it still holds). Its height is held for the longest of these sentences
- A row is the kind glyph, the name and its domain on the first line; on the second, the reason as a short amber mark in words ("Code changed", "File gone", "Decide", "Changed after review", "Can't check", "No definition") and its detail: the file for a stale row, cut in the middle so the file name stays (the full path is its tooltip), the agent's note in the locale's quotation marks for a raised row, the document for a row with no definition. At its right the row names its one action: "Check on the map" for a stale capability, which opens it in focus, where the map's panel shows the changed file one press from the code reader; "Decide in the document", "Review the document", "Open the document" and "Write a definition" open its document. The accessible name is the name, the domain and the whole reason as a sentence; the action is its description. The heading and "View all N" count concepts; the centred dialog lists every reason group
- A footnote under the rows says where the stale count comes from: how many of this project's capabilities that name a source file have one that changed after their document (a change only in comments, the module an import names, or line wrapping and indentation that does not change meaning does not count, by the rule `validate_vault` uses), that Git history is being read, that only the desktop app reads it, that it could not be read, or that no capability of this project names a file. Its height is reserved for the tallest of these, so it does not move when the Git walk ends
- **Changed** lists at most three concepts of this project changed in the adaptive recent window (seven days by default; Git dates), name and day, each opening the concept on the map; "View on the map" opens the map's recent filter
- Three row slots are reserved in both lists while rows may still arrive, so rows arriving after the Git walk shift nothing. "Nothing to check" waits for both the review queue and the Git walk and fades in place; once the read settles with nothing to check, "To check" gives its slots back. A re-read keeps the previous rows until the new ones arrive
- Evidence states come from the Git walk the map uses (`useMapEvidenceStates` in `src/features/vault-ontology/`): a screen that mounts shows the folder's last answer and walks again in the background, joining a walk already running for the same paths; a failed walk is never kept, and one folder never shows another's answer. Paths go to Git in batches of 512. The facts are built only under a found project in the installed app; the page computes no new fact, writes nothing and sends nothing

#### Identity
- The header bar's title is the tab's name, Overview. Only when the folder holds several projects does a chip at its right, "Other projects", lead to the list; with one project, while loading, and on the not-found states the bar holds no link (the not-found states keep their own "Project list" action). Until 2026-12-08 a one-project page offered "Add a project" there, which led to the list instead of the form. There is no breadcrumb: the name is the heading below it
- Project kind glyph and inline-editable name (`InlineEditable`, when the project can be managed; the word shown is the locale's `display_<locale>` when present, and editing it in place edits that key, otherwise the canonical name). The name stays the page's level-1 heading for the people who can edit it, and its accessible name is the project name
- One meta line: Hub label, or "Individual project" when the folder holds several, the status when set, and the updated date
- The authored description (inline-editable) at `text-title`, then the project document's lead paragraph at reading size and the prose measure: the paragraph above the first `##`, else the first section's, starting after the sentence the description already says, with wikilinks read as their labels. "Keep reading in the Ontology document" opens this project's own Markdown file (`/docs/?slug=<doc>`), or the vault root when the file is unknown
- The lead paragraph sits inside the first screen at 1280x720 (`tests/e2e/projects/project-brief-page.spec.ts`)

#### Actions
Beside the name where the page column is at least 64rem wide (`@5xl` of `project-page`), under the lead text below that; at 1040x720 they are inside the first screen:
- One filled action, "Open on the map", which opens the project's own node on the map (`?p=project:<slug>`)
- One outline action, "Copy prompt for your agent", and under the actions one line that says what it copies and for whom (an AI agent with Atlas's tools, such as Claude Code or Cursor, which starts by reading this project's map), ending in "See the prompt", which opens the shared centred `Dialog` with the same text and a copy action
- One overflow menu ("More"), which opens under its trigger with right edges aligned on the elevated menu surface: copy link, the Ontology document, quick edit (only when the project can be managed; it opens `ProjectQuickEditPanel`), import review JSON, the overview instructions, and "Add project", which opens the form (`/project/new`) and returns to this page. The overview instructions open a dialog with the sentence that says what the agent will do, the prompt itself, and the action: copy it, or, in the installed app with a guarded runtime, open the page's agent dock with it

#### Construction review
`Import review JSON` reads one local qualification envelope into React session state only and places a full-width review between the identity and the composition. The default depth keeps purpose, current/next decision, first blocker/diagnostic, red/unknown/conflict, human approval, and exact plan counts visible. `View rationale/diagnostics` expands the same artifact's CQs, source-bound witnesses and citations, examples/counterexamples, seven quality axes, diagnostics, exact review/write plans, and digest equality, and a session-only expert draft for CQ wording, witness source references and the exact plan; edits are visibly dirty, can be restored, never mutate the receipt, vault or localStorage, and require qualification again before any write. Malformed, wrong-project, digest-mismatched, or unequal-plan envelopes fail closed. The completed read moves keyboard focus to the result or error region; errors offer another file picker in place. Nothing is uploaded, remembered, or written to the vault.

#### What it is made of
- One heading line, "Composition", carrying this project's counts in words: domains, capabilities, elements and the relations among them
- One legend line that explains every mark: a domain's width is how many concepts it holds and the chips under a capability are its elements; "Code changed" (amber, only when evidence was measured, reserved while Git history is read) means its source file changed after its document; "Recent" (teal) means it changed in the recent window. No mark is a bare dot
- The domains as one proportional structure across the page column (`CompositionMosaic`): each domain is a block on the panel surface, ordered by concept count, whose width in its row is its concept count against the others' (no narrower than 17rem). Rows are balanced from the measured column width, so four domains that do not fit side by side become two and two rather than three and one; blocks in one row share a height. Below 17rem of room each block takes its own row
- A block's header is the domain glyph, its name (opens the domain in focus on the map), its concept total, its capability and element counts, "Code changed N" and "Recent N" when above zero, and the first sentence of its own summary in two reserved lines. Under it, its capabilities as tiles in one, two or three columns by the block's own width; a tile is the capability (opens it in focus on the map), its marks in words, and the chips of the elements it contains directly (the parent the census counts them under), each chip opening that element on the map, six and then "+N more", where N also counts nested elements. Ten capabilities, then "N more capabilities" shows the rest in place
- When nested domains make the blocks' sum exceed the heading's counts, one note under the blocks says a concept in several domains counts once per domain
- A project with no domains says so in one line with the door to connect one on the map

#### Closing line
One quiet line under a hairline: the Harness door only where the desktop app can read the folder, the Changes door, the folder's source and wiki page counts with the Library door, only when the folder has any (with "Sources and wiki pages count the whole folder" when it holds several projects); the first connected project (dependency or `relates` graph) and how many more; and the slug with the Markdown path this page is drawn from, or the updated date when no document is known.

#### Mobile / narrow
- The actions take their own row under the lead text, then "To check" and "Changed" one under the other; each domain block takes its own row
- Search palette (`⌘K`, this page's own project palette) and shortcut sheet (`?`, the shell's) open as overlays (not a route change) so context isn't lost

#### Empty / not-found
- Invalid slug → "Project not found" panel + back-to-workspace button
- Loading → "Loading project data" gray panel

### `/project/fallback/?slug=<slug>&mode=edit` — Full editor

`ProjectForm` in `mode="edit"` (640px centered form column + 260px companion column; 4 sections + sticky save bar). **Create and edit no longer share one layout** (2026-07-27) — see `/project/new` below.

1. **Basics** (always open) — slug (disabled in edit) · name · nameEn · category (taxonomy select) · status (taxonomy select)
2. **Story** (collapsible) — description (required) · detail (markdown) · tags CSV · stack CSV · linksText (multiline `label|URL`)
3. **Network** (collapsible) — dependencies picker with cycle check (suggestions from description/detail text)
4. **Operations** (collapsible) — startedAt · launchedAt (date order validated) · owner · icon · progress · `isHub` checkbox

Section labels are engraved (mono uppercase caption + hairline), matching the census styling used elsewhere in this wave.

#### Validation (`schema.ts`)
- slug: `/^[\p{L}\p{N}-]+$/u` (Unicode letters/numbers/hyphen)
- name + description required (min 1)
- linksText: each line `label|https://…`, http(s) only
- dates: ISO 8601 YYYY-MM-DD, `launchedAt >= startedAt`

#### Actions
- Save & continue · Save & return · Cancel. Unsaved Cancel, Back and Duplicate actions open an in-app confirmation: Keep editing preserves the form; Discard and leave follows the requested destination. Modified link clicks keep native new-tab behavior. `beforeunload` still guards a browser unload.
- **Delete** (edit-only) — isolated in a single dashed-border danger row at the bottom of the form (2026-07-18; dashed border is the destructive-action category signal, matching the design system rule); no other delete affordance on this page
- Form nav pills jump to sections (edit only)
- Top sticky + bottom save bar (edit only — create has the bottom row only)

#### Companion column (260px, sidebar, collapsible <lg)
- Live preview `ProjectCard` · completeness % · public status · change summary (max 4 items)

#### Note
- `screenshots` field exists in schema but no uploader UI (markdown/vault assets only — codex Round 6 finding)

### `/project/new` — Create (restructured 2026-07-27)

Empty submission focuses the name and leaves the automatic address folded until it can be derived. Create-and-return confirms the saved project by name and offers a direct detail link, even when its list card is below the fold.


Create is a **different screen from edit**, not the same one with fewer values. Creating asks for one thing — make a project — so the screen asks for exactly the four fields that make one, and nothing else is on top of them.

- **Four essential fields, first screen, no scroll** — name · category · status · short description. Measured at 1512×950: name at y=292, category/status at y=395, description at y=472, primary action at y=698; the whole screen fits without scrolling (also verified at 1024 and 768).
- **The document address (slug) is a caption, not a field.** It is derived from the name; "Set it myself" opens the real input inline (validation errors targeting it open it automatically).
- **Everything else is folded into "Fill in more"** — nameEn, detail, tags, stack, links, dependencies, dates, owner, icon, progress, hub flag. The user opens it; a validation error inside it opens it too.
- **Actions come after the form** — Create & continue / Create & return / Cancel. The old top save cluster is gone in create mode (it let you press "create" before seeing a single input); edit mode keeps its sticky bar.
- **One place teaches.** The four teaching surfaces that used to stack above the form (two tip cards on the page, one header help line, one "1-minute tip" disclosure) all said the same sentence and pushed the actual fields off screen. They are replaced by one subtitle line directly above the fields, plus per-field captions.
- `ProjectQuickCreatePanel` still exists as a component but is no longer surfaced from `/projects` (2026-07-18); this full form remains the canonical create path.

### `/project/fallback` — The one project address

The app opens every project here: `?slug=` is the detail page and `&mode=edit` the full editor,
both read from the query, so a folder's slug needs no page built for it. The per-slug pages
`/project/<slug>` and `/project/<slug>/edit` existed only for bundled samples and were removed
(2026-11-27). Only an address with no slug returns to `/projects`.
