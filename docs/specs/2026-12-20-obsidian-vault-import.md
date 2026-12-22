---
title: "Bring an Obsidian vault in as sources: a copy the agent reads, never a second note graph"
doc_type: spec
status: current
area: library
date: 2026-12-20
decisions: [35332ab3-c5e6-4103-9c0f-e570cc9cb26b]
---

# Bring an Obsidian vault in as sources

Choice: an **Obsidian** tile, first in the existing Bring dialog, opens the macOS
folder panel; the chosen vault is copied, bytes and names unchanged, into
`sources/obsidian/<vault name>/` under note rules, after a confirm view where
the person ticks the folders to bring. Dropping a folder that holds `.obsidian/`
opens the same confirm. Bringing the same vault again adds new notes and
replaces changed copies. Atlas parses nothing into edges: the existing Compile
turn reads the notes, with one added paragraph on how Obsidian links read, and
the existing Check and **Propose as concept** chain is the only way into the map.

## Person and moment

The core person (decision 1c8b10e1): a developer who hands changes to Claude
Code or Codex, has Atlas open on their project's folder with a map, and keeps
the project's design, meeting and decision notes in an Obsidian vault. Today
they paste notes into the agent or tell it to read `~/…/Vault`; the agent's
answer cites nothing they can check later. They want the "why" in those notes
to stand behind the map's concepts, without leaving Obsidian.
Second person: someone who lives in Obsidian, tries Atlas, and opens the vault
itself as Atlas's folder (Later 1). Nothing has been observed from a real person;
criterion 1 captures it first.

Remembered for: "my notes became cited evidence for my project's map, and my
vault was not touched."

## Today

No repo-inspector policy brief was read; I ran `pnpm decisions:find obsidian`
and read the records below.

- Opening the test vault (13 notes, `.obsidian/`, `Board.canvas`, one PNG) as
  the folder: map 0 concepts, Wiki 0 pages, search finds nothing
  (`…/scratchpad/shots-raw/en@1440.png`, `…/shots-raw/en_library@1440.png`,
  `…/shots-search/en@1440.png`). With `kind: element` added, 13 concepts and
  every note fails `missing-uid`; body links make no edges (`…/shots-kind/en@1440.png`).
- Under `sources/` every file is a raw source, never a page or node
  (`docs/DECISIONS.md:644`). A service import writes `sources/<service>/`
  through the agent (`docs/features/library/workspace.md:686-700`).
- A dropped folder is copied into `sources/<folder name>/` keeping its
  structure (`workspace.md:390-393`); dot entries are skipped
  (`src-tauri/src/library/dropped.rs:263`), files under 64 bytes are skipped as
  "not a document" (`dropped.rs:276`, `discovery_rules.rs:93`), folders such as
  `output`, `public`, `tmp`, `logs` are pruned (`discovery_rules.rs:33`), notice
  names such as `changelog` are refused (`discovery_rules.rs:70`), depth stops
  at 8 (`discovery_rules.rs:120`), images and `.canvas` are not in the allow-list
  (`discovery_rules.rs:5`).
- Read from the code and file sizes, not run: dropping the test vault today
  would copy 9 of its 13 notes; `Projects/Index.md` (56 B), `People/Lee Jun.md`
  (62 B), `Templates/Daily.md` (36 B) and `Meetings/Index.md` (42 B) fall
  under the 64-byte floor.
- "A copy never replaces a file in the sources folder": a taken name moves to
  `(2)`, and identical bytes are refused by sha256 (`workspace.md:397-398`,
  `:668-669`). Bringing a changed vault again today makes duplicates.
- Compile writes one wiki page per source (`src/features/library/lib/wiki/compile/compile-brief-rules.ts:29`)
  and treats source text as data (`:88`). Only **Propose as concept** turns a
  wiki name into a concept, and only in a folder that already holds an
  ontology; a documents-only folder stays a wiki (`workspace.md:764-772`).
- The door reads "Bring from Notion, Jira and more" (`messages/en/library.json:405`);
  the dialog is "Bring documents from a service" (`messages/en/libraryImport.json:2`).
- Nothing in `templates/` ignores `sources/` in Git (searched, none found).
- The Korean copy uses Obsidian's own Korean word for vault
  (`obsidianmd/obsidian-translations` `translations/ko.txt`,
  `interface.start-screen.option-open-folder-as-vault`). Obsidian's vault list
  file: unknown, not verified.

## Patterns that already worked

1. **Atlas's drop-a-folder copy** (`workspace.md:390-408`): copy into one owned
   folder, original untouched, skips counted by reason. Fails silently when its
   rules fit documents, not notes (the 64-byte floor). Borrowed: walk, caps,
   progress line, skip counts. New: note rules.
2. **Obsidian Importer** (https://obsidian.md/help/import/notion): Obsidian
   welcomes Notion and Evernote users with a one-way copy into its own files,
   leaving the other tool as it was. Fails when a re-run makes a second copy
   (assumption). Borrowed: the stance and the one-way copy. New: Atlas converts
   nothing; bytes stay as written.
3. **Zotero stored vs linked files** (https://www.zotero.org/support/attaching_files,
   not re-read today): a stored copy travels with the library; a link breaks
   when the original moves. Borrowed: copy by default for a portable folder.
4. **Photo import that skips what is there** (Lightroom's "don't import
   suspected duplicates"; assumption, from memory): a second import brings only
   what is new; fails when an edit counts as new. Borrowed: match by path, so
   an edit replaces rather than duplicates.

## Problem and alternatives

Ranked (hurt × frequency, safety first):
1. **Private notes leave by accident.** A whole vault (journals, health) lands
   in a folder that may be committed and that agents send to their provider.
   Rare, but data → first. Answer: folder choice with nothing ticked, a Git
   line, the existing privacy line.
2. **Existing copy loses notes and duplicates them.** 4 of 13 dropped; re-bring
   makes `(2)` files. Every import. Answer: note rules, match by path.
3. **No door names Obsidian.** Answer: move the Bring dialog to hold it.
4. **Opening the vault in place shows nothing** (measured). Next: Later 1;
   it needs this slice to point to.

Decisions on the six questions:

| # | Chosen | Rejected and why |
|---|---|---|
| 1 Discovery | Folder panel from the tile, starting at iCloud Drive's Obsidian folder (`~/Library/Mobile Documents/iCloud~md~obsidian/Documents`, Obsidian's recommended sync place); macOS falls back when absent, Atlas reads nothing to decide. Or one drag from Finder. Honest count: door, tile, Choose, tick, Copy = 5 presses; a drag = 1 gesture + tick + Copy. | Reading Obsidian's vault list: a new read of another app's config outside the vault (a `surface-exceptions.md` section and a record), the file's name and shape unverified, and it saves only the panel navigation. Later 3. |
| 2 Copy or reference | Copy into `sources/obsidian/<vault name>/`; bring again to update; nothing automatic. | Reference in place: Compile and search would read outside the vault on every run (a standing exception), and the folder stops being portable. Watching the vault: a standing outside read. Later 2 makes re-bring one press instead. |
| 3 What is taken | `.md`/`.markdown` at any size, and allow-listed documents (PDF, DOCX…) in ticked folders. Never dot entries (`.obsidian/`, `.trash/`), password- or key-like names. Not copied, counted: images, `.canvas`, other files. No folder-name pruning, no notice refusal. Caps as today: depth 8, 20,000 files, 200,000 entries; ask at 500 files or 500 MB. | Images now: Compile reads text formats and parsed documents, no image (`src-tauri/src/llm/agent_turn/compile/source_text.rs:7-9`), so they cost disk for no reader. Templates skipped by a name guess: a guess the person cannot see; they untick the folder instead. |
| 4 Structure as evidence | Bytes and file names copied unchanged, folders kept; the Compile brief gains one paragraph saying how `[[Name]]`, `[[Folder/Name]]`, `#heading`, `#^block`, display text after a pipe, `![[…]]`, `aliases:` and tags read, and to resolve, cite or say "could not tell". | Atlas parsing links into edges or a link index: the note graph the owner excluded, and a second canonical store. |
| 5 After import | Sources home (progress band, Compile press) as today → wiki pages citing notes → Check the wiki → **Propose as concept** (folders with an ontology). Map unchanged until a concept is accepted. | A new "notes to concepts" turn: a second path into the ontology the existing chain already gives. |
| 6 One-way | Yes: a vault contract (`sources/obsidian/<vault>/`, replace-on-rebring). One record. | No surface exception: the person picks the folder, as with drop and Add files. |

Naming: copy names Obsidian nominatively, as the Notion tile does ("Obsidian",
"Obsidian vault"); identifiers use the domain term `noteVault` /
`note_vault`; the on-disk folder `sources/obsidian/` is person-facing data,
like `sources/notion/`. The branch `feat/obsidian-vault-import` breaks
`forbidden.md`'s branch-name rule; `feat/note-vault-import` fits.

Decision record (35332ab3): **"An Obsidian vault arrives as a copy under
sources/obsidian/<vault>/, refreshed only when brought again."** Narrows "a copy
never replaces a file in the sources folder" (`workspace.md:397`, spec
`2026-11-21-library-words-and-first-run.md`) and the sha256 refusal to
exclude that folder, where a path match replaces after confirmation; extends
`DECISIONS.md:644`. Falsifier: a `(2)` file or a changed byte in the vault
after any bring; or a wiki where pages ≈ notes and the person calls it a copy
of their vault.

## Flow

1. When the person presses **Bring from Notion, Obsidian and more** (empty
   stage or Sources index), Atlas opens the dialog with the Obsidian tile first.
2. When they press **Obsidian**, Atlas opens the macOS folder panel titled
   `noteVault.pickTitle`, starting in iCloud Drive › Obsidian when it exists.
   Cancelling returns to the tiles.
3. When they choose a folder, Rust walks it under note rules (question 3) and the dialog
   shows the confirm view: landing path, one row per first-level folder plus
   top-level notes with counts, none ticked, what is not copied, the Git line
   when the open folder is in a Git work tree, the privacy line.
4. When they drop one folder holding `.obsidian/` on the empty stage, Atlas
   opens the dialog at step 3 instead of copying. Any other drop copies as
   today. Sources home takes no drop (Revisions, 2026-12-20).
5. When they tick folders and press **Copy N notes**, the dialog closes and the
   existing copy line runs (progress, **Stop copying**), then the not-copied
   counts by reason.
6. When copying ends, Sources lists the notes under `sources/obsidian/<vault>/`,
   the progress band counts them waiting, and the map is unchanged.
7. When they press Compile's press, the existing turn writes pages for up to 10
   waiting sources (3 on a local model), each citing the note's path.
8. When a link names two notes or none (the agent may be wrong), the page says
   which note it read, or lists the link under `## Not in sources`; the cited
   path shows on the permission card and the page, and the person corrects by
   editing the page or compiling that source again.
9. In a folder with an ontology, after **Check the wiki**, **Propose as
   concept** turns a name into a concept citing the pages (existing). Without
   one, the Wiki is the result.
10. When they bring the same vault again (same folder name), the confirm view
    ticks the folders brought before, counts new, changed and unchanged notes
    and notes gone from the vault, and says changed notes replace their copies;
    **Bring N changes** copies new notes and replaces changed copies; gone ones stay.

## States

Web: the website opens no folder (`local-first.md:10`), so every web cell is
`Out of scope — no folder on the website`.

| State | Web | macOS app |
|---|---|---|
| Tiles | Out of scope — no folder on the website | `libraryImport.title`, Obsidian tile first (`service.noteVault.*`); press a tile or close |
| Folder panel open | Out of scope — no folder on the website | macOS panel titled `noteVault.pickTitle`; choose or cancel (back to tiles) |
| Reading the folder | Out of scope — no folder on the website | `noteVault.reading` with the running count; **Back** stops the walk |
| Confirm, first bring | Out of scope — no folder on the website | `confirmTitle`, `landing`, folder rows (`topLevel`, `folderCount`), `selectAll`, `notTaken`, `git` when in Git, `library.usage.read`, button `copy` (disabled at 0) |
| Confirm, bring again | Out of scope — no folder on the website | `againSummary`, `againReplace`, `gone` when > 0, button `bringChanges` (disabled at 0) |
| No notes | Out of scope — no folder on the website | `noteVault.empty`; `chooseAnother` reopens the panel |
| Holds the open folder | Out of scope — no folder on the website | `noteVault.holdsOpenFolder`; `chooseAnother` |
| Notes only in iCloud | Out of scope — no folder on the website | `noteVault.icloud` above the button; the rest can still be copied |
| Copying | Out of scope — no folder on the website | existing `start.drop.copying` "300 of 1,200" and `drop.stop`; Sources stays usable |
| Stopped / partly failed | Out of scope — no folder on the website | existing `drop.stopped`, `start.drop.failed` with reason; bring again finishes |
| Over 500 files or 500 MB | Out of scope — no folder on the website | the confirm view already asks; `drop.confirmLarge` is not shown a second time |
| Over the caps (20,000 files) | Out of scope — no folder on the website | existing `drop.truncated`; untick folders and copy the rest separately |
| Done | Out of scope — no folder on the website | Sources home lists the folder; existing progress band and Compile press |

## Copy

New keys under `libraryImport.noteVault.*` unless named. Catalogue files were
not written in this pass (the brief allowed only this file); the builder writes
the English below into `messages/en/`, and the Korean the planner handed the
lead with this draft into `messages/ko/`, both exactly.

| Key | Where | English |
|---|---|---|
| `library.sources.import` (changed) | door | Bring from Notion, Obsidian and more |
| `library.sources.importTooltip` (changed) | door tooltip | Choose where your documents are, then which ones to bring into this folder |
| `libraryImport.title` (changed) | dialog title | Bring documents you keep elsewhere |
| `libraryImport.service.noteVault.title` | tile | Obsidian |
| `libraryImport.service.noteVault.body` | tile | Notes from an Obsidian vault on this computer. Atlas copies them and leaves your vault as it is. |
| `pickTitle` | panel title | Choose your Obsidian vault folder |
| `reading` | confirm, while walking | Reading {vault}… {count, number} files so far |
| `confirmTitle` | confirm | Bring notes from {vault} |
| `landing` | confirm | Copies go to {landing} in this folder. Atlas changes, moves and deletes nothing in your vault. |
| `chooseFolders` | confirm, above rows | Choose the folders to bring |
| `topLevel` | confirm row | Notes at the top of the vault |
| `folderCount` | confirm row | {count, plural, one {# note} other {# notes}} |
| `selectAll` | confirm | Select all |
| `notTaken` | confirm | Copied: notes, and PDFs and other documents in these folders. Not copied: images, canvases and the vault's .obsidian settings. |
| `git` | confirm, in Git | This folder is in a Git repository. The copied notes will be in its next commit unless you leave {landing} out. |
| `copy` | confirm button | {count, plural, =0 {Choose folders to copy} one {Copy # note} other {Copy # notes}} |
| `againSummary` | confirm, again | Brought before: {new, number} new · {changed, number} changed · {same, number} unchanged |
| `againReplace` | confirm, again | Changed notes replace their earlier copies here; the earlier copies are not kept. |
| `gone` | confirm, again | {count, plural, one {# note here is no longer in the vault. It stays until you delete it.} other {# notes here are no longer in the vault. They stay until you delete them.}} |
| `bringChanges` | confirm button, again | {count, plural, =0 {Nothing new to bring} one {Bring # change} other {Bring # changes}} |
| `empty` | confirm | {vault} holds no notes to copy. Choose the folder that holds your notes: in Obsidian it is the one with a .obsidian folder inside. |
| `holdsOpenFolder` | confirm | {vault} holds the folder Atlas has open, so nothing was copied. Choose a folder outside it. |
| `chooseAnother` | confirm | Choose another folder |
| `icloud` | confirm | {count, plural, one {# note is only in iCloud and not on this Mac yet. Open the vault in Obsidian to download it, then bring the vault again.} other {# notes are only in iCloud and not on this Mac yet. Open the vault in Obsidian to download them, then bring the vault again.}} |

Compile brief paragraph (agent-facing, English, added only when a waiting
source sits under `sources/obsidian/`): "Notes under `sources/obsidian/<vault>/`
come from an Obsidian vault. `[[Name]]` names the note file `Name.md` anywhere
in that folder; compare names after Unicode NFC normalization and ignoring
letter case. `[[Folder/Name]]` names it by path. `#Heading` and `#^id` point
inside it, text after `|` is display text, and `![[…]]` embeds a file that may
not have been copied. `aliases:` in a note's frontmatter are other names for
it; `tags:` and `#tag` are the person's labels, not kinds. When two notes share
a name and the link gives no path, say which one you read or that you could not
tell. A link to a note not in the folder is a name, not a source: list it under
`## Not in sources`. Cite notes by their path under `sources/`." (Case-
insensitive matching is an assumption about Obsidian on macOS.)

## Edge cases

- **Zero notes**: `empty`, panel again. **One note**: one row, normal copy.
  **Largest measured**: 13 notes; real vault sizes are unmeasured; the 20,000
  cap stands.
- **First run** (no sources): the empty stage's door and drop both lead here.
- **Hangul names**: copied byte for byte, including the name's normalization;
  the brief compares after NFC.
- **Same name twice** (`Projects/Index.md`, `Meetings/Index.md`): both copied,
  paths kept; identical bytes in two notes are both copied (path, not sha256).
- **Moved, renamed or unreadable**: a vault moved mid-copy fails per file with
  the existing reason; a vault renamed in Obsidian lands in a new folder, shown
  in `landing` before Copy; an unreadable note is counted, the rest copy.
- **A note with `kind:`**: stays a raw source (`DECISIONS.md:644`).
- **Atlas's folder inside the vault**: `holdsOpenFolder`.
- **Two edits at once**: a note saved in Obsidian during the copy is refused
  with "the file changed after it was dropped" and comes next bring; a second
  bring during a copy gets the existing `drop.busy`.
- **Offline**: copying needs no network; notes only in iCloud are counted
  (`icloud`) or fail as unreadable.

## Out of scope

- Reading Obsidian's vault list: a new outside read of another app's config (Later 3).
- Watching the vault or reading it in place: a standing outside read (question 2).
- Images and canvases: no reader for them yet (Later 5).
- Writing `.gitignore`: Atlas changes no Git setting unasked; the `git` line says it instead.
- Opening a vault in place, and a page per topic: Later 1 and 4.
- Windows and Linux: the panel opens at its default place; no iCloud start.
- Gateway or README copy naming Obsidian: first-contact positioning needs the `marketer` brief.

## Acceptance criteria

1. Given the installed app on a folder with a map and the test vault, When the
   person walks door → tile → Choose → tick → Copy, Then captures of the tiles,
   confirm, done and the first Compile page are attached to the PR and the walk
   records the press count (expected 5). Installed-app walk.
2. Given the test vault with all folders ticked, When copied, Then
   `sources/obsidian/obsidian-vault/` holds 13 `.md` files including the four
   under 64 bytes, the Hangul-named note with name bytes unchanged, no `.obsidian/`,
   and the not-copied count is 2 (`Board.canvas`, `architecture.png`). Rust test
   in `src-tauri/src/library/`.
3. Given any bring, Then the vault's (path, size, mtime, sha256) tree is equal
   before and after, and each copy's sha256 equals its original. Rust test.
4. Given a dropped folder holding `.obsidian/`, Then the confirm opens with
   nothing ticked and nothing is copied before Copy; the `git` line shows only
   when the open folder is in a Git work tree; a folder without `.obsidian/`
   copies as today (`src-tauri/src/library/dropped/tests.rs` unchanged and passing).
   Rust test plus an e2e spec.
5. Given a brought vault where one note is edited, one added and one deleted,
   When brought again, Then the confirm says 1 new · 1 changed · 11 unchanged
   and 1 gone, and after **Bring 2 changes** the changed copy holds the new
   bytes, no `(2)` file exists and the gone note remains. Rust test.
6. Recovery: Given a copy stopped after its first files and one note made
   unreadable, When brought again, Then it finishes with no `(2)` file and
   the unreadable note counted. Rust test plus walk.
7. Given a vault note with `kind: element`, When brought, Then `list_concepts`'
   census is unchanged and `get_concepts` does not answer it. MCP test.
8. Given Compile on `Projects/Project Alpha.md`, `Projects/Project Beta.md` and
   `Meetings/Meeting 2026-12-01.md` in the installed app, Then every cited path
   exists under `sources/obsidian/`; Beta's page reads `[[Alpha]]` as Project
   Alpha (its alias); Alpha's page says which `Index.md` it read or that it
   could not tell; `[[Retro 2026-12-15]]` (no such note) is under
   `## Not in sources`, never cited. Installed-app walk; pages attached to the PR.

## Risks

1. **The Wiki becomes a mirror of the vault** (one page per note, 50 presses for
   500 notes), which reads as Atlas replacing Obsidian. Action: nothing ticked
   by default, so the person brings the project's folders; probe: criterion 1
   records pages per note.
2. **Private notes leave**: into a committed folder or an agent's provider.
   Action: folder choice, `git` line, privacy line.
3. **The vault cannot be found in the panel**: forum reports say iCloud
   Drive's Obsidian folder is hidden in Finder for some people. Action: the
   panel starts there; probe: a walk with an iCloud vault, which also checks the
   start place works for a hidden path (unverified).

## Later

1. Opening an Obsidian vault as Atlas's folder says what it is and offers this import; next because it is the measured stop.
2. Atlas remembers where a vault came from and offers **Bring changes from {vault}** in one press; next when walks show re-brings.
3. Obsidian's vault list in the tile (a surface exception and record); next if 2 of 5 walkers cannot find their vault.
4. Compile writes one page per topic across notes; next if pages ≈ notes in walks.
5. Images and canvases as evidence; next when a page reports an embed it could not read.

## Owner question

None. Folders start unticked, against "one click", because data risk ranks
first; reverse by ticking all by default if walkers tick every folder 4 of 5 times.

## Revisions

- 2026-12-20: first draft.
- 2026-12-20: built; status `current`, decision 35332ab3. Choices the build
  made where this spec was silent or did not match the code: (1) a vault drop
  opens the confirm on the empty stage only, because Sources home has no drop
  target (`useSourceDrop` is used by the empty stage alone); step 4 now says so.
  A drop goes to the confirm only when exactly one folder is dropped and it
  holds `.obsidian` directly as a real directory. (2) Confirm rows: top-level
  notes first, then first-level folders by lowercase name; a row with no file
  to copy (such as `Attachments`) is hidden. A row's count and N in `copy` and
  `bringChanges` are the files to copy in ticked rows; the not-copied and
  iCloud counts cover the whole vault. (3) Only offers made by a note-vault
  scan replace a file and skip the sha256 refusal: the same bytes already at
  the path are a duplicate, other bytes replace it atomically (`replaced`),
  and an absent file is created under that one name, never a `(2)` name. Drop,
  **Add files** and **Find documents** offers copy as before. (4) The test
  vault is committed as `tests/fixtures/note-vault/obsidian-vault/` with ASCII
  text only (`People/Kim Minji.md` links `[[Ideas]]`); a test helper writes
  the PNG and the Hangul-named note into a temporary copy, since Git keeps no
  media the product does not ship and Hangul text in a committed file fails
  `docs:language`. (5) The Compile paragraph's English is the sentence above; the Korean
  brief gets a translation; either is added only when a waiting source path
  starts with `sources/obsidian/`. (6) Japanese and Chinese copy is translated
  from the English, which the catalogue coverage check requires; the Korean
  is the planner's as given; unprefixed keys sit under
  `libraryImport.noteVault.`. (7) Criterion 7 named `get_concept`; the tool
  is `get_concepts`, corrected above. (8) Left as they are and raised with the
  product-planner: `source_text.rs` cites an older import line in its header,
  and `start.drop.failed` ("Drop it again, or press Add files") and
  `libraryImport.pickBody` read wrong for the Obsidian tile; neither is in
  the Copy table.
- 2026-12-20: review fixes. `landing` and `git` name `{landing}`, the folder
  the copies land in (`sources/obsidian/<trimmed vault name>`), since it can
  differ from the vault's name; the tile says "on this computer", since
  Windows skips cloud placeholders too; `libraryImport.pickBody` now reads
  "Pick where your documents already live. An Obsidian vault is copied as it
  is. For a service, save its settings, then ask your coding agent to bring
  the documents you choose into this folder as Markdown files." A vault
  dropped on the organization page opens the same confirm; its Back shows the
  tiles, where the Obsidian tile and **Add files** still work and a service
  tile says where an import runs, since that page starts no import.
- 2026-12-22: repairs. (1) Whose a copy folder is comes from a record, not from
  its name: `.ontology-atlas/note-vault-copies.json` in the open folder (kept out
  of Git) holds the vault each folder came from and the sha256 of every copy as
  Atlas wrote it. Another vault of the same name lands in `<vault> (2)/`. With
  the record gone, or its vault moved, the folder is recognised when more copies
  hold this vault's bytes than do not, and nothing starts ticked. (2) Bringing
  again replaces only a copy that still holds what Atlas wrote. One edited here,
  or that Atlas has no record of, is `edited` and stays: this narrows "changed
  notes replace their copies" in decision 35332ab3, since a copy may hold the
  person's words. (3) A note saved while it is copied is refused, never cut
  short. (4) What the walk does not look into (no access, a link, deeper than 8
  folders) is counted and named, never called gone; a vault nobody could read is
  `unreadable`, not `empty`. (5) A folder named like a secret, and files agents
  load as instructions (`CLAUDE.md`, `AGENTS.md`, `GEMINI.md`), are left out,
  counted and named in the line after the copy.
- 2026-12-23: the confirm says all of that before the press. Under the folders,
  **Not brought from this vault** lists each reason with its count and first
  five names: a secret-like name, instructions for agents, not looked into, and
  the copies of the ticked folders that stay: edited here, or, with no record of
  who changed which (a bring before the record existed), `unrecorded`. It says
  how to take the vault's version instead. It also says why a folder is numbered
  and names the instruction files an earlier bring copied. The secret-name rule
  stays as wide for folders as for files. Decision: "Bringing a vault again
  keeps a copy the person edited" (2026-12-23).
- 2026-12-23, after a planner's review and a usability run in the real app: a
  copy edited here whose note did not change is `same`, so only a copy both
  sides changed is listed as staying. Copies brought before the record existed
  can be replaced with one tick, each only as the scan saw it. A folder never
  brought is marked, and new notes in unticked folders are counted instead of
  "nothing new". A folder renamed in letter case keeps its record where the disk
  ignores case. A folder left out for its name reads as a whole folder. The
  press stays in view under a long list.
