---
title: Analysis modes and workflow entry points
doc_type: feature
status: current
area: map
routes: [/topology]
---

# Analysis modes and workflow entry points

#### Analysis modes + workflow entry points
- **Overview (default)** — the canvas-2D Topology map with deterministic
  project/domain/hub structure and bounded ForceAtlas2 settling: the read-first
  decision surface.
- Focus/path/health are **not separate canvases**:
  - **Focus** — enters via node click on the map (selection state); `mode=focus` deep links preserved What the focus dims recedes to `--map-ego-rest-alpha` (0.42): the node, its lines, its chip and, for a project or domain, its name, on one number (2026-09-20; before, the dim was a colour ramp of 1.37:1 and dimmed siblings drew as bright nameless circles) A name whose slot below its node falls under the floor band (the readout's corner) takes the slot above the node instead of vanishing (2026-09-20: two domains at y 741 of 806 drew nameless).
  - **Path** — enters via shift-click of 2 nodes or `mode=path` deep links. Leaving it returns to the
    camera from before the path, unless the person moved the map meanwhile; a map opened on a path shows the whole
  - **Health** — enters via the maintenance queue count chip on the view rail; `mode=health` deep links preserved

## Find what the ontology misses

What a person sees and does is in the
[map hub](README.md#find-what-the-ontology-misses); this is the evidence contract
under it. A selected concept's More menu or the active set opens the panel. Project/domain containment extends the selection scope; it does not
assert impact. The app previews the bound code folder before an explicit local
read. No Jev request, agent turn, acceptance or ontology write occurs.

If the app has no content grant for that connected source, the inspector names
the folder and opens the existing native picker on request. Cancel keeps the
refusal. The native re-preview checks the same binding digest and exact canonical
root; another folder cannot replace the binding. A matching choice returns to
the preview, and inspection still requires its separate action.

A project without a usable code folder is connected from the panel: the button shows the Git
repository around the ontology, or opens the picker, connects it to the concept's own project and
runs the check, so that one press is the agreement to read that folder. If the folder then recorded
is another one, the panel shows it and waits. Every reason the native check can stop with has its own
sentence (`src/features/gray-area/model/check-failure.ts`); a refusal without a word of its own is
said as unknown and blames no folder. A check that failed is not reopened on the way back to the map, and a scope chosen
from the panel is checked in it over the folder already agreed to.

Two signals are advisory: a production static value reference between
uniquely mapped concept files absent from the dependency graph; and a cited file
whose last commit is later than its concept document's and than a person's
review that still describes the document. A third, authored unread/unverified text
on the selected dependency path, waits for `nextReads` and does not appear yet. Existing prose may already explain a code
reference. Historical unknowns are recorded gaps with unverified current status;
removed statements are not reused from old results.

The panel lists every finding, ordered by scope proximity then signal/address.
What a person hides stays hidden for that opening, across other screens, until
they show it again or check again.
Existing graph paths are highlighted without manufacturing an edge for an import.
Comparison switches to Flat through the existing view controller so individual
elements and recorded paths remain visible, including when inspection began in
Hex. The inspector stays open; the view picker and address reflect Flat.

The import scan starts at the selected dependency scope's implementation-parent
folders. Other callers and patterns outside those folders remain unmeasured;
workspace metadata may resolve a package without expanding the scan. The native
collector binds all resolver bytes and complete bounded metadata, including
missing preferred paths and directory identity. The child scanner reads only
that immutable input through its fixed app context. There is no public snapshot
argument or new MCP write authority.

A snapshot binds the source-content fingerprint, graph digest, full Markdown
digest and exact project binding. Collection checks the version again; opening
a captured source or copying/preparing a packet rechecks it. If that check finds
changed evidence, the recovery notice is brought into view and focused, with the
reinspection action next in the keyboard order. Each candidate has its own
page, including several observations from the same concept. Each source excerpt
has real lines and a full-file SHA256. Packets carry bounded current bodies and
explicit truncation/full-read instructions. Conversation preparation only seats
an editable draft; sending and permission decisions retain their existing rules.
A localized question and its concept names lead that draft; the unchanged evidence
and request boundaries remain in the existing disclosure. Prepared drafts suppress
starting suggestions. Their topic label retires when the draft is cleared or sent,
and folded evidence survives the existing in-memory draft store. That folder-bound
store also retains the consumed prefill nonce: changing runtimes preserves edits
and cannot revive a cleared or sent request. Topic retirement uses the same
lifetime, and a prepared request for a different folder is not reseated.

The initial reader caps graph input at 500 nodes/edges, expanded scope at 40
concepts, imports at 2,000 files, code/config capture at 32 MiB and 512 KiB per file,
metadata at 12,000 entries, and native source excerpts at 16 files, 80 lines and
8 KiB per excerpt (256 KiB per full source file). Unsupported, excluded, oversized and limited work remains
unknown. Zero candidates is not proof of completeness or safety. Windows secure
reads currently refuse; map and document reading remain.
