---
title: Topology hub
doc_type: index
status: current
area: map
---

# Topology hub

### `/` (with a loaded vault) and `/topology` — canvas-2D topology hub

`/topology` renders `HomePage`; `/` renders it after a vault is loaded (`/` = home/back-link target, `/topology` = explicit deep-link namespace). Without a vault, `/` follows the gateway/desktop first-run branches above.

The Flat overview uses readable domain branches for small maps and a packed dial for dense maps: [`flat-dial.md`](flat-dial.md).
Relation light on focus and path: [`light.md`](light.md).
The concept documents and concept sets, opened from the toolbar's Documents chip:
[`documents-view.md`](documents-view.md).

### How much of the code is on the map, and since when

From `md` up, the map's title bar carries one chip for a folder with a project,
or for a folder with no concept yet while an in-app agent turn runs in it:
the share of the code's abilities on the map, which analysis counted it and
how long ago ("62% on the map · Analysis 3 · 4 days ago"). The share is the
project note's `Not mapped yet` line, else the latest counted analysis; the analyses come from
`.ontology-atlas/map-analysis.jsonl`, which the MCP server appends after each
concept write (`mcp/README.md`, "The map analysis record"); the panel says how
many of its lines a newer Atlas wrote. Nothing else is
measured: there is no completeness score.

Pressing the chip opens a short panel under it and keeps the chip pressed; a
second press, Escape or a press outside closes it. The panel gives the share
in counts, what the number counts (commands, routes, background jobs, settings,
code a document heading names, and folders of similar functions; never tests
or build scripts), when it was counted, the five newest analyses with the share before
and after each, and the next step: **Map the rest of the code**, offered only from the note's line,
which that run reads. Without a record the chip says no
analysis was recorded and the panel says where the record comes from; a record
that cannot be read says so and keeps the note's share. A line under ten
minutes old, or a press that is mapping, reads as analyzing now, with the share
or, before one is counted, the analysis number. While a turn runs in a folder
with no concept or record yet (its heartbeat is fresh, `.ontology-atlas/agent-activity.json`),
the chip reads "Analyzing the code now" and its panel says the agent is reading
the code; it leaves when the turn ends. The app reads
the file's last 1 MiB, never writes it, and rereads it on the folder watch.

### Workarounds

Installed app, a folder in a Git repository with TypeScript or JavaScript. The
map counts, in the background, code that puts a problem off instead of fixing
its cause: a timer or frame callback that only focuses, sets state, waits for
layout or another store, or retries with a counter; an error a promise's
`.catch()` swallows into `null` or an empty value (a `try` block that returns one
is not counted); an empty `catch` with no comment; and a lint rule
turned off. One line counts once, test files and files a program generated
never. A file belongs to the concept whose own folder holds it most closely,
else to its folder, off the map; where a folder only sorts files by kind
(`src/hooks/`, `src/lib/`), only the file a concept names belongs to it, and an
element two concepts share keeps its own files. The
count reads the checked-out files and Git history on this computer and sends
nothing. Spec: `docs/specs/2026-12-19-weeds-lens.md`.

The Korean app names them a makeshift measure (`topology.workarounds.title`;
"bypass code" until 2026-12-30). The title bar's chip gives the total and its change over eight weeks ("218 workarounds ·
23 more in 8 weeks"), or the week it is counting, on a map with no
concept yet too. Where the bar runs short the change folds away first. The chip, `W` or
View › **Show workarounds** opens the lens (`?lens=workarounds`), switching Hex
or Neural to Flat, the only view that draws it; its close button, Escape or `W` closes it.
Its list stands in the concept list's seat, where the agent changes and the visits
stand too, one at a time. It says in a line what a workaround is, the total and its
change, the three kinds of code counted (a lint rule turned off, an error ignored,
timing waited out) with their shares and one line of code each, and the places.
Concepts with none dim, counted ones show their count by their name, and the
five places with the most, mapped and off the map ranked together, carry 1-5 in
amber in the list and on the map. Opening the lens frames them once, with no
counted concept under the list; after that only a person moves the camera. The list then says how many more places are
counted and how many workarounds they hold, and a press shows them with no number. **How it counts** says the rules. With nothing
counted the list says 0 and how many files were counted. A place whose fix is under way, waits to be merged
or came to nothing says so under its name (`fixMarkOf`), and is listed with the five wherever it
ranks. A concept the map gives
no title for is listed by its own name in the folder (`capabilities/checkout`). The chosen place is on the address (`?lensPlace=`), so Back, the menu's Map
and a relaunch return to it. The place chosen last and the
concept chosen last share one seat at the right, so the newer closes the other. A place (pressed, or `1`-`5`)
opens its inspector at the right inset: its count and its change over eight weeks,
the most copied shapes with one real line and `file:line`, and its files, the
first five before a press, as text to read: the map opens no single file. An
off-map row offers **Put this folder on the map**, a mapping request to the
folder's agent. The strip along the bottom holds the last 12 weeks (each week's
last commit, counted with today's concepts) under a line that says how the total
moved over them; **Replay** steps through them, any press stops it, and with reduced motion the arrow keys step instead. With two
ranked places or fewer the strip is the lens's content.

**Have the root cause fixed** starts one fix for the place's most copied shape
with the ready coding agent. Atlas makes a worktree in its own data folder on a
new branch `atlas/fix-<shape>-<place>` from the checked-out commit, so the
checkout's status stays as it was, and opens the agent dock there with its
brief: the place, each workaround of that shape the commit holds there, and what
counts as fixed. A place whose workarounds stand only in changes that are not
committed starts no fix, and says so. **Stop** ends the turn that runs, or takes
back a brief no turn has taken, and leaves **Discard the fix**; during the check it
leaves **Check again** too. **Show the running fix** opens its conversation. The
dock keeps that conversation, with its answer and a half-typed sentence, when the
turn ends; nothing but a press puts another in its place, and **Open the
conversation** on the result leads back to it while Atlas runs. A sentence sent
there after the result is work on the fix again, and its end is checked again. What the agent may do there without a card is in
[the agent panel](agent-panel.md#fix-sessions-2026-12-20-desktop-app-only).
When the turn ends Atlas recounts the worktree, and a second, fresh
conversation, out of sight until **Show the running fix**, runs the checks the fix added on the old code and on the new and
reports one result line. A fix counts only when its workarounds are gone, it
adds none, and an added check fails on the old code and passes on the new: the
result then shows the count before and after, strikes the removed lines and
waits for the merge, since the map counts the checkout. Otherwise it names why
(nothing removed, no check, a check that passes on the old code or fails on the
new, a new workaround) and offers **Send this back** to the same conversation.
After a restart that conversation is gone: a new one gets the whole task again and
then the reason.
Once the removed lines leave the checked-out files (merge, squash or rebase),
the counts step down once and **Delete the worktree and branch** is offered. It
and **Discard the fix** ask the same question first: how much of each kind would
be lost, that it cannot be undone, and then each by name. It counts commits on no
other branch (a stash is no branch), commits made there that are on no branch any
more, files not committed (new ones first, and those Git was told not to look
at), what Atlas left out of the fix, what Git ignores, and what the check of the
fix changed. Files already gone that a commit still has are counted apart. Atlas then
ends the fix's conversations, looks once more, and deletes the worktree and last
its branch. If anything changed since the question it deletes nothing; what is
saved while it deletes stays, with the branch, and is said. It keeps a worktree
that is locked, that holds another repository or an unfinished Git operation, or
whose branch is in use elsewhere, and says why. If Atlas closed while it was
starting a fix, the place says that no agent worked on it, and offers to delete what
was written so far; the place can be fixed again meanwhile.
The worktree of an agent that ended before it took the brief goes unasked, and
only while it holds nothing. Results live only
while Atlas runs: after a restart a fix is found again from Git and reads "Not
counted yet" with **Check again** and **Discard the fix**. A fix reads as running only
while this Atlas runs it. A worktree moved or deleted by hand, or one
Atlas had begun to delete as it stopped, is reported with **Delete what is
left**. Where a fix lives:
[`ARCHITECTURE.md`](../../ARCHITECTURE.md#workarounds-lens-and-fix-worktrees-installed-app).

### The map of a folder with only a wiki

Such a folder opens on its Wiki. The menu keeps its Map, and a press on it, or Back to
it, stays there: with no concept yet the map offers **Create project** and **Choose code
folder**.

### Scopes tickets often went beyond

A lens over the Flat map with the lines the Relations tab of [Tickets](../tickets.md#relations)
lists, for a person who looks at the map and asks which parts change together. Amber lines
numbered 1 to 5 lead from the scope tickets had to the other place they changed; what the
lines do not touch dims.

It opens from View › **Scopes tickets often went beyond**, from the search for screens, and
from **Show on the map** on an opened line in Tickets, for that line. It has no chip and no
key of its own. The address is `?lens=outside`, with the chosen line as
`&line=<from>><to>` (two places: a concept by its slug, a folder with `/` at its end), so Back, the menu's Map and a
relaunch return to it. Hex and Neural give way to Flat, and picking one of them closes it. Its close
press, Escape, its View row or another lens or list closes it too; Escape leaves an open path
and an open card first. A browser has neither the row nor the search entry.

The list stands in the concept list's seat. One line is always chosen, at first the first one
the map can draw, and under the rows stand its whole sentence and **See the tickets**, which
leads to the same line in Tickets, and Back to the map. A row, its line or number on the map,
a disc at an end of it, `1`-`5`, or the arrows and Enter choose one; pointing at a row lights its line,
and pointing at a line its row. A disc with the chosen line on it opens its card as always. Opening frames all lines once, or both ends of the
one it was opened for where both are on the map; after that the camera moves only where a chosen line's end or number is out of
sight. While the lines have fewer than two ends between them the whole map stays in frame. A domain's title
that a line has to run through moves across its disc, and is left out where it cannot stand there either.

A line begins only at a concept of the map. A scope that is a folder has its row, with a grey
number and no line, and while it is chosen every drawn line rests; a place that is a folder ends its line short, and its row says that it is
not on the map. An end that this zoom folds into another concept stands on that concept, and
a note under the press names it. **How it is counted** says what counts and which tickets were left
out. A line that has a ticket shows its number in its row. A weaker line that Tickets sent here stands under **Less often** without a number.

Where there is no line the list says why and the map stays as it is: too few tickets, none
merged, too many without a scope, nothing that stands out, tickets that cannot be read, or a
map that cannot, with **Read again** where that can help. The first reading shows how far it is.
It asks what Tickets asks and keeps the same answer; while it is closed it asks nothing, the map
draws nothing for it, and its code is loaded only as it first opens.

### Find what the ontology misses

A selected concept's **More** menu and the chip beside a routed concept set
offer the check. Nothing is offered without a selection. Opening the map scans
no source and starts no model call.

Choosing a project, a domain or a capability also checks what it contains, so a
capability that names no code is checked through its elements. Where no document
of the choice names a code location, the panel says so and what to write.

Finding changed code takes the dates of both sides from Git. Where they cannot be
compared (the code folder or the ontology is in no Git repository, or a history
cannot be read) the panel says that and why, and never "nothing to look at
again"; relations are still compared. A check that takes over three seconds
shows how long it has run.

The first step names the concepts and the connected code folder, and **Check**
reads both on this computer. Choosing the code folder again grants local read
access and no write. The panel then lists what is worth another look:

- **Code that changed after its document**: the sentence that defines the
  concept, the date and the subject of the last commit to its file. The dates
  and lines are Git's. The panel says that the code changed and never that the
  document is wrong.
- **A relation the code has and no document names**, from static imports.

A third kind, what a document itself says is not known yet, does not appear yet:
the panel can show it, and waits for the agent program to fill `nextReads` in
`growth_plan`, which it answers empty today.

A document whose `uid` does not tell it apart is left out and named. **What was
checked** holds the time, the folder, the file count, the digests and what the
check cannot see: calls decided at run time, unsupported languages and callers
outside the folder.

A row opens the page of one finding: the sentence beside the lines that changed
since it, and the sentences that lean on it: first the capabilities a changed
element belongs to, which a question to the agent carries too. Lines are read
when the page opens, under the sentence and the file's name, which stand there
at once; **Still right** waits for them. Git's reader withholds them when they may hold a secret,
and then nothing of that file is shown or sent; a secret written out in another file is
[hidden in its line](../git.md#secrets-in-shown-code). A change without lines to show,
such as one of spaces alone, leaves the code as it is now.

Three things answer a finding:

- **Edit** opens the document in its editor. Back returns to the same page of
  the panel.
- **Still right** writes the person's review and its time into the document,
  with no commit. Where the document names who reviewed it last, it names the
  person the next commit here would carry instead, or nobody where Git knows no
  name. The row leaves the list, and Undo restores the file byte for
  byte and brings the row back at the press; the panel reads the result again by
  itself. A review holds until the code changes again.
- **Ask** offers the exact text and sends it once to the guarded agent. The
  conversation shows it as one short line, also when it is opened again. The
  question runs in a conversation of its own while the chat stays closed. The
  panel says what the agent does, and Stop stands beside it. It goes on when the
  person closes the panel, chooses another concept or opens another screen, and
  only one question runs at a time. A question that could not be sent says so. With no
  agent connected, the panel copies the text instead.

A missing relation offers **Add relation** and **Hide**; hidden ones come back
at the next check. Before every answer the panel checks that the files are the
ones on screen. When they are not, it offers **Check again** in place of the
answers.

The evidence of a question goes to that agent's provider and may incur cost. It
asks for an answer without edits and is not an enforced read-only sandbox;
ordinary permission cards and Stop remain. A saved answer belongs to its exact
project, concepts, question and evidence, and the panel says that nobody has
checked it. An answer that could not be saved is said to be in the conversation.
History lookup reads at most 30 recent records and says when it was limited.
The agent is asked to open with the document the code contradicts, also when it
is a neighbour of the checked one. The panel shows an answer up to its first
paragraph and opens the rest on a press; one
from before the document or the code changed is a single line until it is
opened. **Ask for the sentence** sends a second request at one press, with the
prior answer quoted as untrusted evidence and its text offered in the same way.
The proposal, old sentence and new one, of this document or a neighbour, comes
back in the panel and is written to no document. No
answer accepts meaning or closes a finding.

The panel stands under the title bar, which holds the map's tools, and beside the open conversation. Where
it reaches the map's corner controls, they are hidden until it is shorter or
closed.

Native local-model source
construction remains unavailable.
