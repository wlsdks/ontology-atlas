---
title: The map's Documents view
doc_type: feature
status: current
area: map
routes: [/docs]
---

# The map's Documents view

### `/docs`: concept documents and concept sets (2026-12-03)

Since 2026-12-03 (`docs/records/decisions/2026-12-03-map-documents-view-47faf67d-f4ec-4a51-a9f9-e79e197e0387.md`)
the concept documents are a view of the map, not a Wiki tab. The last row of the map's View
menu, **Documents** (`map-open-documents`), opens `/docs/`: the selected concept's
own document when one is selected, otherwise the documents last open. The rail lights Map there.
The header names the view, switches between Concept documents and Concept sets
(`ontologyView=documents|sets`), and
one button leads back to where the document was opened from: **Back to the map** with the concept it
came from selected, or the one still selected there; **Back to Review**, which keeps its tab and the
chosen row; or **Back to Domains**, which keeps the chosen concept (2026-12-22: every way back led to
the map, and from the full detail without its concept). `/library/?tab=ontology` and
`?tab=collections` replace themselves with `/docs/`, keeping every other key and the fragment.
No node click opens it: the map's compact panel stays the first read.

Concept sets are made, edited and deleted on this page, in the editor the map's list opens
(2026-12-23). A folder without a set lists six of its concepts, each a button that starts a set from
it. Delete takes one press and its notice offers Undo for ten seconds, on the map too; Undo returns
the set to its place in `.ontology-atlas/library-collections.json` and leaves every set changed
since as it is.

The reader, editor, and palette serve the five explicitly authored schema kinds: `project`,
`domain`, `capability`, `element`, and `document`. Paths, `describes`, README metadata, and
architecture-profile metadata do not make an ordinary file an ontology node. A file whose
frontmatter never closes, or whose `kind` is empty or not one of the known ones, stays in the
list and the search too, outside `wiki/`, `organization/`, `deliverables/` and `automations/`: the app could not
read which kind was meant. A file with bytes that are not UTF-8 text is counted among the documents
with a problem wherever it lies, and its page says to save it again as UTF-8. Its tree, search,
counts, pinned and recent lists, restored tabs (each named in the app's language as it is now), palette, and defaults all use that same fixed
scope; the generic All/Guides/Ontology chooser is absent.

`/docs` without a slug, with a missing slug, or with an ontology-node slug opens the concept
documents. An exact existing non-ontology slug remains readable and editable in a
single-document reader labelled **Document**, with no unrelated document list or creation
action, and **Back to concept documents** reopens the list without that slug. A slug
under `wiki/` opens that page in `/library` instead
(`src/app/routes/-redirects/wiki-page-in-documents.ts`).

#### Crumbs row (2026-07-18, engraved vault census — always visible, above header)
- Back-to-workspace link · `Workspace` label · right-aligned engraved census (`concepts · relations`, mono numerals, sm+)

#### Header (always visible)
- Mobile tree-open button (<lg) · **folder checks button**: opens the checks dialog, which names the documents with a problem, each a link to it, counts the folder's files, concepts and relations, and leads to the documents and the map. The open folder is named and switched only in the title bar
- From `lg`, with the list open, the list's search, order and new tools stand after that button as 36px tiles over the list column; the list starts with its own rows (2026-10-15)
- Folder management lives in Settings → Ontology folder (B2 2026-07 — the vault tools dropdown was retired)
- **Palette button** (`⌘K`)
- **Inspector button**: opens the document outline, share/print actions, file actions, and backlinks only when requested, keeping the reading canvas quiet by default
- **App settings entry**: the Ontology folder pane owns open/change/refresh/permission recovery
  and starter setup; Agent owns MCP connection guidance. New doc stays a
  document action rather than a settings action. The old docs-header vault
  tools dropdown and folder-topology toggle are retired.

#### Status banner (below header)
- Visible when `source=local && (status='error' || status='permission-needed')`
- Shows error message · "Open picker" button to reauth/re-pick
- Stops the silent server-fallback that was confusing users

#### When the open folder is gone
On every screen (`src/app/providers/FolderGoneNotice.tsx`): once nothing stands at the open folder's path, moved or deleted while the app runs, a strip under the screen names the folder and offers **Look again** and **Open another folder**. The screen and the words typed in it stay as they were, and a save that fails for it brings no notice beside the strip, which alone says what to do. Atlas looks when the window comes back, once a minute, and after a write that failed; while the folder is gone it looks every five seconds and reads the folder again by itself once it is back.

#### Sidebar (`DocsSidebarBody`, persistent 280px pane on lg+, docs-vault-final spec)
- One row at the top points at `/library`, where Sources and Wiki went on 2026-09-06.
  It is permanent, and below `lg` — where the rail is replaced by five bottom tabs
  that do not include the Library — it is the only way in.
- Three sections always visible (2026-07-18 — previously Pinned/Recent were tucked inside a collapsible "filter & saved" disclosure; an Obsidian-style vault workspace uses pinned/recent as often as the tree itself):
  - **Pinned** — pinned docs, unpin action
  - **Vault** (`DocsVaultTree`) — full folder hierarchy, a kind's shape on the folder named for it (inside, only on the open row and on a row of another kind), per-folder engraved counts, click to select, local search, tag-filter auto-expands folders. A document opened from anywhere else opens its folders and, when its row is out of sight, scrolls the list to it. A folder named for a kind (`domains`, `capabilities`, `elements`) reads as the kind name the map uses, then the folder name in code type (`docsVault.tree.kindFolder`, "{kind} {folder}"); any other folder keeps its name. The open row joins the page beside the list; while its folder is closed, the folder's row does
- The review queue (`ReviewQueueSection`) is one counted row, "{n} to review · open in Review", which opens Review on To review (2026-12-14), or with none "{n} not compared with code" while a concept could not be compared; the rows themselves live there ([`change-briefing.md`](../change-briefing.md))
  - **Recent** — recently opened docs
- **List order** (2026-07-26, icon-row menu next to search) — two independent axes, both carried in the URL so a link and an agent handoff reproduce the same list:
  - `?sort=` — `name` (default, omitted) · `recent` (most recently edited first; a folder inherits the newest edit inside it)
  - `?group=` — `folders` (default, omitted; folders before documents, as in Finder / VS Code / Obsidian) · `docs` (documents before folders)
  - Changing either writes the address in place; opening a document adds a step, so Back returns to the document read before it. A closed tab, a rename and a restored tab add none
  - Unknown values fall back to the default instead of erroring — shared links get edited by other hands
- Tag filter stays its own collapsible disclosure (not this screen's primary purpose); active tag keeps it open

#### Mobile drawer (<lg)
- Hamburger button → overlay drawer with the same `DocsSidebarBody` contents

#### Content area
- **view=doc** (the only view): editor (when editing) or the reading column (`ui/document-head/`: head, band, text, end). The head's "{n} properties" opens the properties sheet (`DocFrontmatterBlock`): every frontmatter field, word count, reading minutes, revision, tags and the last edit. In a writable local vault, an inline "Edit kind / domain / title / names" action turns this into a quick-patch: kind/domain are typed `<select>`s, title and one display name per app language (`display_ko`, `display_en`; an emptied name is removed) are inputs, saved through the same conflict-guarded `updateFrontmatter` path the map and other vault writers use — no raw YAML hand-editing for the most-corrected fields. A kind change on a document filed under its old kind's folder moves it into the new kind's folder in the same save, with every referrer rewritten, and says so before Save; the "outside its kind folder" warning carries that move as a one-press remedy. Moved or not, a document that lists it in the list for its old kind (`capabilities:` …) lists it in the list for the new kind instead when its own kind keeps one (spec §5, the same rule as MCP `rename_concept` with `newKind`); the form names each such document and what happens to its list before Save, and a notice names them again after. An entry whose referrer keeps no list for the new kind stays where it was, and that referrer's page flags it — as it flags any entry sitting in a list for another kind. A refused save is said in the form in the reader's language, never the thrown English. A reference the folder has no document for — e.g. after a delete — is marked on its line and named in a warning, as the compiler's `dangling-graph-reference` is) + optional inspector (`DocsVaultDocOutlinePanel`)
- **Head**: what holds the document (the domain of a capability or an element, the project of a domain), which opens on a press, with Rename, Delete and Edit at its right end; the document's name, which is the text's own first `#` heading and is then not drawn a second time; beside both, their two map shapes joined by a line; one line of kind, the file's path, the day it last changed, its properties and, unless the way back already leads there, "Show on the map". A document off the map says so there, and offers a kind when it has none. Words typed and never saved are drawn in the text, and "You have unsaved text" stands before Edit.
- **Band**: at most one, over the text. A head that cannot be read names its line and what is wrong with it, shows the line, and "Fix line {n}" opens the editor there with the line selected. Else a question left for a person, with "Mark as decided", which says that it removes the question. Else a text that changed after a person said it was right, with "Still right".
- **End of the text**: what the text still lacks in one line, what the folder check found, the documents that name this one (three, then the rest on asking), and "Still right" for a reader, or the day someone said so. While the head cannot be read, only the linked documents stand there.
- **File doors** (2026-09-26): on the reading head in a writable local vault, **Rename** opens a dialog that asks for a new name (not a slug path), shows the address it becomes and how many referrers are rewritten with it, and moves the file keeping its own `slug:` in step (the MCP `rename_concept` rule); text that was typed and not saved goes with it and still saves as an edit of the moved file (`vault_edit_moved_text`); **Delete** opens an alert dialog naming the documents that still point at the file before anything is removed — their references are left in place, as MCP `delete_concept` leaves them with `force`, and flagged on each referrer's page. Both refuse a file changed elsewhere since it was shown (`expectedMtime`). The palette's rename/delete commands open the same dialogs. The map follows a renamed file, here or outside while its page is open: the way back, the browser's Back and the open groups, realm and path of the map name the concept by its new id, for as long as Atlas runs.

#### Unified palette (`⌘K`, `DocsVaultUnifiedPalette`)
- **Empty query**: pinned → recent → top 5 commands
- **`>` prefix**: command fuzzy match
- **`#` prefix**: tag fuzzy match
- **General query**: doc title/slug/tags/description search (15 results; a concept's definition preview stands in for a missing description; in the app with the index on, the body is searched too) + command substring (5)
- Keyboard: `↑↓` move · `↵` execute · `Tab` cycles mode (`""` → `>` → `#`) · `Esc` close · `⌘⇧P` opens it on the commands
- **Find tags** writes `#` into the palette's own field and leaves it open
- Doc rows are `<Link>` (⌘-click → new tab)

#### Editor mode (`DocsVaultEditor`, local only)
- One bar: the format buttons at the left; at the right one word for how the text stands (Saved, Not saved, Saving, Could not save), Side by side, Close and Save (⌘S), which is off while nothing changed
- The text stands on the reading column, and opens at its own first line with the caret there
- The question a document waits on, or the line that could not be read, stays above the text while it is written (`note`, `openAtLine` of `DocsVaultEditor`)
- Leaving the editor with words not saved and coming back, by a tab, another document or another screen, opens the editor with the caret and the scroll where they were; after a restart the document opens to read
- Unsaved words are kept by the folder's full path and the file (`documentDraftScope`, the one key Documents, the Wiki and full detail share), so two folders of one name never share them. Words an older version kept by the folder's name alone are taken over only when they were made from exactly the text the file holds here and no other known folder has the name; any other stay in storage and are shown nowhere
- A save drops only the words it wrote: what was typed while it ran stays, as an edit of the file as saved, though the person has left
- When the file is deleted or renamed outside while words are held, the editor stays and says the document is no longer in the folder, with **Copy** and **Save as a new document**, which writes the words at the file's old address. A concept that was renamed keeps its `uid:`, so these words get one of their own. Once they are let go of, the screen says the file is missing as it does without them
- The file's line endings and byte order mark stay as they are: a one-character edit changes one line in Git (`src-tauri/crates/vault-edit/src/text_shape.rs`)
- The editor's head says **Saved** or **Not saved**: whether the file on disk still needs Save (`⌘S`)
- Format toolbar: Bold / Italic / Code / H1-3 / Bullet / Numbered / Checkbox / Quote / Link
- Editor: textarea, monospace, optional 50/50 live preview (200 ms debounce)
- Mention list (`@…`): finds a document by its title or by its name in the screen's language; after `Esc` or a pick it stays closed until the caret leaves that word
- Inline error red banner on save failure; when the operating system refuses the write it names the file that was not saved (the map says why beside its description editor, until the next save)
- When the saved file's kind or head cannot be read, that line above the text says so and stays until a save mends it
- Keyboard: `⌘S` save · `⌘B` bold · `⌘I` italic · `⌘K` insert link · `Esc` close (with discard confirm)
- `beforeunload` blocks navigation when dirty

#### Commands (~14 in palette, P5a cut 6 — daily note / folder-topology view / scaffold topology / create project / export vault / import vault)
view-doc · pin · unpin · copy file path · print · edit · new doc · rename · delete · insert TOC · export doc HTML · source-server · source-local · find tags

Insert TOC puts the contents list under the title, between two comments no reader sees, and its notice offers Undo. Export doc HTML saves the text under its name; a link that leads only inside the app is plain text there.

#### A folder without a document
The screen says the folder has no documents yet, that what is written stays in it as Markdown, and offers one button, New document, which is the "+". A quieter line makes the starter documents (`handleScaffoldOntologyStarter`); a failed try says so on that line, with Try again. The list column and its tools appear with the first document. The read-only example shows the title alone. A document made by hand opens in the editor.

#### A document without a kind
One line under the title says that it has no kind and so is not on the map; Choose a kind opens the kind form with focus in it, and closing the form returns focus to the button. A Wiki page, an organization document and a document whose kind the map never draws each keep their own sentence, with no button.

#### New document (P5c — kind-first, `NewDocKindDialog`)
"New doc" no longer opens a bare filename prompt with a generic `title:`-only template. It first asks which kind the document is (domain / capability / element / document — the same four current write flows recognize), then prompts for a title. Rust's new-node writer (`vault_edit_new_file`, shared with the map's create-node flow, `src/views/home/model/authoring/use-topology-authoring.tsx`) places the file under the kind's vault folder (`domains/`, `capabilities/`, `elements/`, `documents/`) and writes normalized `slug`/`kind`/`domain`/`title` frontmatter — so every document created through the palette is a graph node from the moment it exists, not an orphan the growth queue has to catch later.

#### Visual / behavioral details
- Indigo accent (`rgba(139,151,255,…)`) for active, gold star for pinned
- Markdown: GFM tables/lists/blockquotes/code · callout blocks (`> [!tip]` etc.) · wikilinks (`[[slug]]`, `[[slug|label]]`, `[[slug#anchor]]`, `[[project:slug]]`) · a button beside each heading that copies its place in the file (`capabilities/refund.md#rule`); an address of the window means nothing to another program, so none is ever copied
- Headings of all six levels, and a code block with or without a language, are drawn as such in the reader and in the editor's preview; print puts every element in one dark ink on white
- Local images: relative paths resolved to blob URLs via `resolveImage` callback; an SVG as a `data:` URL, so opening it in a tab never runs it in this origin
- Remote images (`http:`/`https:`) are never loaded: a placeholder names the host and opens the image in a new tab only when pressed
- Recent + pinned per-vault localStorage (key prefix includes vault folder name)
