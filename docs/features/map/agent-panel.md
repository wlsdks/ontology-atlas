---
title: Agent panel
doc_type: feature
status: current
area: map
routes: [/topology]
---

# Agent panel

Ordinary unsent chat text waits in its dock for as long as the app runs: after
another screen, and after another folder was opened and this one again. Every
chat dock keeps its own, by the folder's path; another folder with the same name
does not inherit it. It is held in memory only, so quitting asks first. Sending
or clearing removes the recoverable text. A request the app prepares goes into the box alone: the
person's own words wait in one line above it, come back once it is sent or cleared, and **Add now**
puts them after it. The map's coding-agent and built-in panels share that box, and only the open one
writes it. The request itself ends with its screen or folder, inside its originating review context;
what the person wrote into it is kept as their own words. Restoring text never sends it. A press that
sends, approves or starts something answers only the first press of a click, so a double click on what
stood there before spends nothing. Opening the dock from the map Agent button records
that button as the return target, including pointer activation on macOS WebKit.
Closing the dock restores focus there so Enter can reopen it without navigating
from the start of the map.

The map's dock is as it was left while the app runs: open, it is open again on
coming back from another screen or folder, with focus left where the person is;
closed by the person, it stays closed; while Moru stands for it, also when a request
waits. The status in the map's top row says that an agent works, and the row it opens
leads to that conversation. While Moru stands on the map he tells of the map's own talk,
and the status keeps to a fix's and to an agent at work outside this app, whose row is
only read. While his talk runs, an outside agent of the same kind as his is not shown, because the
folder's one heartbeat file tells agents apart by name alone.

#### The panel stands open until it is hidden (2026-12-26, desktop app only)

The talk's panel is open as the map is first drawn, without a movement and without taking the cursor.
Hiding it (its −, `⌘J` or Escape) and opening it again are one choice for the whole app, kept over folders and
restarts; leaving for another screen, or the code reader taking the room, writes nothing.

- An open panel starts no agent. The agent starts when the person puts the cursor in the message box or
  presses one of the questions, which goes into the box unsent, or when a request or a named tool needs it.
- Where the agent runs in a terminal of Atlas, a talk the folder already has stands there from the start, with
  no first words before it; the next message opens its terminal. Where another agent that no panel shows runs in
  the folder, the panel waits for the person, since going on ends that one.
- Its first words say what Moru does here, with at most three questions, each about a count the map shows; a
  count of nothing leaves its question out, and with a concept chosen the questions are about that concept.
- Before anything starts, the picker of who answers stands beside the line that says a press on the box starts them.
  Opening or changing it starts nothing, and the line names the choice (`isAtRest`, `ComposerFooter.tsx`).
- With nobody ready to answer, the ways to get somebody come when the person goes into the box.
- An agent that did not start is said in one line over the box, with **Sign in** or **Try again**, and the words
  stay in the box unsent. A second failure shows its cause and the check, as any other failure.
- The head is the title and the sentence on where what is sent goes; once somebody has spoken, that sentence
  folds behind **What is sent and kept**.

#### Moru stands for the hidden panel (2026-12-26, desktop app only)

Hiding the panel turns it into Moru, who stands in one corner of the map, under the notifications and in line
with their right end, until the person drags him elsewhere; that place and his chosen size hold across screens
and restarts. Where a control of the screen or the window lies on that place he stands in the corner instead,
and the next screen asks again from where he was put. A drop within 48 of the corner is the corner, and keeps no
place. What stands at the map's right, a concept's panel among them, starts under him, and the notifications
over him stay. In the open panel he stands at the right on the line of its head, at 64 or his smaller size, so
from the corner the panel comes in behind him and he does not move; from anywhere else he goes there as the
panel opens. `⌘J` opens and hides it while no dialog is open; a press on him there hides it. A press while he is
on his way turns him round, and one in the panel keeps it open. Hiding ends no turn, the built-in agent's
included.

He is on the pages beside the map too, with the same talk: Needs you, Review, Harness, Agents and
Documents. There he stands on the title bar's line at the same distance from the window's edge, at 64 at the
most, and the bar keeps 88 free at its end for him, or 128 for his door while he is off the screen. A press on
him or `⌘J` opens the panel beside the page, which is laid out at once for the width it has left, and the
panel stays open or hidden from screen to screen. A page tells the talk of nothing chosen on it; a concept
named in the talk opens on the map. Between two pages he does not move; between the map and a page he goes
with the one and comes with the other. On Needs you, which lists what waits itself, his card does not come. A page with a conversation of its own has neither him nor the panel:
the Library, a project, Review's Unverified tab, Teach and an organization's folder. Git, Work, Automations
and the list of projects have neither yet.

- He shows what this folder's agent does: resting, working (with the concept in reach of the pointer),
  waiting for an answer, done and unread, failed. The map's Chat button leaves while he
  stands. Taken off the screen from his menu, he leaves one door where he stood: his face with the word Chat
  and a dot for what waits, is unread or stopped.
- An answer says how many concepts it changed. A turn that failed says why; only a stop of the person's own
  is said as one. A minute without a new step is said for 6 seconds, then only counted under him.
- A request waiting for an answer stands beside him. A command names the whole folder it runs in, or says
  that the agent did not name one. **Allow once** is there only when the app read the whole request and all
  of it shows; until it is read the card says so, and after 2 seconds leads to all of it. A request about files says what it would do to which
  file and leads to the panel. The buttons take no press in the first 500 ms they are drawn, and the answer goes the way the panel's own card sends it.
- Once that card has stood 2 seconds from when its buttons take a press, the first press, key or turn of
  the wheel elsewhere folds it into him and still does its own work; a pointer or the focus inside holds it,
  and it does not fold while the command is being read. Folded, he keeps his waiting look and the dot. The pointer resting on him for 500 ms or the Tab key brings the card back,
  until both have left for 300 ms; Escape or its close button puts it away with the focus on him. The same
  request never shows itself again, on another screen or after the panel showed it; a new one does.
- His menu (right-click or `Shift+F10`) opens on the side with more room and holds opening the talk, his
  size, moving by the arrow keys, his first place once he was moved, resting movement and taking him off. Reduced motion replaces the flight with a fade. Standing
  still he asks for no animation frame.
- The talk's code comes after the first screen's. Until it has, the map keeps its Chat button; if it does not
  come, the next arrival or press asks for it again, and a request pressed meanwhile is given back in words when
  the person leaves the map or opens another folder.
- The panel slides over a map that keeps its size; the camera moves the map into the room that is left.

#### Past chats with Claude Code in a terminal (2026-12-26, behind the switch)
A chat goes on while the window is closed, and the panel that opens joins it where it is, with a question that
waits. After Atlas was closed the list of past chats is there again, and opening one shows what was said, read from
Claude Code's own file, without the "No response requested." that it puts there itself; nothing starts until a
message is sent, which goes on with that session. A chat Claude Code
no longer has says so in the list and offers a new one. Chats from before the terminal can be read. Undo of an
earlier chat is there for as long as the undo store keeps it (14 days).

An answer that Atlas's own end cut off says so. A chat cleared in its terminal goes on as a second one in the list,
and the first can be opened again. A chat whose agent was planning goes on in plan mode. Claude Code brings that
mode back by itself, so where the person picked their own settings Atlas names the mode those settings give in that
folder. Where they name none it is the one Claude Code starts in by itself, auto from version 2.1.283. It is the
asking one where they cannot be read, where the version that ran the chat is not known, and from 2.1.285 through
2.1.325, whose start differs by organization. Where their own is plan, the picker says plan
again once Claude Code reports it. One that Claude Code's own
session list has open in another terminal says so when a message is sent, and **Go on here anyway** lets the next
one go; where that list tells nothing, nothing is said. A chat of a job is offered by that job alone. Removing the
folder from Atlas removes its list of past chats; the sessions stay with Claude Code. A chat whose line could not be
written says that it will not be in the list after a restart.

#### Changed this conversation (2026-11-29, desktop app only)
Before an agent turn starts, the app copies the folder's Markdown and its two
binding files into its own data folder (`src-tauri/crates/agent-undo`). After
the turn, the conversation shows **Changed by this request** (since 2026-12-23): the
files the latest request changed, one line per file, with one Undo for all of
them. More than three stand behind the chevron. Files of earlier requests are
behind a closed row, one list per request with its own Undo, and Undo all at the
end. Undo puts a request's writes back one by one, the newest first, and stops at
the first one it must refuse; the count then says what still stands. A write goes
back whole, so a rename takes its referrers with it. A write holding a file that
changed afterwards is refused, the file stays, and the panel says what changed
it: an edit, or a later write, which is undone first. The X folds the box to one
line and confirms nothing: the files were already saved. The box is that line
too while a request runs and after one that changed nothing. A request the app
did not see start, as in a conversation opened again after a restart, counts as an
earlier one. A file the turn
made stays the same way while the editor holds unsaved words for it, and the panel
says so. A rename of
letter case alone is refused for that reason where the disk ignores case. An
undo that stopped partway says so, and **Finish undo** on that request puts back
the rest. When Atlas closed during a turn, the conversation says that what no
write lists cannot be undone here, and names the files that changed without
saying who changed them. Undo waits while a turn runs. What another editor saves while the agent is not
writing is left out of the request's Undo and named under its files. Nobody can
tell a save made while a long command runs from the command's own, so a request
that worked longer than a few seconds on its files says that Undo takes such a save
back too. A write a command left running in the background makes is named as left
out as well, and one in a request that wrote nothing else is not listed. A
file changed while a turn runs gets no "changed outside" notice, also when
another editor changed it: the app cannot tell the two apart. In a conversation
in a terminal, a file goes back with the request only where its text proves that the
agent changed it. The others stand under "files to check before undoing", among them
all that a command changed: with a sentence for each reason (a command ran, something
wrote over the agent's text, a tool does not say what it writes, Atlas did not hear
the whole turn), the newest first, and more than six behind a press. Each opens to
its earlier text and its text now, with its own press under the two; where a text
cannot be shown there is no press. **Put back all** says first that what the person
wrote in them since goes too and how many files it removes, and a second press does
it. An entry stands for its two texts: once the file or what Atlas knows of it is
another, a press on the older entry gives nothing back, says so, and the list shows
the present ones. When the copy could not be taken, the conversation says why. For the
API-key agent this replaces the Git checkpoint checkbox, which never took a
checkpoint.

The agent is told what the person undid: their next message in that conversation ends with one line that names the
files, five at most and how many more. The line stands in the message on screen, goes once, and never as a message
of its own; a `/command` and a request the app wrote go without it, and it waits for the message after. An undo is
not remembered over a restart of the app for this, and the assistant that uses an own key is not told.

#### The API-key agent uses the bundled MCP server (2026-11-29, desktop app only)
A conversation with an API key or a local model needs no coding agent. Its tools
are the bundled MCP server's, the one Claude Code and Codex run: the
construction profile plus `get_constellation`, without delete, merge or rename.
The app starts one server per conversation (`src-tauri/crates/vault-agent/src/vault_agent_tools.rs`)
with only the vault and the profile in its environment, refuses a tool off that
list or a folder that is not a granted vault before a server starts, and stops
it when the conversation names another vault, Clear starts over, or the window
closes. A reply is cut at 6,000 characters, or at 55,152 when it carries a
`revision`, so the model sees the whole text it may replace. The cut is said in
the reply, and a reply that is still cut loses its revisions.

A write applies at once under the ACP chat's rule (the crate
`src-tauri/crates/turn-judge`, which the turn asks itself): in-vault Markdown, once the turn's undo copy
was taken and Ask before every write is off. Any other write waits on one card at
the end of the turn. The card shows the server's own `confirm: false` preview for
`connect_project_source` and, for a tool that has no preview, the arguments
exactly as Apply sends them; Cancel sends nothing. Nodes it adds are stamped
`created_by: agent:<provider>`. Right before a write the turn asks the page
whether Ask before every write is on; a page that says nothing for ten seconds
costs a card.

What a tool returns goes to the provider with the next request: document text,
source code `analyze_repo_structure`, `infer_imports` and `inspect_architecture`
read (`read_source` reads only the vault's `sources/`), and absolute paths
from `connection_info`. Each such reply is found in the request body by the app
and recorded in `.ontology-atlas/llm-audit.jsonl` as `toolReplies` (tool,
characters, SHA-256; never the text). A browser has no transport for this
conversation, so the web build keeps its locked state.
**Build from code** is a row of the empty conversation in the installed app,
offered only after the consent sheet is accepted: one press
sends a fixed request to map the connected code (the project the person opened
around the map, or the bound repository the map stands in) with these tools,
reading the map first and ending in
`validate_vault`, `connect_project_source` and `finalize_project_meaning`. The
turn runs like any other, under the same write rule and undo, with up to 24
requests instead of 7; a local model on this turn is not held to the read-only
audit's forced reads. The app answers whether that code is within reach
(`read_code_reach`), each time code is connected or the window returns. With no
connected code the row reads **Connect the code folder first** and opens the
project's data sheet, as on the coding-agent dock; for code kept where the
server does not look, a line says so and there is no row. A build that ended
before its map was finalized offers the row again, with a line saying so, under
the last turn or on the empty conversation, until the map is finalized, here or
by any other agent; an Undo that takes the finalize back brings the line back.
The app remembers the build until it quits.
A call naming a folder outside the opened ones waits on the card with its
arguments and is never previewed; such a read is not sent. A
`connect_project_source` that names no folder is given one before it is judged:
the project's own binding, else, in a map that binds nothing, the opened
project, else the folder the server would infer; when none is certain the model
is told to name one. The binding file may come from anywhere, so the calls that
read a bound folder without naming it (`agent_brief`, `health`,
`workspace_brief`, `finalize_project_meaning`) are refused while it names a
folder the person never opened. The MCP server does not enforce the old in-app rule against
editing `## Competency answers`; the system prompt still asks the model not to.

#### The app runs the API-key agent's turn (2026-12-15, desktop app only)
The panel sends the question and draws what comes back; the app's runner
(`src-tauri/crates/vault-agent/src/llm/agent_turn/`) composes every request, sends it after its
audit line, runs the tools and checks the citations, and reports each step as
an event (`src/shared/lib/llm-connection/tauri-agent-turn.ts`). Before each
tool call the runner asks the panel, which answers by the write rule above;
with no answer nothing runs. A held write stays in the app, and Apply names it
by its id, so the card's Apply sends exactly what the model asked for. Stop
cancels the turn's ticket; a write already running finishes and its row is
drawn. The screen is unchanged: a round's words and totals appear with the tool
row that follows them, as before.

#### The API-key agent's conversation outlives the map (2026-12-24, desktop app only)
A folder has one conversation with an API key or a local model, kept beside the
pages until the app quits, or its window closes while no turn runs (`conversation-store.ts`, `conversation-turn.ts`). A
turn goes on when the person leaves the map, and the map opens its panel again
on return while a turn runs, a card waits or the panel was left open. Consent
stays with the conversation. A card that appears meanwhile waits: Needs you,
Work and the notification tell of it as of a coding agent's, and it is
answered only in the panel. Its turn has ended by then, so Needs you says what
Apply and Cancel do instead of Allow and Deny, and names every file of the card,
or counts its changes when one names no file. While the turn runs, Work lists
it beside the coding agents, with how long it has run and Stop, when the folder
lies in the repository Work shows (`src/shared/lib/agent-chat/running-turns.ts`).
The turn, its tool server and its consent end, on
whatever screen it happens, when another folder is opened or the folder closed,
the folder or every folder leaves the list, the key is cleared, the local
address or model is removed or changed, or the person chooses another answerer
on the map; a waiting card is then cancelled, since the app no longer holds its
write, and says which of these it was. Nothing else changes who answers: while
the turn runs or the card waits, the map keeps the connection it began with,
though a local address was added, a coding agent became ready or a fix wants the
dock, and a coding agent asked for opens once the built-in agent is at rest.
Stop and closing the panel end the turn as before. The tool server rests while
nobody looks, no turn runs and no card waits.

It takes part in the folder's hold of 2026-12-22
(`docs/records/decisions/2026-12-22-waiting-conversation-holds-its-folder-96e77b50-2747-41c6-9807-c3ae2c196b74.md`,
`src/shared/lib/agent-chat/folder-holds.ts`). While its turn runs, until its last
write has landed, and while its card waits or is being applied, a coding agent
opened in the folder starts nothing, says why and offers its Stop. The card
holds after its turn has ended because the app keeps its write, and one press
can still land it over what another agent wrote since. The other way round, the
built-in agent sends nothing while any coding agent's turn that may write runs
in the folder, one that never waited included, since it ends nobody's turn; the
words typed stay in the box. A turn that only reads holds nothing.

#### One conversation surface, and who answers (2026-12-15)
Both docks begin with an identity block under the title: a circle tile for a
coding agent, a rounded square with a key or chip for an API key or a local
model, a dashed tile when nothing is connected. It names the provider as
Agents → Models prints it, or a local model's host with its saved model (a
vendor's model is not shown: the runner holds it), and says in one line where
what the agent reads goes. Only a loopback host is called "on this computer
and no further"; the coding-agent line says Atlas's log does not cover its
provider. **Log** shows `.ontology-atlas/llm-audit.jsonl` in Finder.
The direct dock uses the coding-agent dock's parts (`src/shared/ui/agent-dock/`,
`src/shared/ui/chat-markdown/`): its header (the concept on screen, or Whole
ontology), its remembered width and resize handle, question bubbles, one group
of tool rows per turn in the product's words with concept titles (running,
done, failed, waits for you), Markdown answers whose citations are inline title
chips, the composer card, and the error card. Each turn ends with one quiet
line counting its requests and the characters of what it read that went out;
Stop leaves "Stopped. Nothing more was sent." with **Ask again**. **More** in
the header holds the instructions the agent receives and Continue in your
terminal. With nothing connected the dock shows examples and three rows in
order (the coding agent, Add an API key, Use a local model) and no box.

#### A turn the app ends is named (2026-12-23, desktop app only)
On every screen with a coding agent, a turn can end before its answer without
the person pressing Stop: another agent is picked or seated in the dock, or the
conversation closes with its screen. A pressed request goes once to the agent
the person picked while it ran. Anything else, typed questions included, is
named in a message that says which of the two ended it. A turn that only reads,
that holds the folder, or that goes on out of sight is not ended by a
conversation of another screen. While the Library is on screen, a refresh of
a saved answer reports its own end there, so a switch adds no second message.
On the map, a conversation whose agent reads another folder is not kept, and a
switch there names a pressed request instead of handing it over. The rule is in
`src/widgets/acp-chat-panel/model/kept-panels.ts`, so a new door has it without
asking.

#### Work an agent has under way is not ended silently (2026-12-24, desktop app only)
The map's talk stays where it is behind every other screen: a visit to Git and
back finds the same panel, with its answer still being written, the unsent text
and the place read. At rest its agent stays up for ten minutes out of sight. A
conversation opened in the same folder, or an answer written in Needs you, ends
it sooner, because a folder has one agent, but not while a command it started
runs or a request waits for it: then the newcomer waits and says who holds the
folder. The talk itself stays, and its next message starts the agent again in
the same conversation.

Leaving any other screen with its conversation at rest ends the agent at once, as
does leaving the map with a question about other code. Where a command the agent
started, such as a dev server, still runs, the conversation goes on out of sight,
comes back as it was, and is asked about again every ten minutes. **New chat**, a past chat and a request of a
mapping run ask once, **Keep this chat** or **Stop and leave**, while the agent
works, waits for an answer or left a command running; so does picking another
agent while the conversation rests. An open question follows that work: once
the answer has come and nothing runs, it says that leaving stops nothing. The
open chat is listed with the past ones, and picking it only closes the list.

When such a command ends, Claude Code goes on by itself and reports. That is a
turn like any other, from the end of the command until the agent rests: the
chat says that it answers, Stop stops it, a write it wants waits on its card,
and nothing else ends it. Codex tells Atlas nothing of a turn it starts
itself, so there Atlas knows only whether the command runs.

A chat at rest whose agent left a command running says so above its buttons,
with the command and **Stop**, which ends the command and keeps the
conversation. The question above names the command too. Commands are named by
the agent's own calls in that conversation; one that no call matches is only
said to run. One that is over a second after the agent came to rest is not named.

Stop on a question of the agent refuses it, waits up to three seconds for its menu to leave the terminal, and then
stops the turn. A menu that the person opened there still holds a Stop back at once.

A folder has one agent. When a dock of another screen opens while a
conversation of the same folder still writes its answer out of sight, or rests
with a command running, the dock starts nothing. A card says what goes on, on
which screen and with which command, and offers **Stop**; the dock starts by
itself once that ends. Its box takes requests meanwhile: one that was sent
stands in the conversation with **Edit** and the words that it goes when the
other conversation finishes, and goes then by itself. New chat and Try again
wait the same way. Needs you holds an answer for the same reason, keeps its
text, and has the same **Stop**; a question asked in the map's panel of open
findings says that it waits. While one of these is on screen, Atlas looks
every five seconds whether the command still runs, and the chat that left it
looks as each answer ends and then as often while it does, and at once when the
window is seen again. The two
docks do not share one live conversation: each starts its agent with its own
instructions, tools and write rules, which a running session cannot change.

Over a terminal Atlas reads the programs under it, so the card, the chat at rest and
New chat's question name what runs, such as `vite`. Before it ends an agent nobody
looks at it asks again, and it ends none while a command runs or while nobody can
tell. A Stop on the card, or in the chat, ends both.

Over the chat protocol, where Atlas cannot tell what runs, on Windows always and elsewhere when a read
fails, that matters only for an agent that called a tool able to start a
command. Such an agent ends after ten minutes out of sight, or is asked about
again if Atlas could tell before; New chat and the card use words that claim
neither that something runs nor that nothing does; and an ending nobody was
asked about says what may have stopped.

A dock opens with the tool of the conversation its own folder keeps out of
sight, the one that asks first, whatever another folder keeps.

#### Choosing who answers (2026-12-15)
One picker in the composer's seat lists everyone who can answer in either
dock: **Your coding agents** (each ready tool, or the tool's models), then
**Direct to a model** (each vendor with a stored key, and a local model once its
address and model are verified), each named as its identity block names it with
its kind beneath. A dock with only one kind keeps a plain list. Choosing swaps
the dock, its identity block and its note at once, even while a coding agent is
ready, and focus moves to the new dock's picker. The choice is remembered on
this computer (`ontology-atlas:dock-answerer`, `src/shared/lib/llm-connection/dock-answerer.ts`);
a remembered answerer that is no longer set up falls back to the usual rule:
the ready coding agent, else the first direct connection. Under that rule a
dock opened before detection found the coding agent moves to it once it is
found. Requests only a
coding agent can take, such as an investigation or a chat opened from
Settings, make it the answerer. The consent sheet also carries the picker, and
it asks again for every other folder or connection, including one accepted
before: nothing reaches a provider or folder the sheet did not name. While a
turn runs the other answerers stay listed with "after this turn" and cannot be
picked; on the coding-agent dock its own tools and models stay as before.

#### Fix sessions (2026-12-20, desktop app only)
A fix the map's workarounds lens starts ([map](README.md#workarounds)) runs
in a coding agent conversation opened in that fix's own worktree, in Atlas's
data folder on a new `atlas/fix-` branch, with Atlas's brief as its first
message. Under the same setting that lets vault writes apply (Ask before every
write off, not plan mode, not a read-only turn), an edit whose path the Rust
check places inside the fix's worktree or its check worktree applies without a
card, only for this session, leaving the transcript line "Applied without
review" (decision ba95a928); each conversation edits only the worktree it
started in, so the check cannot change the fix it judges. Commands run in the
agent's own sandbox without a card where Atlas can start the adapter that way
(decision 4b41d75f): Claude with client settings and no settings file of its
own or the repository's, requiring its sandbox, allowing no unsandboxed
command and no host, and closing every Git folder of the fix, in the `default`
mode. A resumed conversation gets the same settings and mode again. Codex,
whose sandbox held in a run but whose approvals over ACP were not yet tried,
starts read-only and asks for each command, as any other agent does, and the
conversation says so; its `workspace-write` start (writing only its worktree,
network off) is one switch away. Claude refusing its mode does not open. The agent does
not commit, since its sandbox closes Git's folders. When the check is
prepared, Atlas ends the fix's conversations, their background jobs with them,
commits the fix's ordinary files and links on its branch (none over 10 MB,
50 MB in all), never following a link, and reads the fix only from that
commit. No Git hook runs for it, the person's or the repository's, and it is
unsigned where the repository's settings name the signing program; the
person's own signing stays. Where Git has no name or email for the commit,
Atlas invents none: a fix does not start (`git-identity-missing`), and one
already made waits uncommitted until both are set. A change to an agent's or
a tool's settings (`.claude/`, `.codex/`, `.agents/`,
`.mcp.json`, `.cursor/`, `.vscode/`, `.idea/`, `.envrc`, `.gitmodules`,
`.gitattributes`, `.githooks/`, `.husky/`, in any letter case), a repository
inside the fix and a name that is not UTF-8 are left out of the commit; the
lens names them, and they stay only in the fix's worktree until removing it
deletes them. Every `git` Atlas runs on a fix's or a check's
worktree is pinned to that worktree's own records (`--git-dir`,
`--work-tree`), so a link left in its place leads Git nowhere else. An edit outside the
fix, push and merge still wait for the person. The check of a fix is a second, fresh
conversation briefed by Atlas in a worktree of the base commit holding the
fix's added checks; it reports one `ATLAS-CHECK-RESULT` line, and the one
that made the fix never judges it. Discarding the fix takes the edit
allowance away at once. A fix that a panel opens over the person's Claude Code
is held the same way: its settings name the sandbox and the closed Git folders,
no file of the person's or the repository's is read beside them, and where no
sandbox is proven (Windows, Linux) each command asks. Its brief says which of
the two holds here.

#### Agent Panel — From What to Say First to Next Steps (2026-07-27, Desktop App Only)
- **The map's dock is the conversation alone** (2026-12-02). The agent tile is
  the map toolbar's one door to it, and a selected concept's panel carries
  **Ask** in its footer. It draws no tab strip, no review request and no review
  results; the map draws no review marks. The concept panel and its full detail
  show a concept's definition and connections. Relation captions are drawn while
  the dock is open, except on containment: the line from a domain to its member
  already says it. A gray-area investigation answered here is still recorded as
  an immutable Markdown record in the active folder, and a finished save arrives
  as a toast; an ordinary chat turn writes none, and drafts still require Send.
  Architecture keeps its own review: the same dock widget there holds
  Conversation, its criteria and Review results, a short list of findings with
  **Keep for later**, **Dismiss** and **Record details**, over the same archive.
  [Record contract and limits](../../contracts/analysis-records.md).
- **Task meaning review in the source workbench** — Summary, comparison and full
  details retain the originating task, complete qualifiers and visible omitted
  coverage. Every requested field and batch item can be inspected. Trusted
  semantic acceptance currently supports one unchanged-source `patch_concept`
  with fresh complete bases and a matching MCP vault; it remains separate from
  write permission, code checks, merge and deployment. Correction refuses the
  old request and preserves the composer's draft; live deferral can be resumed
  without answering the permission. Supported installed-app single patches
  retain the exact writer preview, acceptance basis and explicit meaning action
  in a separate History group. Correlated execution and fresh byte readback
  append immutable results; unavailable evidence remains visible. Human decision-quality and repeat-use
  benefits remain unmeasured. [Contract and limits](../../contracts/task-meaning-review.md).
- **Guarded ACP runtime eligibility** — The app offers Claude Agent and Codex for in-app ACP chat only behind an app-owned gate. Codex runs through the pinned upstream `@agentclientprotocol/codex-acp` adapter (2.18.0 as of 2026-12-25) with an isolated `on-request` approval policy and a forced `read-only` mode, in which its own writes ask first: 14 runs on macOS wrote nothing without a card. A refused command reads as denied, also in a conversation opened after a restart: Codex tells it as failed with an exit that has no code (2026-12-26). Codex ends its whole turn when one request is refused, and the conversation then says so and asks what to do instead. If Codex ever leaves that mode in the middle of a turn while **Ask before every write** is on, Atlas stops the turn: Codex takes a change of mode only from its next turn. An injected or self-registered Atlas MCP write follows the rule in **Agent writes apply without a card** below: the listed writes apply unasked while undo is ready, and the rest pause at the server-owned typed review card for `reject_once` or `allow_once`. One-time approval never carries into the next write. Queued requests preserve their original task, session, vault, arguments and one-time options; requests with missing or mismatched ontology-write origins are refused. This remains execution permission, not a semantic acceptance or code-verification receipt.
- **A request that says too little says so (2026-12-24).** A tool approval Atlas cannot match to a described call is refused without a card, and the conversation says so in one line per request of the person: Atlas could not tell what it would change, so ask the agent to check what is there and try again. The line does not say that nothing changed, since an earlier approval of the same call may have written. A card prints the whole command the request carries under the agent's own title, cut at two lines, unless that title is already the command. An argument list is quoted, a hidden or blank-drawing character is spelled out, two or more blank lines and a run of 24 or more spaces are replaced by their count, every argument beside `command`, `description` and `timeout` stands under it as `key: value`, and while more lies below the visible part the card says so in words. A change that names files only in a list or a diff shows those paths; one with no arguments, no listed file and no diff says the agent did not say which files. What is asked, allowed and refused is unchanged.
- **Looking into the project needs no card (2026-11-24; widened 2026-12-02).** The same Rust rule as for writes, below, decides it. In a running turn, a Claude Agent look inside the vault's code folder passes without a permission card, as one inside the open folder does: a read of one existing file, a search (Grep or Glob) whose file filters stay relative and name no secret, an Atlas read tool on such a path, and a shell command Rust reads as a chain (`|`, `&&`, `;`) of read-only programs (`ls`, `cat`, `head`, `tail`, `wc`, `stat`, `du`, `pwd`, `grep`, `find`, `tree`, `file`, `sort`, and `git rev-parse` of a plain name with a listed set of flags) whose every path stays inside the project or the vault after links resolve (a relative one is judged from the vault, and `..` in any path asks). Each program takes only the flags listed for it, matched whole, since tools accept a long flag cut short; a recursive `grep`, a folder or wildcard handed to a program that prints file text, any flag off the list, substitution, and redirection beyond `2>/dev/null` ask, as does every other use of Git, `log` included, which can start a hook, a diff driver or GPG that the repository's settings name (since 2026-12-26). So do a wildcard that begins a word, where a file named like a flag may stand, a redirection in quotes, which is a file's name, and `=name`, which zsh makes the path of a program. Dot folders such as `.github` pass. The code folder is the one project the open folder is bound to or, before any binding, the granted project that holds a vault Atlas made as `<project>/atlas`, never one inside a dot or secret-named folder. The app's own Claude settings deny `Read` of `.git`, `.env` files, key and certificate files, `.ssh`, `.aws`, `.docker`, `.mcp.json` and data files whose name holds a secret word between separators (`github-token.txt`, `prod.env.json`) at any depth, while source and prose such as `PasswordResetForm.tsx` or `password-reset.md` stay readable, so the agent's Read refuses them and its Grep and Glob leave them out of a search over the project; a shell command naming one asks. A link leading out, an edit, every other command and another server's tool still show the card, as does everything when the folder is bound to more than one project; a Library round's own refusal of outside paths still wins. Codex asks for reads as commands in its own shape and has no deny rule, so the shell rule alone judges them. What the agent reads still goes to that tool's provider (`docs/records/decisions/2026-11-24-code-folder-file-reads-without-a-card-e48d2d0a-96c2-4f7e-9ef8-3b295a4d84a1.md`, widened by `docs/records/decisions/2026-12-02-code-folder-searches-without-a-card-84fd7995-d171-4fc5-91e6-9b585abd9c9e.md`).
- **Agent writes apply without a card (2026-11-29; replaces Auto-approve, kept per folder, of 2026-11-16).** During a turn the person started, the app itself answers `allow_once` (found by kind, never an `allow_always` or mode-raising option), once Rust's rule (`src-tauri/crates/turn-judge`, asked with `agent_request_verdict`) lets it through, for three kinds of request: a tool call of kind `edit` on an absolute path the Rust check places inside the opened folder with no component below it starting with `.` once links resolve (so `.git/`, `.claude/`, `.codex/`, `.ontology-atlas/`, `.env*`, `.mcp.json` and a link into any of them still ask), whose text also has no `..`, no dot-prefixed or invisible-character segment and no second path argument naming another file, whose file ends in `.md`, which is not an agent instruction file (`AGENTS.md`, `AGENTS.override.md`, `CLAUDE.md`, `CLAUDE.local.md`, `GEMINI.md` in any letter case, at any depth, with `\` read as a folder break as Windows reads it), and which the undo store copies (listed by the one vault walk the map and the agent use: not more than 13 segments deep, not under `node_modules`, `out`, `build`, `dist` or a folder holding `CACHEDIR.TAG`, not through a link, and not over 32 MiB); an Atlas read whose every path argument is relative with no `..` or dot-prefixed segment, or names an opened folder or a path below it with none (the opened folders are the vault and, when Atlas made it as `<project>/atlas`, that project, judged by the folder name alone); and the Atlas writes `add_concept`, `add_concepts`, `add_relation`, `add_relations`, `patch_concept` (unless it empties a body), `remove_relation`, `rename_concept` (unless `overwrite` is set), `finalize_project_meaning`, `disconnect_project_source` and `connect_project_source` (a proposal that names no folder, or one whose `rootPath` is exactly an opened folder). `delete_concept` (unless `force` is set) and `merge_concepts` pass too, within a budget: the first five concept files one turn removes pass, and the sixth pauses on one card that lists all six and offers **Allow the rest of this turn** beside Allow once; a dry run removes nothing and spends nothing. Everything else still shows the card: shell commands (`execute`) beyond the read-only looks above, `delete`, `move`, `fetch`, mode changes and any other or missing kind; any path outside the opened folders or one that cannot be judged; `absorb_document` and any Atlas tool not listed; a shell call whose title names an Atlas tool without a structured correlation; other MCP servers' tools; a request with no single `allow_once`; plan mode; a source-bound investigation the app composed; a read-only turn; and every unattended Library round. A screen's own rule runs first: its refusal wins, and the Library keeps the card for every wiki page edit while its wiki write mode is Ask each time, and on Write at once for one without a good page check and for a saved answer. A screen's rule that fails keeps the card too. Each such request leaves the transcript line "Applied without review: <file or tool>", and an Atlas write's receipt carries `appliedWithoutReview: true` and names no approver, so the activity panel says "Applied without review" rather than "You allowed it"; a row written before 2026-11-29 with `approvedBy: "auto-approve"` reads the same way. None of this happens while the conversation's undo is not ready (`isUndoReady` in `src/shared/lib/agent-undo`): the turn then asks for every write and says so once. **Ask before every write** under Settings → Agents, off by default and kept on this Mac, restores every card from the next request on. The composer's mode picker lists only the tool's own modes, and a folder's old Auto-approve allowance is no longer read or listed.
- **The agent's own mode keeps the promise too (2026-12-24).** While Ask before every write is on, the mode list offers only modes measured to ask (`session-choices/mode-safety.ts`; an unknown mode counts as one that may not), and Atlas moves the agent out of any other, also in the middle of a turn. It counts as moved only once the agent is known to be in the asking mode. The agent is set back once in a request; if it refuses, stays silent for 5 seconds or leaves again, Atlas stops the turn and says that files may have been written without asking. With the setting off, one line names both modes whenever the agent moves by itself. Whatever the setting, a conversation opened again is first put in the mode the person last saw, kept in this Mac's app storage for the last 200 conversations; without the agent's word for it, the conversation does not open, and the card names Try again and New chat; only when a new chat fails too does it point to the setting. The chat also closes a card whose question the agent took back, and says of a write allowed just before a stop that it may have happened.
- **A lasting allow ends with the setting (2026-12-25).** The card calls it **Always allow** and says that it may last beyond the chat (2026-12-26): Codex keeps an allowed command in a file it reads at every start and an allowed file until the chat ends, and neither program says which in a field Atlas can read. While Ask before every write is on, a card offers no lasting allow, and one pressed as the setting goes on lets that one step through. Turned on after a lasting allow was given, the setting stops the agent at once, because the agent goes by that allow without asking Atlas; the chat says so, and the next message starts the agent again in the same conversation, where it asks first. That message stays in sight while the agent starts, and returns to the message box where none could start or the person opens another chat meanwhile. Commands that the project's own agent settings allow still run without a question, which the setting's caption says. The same holds for an allow the agent keeps in a file from another day or from a terminal: Atlas looks when the setting goes on and before each message (`src-tauri/crates/agent-hosting/src/acp/session/kept_allows.rs`), and tells the agent as it starts to ask about each. With the setting on, the commands Codex was allowed for good in Atlas are forgotten when it next starts.
- **The tool and model stay chosen (2026-11-16).** The tool picked in a folder, and the model picked for that tool in that folder, are kept in this Mac's app storage. The next conversation in that folder, on any of the four screens, opens on that tool and asks the adapter for that model before the permission gate is applied. An entry that no longer names a usable tool or an offered model is ignored. A tool another entry asked for by name, or a conversation still running out of sight, keeps its own tool. Unattended Library rounds do not read the kept model. Clearing recent folders under Settings → Privacy · data clears these kept tools and models as well.
- Clicking the **「Agent」** button in the top toolbar opens a tall vertical panel on the right side of the map. When the panel opens, the map and node info areas shift together to adjust their width. The button is not rendered at all if it would do nothing.
- The outer dock continues to yield space to the map width, but the actual conversation surface stands as a panel with 12px spacing on the top, bottom, and right sides. Its borders, radius, and shadows share existing panel tokens used by INDEX and node details, with ACP and API-key conversations sharing the same form. The top and vertical map controls on the left side of the panel are attached 12px from each side of the seam, totaling a 24px gap, moving in sync with the dock's timing and curvature.
- **No key: Claude set up in the dock (2026-12-20).** With no AI service key and no agent ready, the dock leads with the setup card the Agents page uses (`src/features/agent-setup/`): what is on this computer, the account Claude Code needs, and **Set up Claude**, whose sheet shows every command before Install and whose run ends in **Connect in Agents**, the button to the one place that signs in. When the sign-in lands the dock asks detection again (`onAcpRuntimesChanged`) and opens the chat without a reload. **Other ways to answer** folds **Add an API key** and **Use a local model**, both opening Agents › Models, and a sentence that Codex signs in only from the terminal for now, with no press, over the account Codex needs and that what it reads goes to OpenAI (`src/widgets/vault-agent-panel/ui/AgentChooseConnection.tsx`). The card stands only while the dock is open, so a shut dock asks `claude` nothing and an install finished behind it opens no browser. The empty map's **Set up Claude** opens the dock and the sheet in one press; an install that runs or failed, or a sign-in that is left, shows its card without the sheet. Found ready, it shows **Open chat** and waits for the press. Codex without Node.js gets **Set up Codex**, which opens it on the Agents page; otherwise the dock says that Codex signs in from the terminal.
- **A first-run download is its own stage (2026-11-20).** When the tool is not on this Mac yet, the well shows the download with a bar and the megabytes received, the three steps (download, connect, send) and the request that is waiting; the footer says Downloading instead of Connecting. Closing the panel does not stop the download (2026-11-24): the app owns it, and the reopened panel picks it up where it stands. A next step or a typed request pressed while the tool starts is held, shown with a way to take it back, and sent once the session is ready ([agents](../agents.md)).
- From the first frame of opening the panel, the header, empty conversation prompt, current folder recommendations, and input box are all visible in their final positions. While waiting for connection, only the small spinner and "Connecting" status in the header move; when ready, only the text changes to "Ready." Session start occurs after the dock width movement and camera's final landing complete, ensuring map motion and process booting do not compete for the same frame.
- **A resumed conversation comes back whole (2026-12-19).** The agent tells its history again when a
  conversation is loaded, most agents before they answer `session/load`
  (`src/features/acp-session/model/session-updates/session-replay.ts`). It returns as ordinary turns in
  their order, at once, and nothing in it is live: no card, no running line, no undo, no work record, no
  move of the map. A screen that still holds the conversation keeps its own lines. A history cut short
  says so in one line, since the agent then starts without it. A request Atlas wrote is its short line
  again, with **See what was sent** beside it, and so is a past conversation the agent names by its
  words (2026-12-24): the line opens what is sent, quoted, as ``Ontology Atlas: `Fix the shape` ``, so the agent's
  own copy brings it back (`src/features/acp-session/model/conversation/request-line.ts`). A
  conversation from before that date still shows the whole request.
- **The conversation's last line says what is happening now (2026-12-23).** While a turn runs, one thing at its end is live. With no open call and no text arriving it is a line of its own: a ring and the heading of the agent's latest thought, or "Thinking". With a call open it is that call's row, which names the file, concept or query. While answer text arrives it is the text. The line's place keeps its height when it is empty, so words that come and go never move the answer above them. It is still while a permission card waits, after Stop and when the turn has gone silent, so nothing moves beside a decision or claims work nobody has heard about. A turn this panel watched end with an answer says how long it took, in the figure the composer last showed; a reopened conversation, a stopped turn and a failed one give no figure. The turn's thoughts open from the same line.
- **What the turn has written stands above the composer (2026-12-23).** Beside the plan the agent reported, or the step of a first map being built, the count names the concepts and relations the turn has written, each once however often the turn rewrites it. With no plan, no build and nothing written there is no such line. The composer's own state reads "Working" with the elapsed time, and a screen reader hears that word when it changes, not each second.
- **A stopped turn says so (2026-12-23).** After Stop, one quiet line under the turn says it: that nothing was written when nothing had come back, otherwise that what stands there is all that arrived, so a cut answer never reads as a whole one. The call the stop cut off reads **Stopped**, not **Failed**, though the agent reports it as failed. The line stays under that answer after the next message and when the conversation is opened again, and an answer that failed keeps one too, until the app is quit.
- **A connection that does not finish starting can be stopped (2026-09-26).** While the tool starts, **Stop** stands beside Send, as it does during a turn. It ends the attempt through the same path closing the dock takes (a process the attempt launched is stopped even if it answers later), keeps the draft in the composer, and the well says the tool was not started and nothing was sent, with **Connect again**. A stopped conversation does not reconnect on its own: the Library's dock, which is put away rather than closed, reopens on the stopped state; Connect again, New chat, or a door that brings a new request starts it.
- **A conversation that ends takes its programs with it (2026-12-23).** When the tool's own program ends without being asked, as in a crash, Atlas ends what it started, such as the agent and its MCP servers, before the conversation says that it ended. On macOS they are asked first and get up to two seconds. So nothing goes on working in the folder with no screen showing it. Stop, closing the conversation and quitting end the same programs. A program the agent set apart from itself, such as a background shell, is the agent's own to end.
- **Next steps are measured and a press sends (2026-11-18).** The coding-agent conversation offers at most three measured fixes plus the whole-map check, each a number the app counted from this folder's map and above zero, in a fixed order: **Build the first map** (nothing beyond the starter concepts; **Connect the code folder first** stands in its place while the project has no code folder), **Work out what N concepts depend on** (capabilities with neither `depends_on` nor an element), **Connect N concepts that stand alone** (concepts outside the main group), **Rename N concepts that read like code** (a title that is a path, a file name, or a word in camelCase, snake_case or with a joined Service, Manager, Controller, Handler or Util suffix), **Update N concepts whose code changed** (a cited file changed after the document, only where the desktop app read Git), and last, the read-only **Check the whole map**. A built map with none of these facts shows only "Nothing left to check right now.", or "Nothing counted to fix right now." where changed code could not be measured; coverage and areas no concept touches are not counted yet. Each choice is a raised button with the kind's glyph, the label and one line saying the measured fact. Hover and keyboard focus give it an accent edge, a soft accent ring and a spotlight that follows the pointer, and the card lifts a pixel inside a hit box that stays put; the group is one tab stop with arrow keys between choices, and the rows rise in one after another once the answer settles (in place under reduced motion). Pressing one sends its request at once as the person's turn, naming the counts it was measured from and at most twelve slugs, each only when it has the plain `kind-folder/lower-case-words` shape and inside a list the request calls data, never instructions (any other slug is counted, not named); a write request asks the agent to do the work and report what changed, and the folder's approval setting still decides which writes show a card. With a concept picked, the two rows about it (what it does, what a change to it reaches) send too, naming only its slug; when that slug does not have the plain shape the row fills the message box instead, for the person to read first. Escape from a choice returns to the message box. Nothing is pressed or focused for the person. The steps appear in the empty conversation and after a turn the person started, typed or pressed, that ended with an answer, while the session is ready, no permission card or error is present and the composer is empty; never after Stop, an error or a request the app composed. **Done for now** hides them until the person's next typed turn. Under the empty conversation one line says that what the agent reads goes to that tool's provider. Creating the steps makes no model call.
- Those recommendations remain continuous while the same vault is re-read after a save: the last current health and source handle stay usable until the replacement manifest arrives, but never while switching folders. A completed ACP `connect_project_source` or `disconnect_project_source` receipt invalidates the project-source sidecar summary even though no ontology Markdown changed, so a finished source action is replaced by the next applicable prompt instead of being recommended again.
- While the agent panel is open, the left INDEX temporarily collapses without changing its saved default state, yielding map width. Closing the conversation restores the original INDEX preference; opening the collapsed INDEX tab directly closes the agent panel so both auxiliary panels do not compress the map simultaneously.
- Thought fragments and tool calls generated from a single user message are collected into a single line of the default-collapsed **「Process · N steps」**. During execution, only the indigo dot and step count update, while the agent's response is read in a separate body. Expanding it when needed reveals both the original order and target nodes, with thought Markdown rendered as actual bold, code, and lists.
- GFM tables in agent responses appear as real tables with headers, row dividers, and cell padding. Long tables scroll horizontally only within the table itself, without widening the entire conversation dock.
- **The agent's reads do not take the map (2026-12-02).** No read the agent makes during its turn selects a concept, opens the path lens, changes the address or moves the camera; the agent focus ring marks the concept a running tool names in a single `slug`, `from` or `to` argument, and a `get_concepts` list marks none. The map selects a concept the agent read only when the person steps to its scene, or presses its citation, in the flow presentation they opened; only typed Atlas read tools in that turn name it, never response sentences or names the folder lacks. The streamed input completing the initial `tool_call` via `tool_call_update.rawInput` is also merged into the same tool row.
- If there is no project source connected to the starter vault, "Code Scan" is not executed first. "Connect Code Folder First" navigates to the project data sheet, and only after re-reading the connection on the same screen does the source-evidence-first build prompt appear.
- **First 3 words** (`buildFirstWords`) — When the conversation is empty, up to three sentences extracted from the actual state of this folder appear: ① The biggest gap in the currently viewed concept ② The concept first pointed out by the "To-do" list (the function used for judgment is the same `detectMeaningGaps`) ③ The ever-present "Where is the strangest place on this map right now?"
- **Zero model calls to create these sentences** — These sentences are already drawn on screen *before* the user clicks [Send]. Therefore, sending a request to create them would be an unauthorized transmission, using the user's own API costs (BYOK) without permission. The code creating these sentences is pure and does not import any transmission code (`tests/contract/agent-chat/agent-first-words-local.contract.test.ts`).
- **In this direct-model panel, clicking only fills the input box; it does not send** (the coding-agent conversation's measured next steps send at once, above) — Clicking places that sentence into the input box, selecting all text and focusing it. You can edit and send it or delete it. The button does not disappear even after clicking.
- **Does not force-fill 3 items** — In an empty folder, only one appears ("Let's organize what product we're making from scratch"); if there is no concept being viewed, ① is omitted; in a folder with nothing to fix, only ③ remains. Regardless of sentence length, **the height of one button is always the same** (measured at 1512×950: 44px for both 1 and 3 items, input box position remains unchanged).
- **"You can ask things like this" shown when no key or folder exists is also created by the same code** — The sentences are identical, differing only in appearance (a plain list instead of buttons). No clickable buttons are created for tasks that cannot be executed to completion.
- **Next step** — Makes the model mention one empty spot next to it **within the very response** where it suggests fixing the document (the `NEXT:` line in the system prompt). This line becomes a single button. By filling the input box **without calling the LLM again**, it prevents the ongoing suggestion from doubling.
- **Continues even if the conversation disconnects** — Starting a new conversation includes the **most recently applied changes** to this folder (git history up to 5 lines, max 120 characters per line) as context. Conversation content itself is not saved — changed content remains in frontmatter and git, becoming the context for the next conversation.
- **Summary of this conversation** (retired 2026-12-15: Changed this conversation lists each write) — The subtitle in the header changed to "N concepts · M connections in this conversation" (counting only those successfully saved). Only the text changes; the line's position and size remain the same.
- **Same sentences even when coming from another screen** — The "Ask by Voice" button in node details and "Agent by Voice" in the `⋮` menu of insight list rows use **the same sentences created by the same code** as the buttons above. What the address (`?ask=missing-definition|missing-domain|missing-relations`) carries when coming from insights is **only the type of request**; the actual sentence is created by the arriving screen in its language. Since the address is the state, pressing back restores the same context, and closing the panel removes the request along with it.
- **Non-overlapping** — While the panel is open, the info area of the selected node shifts inward by the panel's width (they are a pair meant to be read together). Both slide as one movement.
- **14-inch top chrome also yields the same width** — If there is a selected node info area, the top map tools move to the remaining center of the map excluding that area. When the agent dock opens, central/right button labels collapse into icons by density so two absolute lanes do not overlap.
- **Map camera also reads remaining width in the same clock** — When the agent dock opens or hides, the current view among full/selected node/area/path/full lens follows the new available area over the same time and curve as the panel. Thus, the camera does not start separately or bounce behind the dock, and manually panned/zoomed screens are not taken away. When closing node details, it does not incorrectly leave the exiting panel's width as the final overview safe zone.
- **Work status and notifications do not open separate windows for the same fact** — The work status row opens only current agent/steps/target; the independent bell in the top-right toolbar opens only notifications and work receipts. Unread counts are overlapping badges within the bell, not increasing the square tile width. The notification panel uses `--map-panel-width` to secure a reading width up to 352px. The status row itself uses natural content width rather than short toolbar width, stopping only at 520px, so agent name and last work time are not cut off first.
- **Start conversation directly from the agent destination** — The large "Open Conversation with this Tool" button of the prepared executor places the runtime id in the queue for the session only and navigates to `/topology`. The map consumes the queue once to open the dock only when executor detection ends and the same id is ready.
- **Give meaning to top/bottom margins (2026-07-28)** — While keys are not yet connected, **top** means "what can be asked," **bottom** means "what is needed + buttons to do it," and **center** is where the conversation will appear (answers actually appear there upon sending). During conversation or when asking for consent, content grows from the bottom, bringing answers and clickable buttons closer. Measured at 1512×950: The two previously meaningless empty margins (top 361px · bottom 361px) were merged into one meaningful space, and during conversation, the margin reduced from 639 → 512px.
- **Bottom leaves only one input box (2026-07-28; moved under More in the header 2026-12-15)** — View instructions and send to terminal are not always visible; you press a single line below the input box to expand/collapse it (only one area expands at a time — no stacking multiple temporary screens). The guidance sentence "AI in the terminal is better for tasks requiring code review" also moved into this collapsible area. The height permanently occupied at the bottom reduced from 176 → 104px.
- **Make the write promise readable on the decision screen (2026-07-28; reworded 2026-11-29)** — The sentence on how edits apply (at once with undo, or each on a card with Ask before every write on) appears on **both** the screen deciding whether to entrust the API key and the consent sheet.
- **"Unconfirmed words" warning only applies to the final answer of that turn (2026-07-28)** — Intermediate speech by the model before calling tools ("I'll read first") is not a claim about vault content. Thus, the highest-level warning repeated three times per turn was reduced to once.
- **Way back when failing (2026-07-28; the shared error card with Ask again since 2026-12-15)** — Failure notifications are drawn with the same weight as the body (previously the least noticeable line on screen). A button is also attached that puts the just-sent message back into the input box — it only puts it there; it does not send it.
- **Try again keeps the conversation (2026-12-23).** After a failed answer, or an agent that died in the
  middle of one, **Try again** starts the agent on the same session with the transcript standing; it sends
  nothing. A question the agent had not begun returns to an empty box; a request Atlas wrote (a map run, a
  fix, an investigation) never does. When the agent refuses to reopen the session, one line says so and the
  rows stay. When nothing had opened yet, the start is the first start again. The same trouble after a retry
  names New chat, except a usage limit. A door pressed on a failed chat asks its request in that same chat.
- **An agent that exits with nothing under way asks nothing (2026-12-23).** The chat stays as it was and the
  box stays open. The next message, next step or door request starts the same session, waits in sight and is
  sent once; if that start fails, the error card appears and a typed message returns to the box. Nothing else
  starts the agent, so one that keeps exiting is not started in a loop. An exit in the middle of an answer or
  while a permission card waits draws the error card.
- **A chat with no Claude sign-in of its own (2026-12-25).** Chats sign in apart from the terminal, and nobody signs in
  inside a chat. A chat whose folder has no sign-in says over the box that Claude has to be connected once in Agents, with
  one button, **Connect in Agents**, that opens Claude's row there. The words typed stay in the box and Send waits. Once
  signed in there the chat opens, the words are still there, and Send sends them; nothing is sent by itself. With another
  agent signed in, that one opens first. A Claude never used in Atlas gets the setup card instead.
- **A Claude sign-in that ended (2026-12-23).** Only on that error the card asks whose sign-in it is. For one
  made in Atlas, or none, **Connect in Agents** comes first, and the chat opens again by itself, sending nothing, once
  signed in there; for this computer's, or until the app knows, **Try again** comes first. Both are always
  there, and they change places only while neither the pointer nor the focus is on the card. The connection check on the
  card leads to Agents for the sign-in too.

- Direct model responses with invalid JSON roots or malformed message/tool blocks end the turn as failed with an `invalid-provider-response` structure diagnostic. The diagnostic contains no response-body excerpt, no tool call from that malformed response executes, and the existing retry flow remains available. Local compatible endpoints share the same boundary; ACP uses its separate protocol.
