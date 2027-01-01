---
title: Projects
doc_type: feature
status: current
area: projects
routes: [/projects, /project/new, /project/fallback]
---

# Projects

The rail calls this destination **Domains**, in each locale's own word, since 2026-12-19
(`docs/specs/2026-12-19-nav-names-ade.md`): almost every folder holds one project, and its page is
that project arranged by domain, a view of the Map. Since 2026-12-24 it has no tile: Map's View menu
(**Domains**) and `g p` open it, and Map's tile stays lit on it, because most of what it shows is on
the Map or in Review. It stood third on a code folder's rail before that. From 2026-12-08 to 2026-12-19 it was Overview, which read as a generic dashboard.
The routes keep their names (`/projects`, `/project/...`).

### `/projects` — Project list (rebuilt 2026-07-18)

**The door opens the selected project** (2026-09-19, decision "With one project, the Projects door opens that project", widened 2026-11-17; the door is the Domains tab since 2026-12-19): the View menu's row and the keyboard shortcut open the selected project's page. The selected project is the one whose page was opened last in this app session for the open folder, while it still exists; otherwise the folder's only project; with several projects and none opened yet the door opens this list. The selection is kept in memory only, per open folder, so a folder switch or a reload does not carry it. With several projects the list stays one press away from every project page through the control at its top right; with one project nothing on the project page leads to it, and a project is added from the page's "More" menu. One hook answers for both doors (`useProjectsDoorAddress`), so they cannot disagree.


The project index uses the shared page frame and compact rows so several project
documents can be scanned by name and authored purpose. There is currently no
in-page filtering.

#### Header
- The shared header bar: the title, which is the tab's name (Domains), the project count on its baseline (hidden below 640px, kept for screen readers); adding a project lives in the section under the cards, or on the stage while no project exists
- The lede says what choosing does: with several projects that picking one shows its domains, with one that the folder has one project and opening it shows its domains
- A folder with no project is a stage centred on the window's body (`PAGE_STAGE_FILL`). One project or more is a list that starts under the bar, two cards to a row from `md` (2026-12-14: a single card centred about 300px down the page). While a folder opens, a centred wait names it (2026-12-12: one card at the left edge left most of a wide window empty)

#### Rows (one `<article>` per project, in the order of the folder's files, the selected project first)
- The selected project's card carries a "Selected" tag beside its name and the strong border at rest, and its name link is `aria-current`. With one project that project is the selected one; with several, a card is marked only after its page was opened in this session
- Project name linked to its detail page. The name is the locale's `display_<locale>` when the document carries one, the canonical `title`/`name` otherwise (`projectDisplayName`, 2026-09-19, decision "A project is drawn by its locale display name on every screen"): the map, the INDEX and the Library already drew the project by that word, and the list and the page said the canonical title beside them
- One-line explicitly authored frontmatter description, with neutral fallback when missing
- When anything the project holds last changed, its own document included, as the project page's header says it (`projectChangedAtMs`): counted in calendar days for a week, then the date. A document is dated by its last commit, or by its file when it changed since or Git cannot say. Nothing stands there while Git is asked
- Clearly labelled "View details" and "View on map" actions, both secondary: the page has at most one indigo action, "New project", and only while no project exists (2026-10-15 — N cards gave N indigo chips beside the tile's own). "View on map" opens the project's own node (`?p=project:<slug>`), whose datasheet carries the code evidence and the control that connects the code folder (2026-09-25 — it sent the bare slug, which opens the project drawer, where neither exists)

- Adding a project: one line under the grid, separated by a hairline and not drawn as a card, named "Add a project" for assistive technology: the outline "New project" action, which opens the form, then the quiet "Copy the request for your agent" text button. No heading and no explaining sentence: the owner found two half-width columns of prose odd for one action (2026-12-08). It wraps to a second line only when the column is too narrow. The grid holds project cards only; an odd last card leaves its partner cell empty
- A project added on its own page rises 8px and fades in over `--motion-base` when the list reopens, and the add section glides on the surface spring; a reload or a folder switch shows every card still. Reduced motion fades in place over `--motion-fast` (2026-10-16)

#### Empty state
- No projects at all → one centred stage in place of the lede and the add section: artwork of a project card being composed (name, definition line, domain rows whose bars fill once on arrival), the primary "New project" action, the secondary request to copy for an agent, and the `kind: project` note. When the first project appears the stage fades out where it stood and the card rises; reduced motion shows the composed card still

### `/project/fallback/?slug=<slug>` — Project detail (Domains: a map of the project, redrawn 2026-12-09)

One page, no tabs, one level below `/projects`. It answers, in order: what the
project is, what it is made of and how large each part is, what drifted from
its document, and what changed lately. A person who does not read code sees
the shape of the project and a named action on every mark; a developer sees
the file a drift stands on and opens the concept on the map. The composition
is the attention winner: every domain a column of its concepts, with the
drift and change lists beside it. Nothing on the page unfolds in place: no
`<details>`, no chevron row; a selection opens a panel beside the map, never a
modal.

#### Header
- The header bar's title is the tab's name, Domains. Only when the folder holds several projects does a chip at its right, "Other projects", lead to the list; with one project, while loading, and on the invalid-address state the bar holds no link (that state keeps its own "Project list" action). "Conversation", at the bar's end while an agent can talk, opens the page's docked conversation again and sends nothing (`ConversationDoor`, as on the Wiki). There is no breadcrumb: the name is the heading below it
- Project glyph and inline-editable name (`InlineEditable`, when the project can be managed; the word shown is the locale's `display_<locale>` when present, and editing it in place edits that key, otherwise the canonical name). The name stays the page's level-1 heading, and its accessible name is the project name
- Under it, in up to three lines with the whole text as its tooltip: the authored description, or the document's first paragraph when there is none. Pressing it opens the whole text as written, and Enter or leaving the field writes it back where it stood; a sentence taken from under a section heading is shown without an edit. A read-only folder adds one line saying why nothing here is editable, with the door to open the folder
- At the right: "Open on the map" (filled; the project's own node, `?p=project:<slug>`), "Copy prompt for your agent" (outline), and "More". The menu opens under its trigger with right edges aligned: in three groups with a rule between them, what changes this project (quick edit, only when the project can be managed, `ProjectQuickEditPanel`; the Ontology document; the overview instructions, copied, or in the installed app with a guarded runtime opened in the page's agent dock), what copies from it (see the copied prompt in the shared centred `Dialog`; copy the project's file path inside the folder), and other projects ("Add project", the form `/project/new`; the first three connected ones, by dependency or the `relates` graph). It holds no door the rail beside it already has. A save in the quick edit that fails says why and that the words are still in the form. Saving closes the drawer and says what changed with Undo, which puts the file's exact text back; closing it with words unsaved leaves a line under these actions that names the fields and brings the drawer back, as does Keep editing when a move asks

#### Construction review
`Import review JSON` reads one local qualification envelope into React session state only and places a full-width review between the identity and the composition. The default depth keeps purpose, current/next decision, first blocker/diagnostic, red/unknown/conflict, human approval, and exact plan counts visible. `View rationale/diagnostics` expands the same artifact's CQs, source-bound witnesses and citations, examples/counterexamples, seven quality axes, diagnostics, exact review/write plans, and digest equality, and a session-only expert draft for CQ wording, witness source references and the exact plan; edits are visibly dirty, can be restored, never mutate the receipt, vault or localStorage, and require qualification again before any write. Malformed, wrong-project, digest-mismatched, or unequal-plan envelopes fail closed. The completed read moves keyboard focus to the result or error region; errors offer another file picker in place. Nothing is uploaded, remembered, or written to the vault.

#### Legend
- One line: this project's own counts (domains, capabilities, elements, relations) as glyph, word and number, then the key to the one mark the map draws: the amber corner fold for "To review" with how many this project has, on a concept of any kind that Review lists. The relations include the project's own, and leave out one to a note whose kind the map does not draw, so the only project of a folder counts what the map counts. The line ends with when anything the project holds last changed: "Last changed today" or "5d ago" within a week, then the day, "Last changed Dec 9", with the year only when it is not this year. What changed lately is the side column's list, not a second mark on the tiles (2026-12-09). While Git history is read the fold key dims and says so; without measured evidence or a decision to make it is absent. When nested domains count a concept twice, the counts' tooltip says so
- A project with no domains shows the counts only
- A concept that no project holds, such as a capability in no domain, is on the map and not in these counts. A line under them says how many there are, names the first three, each a way to it on the map, and is absent when there are none (2026-12-22: the page said 32 capabilities where the map said 33)

#### Composition map
- Each domain is a column of concept tiles, the largest first, in one to four rows of equal columns that line up from row to row (`composition-layout.ts`; until 2026-12-23 a width followed the concept count, missed the row above by a few pixels and could not be read as a size): a capability's tile lies across its elements, every tile one size, with a line of fact under the name where the height allows it and the name alone where it does not. The map takes the window's height below its top, less 40px. When that leaves a domain fewer than six names (or fewer than all, when it holds fewer), or no room for a domain at all, the map takes the height six names need, the relations band follows it whole, and the page scrolls (2026-12-22: at 1040x720 a card named one concept and hid 25); no card scrolls inside itself
- What a domain still has no room for is one chip across its foot that says it in words, "17 more concepts", so one row's chips stand on one line; a domain no row has the width for is named on one full-width line under the map ("2 more domains: …") while the rows lay out again without it. Pressing the chip seats a list of what it holds beside the map, each row opening that capability's inspector while the chip stays marked
- A column's header: the domain glyph, its name, how many concepts it holds, and the fold with how many of them are to review. Its own corner folds when the domain itself is to review. Tiles and columns differ in height by design, which `data-ui-audit-unequal` tells the ui-audit regularity check
- One tab stop on a drawn slot (the focused one, else the selected one, else the first); arrow keys walk the cells and folds, Home and End jump, Enter or a press selects, a second press or Escape clears; a selection whose concept left the vault is cleared. A selection steps every other cell back and other domains further, and lays the inspector over the top of the side column, which does not move but steps back as the other cells do (the inspector rises 6px and fades in over `--motion-base`, fades out on the exit clock; another selection swaps its contents in place): the domain, the capability, its document-to-code drift on the 14-day axis (a side older than the axis gives way to a cap at its left edge saying its days), the file its frontmatter names, its elements (pointing one lights it in the cell), "View on the map" and "Open the document"
- Blocks rise in once, staggered, on the placement easing; under reduced motion they only fade

#### Beside the map
- **To review** (2026-12-14): one row, "{n} to review · open in Review", counting this project's concepts of every kind that could not be verified, changed after review, or whose code moved after their document or is missing, which opens Review on To review ([`change-briefing.md`](change-briefing.md)); the list itself lives there only. Review lists the whole folder, so a project that is a part of it says both, "32 to review of 84 in this folder" (2026-12-22: the row counted capabilities only, so it said 32 where Review said 84). While the Git walk or the review read runs the row says it is comparing; with nothing found, one line says Atlas found nothing in what it read. Concepts whose cited code could not be compared are counted in the same row, "{n} not compared with code", which then opens Review, where the reason is; with none to review beside them the row has no tick and the legend no 0.
- **Changed in N days**: this project's concepts changed in the adaptive recent window, newest first, eight rows, each opening the concept on the map; each row ends in its day. The heading says the total, and "View on the map" opens the map's recent filter with all of them. Pointing a row lights its tile
- Evidence states come from the Git walk the map uses (`useMapEvidenceStates` in `src/features/vault-ontology/`), which also reports when each stale concept's document last changed: a screen that mounts shows the folder's last answer and walks again in the background; a failed walk is never kept, and one folder never shows another's answer. The facts are built only under a found project in the installed app; the page writes nothing and sends nothing

#### Layout
- From 71rem of page column the map and a 344px side column (400px from a 2000px window) stand 24px apart; below it everything is one column and the side column's two lists sit side by side under the map. A project with no domains draws a dashed frame of ghost cells with "No domains yet", "Ask an agent to build the map" (opens the page's agent dock in the installed app with a guarded runtime, else copies the instructions) and "Connect a domain on the map"
- Search (`⌘K`) and the shortcut sheet (`?`), both the shell's, open as overlays (not a route change) so context isn't lost

#### Empty / missing
- Invalid slug → "Project not found" panel + back-to-workspace button
- Loading → "Loading project data" gray panel
- A slug the open folder does not hold (another folder's link, a folder switch on this page, a project deleted from its editor) is never a landing: once the folder has loaded, the page replaces its address with where the Domains door leads in this folder, the selected project or else the list
- A project whose file leaves the folder while its page is open: a notice names it and the page becomes the list, never another project's page. Words being typed there stay first, until they are copied or discarded

### `/project/fallback/?slug=<slug>&mode=edit` — Full editor

`ProjectForm` in `mode="edit"` (640px centered form column + 260px companion column; 4 sections + sticky save band). **Create and edit no longer share one layout** (2026-07-27) — see `/project/new` below.

1. **Basics** (always open) — slug (disabled in edit) · name · nameEn · category (taxonomy select) · status (taxonomy select)
2. **Story** (collapsible) — description (required) · tags CSV · stack CSV
3. **Dependencies** (collapsible) — dependencies picker with cycle check (suggestions from the description)
4. **Operations** (collapsible) — startedAt · launchedAt (date order validated) · owner · icon · `isHub` checkbox

Every field is a key of the file: a save writes what was typed, takes the key out when the field is emptied or unticked, and leaves every key nobody touched, the keys the form does not know and the body byte for byte (`projectKeyChanges`). The English name is `display_en`. The project's own text is edited in its document (the detail page's menu, "Ontology documents"). `detail`, `links`, `screenshots` and `progress` left the form on 2027-01-01, because no screen shows them from the file; a file that carries them keeps them.

Section labels are engraved (mono uppercase caption + hairline), matching the census styling used elsewhere in this wave.

#### Validation (`schema.ts`)
- slug: `/^[\p{L}\p{N}-]+$/u` (Unicode letters/numbers/hyphen)
- name + description required (min 1)
- dates: ISO 8601 YYYY-MM-DD, `launchedAt >= startedAt`
- A refused save puts each error under its field and focuses the first, opening the section that holds it. An error leaves once its field passes; typing adds none. The banner names only errors whose field is folded away, or a failed save or delete; on the full editor it stands under the save band.

#### Actions
- Save & continue · Save & return · Cancel. Modified link clicks keep native new-tab behavior. `beforeunload` still guards a browser unload.
- **Leaving with unsaved text.** Every move of the router that would drop the form asks first in the app's own dialog (`src/app/router/LeaveQuestion.tsx`): Cancel, Duplicate, the rail, Back, and "View detail page" on the form, and an "Add to Atlas" link pressed outside the app. Keep editing has the keyboard first and changes nothing; Discard and leave is the red answer and goes where the last move pointed. The same question covers every other form that holds text nothing else keeps (`useUnsavedText`): the quick edit drawer, a concept's explanation, a relation's reason, the organization map's and measures' dialogs, a pasted source note and the connector form. Choosing another folder asks it too, before anything is replaced. The document editor needs none while its file is in the folder: it keeps a draft per folder and file and shows it again on return. Once the file is gone the draft is the only copy, so leaving asks, and Discard and leave drops the draft too. A draft whose file left while the person was elsewhere is shown at the document's own address, with Copy and Save as a new document, and leads there from a row above the Documents list or the Wiki's index (`StrandedDocumentRows`) and from the notice when the folder opens.
- **Quitting with words not saved.** Some words outlive a screen, so leaving it asks nothing, and end with the app: the create-concept card's, a half-written answer in Review › Unverified, a commit message and an unsent message to a conversation that ends with Atlas. What is written for an agent and not sent yet outlives it: the sentence of a new task, the message box of a task, the notes on lines of its changes, and the message box of the folder's conversation (`src/shared/lib/agent-chat/unsent-words.ts`). Each is kept on this computer until it is sent or cleared, stands in its box at the next start, and is asked about only where it could not be kept whole, as a pasted picture ends with Atlas, while it is on its way to the agent, or where the next start will not list its task. It goes with the task or the folder when that is taken off the list, and moves into the folder a project's first map is made in. While any of the others or an unsaved form is held, Command Q, Quit in the app menu or the menu bar icon and an update's Restart ask once, and so does the window's close button where closing quits Atlas ([`menu-bar.md`](menu-bar.md)): "Quit Atlas?" with Keep working first and Discard and quit in red. While a document has a draft the question says that one is kept. With nothing held each acts at once. A second press while the question stands quits. The Dock's Quit, a log out and a forced quit end the app without asking, because macOS does.
- **Delete** (edit-only) — isolated in a single dashed-border danger row at the bottom of the form (2026-07-18; dashed border is the destructive-action category signal, matching the design system rule); no other delete affordance on this page. The notice "Project deleted" stays over the page that follows and offers the same Undo as the map (`features/manual-write-undo`): it makes the file again byte for byte at its old path, and refuses when a file stands there by then. A project whose file changed since the page read it is not deleted
- Form nav pills jump to sections (edit only)
- One save band, sticky below the title bar (edit only; create has the bottom row only): whether there are changes, then the buttons

#### Companion column (260px, sidebar, collapsible <lg)
- Live preview `ProjectCard` · completeness % (description, owner, a date, tags, stack) · public status · "Same as saved" until any field differs

### `/project/new` — Create (restructured 2026-07-27)

Empty submission focuses the name and leaves the automatic address folded until it can be derived. Creating opens the project's page; its notice names the project and offers Undo, which deletes the file while it holds what was written.


Create is a **different screen from edit**, not the same one with fewer values. Creating asks for one thing — make a project — so the screen asks for exactly the four fields that make one, and nothing else is on top of them.

- **Three essential fields, first screen, no scroll** — name · status · short description (2026-12-14: the category, which read as a second status, left the create form; it keeps its default and stays editable in the full editor). The whole screen fits without scrolling (verified at 1512×950, 1024 and 768).
- **The shared title bar** (2026-12-14) reads Domains and the folder, as the rest of Domains does; the page's own heading under it says New project.
- **The document address (slug) is a caption, not a field.** It is derived from the name; "Set it myself" opens the real input inline (validation errors targeting it open it automatically).
- **Everything else is folded into "Fill in more"** — nameEn, tags, stack, dependencies, dates, owner, icon, hub flag. The user opens it; a validation error inside it opens it too.
- **Actions come after the form** — Create & continue / Create & return / Cancel. The old top save cluster is gone in create mode (it let you press "create" before seeing a single input); edit mode keeps its sticky bar.
- **One place teaches.** The four teaching surfaces that used to stack above the form (two tip cards on the page, one header help line, one "1-minute tip" disclosure) all said the same sentence and pushed the actual fields off screen. They are replaced by one subtitle line directly above the fields, plus per-field captions.
- `ProjectQuickCreatePanel` still exists as a component but is no longer surfaced from `/projects` (2026-07-18); this full form remains the canonical create path.

### `/project/fallback` — The one project address

The app opens every project here: `?slug=` is the detail page and `&mode=edit` the full editor,
both read from the query, so a folder's slug needs no page built for it. The per-slug pages
`/project/<slug>` and `/project/<slug>/edit` existed only for bundled samples and were removed
(2026-11-27). Only an address with no slug returns to `/projects`.
