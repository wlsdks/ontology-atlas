---
title: First run
doc_type: feature
status: current
area: product
routes: [/]
---

# First run

### First run — New and Open (2026-12-08)

The installed app's `/` with no folder offers two commands, New and Open. New leads while no
folder is known and Open once one is; a quiet line under the heading links to Merged, which
needs no folder. New asks the kind: Code, FDE or Empty. Code picks the project and confirms
`<project>/atlas` (below). FDE and Empty then ask where: the home folder (`~/Ontology Atlas/`,
no picker) or a chosen empty folder. Open is one header line (Back, the title, help, Browse,
New) over the recent folders. The folder last open leads as a Continue card (its kind, its
counts as numbers, Open drawn as the primary button) above Other folders. A row shows its kind's mark, name and kind, the path with the home
folder as `~`, its counts and last opening in one right column, and a remove mark in a fixed
column; the row itself opens. A launch that finds several folders lands there, and with none
known Open is the folder picker.
The rail's folder switcher shows the open folder, then New and Open, then the recent folders;
its New opens the same steps in one dialog (`src/widgets/new-folder/`), which closes before a
picker or the code confirm opens, so two modals never stack.

### First run — what the folder holds (2026-09-06)

Empty asks one question before writing anything, in its Holds control: Ontology (a map of a
codebase, the default), Wiki (a documents wiki), or Both. Nothing is written until a location
is pressed. The answer is written as files — the wiki's
`wiki/_template.md`, the map's starter nodes and skills — and every folder of the fixed
`atlas/` tree is made either way. Nothing is stored as a preference: `describeVaultShape`
reads the folder, so a teammate who pulls it sees the same thing. A wiki without a map lands
on `/library`, and the map view is never drawn on the way there; the opening frame names the folder rather than the map when its last read found documents and no concept. Settings › Workspace carries an add-only row, "This folder holds", whose one
chip writes the missing part's starter files; the tabs follow the files.

Under it, "Clear all concepts" takes the map back to empty after a confirm dialog. It moves
every Markdown file whose `kind:` is `project`, `domain`, `capability`, `element` or
`document` into `.ontology-atlas/removed/<UTC stamp>/` at its original relative path; each
copy is written before its original is removed, and a failure stops the run with the rest in
place. The vault README, `wiki/`, `sources/`, `planning/`, dot-folders, agent files and every
file without a `kind:` are never touched. The success toast's Undo moves that reset's files
back, skipping any path that holds a file again; the copies stay in the sidecar folder, so
they can also be put back by hand. The empty map then shows the existing first-run starter.

The starter card keeps its folder-opening action, and nothing on it unfolds in
place; it offers no bundled sample. Under the folder action one row of quiet text buttons
creates a new folder (through the folder guide) and opens the map's glossary in a
small centred dialog with the plain-view action. The terminal command is the
folder guide's last section. The card also shows the build-from-code door. Its first turn asks the agent to outline every source unit,
read the one main flow, say the outline in a few sentences and write the whole
first map in the same run, with titles in the words a teammate says aloud; a
question the agent asks carries the default it takes. Its writes, binding the
code folder and finishing the map included, apply without a card unless Ask
before every write is on. It does not launch a step-by-step popup tour. The
optional automatic folder-opening guide remains controlled in Screen settings.

Picking a code folder in the folder picker (the rail's folder switcher, the first-run Open, the
Library's Open folder) whose root holds a build manifest and no map shows the same confirm as Build
from code, with the exact `<project>/atlas` path; nothing is written until Create, which opens that
folder, goes to the map and asks a ready agent for the first map. Open as it is opens the picked
folder unchanged. A creation door's folder, a bare Git repository and a folder of Markdown open as
they are, a recent folder reopens as before, and the open map stays drawn while the picker is up.

Entering Map from another screen reveals the existing start actions for an empty
folder or concepts without relationships. These states do not mount a canvas, so
the committed start screen completes navigation instead of waiting for a draw.

Starter creation keeps a persistent failure explanation and retry action, including
when only some files were saved. Retrying preserves existing files and creates
missing starter files. The person can also leave the recovery step and keep what
was saved. The Concepts panel steps aside while creation or recovery owns the
start card, and returns to its previous state afterwards. Successful creation produces its own notification without duplicate
external-change notices.

The agent connection step opens the top-level Agents destination. It directs people
to the current tool checks instead of maintaining a separate runtime support list.

An empty Map keeps the Concepts panel out of the way until concepts exist. The
touch gesture hint appears only once the map canvas can actually be manipulated.
