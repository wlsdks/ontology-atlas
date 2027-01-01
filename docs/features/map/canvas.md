---
title: Canvas
doc_type: feature
status: current
area: map
routes: [/topology]
---

# Canvas

#### Canvas (`ontology-map` — custom canvas-2D engine; Flat positions come from the app's Rust layout, and Atlas's own ForceAtlas2 step moves the concepts around one only while it is dragged)

The Flat overview is the dial: [`flat-dial.md`](flat-dial.md). A folder of several projects gives each its own ground there.

- **Click node** → on the Flat map the selection is made in place: the camera frames the selection and its lit reach between the panels, zooming in only while every far end it showed stays in view ([`flat-dial.md`](flat-dial.md)); a domain frames its own star instead (its disc, its member capabilities and their elements), zooming in until that star fills the free map between the panels, or until its two closest member capabilities stand `--map-graph-domain-apart-max-px` (160 px) apart when the domain is small, and its marks grow with the room they get (a capability up to `--map-graph-cap-open-max-px`, an element up to `--map-graph-element-open-max-px`), so few members draw large and many draw smaller, and its partner domains may leave the view; in every view INDEX stays open from 1280 px wide (below that it folds for the selection, or the map between INDEX and the panel would be a 276 px strip), the chrome under the panel fades where it stands, and the right-side panel opens. Clicking the selected node again keeps it; a background click or Escape deselects. A selection from any other source (double-click, Enter, search, INDEX, a panel link, a deep link, an arrow key) frames the node; on the Flat graph INDEX, search, a panel link and a deep link frame it as a click does ([`flat-dial.md`](flat-dial.md)). In every view one Escape clears the selection and its panel together and, whatever made the selection, returns the camera to where it was before the selection framed it unless the reader has panned or zoomed since; a selection a deep link arrived on returns to the overview. The panel: the 352px node datasheet for every kind, a project node's carrying its code-evidence receipt (see "Node datasheet" below). The `ProjectDrawer` opens only for a bare project slug (`?p=<slug>`, the hub rail and a document's project link); the Projects list and a project's page address the project's own node (`?p=project:<slug>`) instead (2026-09-25)
- **Point at a concept** → on the Flat map every disc and dot answers the pointer within at least 10 px of its centre (`--map-graph-pick-min-px`) whatever its drawn size; where two such areas overlap the nearer centre wins, and a point on a drawn disc always picks that disc. The cursor and hover card follow the same pick.
- **Drag node** → the concept follows the hand, its neighbours lean after it, and on release they spring home. Of a neighbourhood past 512 concepts, the nearest relax around it
- **A file saved while the map is open** → a save that changes nothing drawn leaves the map as it is. A capability's or element's new name, and a concept's changed, dusty or author mark, are written into the drawn map: nothing glides, the camera rests, and the open branches, the selection and the keyboard focus stay. A new or removed concept or relation, a domain's or the project's new name (their title blocks have room in the layout) and a new name inside an open branch lay the map out again. A node held in the hand is never dropped: it and the rest of the drawn map take their new names at once, the new map waits for the release, a newer one replaces the waiting one, and the released node springs from where it was let go to its place.
- **Drag empty canvas** → the map moves with the pointer in every view; in Neural a drag that starts on the structure turns it while one that starts beside it pans. Neural never turns by itself: the cloud rests in its rest pose until a person turns it. At the default speed the map stays under the pointer: a 300 px drag moves the drawing 300 px with no smoothing, drawn 5–7 ms after the event at 120 Hz (static export, 2026-10-02). A Neural turn follows the pointer just as directly when the pointer reports as often as the display draws; a slower pointer's step is spread evenly over the frames before the next one, so a 60 Hz mouse on a 120 Hz display turns Neural every frame, half a step behind at most. Letting go while still moving glides as far as 180 ms at the release speed (time constant `--motion-base`), slowing like friction with no bounce back; a Neural turn whose glide would end within 8 degrees of having a domain in front ends with that domain in front, the glide made at most half as long again or half as short; letting go after stopping holds still, and reduced motion never glides. Hex does not glide.
- **Zoom** → a wheel notch zooms ×1.26 about the pointer and lands 90% of the way in about 0.1 s while the point under the pointer stays put; `+` / `-` step ×1.25 the same way and `0` returns to the fit (Flat, Neural and Hex). On Flat and Neural the keys zoom about the selected concept, which keeps its place on screen; with none selected or the selection off the canvas, and on Hex, they zoom about the centre. Pressed on the Flat map while the camera is still moving, to a node just stepped to for example, `+` / `-` join that move and hold the node where it was going to land. A trackpad pinch follows the fingers exactly, read from Chromium's Ctrl-wheel pinch events and from WebKit's gesture events: a Ctrl-wheel run that starts under 50 px stays a pinch until it pauses for 300 ms, even when a busy page merges its events into larger ones, and a run that starts larger (Ctrl with a mouse wheel) zooms one notch at a time. A plain two-finger trackpad scroll zooms rather than pans, and deltas under 4 px are ignored as resting fingers.
- **Speed** → Settings → Map → *Drag speed* and *Zoom speed* (0.5×, 0.75×, 1×, 1.5×, 2×; default 1×, kept on this computer) apply to every view at once: drag speed multiplies how far the map (or Neural's turn) moves per dragged pixel and the glide after it, never a dragged node; zoom speed is the power each wheel notch, pinch and `+` / `-` step is raised to (2× turns a ×1.26 notch into ×1.59).
- **Double-click node** (or **Enter** on the focused map) → on the Flat overview, selects and zooms in to the node, never toggling a selected one off; one Escape clears the selection and returns the camera it moved from unless the reader moved the view since; inside a realm, opens or folds its children, the same act as its `+N` chip, and keeps it selected (the "local graph" mode this line once described does not exist; 2026-09-19). Two presses within 8 px and 350 ms are one double click on the concept the first one hit, whatever the camera brought under the pointer; a panel the first press opened lets the second through to the map (`src/views/home/model/second-press.ts`)
- **Right-click node** → context menu with the concept panel's own acts and names, plus **Find a path** ([`node-detail-actions.md`](node-detail-actions.md))
- **Shift-click 2 nodes** → highlight shortest path
- **The trail you walked** → every concept that takes focus is appended to a trail that lasts for the app session: leaving the map for the Library, the reader or any other destination and coming back keeps the same walk, a reload starts fresh, and opening another folder starts an empty one. The trail is never written to disk. Settings › Map › **The path you walked** (on by default) takes the walk off the map and its **Visited** list away; the walk is still kept for the session, so turning it on again shows all of it. The map leaves footprints beside the relation lines actually crossed (offset along the line's own curve, never on it) and a step number beside each visited node; from the second visit on, the toolbar's **Visited** chip, or its row in the View menu when the chip has given way, opens the list of visits in the concept list's seat (2026-12-30). While it is open the Flat map stands as if no concept were chosen, frames the walked concepts once, and gives each the number its row has (`frame-draw/lens/visit-tags.ts`): above its mark, else left, below, then right, the newest filled. The list is newest first. Each concept appears once, with the number of its latest visit, its domain, and when it was opened, or that it is where you are. A line joins two numbers only where the walk crossed a relation the folder holds. A row goes to its concept and closes the list; the close button, Escape or the chip closes it, and the card of the concept that was open and the camera come back. **Put in chat** fills the chat box with the walk and sends nothing, where an agent can be asked. **Clear** takes two presses. The copy button copies the walk as a prompt for an agent, with how each move went (the relation and the reason recorded on it, or that the two are not directly related), naming each concept by its vault slug (a concept with no document by its title), with one `get_concepts` call for the whole walk and a path query between its ends.
- **Dense-group cluster chips** → the Flat overview folds nothing; inside a realm, a parent with more than 12 direct children (e.g. a domain with 108 capabilities) folds its whole subtree into a single `+N` chip instead of spilling hundreds of overlapping nodes/labels. Click the chip to expand just that parent (nodes fan out in arcs facing away from the project); **Collapse** on the bar above it folds it again. Expanded parents live in the URL (`?open=slug1,slug2`) so a shared link or an AI agent reproduces the same expansion. Nested dense children get their own chips once their parent is expanded. Double-clicking the parent node itself does the same as its chip — opens or folds the children — and keeps the node selected; before 2026-09-19 the second click of a double-click undid the first, so the gesture selected and deselected and opened nothing. A second quick click on a node without children keeps the selection too: a repeated click is never an undo (`DOUBLE_TAP_WINDOW_MS`, 350 ms). Selecting a node holds its neighbours in *other* folded parents open — drawn, named, and joined by their lines — so the ego graph shows every relation the panel lists (before 2026-09-19 a capability whose dependencies lived in two folded domains drew 1 of its 3 relations), and each folded parent's chip claims only what still folds. The focus camera target is clamped to the same leash the physics keeps around the focused node; a target outside it made the spring and the clamp fight at full frame rate for the whole selection. Selecting a node holds its neighbours in *other* folded parents open — drawn, named, and joined by their lines — so the ego graph shows every relation the panel lists (before 2026-09-19 a capability whose dependencies lived in two folded domains drew 1 of its 3 relations), and each folded parent's chip claims only what still folds. The focus camera target is clamped to the same leash the physics keeps around the focused node; a target outside it made the spring and the clamp fight at full frame rate for the whole selection. That leash is sized to the screen (2026-09-20): half of the free extent beside the open panels less a 120px edge pad, on each axis, with `--map-camera-focus-pan-margin` as its floor, and the fit scale respects it, so a wide ego graph is centred in the free area instead of its far side landing under the detail panel (measured at 1512: two dependencies at x 1349 and 1369 behind a panel from 1128; after, both left of it).

- **Reopening where you left** (2026-12-21) → quitting the app on the map and starting it
  again opens the same folder with the same picture and camera, in the view the person was in.
  The page keeps each folder's place keys from the address (`last-place.ts`: the selection,
  expanded parents, realm, category, a finished path, mode, impact, recent window and lens) and
  the free camera of each view, the camera with nothing selected: flat and Neural its centre and
  scale, Neural also its turn and tilt, Hex the board point at the room's centre and its zoom
  against the rest fit, so another window size shows the same part of the board. A camera is
  sent where it is heading 150 ms after a gesture's last input (a pointer release at once), a
  place change at once, and Rust writes `last-places/<format>/last-places.json` beside the grants. On the next run,
  once the folder has opened and the address is still bare, the stored keys go on the address
  before the map's first frame, and until the person's first gesture every automatic fit of a
  view (the first frame, a growing folder's refits, Hex's re-rest, Neural's first fit, a
  deselect) lands on its stored camera; Escape from a stored selection returns there. A stored
  concept, parent, realm or path end the folder no longer holds is dropped alone and quietly, and
  a camera that shows no concept fits the map. Fit forgets the view's camera.
- **Going to another screen and coming back** (2026-12-22) → the map stands where it was left from
  its first frame, in all three views, with a selection or without: nothing zooms again, and Escape
  then returns to the view before the selection as if the person had never left. The map widget keeps
  one such view per folder for the run (`ui/camera/left-view.ts`, in the route arrival memory). It is
  used only for the same view and the same selection; a camera no hand moved also needs the same
  window size and number of concepts, and otherwise the map fits itself. Hex also keeps the room it
  was fitted and laid out for, so its tiles keep their size and names beside a concept's panel; come
  back with another concept chosen, it starts from where it stood and moves for that concept. A
  screen is measured with its panels while the shell still prepares it out of sight. Neural also keeps its
  cloud (`model/dome-view/left-dome.ts`): its place, size, turn and fit, and a flight Escape flies back from.
  It comes back assembled, over bare ground until Rust answers rather than over the flat map, and the camera
  is not leashed to the chosen concept again. The view left in this run comes before the camera the last run
  stored; letting go of the concept still returns to that camera. Switching to another view or
  leaving from inside an opened area forgets it. The Flat picture is laid out for the map without a
  concept's panel, so building it beside an open one places it the same.

- **A large folder is drawn while it is still being read** (2026-10-02) → opening a
  folder reads the project first, then `domains/`, `capabilities/` and `elements/`, then
  everything else. In a folder of 400 or more documents, once the read has run 0.2 s, the
  map draws what has arrived, at most once a second: each finished subfolder, and a quarter
  of a subfolder of 400 or more only among the first three draws. The first draw waits for a
  part that holds a concept; until then the opening frame stays, so a folder of wiki pages
  reaches the Library without an empty map on the way. It draws documents only,
  never a relation-only node a later file might own. In a folder of up to 2,000 documents
  (`ARRIVAL_GLIDE_CONCEPT_CEILING`), marks already drawn glide to their new places on the
  homing spring and the camera keeps the overview framed until a hand moves it; above that,
  arrival takes the reduced-motion path, as layout picks past 6,300 concepts crossfade: the
  opening rise fades in place, marks land without travel and the camera refits at once. The INDEX names the folder and says "reading N of M documents" until the last file;
  nothing else on any screen reads the part, the previous folder's documents are dropped
  when the first part arrives, and nothing can be written until the read ends. The finished
  map is the one a full read builds. The app reads 64 Markdown files per native call (each
  at most 4 MiB, Markdown only, never through a link into a dot file), eight calls at a
  time. Measured at 120 ms per native answer on the
  static export (median of 3): a 2,000-document vault drew its first frame at 0.87 s
  instead of 16.5 s and finished at 2.0 s; 10,000 documents drew at 0.88 s instead of 77.7 s
  and finished at 4.9 s, with no task longer than 343 ms (492 ms before), no homing spring
  at all, and still frames up to 350 ms apart while documents are parsed. Gate:
  `tests/e2e/vault-session/vault-progressive-open.spec.ts`.

- **A name blocked below tries the slot above** (2026-09-20) → the greedy label
  placer walked the candidates by priority and dropped any whose box overlapped
  one already placed, with no second attempt however much room sat beside it.
  Measured on a folder of 20 concepts at 1512x982 with every group opened: the
  map used 49% of the canvas width and still drew one capability without its
  name, beaten by a neighbour 49px away while its own upper slot was clear. The
  frame already computes that upper slot for every node; the placer now takes it
  as a fallback, and drops the name only when both slots are taken.

- **The map shows where an agent works** (2026-12-23) → during a turn of the map's
  chat, Flat rings the concept of the newest call and says beside the ring what
  the call does: reading, editing with the file's name, adding a relation; a read of
  many says only how many. The words take the first free side of the ring, below first,
  keep it while the ring stays, and cover a domain only when no other place is left. The ring
  glides from place to place, at most once in 700 ms. Every concept a call names
  turns white, a list of them in a wave; a white of an earlier call is dimmer, and
  all of them fade when the turn ends. A concept the turn changed stays teal, with a
  teal name, until the next request, Undo, opening it, or leaving the folder. A file
  counts for the concept that holds it: an exact match fills the disc, a likeness
  colours only the rim, and a file no concept holds marks nothing. A failed call and a
  conversation read back mark nothing. While the agent waits for approval the ring is
  a thicker amber. When its concept is out of view, the words stand at the map's
  edge as a button that pans there; when a lens or filter hides it, they say so
  above the key. The key names each mark while it shows, the concept list names it
  for a screen reader, and the turn's end is said once in a sentence. A turn selects
  nothing and changes no address, lens, camera or way Back. Hex, Neural and the
  organization map draw none of this yet.

- **The agent chip closes what it opened** (2026-09-20) → it wore the active
  tone, reported `aria-expanded`, and called only the open path. Measured with a
  folder open at 1512: the first press opened the dock and narrowed the map's
  canvas from 1448 to 1055, and every press after left the state `true` and the
  canvas at 1055. The dock keeps its own close button; the chip is the second
  way, and the one a person reaches for after opening it there.

- **A realm calls its root one name** (2026-09-20) → entering a realm names its
  root in four places at once, and the ledger's header reached past `display` to
  the canonical `title`: in the Storefront sample the chip, the chip's title and the
  node on the canvas read the Korean display name while the header read
  `Payments`. Its own
  boundary rows and subtree were already localized; the header now uses the same
  `display ?? title` the rest of the screen does.

- **Closing the shortcuts sheet returns the keyboard** (2026-09-20) → the sheet
  records where focus came from as it opens, but the button that opened it
  unmounts in that moment (raising the sheet turns off that button's render
  condition), so the record was empty and the close fell back to the start of
  the content. Measured: open with the map's `?` button, press Escape, focus
  lands on `main` while the button is back in the page. It now names the control
  to come back to, the way the analysis workbench and the architecture dock
  already do, and looks it up after it remounts.

- **The review chip reports its state and closes what it opened** (2026-09-20) →
  it wore the active tone while the meaning panel was open but carried no
  `aria-pressed`, and its handler only ever opened. Measured with the panel open:
  three presses in a row left the panel present and the map's canvas at 928px,
  so a lit control ignored every press. It is a toggle now, matching the rule
  stated beside the replay control — the active tone and `aria-pressed` last for
  exactly as long as the thing the control names.

- **The constellation chip expands a named region** (2026-09-20) → it claimed
  `aria-haspopup="dialog"` while what opened was an unnamed `div`: zero elements
  with `role="dialog"`, no `aria-controls` on the trigger, no accessible name on
  the panel, so a reader heard "expanded" and found nothing to move to. It is a
  disclosure now — the chip points at a named region — because nothing about it
  is modal: no scrim, no focus trap, focus stays on the chip, the map behind
  stays live, and Escape or an outside press closes it.

- **Discarding a walk takes two presses** (2026-09-20) → the session trail is
  discarded rather than archived and cannot be rebuilt, since it is not in the
  URL, yet one press on the visits list's 45px clear button erased a
  three-step walk with no confirm, no undo and no notice. **Clear** in the
  list's foot arms, and the second press discards; the arming releases itself after four seconds.

- **The relation panel's source link is the document's name** (2026-09-20) → it
  read `storefront.md → Open doc`, an arrow between a name and an action inside a
  link that navigates within the app, which `forbidden.md` refuses. The name is
  the label now and the action stays in the accessible name. The glyph sat in JSX
  between two expressions, the one shape the label-decoration gate's two scans
  cannot see; a measured sweep of `src` and `app` found this was the only one.
- Search results navigate to their selected concept after a completed path, clearing the old
  path and inspected relation. While a path still lacks an endpoint, search continues to supply
  that endpoint. Canvas clicks keep the existing path-building behavior.
- **A path names both of its ends** (2026-09-20) → the path lens keeps its nodes
  at full ink, but their labels ranked as ordinary concepts, so an endpoint
  inside an expanded domain disc lost its slot to that domain and the project.
  Asking how one concept reaches another drew the answer with one end named and
  the other anonymous. A lens's own nodes now take the top label band, the same
  one the constellation lens already had.
  On the Flat map (2026-12-23) the path stands whole in the room the concept list, a panel and
  the chat leave, and its two ends are named before any other concept, then what lies between.

- **The INDEX tree states its own shape** (2026-09-20) → its rows are siblings in
  the DOM, with the hierarchy drawn as a left margin, so each row carries
  `aria-level` plus `aria-posinset`/`aria-setsize`. Before this a screen reader
  announced the project and its nine domains as ten peers, and an expanded
  domain's capabilities joined that same flat list.

- **The INDEX tree opens only when the person opens it** (2026-11-13) → a caret,
  an arrow key or a typed search opens rows; a selection never opens or scrolls the
  tree, so the panel keeps its height. One selection does scroll it (2026-12-24): a concept
  the person just made, or put back with Undo, has its row, or the closed row that holds it,
  brought into view once by the least scroll, with focus left where it is. It waits while the
  pointer is over the list and gives way to the person's own scroll. The nearest visible row above a hidden
  selection carries a dot before its count, strong ink and the hidden text "the
  selected concept is inside"; opening that row moves the mark down. Clearing a
  search returns the rows that were open before typing. At rest the project is
  open and its domains closed; the folder line shows only while files are read.
  The footer keeps two rows, documents not on the map and documents the checks
  caught; a project without a code folder is repaired from its own panel.

- **The INDEX names the documents with a problem** (2026-12-22) → its last line
  counts them; a press lists the first twenty by title, or by file name where
  none can be read, each opening its own document (a file that is not UTF-8 text
  counts too, since 2027-01-01), and says how many more there
  are. A concept no document describes is marked **No document** in its row.
- **"Recent" is dated by Git in the app** (2026-09-25) → the INDEX recent-changes
  window, the `?recent=` spotlight and a node's "changed … ago" read each concept
  document's date from one Git walk:
  its last commit, or its file's
  date when Git shows it edited or new since (the rule the bundled manifest is built
  with). A clone, checkout or restored backup stamps every file with the moment it
  landed, so the file dates alone called 98 of 98 concepts changed today. Until Git
  answers the lens counts nothing and the date slot stays empty. Words typed in the
  concept list look inside the lens while it is on, and its tab stays pressed.

- **The chrome may not eat the map** (2026-09-20) → the camera's side insets are
  absolute pixels (350 for the INDEX panel, 120 for the tool rail), so they did
  not shrink with the window: on an 820-wide canvas they reserved 57% of it, and
  on a 390-wide canvas more than the whole canvas, collapsing the free width to
  one pixel so only the minimum zoom kept a frame. The fit now reserves at most
  half of each axis, and never less than what an open panel measurably covers,
  so the graph still clears the panel. Measured drawn width as a share of the
  canvas: 1512, 1280 and 1024 unchanged; 820 31%→37%, 640 19%→37%, 390 30%→37%.
- **Expand all** → the top action opens every containment parent in one step and
  fits every rendered node inside the map. It stands inside one concept (**Expand realm**)
  and opens only what that concept holds. It is a temporary overview, not a
  saved default; pressing it again collapses the batch, and leaving the inside ends it. A route arriving with
  existing `?open=` parents also uses full-bounds fitting on its first frame so
  already-open nodes do not begin off screen.
- **How a folded parent opens** (one form since 2026-12-27) → a bar docked directly above the **selected** node: nothing shows until you select a node, and the folded count keeps living on the node body. Its words are its own: the bare verb `Expand` (and its Korean equivalent) when one press opens everything left, `Expand {count}` when more than 24 are left, and `Collapse` to reverse it. One press opens 24, up to 8 of them are tried for a name, and a fourth parent opened closes the one open longest. The children fan out in arcs 34px apart: of 60 children none covers another after any press (`crowd-of-sixty.test.ts`). "Expand all" belongs to the toolbar button, which opens every folded group on the map — until 2026-09-20 both controls said those same words for the two different scopes (`docs/records/decisions/`, "The expand bar names its own scope"). Until 2026-12-27 the control, the layout and the three counts were settings; `docs/records/decisions/` says why they left and what would bring one back.
- **Expand realm** → focus a node (click) and an orbital **Expand realm** button appears just outside its ring (also offered as an action in the node datasheet, for container nodes). Activating it transforms the map into *that node's world*: only its containment subtree remains, re-laid-out with the node as a temporary root at the origin (children map to rings by **depth**, not kind), and everything outside unmounts behind a 1px indigo warding circle. Relations crossing the boundary fade to a stub at the ring. The transition is a 600ms choreography — outside nodes fling out along curved "gravity" trajectories, inside nodes FLIP to their new spots, the camera dollies in to fit the realm (`prefers-reduced-motion` snaps instantly). The active realm lives in the URL (`?realm=slug`) so a shared link or an AI agent reproduces the same world; a top-center **Realm: {title} ✕** chip and **Esc** (the first of the map's own states to go, once nothing is open over the map) return to the full map. Click, `?open` density gating, selective ego, and top-K labels all still work inside a realm.
- **Ontology block exchange** — feature to exchange concept bundles folder-by-folder. INDEX's
  **Import Block** reads `.md` folders and, if present, `block-manifest.json`, showing **only what is coming in and what conflicts with existing files first**
  (dry-run — running it tentatively without writing anything). Then only the files approved by the person are written via the vault's existing `createDoc` path. **Export this realm's source .mds as a block folder** on the realm expansion screen copies only the source files of the child nodes contained in that realm. A folder that already holds one of those names with other text is refused before the first file is written, and the message names the files. The folder picker window is Tauri's
  own picker, answered through the same `FileSystemDirectoryHandle` protocol the rest of the app reads.
  Canceling that window is neither an error nor a write.
- **Tab** → keyboard cycle to neighbor hub
- **Empty state** (no concepts) → `MapStartScreen` draws the folder's own folders in the
  Map's hand, on the Map's grid and light, over one press that builds the first map
  (`docs/features/first-run.md`). The engine is not mounted. The screen rises clear of
  the work card, and its picture steps aside when it has.
- **Filter active** → bottom-left "filter · N / TOTAL" badge
- **The chrome is one surface per job** (2026-12-09) → the map's floating chrome
  was 13 equally bordered 36 px boxes for six jobs, three of them bare icons to
  guess. It is now three groups (`ChromeGroup`) of named segments, plus one fact
  drawn as ink:
  - the **command bar** in the title bar, after the page's name (`map-command-bar`): the
    folder (or **Open ontology folder ⌘O** before one is open; hidden below
    `lg`), **Search ⌘K**, **View**, which holds only what is about the
    view, in seven rows: the three map views, **Brighten the last 7 days** (the
    recent-changes lens, which marks the View segment with a dot while on),
    **Concept sets…** (the last two saved sets stand above it by name and
    count), **Arrange again** and the Documents door. The workarounds and
    Visited each have a row there only while their chip is folded away (a menu
    taller than the window scrolls inside it). Concept detail is in Settings ›
    General and the replay in Settings › Map. In an open folder with no concept
    yet the menu is the three views alone, and Search is hidden. Then the **recheck
    line** (`MapRecheckLine`), which sits where the Recent toggle sat. The line
    counts the concepts to review ("3 to review", each concept once; how many
    changed after review are in its tooltip), the
    word and the count every mark, legend and domain title on the map uses, and opens
    Review on To review; while no code was compared it reads "Connect code
    folder" and selects the project whose code folder is not connected, where the source
    picker sits. With nothing due but concepts that could not be compared (a
    history cut short, a connected folder out of reach) it says how many, "3 not
    compared with code", and still opens Review, which says why; beside a count
    of what is due the tooltip says it. With nothing due and every one compared
    it is hidden. Realm, path,
    agent changes, workarounds and Visited chips follow the bar. The workarounds chip keeps
    its folder's last count while a later visit counts again;
  - the toolbar stands in the window's title bar, after the page's name
    (2026-12-29), and keeps **one row at every width** (2026-12-22,
    `use-toolbar-fold.ts`): it measures its pieces and folds only as many as
    the room asks for, in one order: the word Visited, the change after the
    workarounds count, that chip's word, ⌘K, the word Search, the word View,
    the recheck line's words, the Visited chip, the workarounds chip, and
    last, once the folder's name is at its narrowest, the map shape's name and
    the folder's. A folded word stays in the tooltip, which also says what a
    workaround, a review and Visited are. With a panel open at the right the
    row, and the legend at the bottom, stand in the map the panel leaves, at
    every window width. The room Visited needs is kept from the start, so the
    second visit moves neither the bar nor Chat;
  - the **code-analysis fact** after it, tertiary ink with the share in
    secondary ink. It yields full, then short, then hidden when it no longer
    fits beside the activity group, and then appears under the folder name in
    the folder popover;
  - the **activity group** at the top right (`map-activity-group`): **Agent**,
    the live status (who, step, elapsed; dot and step below `xl`). What agents
    changed is a chip of the command bar ([Agent work visibility](agent-work-visibility.md));
  - the **camera group** at the bottom right (`map-camera-group`) beside the
    concept count: **Fit 0** and **Shortcuts ?**.
  No new keys; ⌘K, ⌘O, 0 and ? keep their jobs and their segments teach them.
- **Map views, chosen in one picker** — the **View** segment of the command bar
  (`View Flat`) opens the View menu, whose first three rows are **Flat** (the
  ordinary 2D map, default: how it is built and what leans on what), **Hex**
  (which parts still match the code) and **Neural** (what would shake if this
  changes), each row naming its question under its title; one tab stop whose
  arrow keys switch the view with the menu still open. Settings → Map → *Map
  view* offers the same three, and the address `?view=hex` opens Hex.
  The **Hex board** is the trust board: which parts still match the code. It
  gives every capability (code feature) one equal hexagonal tile: a domain is a
  contiguous region of tiles around its title tile, the project sits at the centre
  with the folder's concept count (the map INDEX's rule),
  and empty cells between regions keep them apart. A concept no domain holds has no
  tile: the legend says how many there are, and names the chosen one. The board, its legend and
  its switches stand beside the talk's panel and never under it. Every domain and the project are
  named at rest, one text step smaller where the tile is small. A chosen
  component lights the tile of the capability that holds it. At rest a tile says one of
  three things: its code matches its description (neutral grey), the code changed
  after the description (amber), or it was not compared (hatched, dashed rim), by
  the same rule and Git walk as the MCP server's `validate_vault`; a capability
  whose agent recheck still stands reads as matching. The key is one row: it counts
  each state a tile is in, which sum to the capability tiles, and says how many of the folder's
  concepts to review those capabilities are. Under a domain's name "no caps to review" is said only
  where every capability of it was compared, else how many were not. The five changed tiles with the most
  direct dependents (ties by name) carry the numbers 1 to 5, "check first", on the left of
  the tile's top edge, where they cover no count, and a full amber rim; the legend names number 1, or, with none changed, says every code
  feature matches its code. The switches and the key at its foot end before an open panel; where
  the concept list leaves too little beside it, the switches are signs with their names as
  titles and the key steps out. Hex alone rests coloured, in amber for that one fact
  (decision 0b5c2103). Where the evidence was not read (a folder without Git
  history) every tile is not compared, none is numbered, and the
  key says why. The project and the domains share one neutral ink in Flat, Hex and Neural, so
  amber only ever asks for a review and indigo only marks what is chosen or lit. Placement is append-only per folder: a new capability takes a free
  cell of its region and a new domain the next free slot, so nothing already placed
  moves; only a region that outgrows its room re-seeds the board, and the board says
  so. Nothing is drawn between regions at rest. Hovering a tile shows a one-line summary; hovering or selecting a capability
  routes what it needs and what uses it, and selecting a region routes what it
  needs. Selecting opens the flat map's inspector with those routes kept. Routes run only in the
  gaps between tiles, never across one. "Only capabilities to review" keeps the changed tiles, naming the
  moved file, and recedes the rest; arrow keys move the selection to the
  neighbouring tile, crossing to the next region when there is none. The wheel scales
  the tiles (8–96 px): names appear once every name fits its face, before that a choice names every tile it lights whose name fits, title
  names from 28 px, and below that each region is one nameplate, with its count of capabilities
  or, when some are to review, that many of them ("3/7"), since the board has no tile for an element
  or a document Flat's captions also count; "Domain names
  only" holds that band. The address carries `?view=hex`.
  A pick that leaves or enters the Hex board carries each concept
  from where the old view drew it to where the new one draws it on the canvas
  spring: the selected concept (else the project) moves first, the rest follow
  their containment parents 35 ms per step, and hubs travel slower; every concept
  lands within 2% of its place by 606 ms, a concept drawn at the same place in
  both views stays still, and a second pick turns them around without losing
  speed.
  Two maps never stand at once (2026-12-22): the outgoing picture, its names
  and lines are gone by about a third of the way, only the travelling concepts
  are drawn until they land, and then the arriving view appears.
  A concept one view does not draw leaves into, or
  rises out of, its nearest drawn ancestor, and the arriving view takes over
  without replaying its own entrance. A press, a wheel, a key, a resize, a display
  change or a hidden tab lands the travel at once. Into or out of
  Neural and into Flat past 6,500 concepts, the old picture crossfades instead,
  as every pick does under reduced motion; between Flat and Neural the map's own
  morph moves each concept in place. A view reached
  by address or from another tab switches without motion. Gates:
  `src/views/home/ui/map-surfaces/map-view-switch.test.tsx`, and
  `tests/e2e/map/frame-loop/map-layout-morph.spec.ts` for what is on screen.
  A stored Neural choice and the address `?view=coupling` open Neural
  (`?view=neural`).

  A stored choice of a retired view (Domain structure, Galaxy, the 3D tree, Cone,
  Strata) and the addresses `?view=structure`, `?view=galaxy`, `?view=3d` and
  `?view=strata` count as no view, like any unknown value: the map opens as it
  would without them. Their stored values are never read and go on the next
  pick.

  An opened constellation dims the rest of the map to the ink a chosen concept leaves it, so the set reads as one.
  In Map, **My constellations** saves a named set of current ontology concepts
  with its purpose. Opening a saved constellation focuses that whole set through
  `?constellation=<folder UUID>`; `?constellation=new` opens the creation editor.
  The list and the View menu hang from the same segment, so opening one closes the
  other. A set offers **Ask agent** only while a coding agent, a key or a local
  model could answer in the chat.
  The set is durable task context, not a new graph kind or relation.
- **Growth replay** — **Replay how it was built** in Settings › Map shows the
  ontology appearing in containment order: the project, then each domain followed
  by its capabilities and their elements. It runs on the Flat map, the one view
  that draws a concept's appear ramp; in Hex and Neural the row is disabled and
  says so. Settings › Map has the same row with Play: from any screen or view it closes
  Settings, shows Flat and starts there, waiting up to 15 s for the map's first frame
  (`src/shared/lib/map-canvas/growth-replay-request.ts`); under Reduced motion that row says it
  does not play. On the Flat map the replay covers every mark
  the map is drawing, so an opened star's elements take part. The map first
  leaves over 320 ms, then grows; a second press, Escape or a press on the
  canvas stops it, the tile rests at once and every mark not yet shown rises
  back together over 600 ms, so no presence cuts in or out. Reduced motion
  ignores the tile. Model: `src/widgets/ontology-map/model/ambient/growth-replay.ts`.
- **Neural** — the ontology as cells and dependencies. Each domain's concepts
  gather in their own cluster, sized by its member count. Clusters are packed where
  the rest pose draws them (seen from 0.85 rad above), nearest the centre first, and
  set at seven depth levels so that screen neighbours stand at different depths: no
  two clusters meet at rest, a nearer cluster draws larger, and turning shows
  parallax and may pass one across another. A pack that leaves a quarter of its box
  bare, as four like clusters do, is packed round instead: two by two. Concepts no
  domain reaches gather as one small group round the project. Relations and deterministic
  relation communities settle positions inside a cluster. Group proximity is
  inferred layout, not a new domain or an accepted relation. A concept is a filled
  cell in the strong ink, a capability larger and with a dark nucleus, both growing
  with the square root of their dependency count; the domain is the ringed heart of
  its cluster and the project the same neutral ink, named at rest on a side of it no cell covers. In the app the cell of a concept to review is
  amber, by the rule the MCP server uses (one Git walk); a folder without Git history
  has nothing amber and the legend's quiet line says why. Kind is not drawn
  by colour, and containment is not drawn as a line: only declared `depends_on`
  relations are, as tapered axons that bow a little inside a cluster and share one
  tract through the gap between clusters. Paint, pointer hit test and measurement
  use the same route. Where the WebView opens a hardware WebGL2 context, three.js
  paints the frame on a canvas beside the map canvas: a cell is a lit sphere that
  hides what stands behind it, an axon is a ribbon, and each cluster carries a
  faint shell round its own cells. Without that context, or when the painter's code
  or context fails, the canvas painter draws the same frame as flat discs and lines
  with no shell; picking, names and every count are the same in both
  (`src/widgets/ontology-map/neural-gl/README.md`). Every domain carries its name and a count line (capabilities,
  elements, to review) above its cluster, placed before any capability name. Titles
  stand nearest first: a title that would sit on another cluster or a nearer title
  fades out, and with a focus a receded title gives way to the lit names. While any
  of a cluster is on screen its title stays inside the free area under the chrome.
  Zooming in past the fit grows the cells with the camera, up to
  `--map-neural-zoom-grow-max` times, and names more capabilities as room allows;
  capability names appear only where they fit, element names only for a focus. **A click only
  selects** the concept the frame painted under the pointer; a double-click or Enter
  flies the node to the front in 800 ms and frames its family, and Esc or Home flies
  back. A focus veils everything else, lights what it depends on in the arc ink and
  what depends on it in the reach ink, names each far end on the side its axon
  leaves free, and sets a plate with its name and counts beside it, on the side with
  fewer lit axons. A chosen domain lights the domains its members need and serve,
  one line per domain and direction from heart to heart, with the counts the detail
  panel lists. Pointing at a concept lights only those direct ends. **Selecting
  it lights its impact**: every concept that depends on it, directly or through
  others, over the same `depends_on` axons and at its fewest hops. The map lights the
  whole impact, which equals MCP's `impact` (direction incoming) when the call's
  depth and limit cover it; the default call stops at depth 2 and 100 results.
  The change travels outward hop by hop: a
  signal runs along each axon that carries it one hop further, from the end nearer
  the selection, and each dependent lifts from the veil as the signal reaches it.
  One hop takes `--motion-expressive`; when the whole spread would take longer than
  `--motion-choreography`, every hop shortens equally to fit it. Then the map rests.
  Distance 1, distance 2 and distance 3 or more light at three falling strengths
  (`--map-neural-impact-near`, `-mid`, `-far`), the weaker ones thinner as well;
  an axon between two concepts at the same distance stays receded. The plate adds
  the impact count when it reaches past the direct dependents, the legend adds the
  indirect key, and indirect dependents are named nearest first within a quarter of
  the name budget. Reduced motion lights the whole impact at once. A receded cell keeps a third of its rest opacity
  (`--map-neural-veil`) and a receded title a little less (`--map-neural-title-veil`).
  While the detail panel is open and the camera sits at the rest fit, the whole
  cloud glides into the area the panel leaves free, on the camera transition a
  panel opening uses, and returns to that fit when it closes; zoomed or panned,
  the view keeps its zoom and pose, only slides until the selected cell clears
  the opening panel, and stays where it is when the panel closes. A turn never
  moves the camera: the zoom and the place stay exactly where they were while
  the cloud turns, after the hand lets go and at the next drag. So the fit
  leaves room for the whole turn at the tilt it was made for: the rest pose stays
  in the free area, and however far round the cloud is turned every concept's
  centre stays on the canvas. Tilting further can pass its edge: the storefront sample
  by 9 px at the steepest tilt in a 1512 by 900 window. A pack of up to 100
  domains that a turn would shrink by more than a tenth is packed shallower for
  it, and two domains stand side by side with the project's group under them. A
  pan ends 320 map units past the cloud, or sooner where less than 120 px of it
  would stay on the canvas. With a concept selected and the map zoomed in past
  the overview, it ends where that concept would leave the free area or stand
  more than `--map-camera-focus-pan-margin` (180 map units) from the canvas
  centre. That is judged when the hand lets go, so on a zoomed or panned map a
  turn can carry the concept off the canvas and the map still stays; Fit Map
  frames it again. A window that changes size, or the agent chat opening beside the
  map, moves a zoomed or panned map only when no concept would be left on the
  canvas, and then at once, by the least that brings one 120 px inside it. A cloud
  still at its fit is fitted again for the pose that fit was made for, not the one
  it was turned to since, so a turn before the resize changes nothing. Only where
  that would leave the selected concept under a side panel is the cloud fitted as it
  stands, and later resizes keep that pose, so dragging the window's edge to and fro
  reframes the map once.
  A name that would run under a panel takes its cell's other side, and
  is moved inside the free area only when neither side fits. Reduced motion moves
  it at once. A hovered, selected or path
  dependency is lit the same way with both ends named, and the pointer presses
  exactly the cell Neural paints. One signal travels each lit axon once over `--motion-expressive`;
  reduced motion shows none and the fly-to arrives at once. Arrange again, Fit Map
  and `0` glide a turned cloud back to its rest pose and fit it; under reduced
  motion it arrives at once. The legend
  at the bottom centre names capability, element and to review, how many concepts could not be
  compared in place of a 0 to review, the two arc keys
  with a focus, and the indirect key with a selection that has indirect dependents. Pitch stays between 0.15 and 0.95 rad. After closing the detail
  panel, Fit Map leaves the retained selection and returns to the whole map. Gates:
  `tests/e2e/map/neural/`.
