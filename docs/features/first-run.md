---
title: First run
doc_type: feature
status: current
area: product
routes: [/]
---

# First run

### First run — the door (2026-12-08)

The installed app's `/` with no folder open is one screen, the door, split in two.

**The left pane (about 520px)** holds the commands:

- the mascot and "Ontology Atlas", with Settings at the end of that row (⌘, opens it too, since no rail
  stands here yet), then the headline, "Start with a folder", and a sub that says
  what Atlas is for before what a folder becomes: work handed to AI agents and its result to check,
  then your code or a customer's organization as a map shared with them. It keeps to two lines in the
  smallest window in all four languages, and names no file format; with known folders a window up to
  800px high leaves the sub out, and its lines go to the folders;
- **Open**: help over the first five recent folders, then "Show all (7)", which opens the rest in
  place: the list keeps its height and scrolls inside, so nothing under it moves, and the row then
  says "Show fewer". Atlas remembers the 20 folders last opened; a folder gone from its path takes
  no place among the five or the twenty and stays in the review below until the person removes it.
  Each row is one button on one grid: the kind's mark, the name with its kind word (two namesakes
  lead with the shortest end of their folder that tells them apart), the folder that holds it, a count and the last
  opening, or the ↵ hint and remove mark on the active row. Every count names its unit: concepts, or
  for an organization folder its documents, and its taught jobs when it has no document; "—" stands
  for a count not known yet, never 0. A path too long for its line is cut in
  its middle, its last two folders kept, three while another folder's path ends the same. In a
  narrow pane or at a larger text size the count and the age stack in one column. A folder Atlas could not check carries an amber dot on its
  mark and no warning line, so every row keeps one height. Arrow keys move
  between rows. A divider ends the records; under it one row holds the bordered
  "Open another folder…" button (⌘O) and, when some are gone, "{n} not found · Clean up",
  which opens the same review. Under that, **Open the example map** — accent link text, its
  "An online store · read only" hint beside it and announced with it, so it never reads as a
  fourth folder — opens the bundled online store sample read only
  (`DoorExampleRow`): its data chunks are fetched on the press, never before, and sent to the app,
  which holds them in memory and reads them as any folder; nothing is written to the computer:
  not to disk, IndexedDB or the recent-folder list. While it is open the folder
  chip reads "Example · Online store" with **Open my folder** (⌘O), Back leads out of it to the
  start screen (`use-back-leaves-example.ts`), the rail shows Map
  and Review, an edit shows the sample notice, and answers on Review's Unverified tab are disabled
  with the reason. A failed fetch keeps the door and says so, with Try again;
- **New**: three cards of one height, Code, FDE (customer) and Empty, pressed by 1, 2 and
  3. Code opens the system's folder window at once, then asks one question that
  names the project and shows `<project>/atlas`; cancelling the window comes back
  to the cards. Enter creates. When an agent is ready the question also names it
  and the company its reading goes to, because Create starts it; without that
  line nothing starts, and the map's start screen says the same beside its own
  button. A project that has a map goes on with it, and an `atlas` folder that
  holds something else offers the project as it is or another folder. FDE and
  Empty then ask where in the pane: the home folder (`~/Ontology Atlas/`, no
  picker) or a chosen empty folder, with Empty's Holds choice above; one that
  holds documents opens as it was, and a notice says that nothing was created;
  where FDE was chosen, the first screen leads on with that, and a map stays one
  press away. A code
  folder chosen for a map gets the question Code asks, for `<project>/atlas`. Back
  and Escape return focus to the card that led there. The cards carry no
  separate Preview: the creation step's stage plays what the starter makes. In a pane
  narrow for its text size they lie as three rows;
- Work, with how many tasks were handed to agents, only while there are any (`StartedWorksLine`);
- Changes, which needs no folder, and one trust sentence.

On a first run Browse is whole in the smallest window at every text size: a window short for its
text drops the line under it, and the pane's foot stands after the rest
instead of being held over it. With known folders the foot stands still and only their rows give way to a short
window: they scroll and fade at the edge that hides more, but three of them, or all where there are fewer, always
stay whole in a window up to 800px high, and New stays in sight under them. Where even that is too tall, the pane scrolls above the foot and fades too.

**The right stage** draws the active row's last map as domain islands: the
project hexagon at the centre, each domain on a disc sized by how many concepts
it holds, its capabilities and elements in a spiral round it, and the concepts
the picture did not keep stippled on the disc. Discs pack round the hub near the
domains they relate to; relations between domains are bridges, and when every
disc touches the hub, spokes join them to it. A legend counts each kind, and a
large folder says how much of it is drawn ("200 of 606 drawn"). Pointing at
another row, or focusing it, swaps the map: the old islands draw back into the
hub while the new ones travel out of it and their members bloom; the hub never
moves. An organization folder has no map here: it shows its hub with one plain dot and name for each
taught job, by name (with 13 or more, 11 names and "and 2 more"), and its documents as one counted
disc at the left. One with neither says "No job taught yet · Open the folder to teach the first one".
A code folder keeps its map even when jobs were taught in it. A folder with no concepts shows the
hub and three dashed places; one
Atlas could not reach, a dashed hub and "Couldn't reach this folder · opening it
checks again", which clears once the folder answers. Every island keeps a name,
shortened with an ellipsis where a whole one does not fit, and stands in the language of the interface
where the map writes one (`display_<locale>`), else as its title. The light walks the
relations three times and the picture breathes in and out once, then rests. Under
reduced motion the new map crossfades over the old.

The picture comes from the folder's recent record (decisions
`docs/records/decisions/2026-12-08-door-map-stage-ac0460f3-1745-4696-ae7b-4a80410ee467.md`
and `docs/records/decisions/2026-12-09-door-map-picture-format-2-18530133-a0b5-4807-9348-9282bf0f2e48.md`).
The names of up to 12 taught jobs, at most 40 characters each, are kept beside it; an organization
folder's record from before they were kept shows "3 taught jobs" until the door has read the folder
once more. The picture is written with the counts at each read: at most 200 concepts shared in
turns across the 24 largest domains first, so each island draws some, 300
relations and each domain's total. The writer keeps it under 4 KB, shortening
names, then dropping relations, when titles run long. It is dropped when the folder leaves the list. A record
from before it shows the legend's kinds, a dimmed placeholder and a note that
the map shows after one more opening, never an error. While the door waits, listed folders without a picture are read in the background, one at a time, frontmatter only, and only folders the app already holds a grant for (at most 2,000 documents or 8 MB each; a larger one keeps its placeholder), so each row's map appears without an opening. A re-pick whose read is cut short keeps the last picture. Such a record names no last-map date. While the
list is still checking which folders open, or when every known folder is gone,
the stage is a bare plate, never the first-run example. The picture follows the
folder while it is open: a rename or move rewrites it when it changes.

**On a true first run**, with no folder known, Open comes above New here too: "Open a repository or
folder…" is the one light button, a line under it says that an agent can be given work right away
and that opening alone creates nothing in the folder, and the example link follows. The stage shows a marked example map building itself, one of five with
shapes of their own (a sales-data pipeline, a client's logistics teams as islands,
an admin console's deep tree, a match server's hub and satellites, an online shop's
two centres), each grown in its shape's order and at rest within about 4 s; a
launch never repeats the example the last one drew. Once FDE is chosen, the stage shows the
example of an organization folder instead: three sentences from a note and a
mail, each with who said it and when, led to the type of document that records
it, above a legend of the seven document types.

The rail's folder switcher shows the open folder, then New and Open, then the recent folders by the
same rules (five, then Show all; paths cut in the middle; a customer folder counted in its own things);
its New opens the same steps in one dialog (`src/widgets/new-folder/`), which closes before a
picker or the code confirm opens, so two modals never stack.

### First run — what the folder holds (2026-09-06)

Empty asks one question before writing anything, in its Holds control: Ontology (a map of a
codebase, the default), Wiki (a documents wiki), or Both. Nothing is written until a location
is pressed. The answer is written as files — the wiki's
`wiki/_template.md`, the map's starter nodes and skills — and every folder of the fixed
`atlas/` tree is made either way. Nothing is stored as a preference: Rust reads the
folder's shape from its files (`contents.rs`), so a teammate who pulls it sees the same thing. A wiki without a map lands
on `/library`, and the map view is never drawn on the way there; the opening frame names the folder rather than the map when its last read found documents and no concept. Settings › Workspace carries an add-only row, "This folder holds", whose one
chip writes the missing part's starter files; the tabs follow the files.

Under it, "Clear all concepts" takes the map back to empty after a confirm dialog. It moves
every Markdown file whose `kind:` is `project`, `domain`, `capability`, `element` or
`document` into `.ontology-atlas/removed/<UTC stamp>/` at its original relative path; each
copy is written before its original is removed, and a failure stops the run with the rest in
place. The vault README, `wiki/`, `sources/`, `planning/`, dot-folders, agent files and every
file without a `kind:` are never touched. The success toast offers Undo, and the same
Settings row keeps it until it is used or the next clear, across a restart: it is read from the
newest folder under `removed/`. Only what a clear can move is offered and put back, so a file that
came with a shared folder (an agent's instructions, a folder dated ahead) is passed over. A clear
that stopped partway goes on in its folder when pressed again, so one Undo covers both. Undo moves
that clear's files back, skipping any path that holds a file again; one that cannot come back does
not stop the rest, and the message counts both. Those copies stay in the sidecar folder. The empty map then shows its start screen.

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
folder guide opens only on a press.

What a picked folder is comes from its contents, never from a folder name or a README alone
(`src-tauri/crates/folder-answers/src/picked_folder.rs`). A map is a folder whose notes say so in
their frontmatter (a map kind, the vault README's kind, or one of the organization document types) or that holds the
app's records; in a code folder an `atlas/` with nothing in it, hidden files included, is one waiting for its first note. It is
the picked folder itself, else its `atlas/`, else its `docs/ontology/`, and the
screen says when the one inside opened. A project further down answers for itself: a repository
called `atlas`, or a package of a monorepo with its own map, is not the map of the folder above. A
door that makes a wiki or an organization writes in the folder picked, whatever map stands inside. Every screen calls a map by its project's name.
A folder is code when its root holds a build file or it has more source files than notes (the README on top is none of them), its own
`docs/`, a wiki's `sources/`, hidden, dependency and build folders left out. A map kept anywhere else is not looked for;
picking that folder opens it.

Picking a code folder with no map in the folder picker (the rail's folder switcher, the first-run
Open, the Library's Open folder) opens it as it is, asks nothing and writes nothing, and its first
screen is Work (`landingOfFolder`), where a task is handed out; a person who goes to the Map from
there stays on it, also where sample notes in the code name a kind. Where a map stands under another
name (`docs-map`), which may be a sample, the confirm comes first and offers it. On the Map, **Build the map**, **make it
by hand** and N show the same confirm as Build from code, with the
exact `<project>/atlas` path; nothing is written until Create, which opens that folder, goes to the
map and asks a ready agent for the first map; by hand and N name no agent, send nothing and open the
form for the first concept. The confirm says so where an agent at work in the open conversation stops with it. The
`.ontology-atlas/` that a talk leaves beside code makes no map of it. Code without Git also opens on
Work, which names it as no Git repository. A project and the map made in it count as one folder where a
launch decides whether to ask. Where `atlas/` already holds other files no map is
made among them: the press then sends the request at once and the map is made in the folder itself.
The Code card asks the same question for the folder chosen there, and offers to open it as it is. Build from code continues in a map the project already has, in either place. A
creation door's folder, a bare Git repository and a folder of Markdown open as they are, a recent folder reopens as before, and the open map stays drawn while the picker is up.

Entering Map from another screen reveals the existing start actions for an empty
folder or concepts without relationships. These states do not mount a canvas, so
the committed start screen completes navigation instead of waiting for a draw.

The Map before its first concept is one screen (`src/widgets/map-start`), not a list of steps. It draws
the folder's own work in the Map's hand on the Map's ground: the project's name in the middle, a
plain dot for each folder of source (or of documents), and what holds it. Rust lists at most twelve
folders by name (`read_project_outline`, `crates/folder-answers/src/project_outline.rs`): one that
holds more than half of the files is opened, and while fewer than six stand the fullest that divides
is opened too. No file is opened and nothing is kept. A dot is a folder and is never called a concept.

Under it stand one sentence and one press, by where the first map stands:

- an agent is ready: **Build the map** sends the first-map request, at once or, for code opened itself, after the question above, and the line below says
  what leaves the computer and where the map is saved;
- none is ready: **Set up Claude** opens the conversation's setup with its sheet, and the request can
  be copied for an agent in a terminal (for code opened itself, the first press asks the question above, and Copy
  is pressed again in the new map); where an API key or a local model answers in the conversation,
  the press opens Claude and its sheet on Agent setup instead. For code whose project was opened, one
  more line, "No agent yet? See what agents would read here", opens Harness, which reads the
  project's agent files with no agent and no concept;
- Claude is being installed or waits for the browser sign-in and the conversation does not show it: the
  screen says which, and **Show the setup** leads to where it stands; a setup started in another window, or
  before a reload, is not known here;
- it is building: the folder of the file being read is the bright one with the file's name, folders
  already read stay brighter, and **Stop** ends it. A visit to another screen changes none of this;
- it waits for an answer, was stopped, or ended without a map: the screen says which, with the way on.

Only the turn that makes the first map reads as building; a question asked on an empty folder does
not. **Build it yourself** opens the create card on Project in every state with nothing running. Code
is never counted as documents, and Atlas's own README is not one either; documents that may be a
customer organization's carry the offer to use the folder as one. An empty folder starts with a
project, or with choosing a code folder. While nothing runs, one light travels from a folder to the
project now and then, and sleeps after half a minute without a hand on the screen; none does once a
first map ended without a concept. Reduced motion draws neither it nor the arrival.

A folder that cannot be written is not named here; the refusal shows when the first file is written.

An empty Map keeps the Concepts panel out of the way until concepts exist. The
touch gesture hint appears only once the map canvas can actually be manipulated.
