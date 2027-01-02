---
title: Automations
doc_type: feature
status: current
area: automations
routes: [/automations]
---

# Automations

### `/automations` — Schedules and their results

A wiki folder's rail carries an Automations tile; a codebase folder's rail, an organization
folder's, whose automations do not run yet, and the rail with no folder open do not. There the page opens by address, with `g u`, from
Settings › Folder › Automations and from a run's doors, and no rail tile is active on it. A
running or unseen scheduled run rings the tile; on a rail without one it brings the tile
back, with its ring or count, until the run settles and its result is read.

The installed app keeps Ontology and Documents in separate tabs. A folder with a wiki or its
sources and no concept opens on Documents, any other on Ontology, and a tab the person chose is kept on coming back. A lane with schedules is one
table panel, a run history under it and the three facts after that. Every schedule row has one
height and never unfolds: the name with its state (Scheduled, Paused, Off on this Mac, Running),
the cadence with the next run under it, the latest result with its one-sentence summary (cut to
one line, the full sentence on hover; a run that found no agent says only that) and its time, and at the right end **Run now** and a `…`
menu holding Edit, Pause or Resume, and Remove. The menu opens above its trigger, right edges
aligned. Remove asks under the row before it removes, and focus returns to the menu's button
when the question is cancelled. Pressing a row, or Enter on it, selects it: the run history then
reads "Run history · <name>", shows only that schedule's runs, and a **Show all** chip clears the
selection. The row's own buttons never select it. With nothing selected the history shows every
run of the lane. While a lane has no schedule the page
asks one question, "Choose what to set up", over a row for each thing the lane can run:
Recheck concepts whose code changed, Propose one ontology improvement and Check the map by fixed
rules on Ontology; Check sources against the wiki and Import from a connected service on Documents.
A row is a button as wide as the page: the block's own name and sentence, and at its right whether a
run uses an agent and what it changes in the folder, both read from the chain the row starts on.
With no agent on the computer the rows stay and say "Needs an agent". Outside a Git repository the
recheck says it works only in one and cannot be pressed. Pressing a row opens the builder on that
block. Runs of schedules since removed stay listed below, with their Undo. There is no other button: **New automation** joins the header bar once one automation
exists. Saving the first one fades the rows into the list while the new row rises. The header bar starts at the page
gutter like every destination's; the body wears the 960px column centred at every width, as Agents does.
Without a folder, the installed app opens a folder in place.
Cancelling a new schedule, or pressing Escape in the builder, returns without writing, with
keyboard focus on the row that opened it in an empty lane, else on the header action.

**New automation** and Edit open one builder in place of the list, in the same column: three
blocks joined left to right, **When → Do → Then**. When is On a schedule; Do is Check sources
against the wiki, Import from a connected service, Recheck concepts whose code changed,
Propose one ontology improvement or Check the map by fixed rules; Then is List it in Run history
(List it in Review after the map check, whose findings go there), Write wiki drafts or Mark
concepts still accurate. A new automation takes its Do block's name, an import the service's.
Folders carry the Wiki's words (Wiki pages, Sources), a path only beside a folder inside them; no
other folder is offered, since a run reads nothing there.
Saved answers are not offered, since the Wiki reviews them on their own and a run judges none; a
stored automation that names them keeps them ticked and the builder says it has no page to check. Pressing a block shows, at the column's right inset, its settings (cadence,
folders, service with scope and query and the folders an import writes into, concepts per run,
focus) with **Change block**, or the slot's blocks to pick from; a Then block shows its slot's
blocks at once. An import saved with several services names each one and lists the extra ones
read-only, keeping them as saved. The tab picks only the
default chain: Ontology starts on Propose one ontology improvement → List it in Run history, every
six hours; Documents on Check sources → List it in Run history, every hour. Under the chain one
sentence, **What will happen**, says the cadence, what a run reads and writes and what it never
writes, with the agent-run cost under it; for a new source check it adds that saving starts a
run at once, or at its next due time while another run holds the turn. Only six chains save,
the ones the runner executes; a Then that cannot follow its Do breaks the connector between them,
names both blocks and disables saving, keeping every other pick. A recheck outside a Git
repository says so on the same line and cannot save. An edit that changes the Do block says it
changes what the automation does. Saving a chain of the other tab's kind moves to that tab,
where its row arrives. A chain that needs the agent while none is ready says its runs
stop until one is signed in, with **Open Agents**, and still saves. While the automation runs a
light travels its connectors and the builder says saved changes apply from the next run; after a
failed run it says so with a press into its run history. A chain saves the same record, field
for field, that the schedule forms saved, so an unchanged automation keeps this Mac's allow.
Decision: `docs/records/decisions/2026-12-03-automation-block-chain-*.md`.

Saving an edit keeps the automation's id and its run history and recomputes its next run. When the
edit lets the schedule do more than this Mac allowed (run more often or on more days, read or
write somewhere new, or rewrite a stale page instead of marking it), the press reads "Allow and
save" above a line saying so, and saving allows the new version on this Mac. The allowance
moves to the new version as the save starts, so the old version cannot start a run while the
file is written, and it moves back if the save fails. A pass checks the allowance again just
before its agent turn, and does not start the turn for a version this Mac no longer allows.

A missing schedule file is a valid empty collection and offers the rows of an empty lane.
A schedule in `rounds.json` of a kind only a newer Atlas knows is neither shown nor run: the others run,
every save keeps its record as it was, and both tabs say how many such schedules the folder holds.
Unreadable or malformed files remain protected from overwrite; when Atlas cannot read
`.ontology-atlas/rounds.json`, as after the folder moved, the screen names that file and asks
to check the folder is where Atlas opened it, instead of asking for the file to be fixed.
Switching lanes temporarily disables the previous lane's create action until navigation
commits. A link that names a schedule (`?round=<id>`) selects that schedule's row.

A document schedule is a rule for the Library on this Mac: what to check, how often, and what it
may write. One that uses no agent runs by the clock while Atlas is open; one that may ask the
person's Claude Code starts only on **Run now**, and Atlas does not tell when its time comes. **Pages still match their sources** hashes
every cited source and runs the page check with no agent turn. Limited to folders, it counts a
page when the page, or a source it cites, is inside one. When a page went stale it either
marks it or spends one agent turn redrafting only the stale sources, and the new page waits as
a draft. **Documents from a service** is one agent turn per pass through one attached connector:
re-read what the service sent, bring in what is new (capped), and redraft the pages that
changed. Registration is the builder, whose primary press reads **Allow and schedule**, or **Allow and save** where an agent is used, under the
sentence of what a run will do and the daily agent-turn bill in words; during a pass that standing scope answers
every permission request and refuses anything outside `sources/` and draft `wiki/` pages,
naming the refusal in the run. Schedules live in `.ontology-atlas/rounds.json` and their runs
in `.ontology-atlas/rounds-ledger.jsonl`. Decision:
`docs/records/decisions/2026-09-17-library-rounds-standing-scope-*.md`.

Each lane owns its run history, drawn below the schedule list once a pass of that lane has run.
The Ontology lane lists its runs newest first, each naming its schedule while nothing is
selected, with its result, the pages to review and, when the agent used or was refused a tool,
a **Tool activity** button that opens the record in a centred dialog; a long history shows ten
runs at a time with a button for the next ten. The Documents lane draws the ledger of passes on
a time axis, newest first,
with columns for time, schedule and result. A held pass is one quiet line; a pass that found a
stale page, wrote, refused or failed is a card. A stale one leads with the cause: the changed
source by name, then the pages resting on it, grouped by source when several changed. A page
opens in the Wiki, a source in the Wiki's Sources. The newest run of a schedule also offers
**Write again in Wiki**, which opens the Sources overview, where the agent request is. A run
that found no page to judge says so instead of "No changes", and the run a save starts reads
"first run after saving", not "run manually". A pass
in flight stands at the top while it runs. Sleep gaps stay out until the person ticks the
checkbox that counts them, which appears only when a gap was recorded. Before any document
pass has run, or with only sleep gaps recorded, nothing is drawn: the schedule list already
says nothing has run. A selected schedule that has not run yet says so under the heading.
The retired Library address
`/library/?tab=rounds` replaces itself with `/automations/?kind=documents`, keeping `round`.
Decision: `docs/records/decisions/2026-11-14-automations-own-run-records-*.md`.

A failed run states what stopped it and what to do next, on its row and in the history,
and a run that found no agent links to Agents. A run whose result or next time could not be
written still moves the schedule on; its row marks the result "Not recorded" and the run
history says which file refused the write.

Times follow this Mac's wall clock: a run falls on the first minute the clock reads the
cadence's grid, and a next run computed in another time zone moves to this one's grid and is
saved there. When the clocks go forward, a time the clock skips runs at the first minute after
the jump, so a 24-hour schedule still runs on the day whose midnight does not exist. When they
go back, a time the clock shows twice runs both times, so an hourly schedule runs at both
01:00s. A missed run of a schedule that uses no agent catches up once, never before the folder has been
read. On macOS the clock
keeps running while the window is hidden or minimized (`backgroundThrottling` in
`src-tauri/tauri.conf.json`), so a round due then runs then. Resuming a
schedule whose time passed while it was paused runs it at the next boundary, not as a
catch-up. A round paused or removed while it waited behind another pass does not run.
While an answer is on its way into one of the folder's documents, the clock starts no
round, since what it wrote would join that answer's Undo. A round due meanwhile stays due,
starts as the answer ends and is not named a missed run; Run now does not wait.

Every running schedule, the map check included, stops when it is paused or removed, when its
permission on this Mac is taken back, and when its folder is left. Its history line says stopped, in
its own folder; a run stopped by leaving the folder before its agent was asked stays due there and
runs when the folder is next open, and the next folder's schedules start as soon as the turn is free.

A run is paid for once. Right before its agent is asked, the run's id and the schedule's next due time
go to `rounds.json` in one write, and no agent is asked when that write is refused or another copy of
Atlas made it first. From then on the run is spent: closing Atlas, reloading it or leaving the folder
does not run it again by itself. A run that Atlas closed in the middle of gets one line when the
folder next opens, at the time it started: Atlas closed before it finished, the pages it may already
have changed stand as they are, and Run now runs it again. A run that asks no agent takes no mark, so
it stays due (`src/views/library/lib/rounds/run-claim.ts`). `rounds.json`, the map
check's schedule and the run history are each written over the version they were read from, so two
copies of the app on one folder keep each other's changes.

An ontology check stays read-only: it may inspect evidence and propose changes, never write
concepts, relations, files, or meaning receipts. An Atlas write the agent asks for during a
pass is refused at once and named in the run's tool activity.

A recheck is the chain Recheck concepts whose code changed → Mark concepts still accurate. An
edit that changes an automation's Do block asks this Mac to allow it again. A recheck needs the
folder to be in a Git repository; outside one the builder says so and cannot save. Each run first asks Git whether it may commit: with no commit yet, a
detached `HEAD`, a merge, rebase, cherry-pick, revert or bisect in progress, it holds with no agent turn, and the run says which of
these it was and what to do (`failures.git-*`), never Git's own words. With the remote's
recorded default branch checked out it commits on the local branch `atlas/recheck`, without a
checkout ([`change-briefing.md`](change-briefing.md)); with no remote, or none
recorded, on the checked-out branch. It then takes the concepts whose cited code
changed after their document (the rule `validate_vault` uses, every kind), longest-waiting
document first, up to its "Concepts per run" (1 to 25, default 10) and 200 kB of documents
and diffs; the rest wait for the next run. Cited files are looked for where Review looks for them: in
the repository of the code folder connected for the concept's project, else around this folder. It skips a concept whose document or moved file
has uncommitted changes, one raised with `review_state: human_decides`, and one it left "Not
decided" before whose document and files have not changed since. A concept citing a path the
code reader refuses is listed "Not decided" and nothing of it is sent. One read-only agent
turn reads each document with the diff of its moved files from the document's commit, cut at
400 lines; for a cut diff the agent must read the file through `analyze_repo_structure`
`sourceReads`, or its "still accurate" is not taken. The agent answers in one JSON block;
Atlas, never the agent, writes `evidence_checked: <HEAD at the start>` into each document the
agent calls still accurate, only when the result differs from the document by that one
line, and commits exactly those documents (`docs: recheck N concepts against the code`,
slugs by outcome in the body) while `HEAD` is still the start commit. While another change of
Atlas in the repository goes first, the run asks for its commit again. Atlas never pushes. A
document is dated by the first commit at which it held its present bytes, so the mark's
commit makes the concept current and a revert or restore makes it stale again. "Out of date"
and "cannot tell" change nothing and keep the concept stale. A reply Atlas cannot read, a
moved `HEAD`, Stop, or no ready agent changes no document. The commit and its undo are Atlas's
own, so neither starts a Git hook, the person's or the repository's, nor a signing program only
the repository names. Where Git has no name or email for the commit, or commits are signed and
the repository names the program, the run is held before any agent turn and the page says what
is missing; a missing name and email are asked for under the newest run they held, and under an
undo they held, which then goes on. When Git refuses the commit (the person's signing program, for example), Atlas puts
back each document that still holds what it wrote, names one a person changed since, keeps the
new text under `.ontology-atlas/undone/<run>/`, and holds the schedule's clock runs until a
**Run now** commits. A run interrupted between writing and
committing is put back the next time the folder opens. The run history states what the run
sent, what waits and what it skipped; **View results** opens a centred dialog listing each
concept by outcome with its reason and the files sent, **Undo this concept** and **Undo this
run**, each committing the documents' earlier text and leaving one changed since. A recheck
that came with the folder never runs here and has no allow press: its row says to remove it
and schedule your own. On the map's hex view, the evidence line counts the capabilities that
are current because of a mark naming a commit the repository has. Document rounds
keep their previously approved Library scope, and a page they write lands only as a draft,
judged as the agent's edit tool applies the write and against the page as the pass's earlier
writes left it, under whatever letter case or Unicode form the path is spelled in. A page whose
check is not back within five seconds is refused, and so is an edit that names a wiki page beside
another file. A write to a
spelling that differs from an existing page only in case or Unicode form is refused, and so is
a page whose frontmatter writes a key twice. A pass knows the pages under `wiki/` from the files
on disk when it starts, not from the folder's last scan. It never writes over a file that
carries `kind:`, wherever it is filed, and never writes through a symbolic link or into a folder
it did not find as a real folder when it started. After the agent's turn, Atlas reads back every
page the pass wrote. A page that no longer holds what the pass's own write left changed after
the pass wrote it: Atlas leaves it as it is and says so, and if the page no longer reads as a
draft, the run fails and names it. A page that still holds the pass's own text but does not
read `status: draft`, repeats a frontmatter key, carries `kind:` (quoted too, and on any line
a reader reads as frontmatter), or adds, changes or removes a
`describes:` or `relation_notes:` it found (a pass carries a page's links to concepts unchanged)
is put back
as the pass found it, or removed if the pass created it. Atlas first saves the text it takes out
under `.ontology-atlas/undone/`, and names that copy in the run, which is marked failed with a
sentence naming the page and the reason.
Both execute locally while the app has the folder open; this redesign does not add a background
service.

A schedule runs, by the clock or by Run now, only when the folder has it on and this Mac
allowed it exactly as it now reads: its kind, cadence, places, focus or query, what it
does to a stale page, and its cap. `rounds.json` travels with the folder, so a clone can
arrive with a round switched on; such a round, or one the folder changed since, shows
"Off on this Mac" on its row and, in a full-width strip always open under that row, its whole
definition in words and one press that allows it; Run now waits until then. A recheck is the
exception above: a folder cannot hand this Mac a schedule that commits. One allowed here before Atlas came to do
more in a recheck is off until it is allowed again, and its strip says what is new (`isAllowedForLess`,
`src/entities/library-round/model/round-record.ts`). Saving,
editing or resuming a schedule here allows it, pausing keeps the allowance, and removing
forgets it.

The nightly map check is the chain Check the map by fixed rules → List it in Review
(`src/views/automations/ui/map-check/`). The tool that decides it is Rust's `run_map_check`: fixed
rules over the concepts, their files and Git, with no agent, no AI and no document write. Picking the
block on a new automation sets every day at 03:00 unless the cadence was already changed, and
`?start=map-check`, the address To recheck's **Schedule the nightly check** opens, shows the builder
on this chain. It saves outside a Git repository too; its row then says nothing could be compared.
Cited files are looked for in the repository of the project's connected code folder, else around this
folder; a connected folder that cannot be read counts as not compared, never as files that are gone.

Its row reads the outcome in one word with the time, and a full-width strip always open under the row
says the whole result, so a state changes the words and never the row's height or place: not run yet,
waiting for a busy computer, checking, how many concepts were compared with what is new and what this
check found in all, how many of those Review's count leaves out because their code did not change, then one sentence for each thing left out (concepts that could not be compared,
folders that were not read, a folder with no code, more than 5,000 findings, another branch). A
run that was stopped, ran over five minutes, could compare no concept (with the next step under it: Link a code file, a draft in the map's
conversation, when no concept names one, else Open Git, since only committed documents and code are
compared; in a clone that holds only part of the history, that this is why, and the command that brings the rest), had no Git, or could not read
the folder, ask Git or save its result says which, and never that nothing is due; none of these
replaces the last finished check. A finding is new when the last finished check did not list it and
either compared its concept or ended before its change. One in a concept that check left out, with no
later change, is listed without the mark. The sentence says Atlas cannot say which findings are new
when the check before could not be read or kept only part of what it found, or when nothing is known
to be new and that check was given only part of the folder. The numbers are the check's own, named as
"this check": To review also counts what changed since. **Open Review** shows once a check found
something. Stop is on the run card above the list and on the rail's card, as for every run. The runs join the lane's run history, and
the rail's card and count appear only for a check that found something new.

The schedule is `.ontology-atlas/map-check-schedule.json`, kept apart from `rounds.json` so an older
app never meets a kind it cannot read; a file Atlas cannot read is named in one line above the list
and the other schedules go on. The last finished check is `.ontology-atlas/map-check-result.json`,
replaced whole, and each run adds a line to `rounds-ledger.jsonl`. A result a newer Atlas wrote is
kept: the check says it does not count and why, and To recheck says the result cannot be read here. The
run history says how many lines of the folder's history a newer Atlas wrote and how many are damaged,
counted over every schedule, and sleep gaps and undo lines count too. With either, a schedule that shows
no run says that one may be missing, never "No runs yet". It follows the same allowance as
every schedule above.

A due check waits while the computer is busy. One due for a day no longer waits for the load, but still
for the first two minutes after the app opens and while memory is short.

### `/automations` in an organization folder — block automations, not run yet

An organization folder has no code and no ontology for the schedules above to check, so its
Automations page, which its rail has no tile for until they run, is a screen of its own (`src/views/automations/ui/organization/`); every other
folder, and one still opening, keeps the screen above unchanged. One sentence at the top says
what an automation is for. With automation files in the folder, the left column lists them by
title (`In this folder` with the count), a file the judge refuses by its name with a *Cannot be
read* tag; past the listing cap the rest are counted under the list. The chosen automation is
drawn as its chain of blocks on a grid, left to right in the layer order Rust gives, each block
naming its kind and what it does; a Branch names its *Yes* and *No* and a For each its *Each* and
*After* inside the block, beside where each way leaves, and lines run only through the gaps
between columns and rows, so a line never crosses a block or a word. A chain wider than the
column narrows its blocks until every column is in sight, and scrolls inside its frame, the cut
side fading, only below the narrowest block; a block grows with the app's text size. Under it one sentence, composed from the
sentence parts Rust gives, names the start, what is read, each AI step, each way of each branch
and each thing made or sent, in the person's language. Beside the file's path, **Open the
file to edit it** opens it in the document editor, and **Remove** deletes it after a question,
with Undo while nothing has taken its place; confirming removes only the file as it stood when
the question opened. The last file added or removed stays undoable on the page after the toast,
also after leaving, until it is undone, replaced, closed, or its file is no longer what was left. There is no editing of the blocks themselves here
yet. The chosen automation and the page's place wait for the person's return. A refused file shows each refusal with
the block and field it names, and its neighbours still draw. A folder with no automation yet
shows the six ready-made ones as the same rows an empty lane above shows, each with its sentence
and, at its right, that it is saved as a plan that does not run yet. Pressing a row writes that file to `automations/<name>.md`: the page sends only the name and
the app's language, Rust holds the text, and a file already there is kept and the add refused
with that said under the row. The toast after an add offers Undo, which removes the file
only while it still is what was added, and the new one is chosen. A folder with automations
keeps the ready-made ones it does not hold under its own list, as small chains. With the app in Korean the six are the Korean files (titles,
questions, AI step names and instructions in Korean); every other language reads the English
ones. One line says that Atlas does not run automations yet; there is no Run, switch or
schedule on this screen.

### The automation file

Block automations ([the plan](../specs/2026-12-05-block-automations.md)) are files: `automations/<name>.md`
at the root of the opened folder, in an organization folder and in a codebase folder alike. The
codebase folder keeps them there too, not under `.ontology-atlas/`, because that folder is this
computer's state and ignored by Git, and an automation is shared and reviewed like any other
file. It carries no `kind:`, so its page asks for none, and one it does carry makes no map of the
folder. The crate `automation-flow` reads and judges them, and the app's `list_automations` lists
them; `ready_made_automations` answers the six ready-made files of an organization folder in
the language of the app's locale, built into the app and judged the same way (none yet for a
codebase folder), and `add_ready_made_automation` writes one of them by name through the
person's create-only writer.
Only the organization folder's screen shows them, on a button that says the plan does not run yet; the codebase folder's schedules above are
unchanged.

The frontmatter holds `title`, `blocks` and `lines`. Each block has an `id` (a short lowercase
word), a `kind` (`start`, `read`, `branch`, `for-each`, `ai-step`, `make`, `ask-me`, `connect`),
its choice (`when`, `what`, `test`, `action`) and that choice's fields. A line is written
`from -> to`; a branch leaves by `from.yes` or `from.no`, a For each by `from.body` (run once per
item) or `from.after`. A field that uses an earlier block's result picks it as `${id}`, and that
form is the only thing read inside a field. The body holds each AI step's instruction under a
`## <id>` heading. The file holds no canvas positions, no on or off switch, and no allow for
sends: the first is computed and the other two belong to a person and a computer.

```markdown
---
title: A follow-up on a promise
blocks:
  - id: due
    kind: start
    when: promise-nears-due
    days: 2
  - id: record
    kind: read
    what: record-around
  - id: reminder
    kind: ai-step
    title: Write a short reminder
    result: text
  - id: ask
    kind: ask-me
    question: Send this reminder to the project channel?
  - id: post
    kind: connect
    action: send
    service: team chat
    to: "#project"
    text: ${reminder}
lines:
  - due -> record
  - record -> reminder
  - reminder -> ask
  - ask -> post
---

## reminder

A promise is due in two days. Write a short, friendly reminder to the person who made it.
```

#### How a run goes

The judge checks a file against this reading of a run; a later runner keeps to it.

- **Fan-out.** A block with several lines leaving it by the same exit runs all of them, in
  any order; nothing waits on a sibling.
- **A join.** A block several lines reach runs once, after every block before it that runs
  this time has finished. It runs when at least one line into it fires; a block whose every
  way in was not taken does not run.
- **A branch** fires its `yes` lines or its `no` lines, never both.
- **A For each** runs its `body` lines once per item, up to its `cap`, and its `after` lines
  once when the items are done; for an empty list only `after` fires.
- **Ask me** waits. A "yes" fires its lines; a "no", or no answer, ends that way: nothing
  after the Ask me runs on this way, and an unanswered question is never a yes.
- **A pick** (`${id}`) is accepted only when the picked block has surely finished whenever
  the picking block runs: the picked block leads to the picking one, and either every way
  from the Start to the picking block passes the picked one, or the choices that decide
  whether the picking block runs (a branch's `yes` or `no`, a For each's `body`, an Ask me's
  yes) also bring the picked block to run. So a block both ways of a branch reach can be
  picked after the join, and a block that only runs after an Ask me cannot be picked by a
  block that another way reaches without asking.
- **A Make or a send asks first** only when every way to it passes an Ask me.

#### Everything a file may hold

The frontmatter holds exactly `title`, `blocks` and `lines`; any other top-level key is
refused, so a key a later version adds (`version`, say) is refused by an older build instead of
being ignored. One YAML document only; no anchors, aliases or repeated keys; nesting at most four
deep. Every block holds `id` and `kind` and only the fields of its choice below; any other field
is refused.

- **`id`**: a lowercase word of letters, digits and single hyphens, starting with a letter, at
  most 32 characters, unique in the file.
- **`start`**, `when`:
  - `at-set-times`, with `every`: `hour`; `day` or `weekday` with `at` (`HH:MM`, 24-hour);
    `week` with `on` (`monday` … `sunday`) and `at`.
  - `by-hand`.
  - `automation-finished` or `fetch-found-new`, with `automation`: another file's name
    (a word, at most 64 characters).
  - Organization folder only: `source-arrives`, `promise-nears-due` with `days` (1 to 30),
    `accounts-differ`, `measure-moves-away`.
  - Codebase folder only: `commit-lands` with `branch` (a Git branch name, never starting
    with `-`), `concept-code-changed`, `path-changes` with `path`.
- **`read`**, `what`:
  - `named-file` with `file`, `fetched` with `from` (one pick of a `connect` fetch).
  - Organization folder only: `new-sources`, `record-around`, `process` with `process`,
    `goal-measures` with `goal`.
  - Codebase folder only: `changed-files`, `changed-concepts`, `concept-and-neighbours`
    with `concept`, `wiki-documents`.
- **`branch`**, `test`, each with `subject` (one pick):
  - `list-empty`; `list-longer-than` with `count` (0 to 1,000,000); `differs-from-record`;
    `past-due`; `text-holds` with `word`.
  - Codebase folder only: `concept-stale`, `check-failed`.
- **`for-each`**: `over` (one pick of a list) and `cap` (1 to 100).
- **`ai-step`**: `title`, `result` (`text` or `list`), an optional `bot` (a name), and its
  instruction under `## <id>` in the body. A section must close every code fence it opens.
- **`make`**, `what`, each with `content`:
  - `markdown-file` with `folder` and `name`, below.
  - Organization folder only: `deliverable-draft` with `title`, `record-proposals`,
    `today-line`.
  - Codebase folder only: `review-proposal`, `accurate-stamp`, `wiki-draft` with `title`.
- **`ask-me`**: `question`.
- **`connect`**, `action`:
  - `fetch` with `service` and `from`.
  - `send` with `service`, `to` and `text`.
  - `send-to-address` with `connection` and `text`.
  - A send may add `tries` (0 to 5, default 0).

**Text and picks.** `content`, `text`, `question` and a Make's `title` and `name` are text in
which `${id}` picks an earlier block's result; `${` always opens a pick. Every other field is
typed whole, and a `${` there is refused rather than kept as text: `id`, the choice words,
`folder`, `path`, `file`, `process`, `goal`, `concept`, `branch`, `word`, `bot`, `automation`,
an AI step's `title`, and a send's or fetch's `service`, `to`, `connection` and `from`. A pick
must name a block that leaves a result: a Read (a list, but a text for `process` and
`named-file`), a fetch (a list), an AI step (its `result`), a For each (the item it is on) or a
Make (what it made). A Start, a Branch, an Ask me and a send leave none. `over`, and the
`subject` of `list-empty` and `list-longer-than`, need a list.

**Paths.** `path`, `file`, `process`, `goal`, `concept` and `folder` are `/`-separated paths
inside the opened folder. Each part is one segment: not empty, not starting with `.` (so no
`..` and no hidden name), no `/ \ : * ? " < > |` or control character, no space or `.` at its
end, not a Windows device name (`con`, `prn`, `aux`, `nul`, `com1`-`com9`, `lpt1`-`lpt9`, with
any extension), at most 120 characters.

**Where a Make writes.** A `markdown-file` Make writes only under `deliverables/`, in both kinds
of folder; any other `folder` is refused. Each other place has its own writer: an organization's
record under `organization/` is written only through the organization's writer, `sources/` holds
what people brought in, `automations/` holds these files, and a codebase folder's concepts and
wiki go through their review. The `name` is one segment and gets `.md`: its typed parts are
checked when the file is judged, and a picked part is reduced when the file is run (an unsafe
character becomes `-`, the whole is cut to 120 characters, and a name that is still no segment
becomes `untitled`), so a result an AI step wrote can never climb out of the folder.

**Addresses.** A file never holds an address that sends. An incoming address is itself the
credential for many chat tools, and the file travels through Git, so `send-to-address` names
the address by `connection`; the address stays on this computer. A send's `service`, `to` and
`connection` refuse anything that looks like an address (a `://`, `www.`, `mailto:`, or a host
with a path). A fetch's `from` may be an address, read by a URL parser: `https` only, no user
name or password in it, and no host on this computer or its network (`localhost`, loopback,
unspecified, link-local, private and shared ranges, in any spelling the parser accepts).

**Limits.** At most 200 blocks; a frontmatter of at most 128 KiB; a file of at most 256 KiB,
refused by its size before it is read; at most 20 refusals listed for one file, with a count of
the rest; at most 200 files listed for one folder, in path order, with a count of the rest.

#### What the judge refuses

The judge refuses a file whose block or field is outside the set or belongs to the other kind of
folder, a missing or repeated id, a line to a block that is not there, anything but one Start, a
block no line reaches, a loop, a branch exit used twice, an AI step without its section or a
section no step owns, a Make or send that does not end its path (only an Ask me may follow one,
leading on to Makes and sends), a send whose service, channel or connection holds a pick or an address, a pick
of a block that does not run before the picking block in every run that reaches it, and every
break of the rules above. Each refusal
names the block and the field. A refused file is listed with its refusals beside its valid
neighbours. The six ready-made automations of an organization folder are in
`templates/organization/automations/`, and in Korean in
`templates/organization/ko/automations/`: the same blocks and lines with Korean words, which a
test holds to the English ones.
