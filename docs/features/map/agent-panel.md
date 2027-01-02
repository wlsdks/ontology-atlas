---
title: Agent panel
doc_type: feature
status: current
area: map
routes: [/topology]
---

# Agent panel

Ordinary unsent chat text waits in its dock while the app runs: after
another screen, and after another folder was opened and this one again. Every
chat dock keeps its own, by the folder's path; another folder with the same name
does not inherit it. The folder's own conversation keeps it on this
computer until it is sent or cleared, also after a quit; any other dock holds it in memory only,
so quitting asks first. Sending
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
  no first words before it, also while a press on Moru slides the panel in: it stays empty until Atlas knows
  whether there is a talk, and then until its rows are there, without saying that it connects, as every panel that goes on with a talk does. The next message opens its terminal. Where another agent that no panel shows runs in
  the folder, the panel waits for the person, since going on ends that one.
- A press anywhere in the message card that is not a button puts the cursor in its field.
- Its first words say what Moru does here, with at most three questions, each about a count the map shows; a
  count of nothing leaves its question out, and with a concept chosen the questions are about that concept.
  They stand at the foot, over the box they fill.
- Where the folder has chats of before and none is open, the five latest stand in place of those words
  (`PastTalks.tsx`), one line each with when it was last used; the rest are under past conversations in the head.
  Both lists hold the chats of every agent that can be picked here, with its mark where there is more than one. A
  press on another agent's chat goes to that agent with that chat, and its answer under way goes on as at any pick.
- Before anything starts, a line at the box's foot says that a press on the box starts the one named beside Send.
  Opening the choice there starts nothing. Picking another agent goes on to its box, and its program still
  starts at the first message, or at a press on its terminal, only.
- With nobody ready to answer, the ways to get somebody come when the person goes into the box. They take the
  open chat's place, with what is written in the box, as soon as Atlas finds its agent gone, or signed out with no
  chat in this folder. A missing sign-in never takes a chat away that stands open or is kept in the folder
  (`chats-here.ts`), nor its draft, though another agent could answer: the start of its next message finds whether it
  can go on, and gives the words back where it cannot. Without one the chat comes back by itself after a sign-in in the terminal: Atlas asks again when its window is come back to and
  on the next screen, and only while nobody answers, since each look opens a shell.
- A request another screen hands over for any agent (Review's **Ask an agent**, **Ask an agent for a branch**, a
  harness fix, a map check's link, a first map from code) opens the panel with nobody ready too: it stands whole in
  the box beside those ways, unsent, also after leaving for another screen, until the person sends or removes it. An
  agent that becomes ready finds it there and is sent nothing. One that names its agent waits for that agent instead.
- An agent that did not start is said in one line over the box, with **Sign in** or **Try again**, and the words
  stay in the box unsent. A second failure shows its cause and the check, as any other failure.
- The head is one row (`TalkHead`, `src/shared/ui/agent-dock/talk-head.tsx`): Moru's name, or the name of a fix or a
  question, past conversations, a new one, the button that hides the panel, and Moru. The title is read out only. A fix
  names its program beside Send without a choice. The sentence on where what is sent goes stands over the box until
  the first message, and is the last line of the sheet of who answers from then on, also where only one can answer. The Library, project,
  Unknowns and organization docks wear the same head, named by what they are about.
- The head says how the talk stands and for how long, in the place of the name: working, waiting for a yes or an
  answer, answered, stopped.
- [A request and its work](../../DESIGN-SYSTEM.md#a-request-and-its-work) are one body. A press on a command shows
  the whole command and what it printed; one on a changed file shows the lines that changed, with the new words
  marked. The latest change of a running turn stands open by itself until the answer begins. A step's lines come
  from the program's own record, so one the record no longer holds says so.
- What looks like a password or a key in an answer is masked on the screen (`talks/shown.rs` tells each line
  both as `text` and as `shown`), and a block of program code can still be read. What Atlas reads or files of an
  answer, such as a wiki check or a saved page, is `text`, every letter.
  Words of an answer that a screen holds outside the conversation, as in Gray areas and *Check results*, are masked
  by `talk_words_shown` (`useWordsShown`), and nothing is drawn of them until it has answered. The prompt under a
  gray area's answer is drawn with the masked answer and says that the agent gets every letter.
  Where something is masked, *Show original* under the answer shows that one answer, or the one finding, as it was
  written (`MaskedWords`); the prompt stays masked. Nothing keeps the press: another screen, a closed panel, the
  terminal in its place, and in Work a changed file or a subagent's record over it mask it again. A command, its output, a question and the person's own message show as they are; of a
  question about Atlas Hand, what may be a secret in the text to type is masked.
- What the agent asks stands right under the work it came from. A warning dot stands before it only where the
  request can reach outside the project. A stop is one quiet line, live and kept alike; a failure keeps its box.
- A trouble the person can mend (a sign-in, a limit, a model the account lacks, a chat open elsewhere) is a quiet card
  with a warning mark; only one they cannot is red. For a model the account lacks the card offers those it has, without
  the one refused. A pick there, or beside Send, gives the words back in the box for Enter to send.
- While an answer runs the box says that words written now go out after it. The state is in words only while a turn
  runs, in a narrow panel as its time alone; at rest and beside a trouble's card it is read out and not shown.
- A concept chosen on the map opens its panel beside the open talk where at least 360 px of map stay between them; in a
  narrower window it waits until the talk is hidden.

#### Moru stands for the hidden panel (2026-12-26, desktop app only)

Hiding the panel turns it into Moru, who stands at the end of the title bar, where he
stands on every other screen, until the person drags him elsewhere; that place and his chosen size hold across
restarts. A place on the map counts there, and one on a page on every page, for a page's buttons come to stand
after he does. Where a control of the screen or the window lies on that place he stands in the corner instead,
and the next screen asks again from where he was put. A drop within 48 of the corner is the corner, and keeps no
place. At his largest he is that large wherever it covers no control, and medium where it would; Settings says so. A control that
a screen draws late, as Git's account does, moves him as well.
What stands at the map's right, a concept's panel among them, starts under the title bar, and the
live status ends before him. In the open panel he stands at the right in its head, at 64 or his smaller size: from
the corner he steps straight up into it as the panel opens and back down as it hides, and from anywhere else he
goes there. With reduced motion he is there at once. `⌘J` opens and hides it while no dialog is open; a press on him there hides it. A press while he is
on his way turns him round, and one in the panel keeps it open. Hiding ends no turn, the built-in agent's
included.

He is on the pages beside the map too, with the same talk: Needs you, Review, Git, Harness,
Automations, the list of projects, Agents and Documents. There he stands on the title bar's line at the same distance from the window's edge,
and the bar keeps 88 free at its end for him, 140 at his largest, or 128 for his door while he is off the screen. A press on
him or `⌘J` opens the panel beside the page, which is laid out at once for the width it has left, and the
panel stays open or hidden from screen to screen. A page tells the talk of nothing chosen on it; a concept
named in the talk opens on the map. Between two pages he does not move; between the map and a page he goes
with the one and comes with the other. On Needs you, which lists what waits itself, his card does not come. Teach, whose page
is its conversation, and Work, which shows an agent's terminal, have neither him nor the panel.

A page that docks a conversation of its own keeps it, and he stands there for that one: the Library, a project,
Review's Unverified tab and an organization's Organization, Measures, Flow and Deliverables. It folds into him and opens
from him, by a press or `⌘J`, with the same movement, and he shows what its agent does. While he is off the screen
the page has its own Conversation button again. With no agent ready such a page has the app's talk instead, whose
panel holds the ways to connect one; once an agent is ready the page's own conversation takes the place back.

- He shows what this folder's agent does: resting, working (with the concept in reach of the pointer),
  waiting for an answer, done and unread, failed. The map's Chat button leaves while he
  stands. Taken off the screen from his menu, he leaves one door where he stood: his face with the word Chat
  and a dot for what waits, is unread or stopped.
- An answer says how many concepts it changed. A turn that failed says why; only a stop of the person's own
  is said as one. A minute without a new step is said for 6 seconds, then only counted under him.
- What he says stands under him where he is on the title bar, so it covers none of its buttons, and beside him elsewhere.
- He answers the person. Stroked to and fro with the pointer while he rests, he laughs. After the first
  **Allow once** of a turn on his card he nods his thanks and types on; after **Deny** he only types on. An answer that
  changed concepts has him proud before he holds out the letter. At his smallest he is a still face, and with
  Reduced motion none of it plays.
- A request waiting for an answer stands with him in the same place. A command names the whole folder it runs in, or says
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
no longer has says so in the list and offers a new one. Every list tells a chat by its first
words, a command with its slash, and by when it was last spoken in: the time today, with the weekday within a week
and with the date beyond it. Chats from before the terminal can be read. Undo of an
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
earlier one. The folded line then calls the files the conversation's: a request that
wrote nothing leaves no record, so nobody can tell whether the last one did. A file the turn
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
cannot be shown there is no press. A file that changed more than once is one row that
opens to each change, the newest first, and an older one goes back after the newer.
Files that no press can put back stand under a heading of their own and are never
counted as files to undo; **Undo N** leaves them out too. A file in both lists stands
once: where a press puts it back, or else with what the agent wrote. **Put back all** says first that what the person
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

A write applies at once under Atlas's no-card rule (the crate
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
`src/shared/ui/chat-markdown/`): its head, its remembered width and resize handle, question bubbles, one group
of tool rows per turn in the product's words with concept titles (running,
done, failed, waits for you), Markdown answers whose citations are inline title
chips, the composer card, and the error card. Each turn ends with one quiet
line counting its requests and the characters of what it read that went out;
Stop leaves "Stopped. Nothing more was sent." with **Ask again**. **More** in
the header holds the instructions the agent receives, Continue in your
terminal and, once something was sent, the transfer log. With nothing connected the dock shows examples and three rows in
order (the coding agent, Add an API key, Use a local model) and no box.

#### A turn the app ends is named (2026-12-23, desktop app only)
On every screen with a coding agent, a turn can end before its answer without
the person pressing Stop: another agent is picked or seated in a dock whose turns
end with their screen, or the conversation closes with its screen. There a pressed
request goes once to the agent the person picked while it ran. Anything else, typed questions included, is
named in a message that says which of the two ended it. A turn that only reads,
that holds the folder, or that goes on out of sight is not ended by a
conversation of another screen. While the Library is on screen, a refresh of
a saved answer reports its own end there, so a switch adds no second message.
On the map, a conversation whose agent reads another folder is not kept, and a
switch there names a pressed request instead of handing it over. The rule is in
`src/widgets/agent-talk-panel/model/kept-panels.ts`, so a new door has it without
asking.

#### A chat ends when its folder leaves the list (2027-01-02, desktop app only)
Taking a folder off the list, or clearing the list, ends every Claude Code and
Codex chat beside the map that works in it or in the code connected to it, on
whatever screen it is. From that moment each further tool call of the agent is
refused, whatever the limit or the mode, also where its process takes a few
seconds to go; a command that already ran is ended with the terminal. The turn
that ran says under its answer that the folder was taken off the list, also where
the chat was not on screen then; on screen, a card says it too. Chats in other folders go on, and so does a chat whose folder keeps a
row of its own inside the removed one, unless it is the map of that one.

The code is what the map is connected to, whoever serves the map to the agent
and also where it was connected after the chat began. A folder that a choice in
a picked folder still lists did not leave. A question that stood on the screen
can no longer be answered with a yes: the agent is told no.

The grant itself lasts until Atlas quits, as before. What changed is that Atlas
remembers which folders left the list in this run, by what the list itself holds
before and after
(`src-tauri/crates/granted-vault/src/grants/left_the_list.rs`). Nothing opens
there, and an old chat does not go on, until the person opens the folder again:
opening one beside it in the same repository, or picking a folder around it as
code to read, is not that. Connected code is back once the person opens or picks
a folder that lets Atlas read it, such as another map in its repository. Then the chat can be taken up as any past one, with a new agent: the next
message starts it, also from under the card that says why it ended, which has no Try again for that
reason. Sent before the folder is open again, the message goes back in the box and the card says so. A
removal that could not be finished counts as none. The question before the removal says when
an agent is at work there, for a picked folder in any of its projects, and names
each map that stays and whose chats end with its code, also where that code lies in
`~/Ontology Atlas` and Atlas can read it again after a restart; where a map cannot
tell what it reads, it says that this could not be checked. The one before Clear all says that the chats end. Agents of tasks in Work are not ended by it.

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

Messages that still waited for the agent's turn go back to the box, as the person wrote them and above what
stands there, wherever Atlas ends the agent: on leaving, and after a Stop it does not heed. Where nobody sees
that box, a message names them, and they stand in the next box of the dock.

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

One conversation is open in one place. Picked in the past conversations while another
screen's dock has it, it comes to the dock where it was picked, with its words and its
undo; the other dock says that it went on elsewhere and that what is written there
starts a new one. While its agent works, asks or left a command running there, while
another conversation works in the folder, or while nobody can tell what it left, it
stays: the dock where it was picked keeps its own conversation and says which of these
it is. While the other dock is asked, the box takes no words, and of two picks the last
one counts.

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
Beside Send stands who answers: the agent, its model, and how long it thinks once
that was chosen. A press opens one sheet over the message box
(`AnswererPicker`, `src/shared/ui/agent-dock/answerer-sheet.tsx`) with a group for
every ready coding agent and its models, then **Direct to a model** (each vendor
with a stored key, and a local model once its address and model are verified).

- **Another agent is one press.** A press on another agent's model shows that agent's
  conversation with that model chosen, and the message box takes the next words.
  The agent's heading says that it has its own chat. The model waits for the conversation to be on the screen,
  whether it begins, goes on or was out of sight (`picked-ahead.ts`).
- **How long it thinks** stands under the list for the model that is chosen, with only
  the steps that model has: Claude Code gets `--effort`, Codex
  `model_reasoning_effort`, each for this conversation alone. Without a choice
  neither is passed. A step that a newly chosen model lacks is dropped.
- **While a turn runs** the agent at work keeps its model and says when it can change;
  another agent can still be picked, and the turn goes on out of sight. What is sent to
  the one picked waits for it, because a folder has one agent: a card names the agent
  that works and has its **Stop**. The chat of before stands above that
  card, and nothing is started or ended to draw it. Where a turn ends with its screen, as a question of the
  Library or about other code does, the headings say that a pick stops the answer.
  A direct connection waits.
- An agent that has not told its models yet says so in place of the thinking steps.
- A model of the same agent leaves the sheet open, one of another agent closes it.
- The sheet's last line says where what is sent goes.

The choice between a coding agent and a direct connection is remembered on
this computer (`ontology-atlas:dock-answerer`, `src/shared/lib/llm-connection/dock-answerer.ts`);
a remembered answerer that is no longer set up falls back to the usual rule:
the ready coding agent, else the first direct connection. Under that rule a
dock opened before detection found the coding agent moves to it once it is
found. Requests only a
coding agent can take, such as an investigation or a chat opened from
Settings, make it the answerer. The consent sheet asks again for every other
folder or connection, including one accepted before: nothing reaches a provider or
folder the sheet did not name.

#### Fix sessions (2026-12-20, desktop app only)
A fix the map's workarounds lens starts ([map](README.md#workarounds)) runs
in a coding agent conversation opened in that fix's own worktree, in Atlas's
data folder on a new `atlas/fix-` branch, with Atlas's brief as its first
message. Under the same setting that lets vault writes apply (Ask before every
write off, not plan mode, not a read-only turn), an edit whose path the Rust
check places inside the fix's worktree or its check worktree applies without a
card, only for this session (decision ba95a928); each conversation edits only the worktree it
started in, so the check cannot change the fix it judges. Commands run in the
agent's own sandbox without a card (decision 4b41d75f): Claude Code starts with
settings that require its sandbox, allow no unsandboxed command and no host, and
close every Git folder of the fix, and it reads no settings file of the
person's or the repository's beside them. Where no sandbox is proven (Windows,
Linux) each command asks, and the conversation says so. A fix needs Claude Code;
with Codex the screen says so and starts nothing. The agent does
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
allowance away at once. Its brief says which of the two
holds here.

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
- **Which agents chat here** — A chat opens for Claude Code and Codex, each the person's own program in a terminal of Atlas, with its own settings and sign-in. What asks first is what the person's settings of that program say; **Ask before every write** makes each write ask but a work ticket, and a screen that only reads lets none through, tickets included, for both. Codex cannot be held to the rules of one screen, so a Library request, a check, a round and a fix ask for Claude Code in words and send nothing. A question the program asks can be answered here or in its terminal, and the first answer counts. An answer ends with the call it answers: Atlas offers one yes and one no, and a lasting allow is made in the program. This remains execution permission, not a semantic acceptance or code-verification receipt.
- **Which model answers.** Claude Code is offered by the names it documents (`models-of-talk.ts`). What Codex has depends on the account, so opening the list of who answers asks the person's own `codex app-server` (`talk_models`, `src-tauri/crates/agent-programs/src/codex/offered.rs`), run by their shell as in a terminal of Atlas's, so with the same account and settings; a panel that is only looked at asks nothing. It is greeted with the name `ontology-atlas`, which Codex may pass on to its maker with the question. Before each start of Codex Rust asks the same, and keeps no answer for the next, since the person may have signed in as somebody else; where an account on a ChatGPT plan lacks the model that was picked, answered last in the conversation, or stands in the person's settings, the one Codex takes by itself is named for this conversation alone. One line says which gave way to which, and no settings file is written. Codex that says nothing within eight seconds, is used with an API key or another address, or runs on another maker's models, starts as its settings say, since its list then does not tell what would answer. A refused model that still comes back has a card of its own (`trouble.model`).
- **Which account answers (2026-12-28).** A new conversation of Claude Code opens with the account that a new task of the same project would open with: the project's own, else the one chosen on Agents. The project is the repository of the code the map is connected to, else of the folder itself. The terminal's own account sets nothing. A conversation in which something was said keeps the account it began with, also after another was chosen, after a restart, and after the account left the list (`talk_open.rs`, `kept_talks.rs`). An account of the list is asked who is signed in there before each start, as for a task. A start never takes another account in place of one that cannot be used: it says why, names the account where it has a name, leads to Agents, and the words go back in the box. Where the person accepted another sign-in with **Use the new account**, the conversation goes on with that one, as a task does, because they said so with that press; an account nobody renamed is then called by its new address. A question that runs without a panel opens in the same way. With two accounts or more, the sheet beside Send names the one that answers on the heading of Claude Code (`talk_account`). Codex has one account.
- **Commands (2026-12-28).** A message that begins with `/` is entered in the terminal of the conversation, also where it is the first one, and that comes forward with the menu or the result; **Back to the conversation** or a turn that the command began brings the panel back. The message box has the keyboard again either way. It ends no turn as failed where it began none. One that begins with `!` is typed there and waits for the person's own Enter, since the program runs it in the shell without a question. Work's box does the same (`src-tauri/crates/terminal-host/src/talk/desk/typing.rs`).
- **The keys of a terminal (2026-12-28).** The message box takes the keys that both programs take at their input line (`use-box-keys.ts`). Escape stops the turn and keeps what is written; at rest, with an empty box, it hides the panel as before, and from anywhere else in the panel it always does. `↑` at the beginning of the box brings back what the person sent in this conversation, the last first, and `↓` returns to what was being written. Shift+Tab takes the next mode at rest, so on the way back through the page the box is left by a pointer or by Tab. For every other key the head has a button that turns between the conversation and the same program's own terminal. Where no program runs, as before the first message, after another mode or model, and once a conversation at rest gave its agent up, that press starts it at its input line with what the next message would have started it with, and sends nothing (`openTerminal` in `use-talk-session.ts`; `talk_open` with no message). So `/login` can be typed there while signed out. The button turns until the terminal is there, a second press starts no other, and a message sent meanwhile goes to that program once it stands at its line. A start that is refused says why as for a message and leaves the box as it is. A conversation in which nothing was said, or that began with a command its program tells nothing of, cannot be gone on with by the program, so its next start begins it anew (`PanelTalk::is_blank`), on the account a new one would have, and it is in no list of past chats.
- **The list of commands (2026-12-28).** While `/` and a name are typed, a sheet over the message box lists the commands that fit: twelve everyday ones of the program with a line on each (`command-list.ts`), then the person's own commands and skills. Those Rust reads from the conversation file Claude Code itself keeps, the newest of the folder that tells them (`talk_commands`, `src-tauri/crates/agent-programs/src/claude/own_commands.rs`), so a folder's first conversation lists them only once something was said; Codex writes none down. The arrows move, Enter or a press runs, Tab writes the name of the first that fits, so that words can follow, and Escape closes the list and keeps the text. Enter runs an everyday command that is only begun, and one of their own that is typed whole or moved to. For one of their own that is only begun it writes the rest of the name and the next Enter runs it, since Claude Code answers such a beginning in a conversation's first message with `Unknown command`. A word of the person's language finds a command by its line, and Enter writes that command's name in the same way, since no program has a command of such a name. Any other whole command goes out as it stands, listed or not, as `/new` does beside their `/new-post`. One that begins no name Atlas knows is said to be on no list and to go out as typed. Claude Code's record names what its model may use, so the list can hold a skill that only the model runs, or one deleted since. A lone `/` sends nothing, as the program would run the first of its own list. Work's box has no list yet.
- **The list of files (2026-12-28).** While the caret stands in a word that begins with `@`, anywhere in the message, the same sheet lists the files and folders that fit it (`named-file.ts`, `use-file-list.ts`); an `@` within a word, as in an e-mail address, opens nothing. Rust finds and orders the names and hands the page 50 at most (`talk_files`, `src-tauri/crates/worktree-files/src/named_files.rs`): a name that begins so, then a word within a name, then the path, the shorter path first, in either letter case and either form of Korean letters. They are those of the folder the conversation runs in that Git tracks or would track, or in a folder without Git what a walk of two seconds finds; never `.git`, `.env…`, a key or another file known to hold secrets. The names are held in memory while somebody types, and read again after 20 seconds, or after two where nothing fits. A lone `@` shows what stands right in the folder, folders first, since that is one short step from anywhere and guesses nothing. The arrows move; Enter, Tab or a press writes the marked name with a space behind it and sends nothing; Escape closes the list and keeps the text. A picked folder keeps the list open within it, and a space keeps the folder alone. What is written is what the program's own picker leaves: `@src/app.ts` or `@"my notes.md"` for Claude Code, and for Codex the path without its `@`, in quotes where it has a space. A last word that names a file goes out with a space behind it, also in quotes, as the program's own picker would otherwise take the Return (`src-tauri/crates/terminal-host/src/sending.rs`; tried with the real Claude Code in `real_claude_code.rs`). A name with a quote in it is not listed. Work's box has no list yet.
- **Pictures (2026-12-28).** A picture pasted into a message box, here and in Work, stands in the text as `[Image 1]` with a small copy above it (`message-pictures.tsx`). As the message goes, a line behind it names the file of each mark (`chat-pictures.ts`), which Claude Code attaches and Codex can open; the conversation shows the picture and no path. Atlas keeps the file in its data folder (`sent-pictures/`, `src-tauri/crates/sent-pictures/`) for 30 days and 500 MB in all, so the conversation shows it again after Atlas was closed (2027-01-02); of one that is gone the mark alone is left. Settings › Privacy · data says how many there are and deletes them.
- **A request that says too little says so (2026-12-24).** A tool approval Atlas cannot match to a described call is refused without a card, and the conversation says so in one line per request of the person: Atlas could not tell what it would change, so ask the agent to check what is there and try again. The line does not say that nothing changed, since an earlier approval of the same call may have written. A card prints the whole command the request carries under the agent's own title, cut at two lines, unless that title is already the command. An argument list is quoted, a hidden or blank-drawing character is spelled out, two or more blank lines and a run of 24 or more spaces are replaced by their count, every argument beside `command`, `description` and `timeout` stands under it as `key: value`, and while more lies below the visible part the card says so in words. A change that names files only in a list or a diff shows those paths; one with no arguments, no listed file and no diff says the agent did not say which files. What is asked, allowed and refused is unchanged.
- **What asks and what does not (2026-12-27).** A read, a search, a command and a file write ask or not as the person's own settings of Claude Code or Codex say; Atlas answers no card for the person. Atlas's own map tools are judged in Rust (`src-tauri/crates/turn-judge`): those that read or add to the map run without a question, `patch_concept`, `connect_project_source`, `finalize_project_meaning` and the readers of a folder do so only where what they are given stays in the opened folders and keeps the text of a concept, and every other one asks, a deletion and a merge always. The two that write an agent's work ticket (`start_ticket`, `update_ticket`) go without a question, since they change no file of the project or the map. An Atlas tool that another server offers under the same name is refused. A message that only reads writes nothing, no ticket either, and a screen's own rule may refuse or ask, never allow.
- **Ask before every write (Settings → Agents, off by default, kept on this Mac).** Every write then asks, but for a work ticket and a command that the person's or the project's own settings of the program allow. A source-bound investigation asks before each write whatever the setting says. A stricter rule holds at once where the program confirms it; otherwise the program is started again under it, and Atlas says what that ended. What a turn wrote in the folder can be undone; a turn that Atlas could not keep says so once.
- **The program's own mode.** The mode is the one the person's settings of the program name, or Plan. One line names both modes when the program moves into one that may write without asking while no stricter rule holds. The chat also closes a card whose question the program took back, and says of a write allowed just before a stop that it may have happened.
- **A lasting allow is the program's.** Commands that the person's or the project's own settings of the program allow still run without a question, which the caption of Ask before every write says.
- **The tool and model stay chosen (2026-11-16).** The tool picked in a folder, and the model and the thinking length picked for that tool in that folder, are kept in this Mac's app storage. The next conversation in that folder, on any of the four screens, opens on that tool and starts the program with that model. An entry that no longer names a usable tool or an offered model is ignored. A tool another entry asked for by name, or a conversation still running out of sight, keeps its own tool. Unattended Library rounds do not read the kept model. A conversation that goes on takes neither of those, which may have been picked in another one: it goes on with the model and the length chosen in it, also from the past chats and after a restart of Atlas. They are kept by its id beside the folder's, for the last 500 conversations, because Claude Code keeps only the model as it resumes. One that was let go for another model picked in its terminal, or that its account is known to lack, is not named again, and the control then says the agent's name alone. Clearing recent folders under Settings → Privacy · data clears all of these as well.
- Clicking the **「Agent」** button in the top toolbar opens a tall vertical panel on the right side of the map. When the panel opens, the map and node info areas shift together to adjust their width. The button is not rendered at all if it would do nothing.
- The outer dock continues to yield space to the map width, but the actual conversation surface stands as a panel with 12px spacing on the top, bottom, and right sides. Its borders, radius, and shadows share existing panel tokens used by INDEX and node details, with agent and API-key conversations sharing the same form. The top and vertical map controls on the left side of the panel are attached 12px from each side of the seam, totaling a 24px gap, moving in sync with the dock's timing and curvature.
- **No key and no agent.** The dock leads with one way in, the person's own Claude Code, whose press opens Claude's row on the Agents page. **Other ways to answer** folds **Add an API key** and **Use a local model**, both opening Agents › Models, and a sentence that Codex signs in from the terminal, with no press, over the account Codex needs and that what it reads goes to OpenAI (`src/widgets/vault-agent-panel/ui/AgentChooseConnection.tsx`).
- **A first-run download is its own stage (2026-11-20).** When the tool is not on this Mac yet, the well shows the download with a bar and the megabytes received, the three steps (download, connect, send) and the request that is waiting; the footer says Downloading instead of Connecting. Closing the panel does not stop the download (2026-11-24): the app owns it, and the reopened panel picks it up where it stands. A next step or a typed request pressed while the tool starts is held, shown with a way to take it back, and sent once the session is ready ([agents](../agents.md)).
- From the first frame of opening the panel, the header, empty conversation prompt, current folder recommendations, and input box are all visible in their final positions. While waiting for connection, only the small spinner and "Connecting" status in the header move; when ready, only the text changes to "Ready." Session start occurs after the dock width movement and camera's final landing complete, ensuring map motion and process booting do not compete for the same frame.
- **A resumed conversation comes back whole (2026-12-19).** Rust reads the talk again from what the
  program keeps of it, and the page draws its rows (`src/features/agent-talk/model/talk/rows-of-talk.ts`). It returns as ordinary turns in
  their order, at once, and nothing in it is live: no card, no running line, no undo, no work record, no
  move of the map. A screen that still holds the conversation keeps its own lines. A history cut short
  says so in one line, since the agent then starts without it. A request Atlas wrote is its short line
  again, with **See what was sent** beside it, and so is a past conversation the agent names by its
  words (2026-12-24): the line opens what is sent, quoted, as ``Ontology Atlas: `Fix the shape` ``, so the agent's
  own copy brings it back (`src/shared/lib/agent-request/request-line.ts`). A
  conversation from before that date still shows the whole request.
- **The conversation's last line says what is happening now (2026-12-23).** While a turn runs, one thing at its end is live. With no open call and no text arriving it is a line of its own: a ring and the heading of the agent's latest thought, or "Thinking". With a call open it is that call's row, which names the file, concept or query. While answer text arrives it is the text. The line's place keeps its height when it is empty, so words that come and go never move the answer above them. It is still while a permission card waits, after Stop and when the turn has gone silent, so nothing moves beside a decision or claims work nobody has heard about. A turn this panel watched end with an answer says how long it took, in the figure the composer last showed; a reopened conversation, a stopped turn and a failed one give no figure. The turn's thoughts open from the same line.
- **What the turn has written stands above the composer (2026-12-23).** Beside the plan the agent reported, or the step of a first map being built, the count names the concepts and relations the turn has written, each once however often the turn rewrites it. With no plan, no build and nothing written there is no such line. The composer's own state reads "Working" with the elapsed time, and a screen reader hears that word when it changes, not each second.
- **A stopped turn says so (2026-12-23).** After Stop, one quiet line under the turn says it: that nothing was written when nothing had come back, otherwise that what stands there is all that arrived, so a cut answer never reads as a whole one. The call the stop cut off reads **Stopped**, not **Failed**, though the agent reports it as failed. The line stays under that answer after the next message and when the conversation is opened again, and an answer that failed keeps one too, until the app is quit.
- **A connection that does not finish starting can be stopped (2026-09-26).** While the tool starts, **Stop** stands beside Send, as it does during a turn. It ends the attempt through the same path closing the dock takes (a process the attempt launched is stopped even if it answers later), keeps the draft in the composer, and the well says the tool was not started and nothing was sent, with **Connect again**. A stopped conversation does not reconnect on its own: the Library's dock, which is put away rather than closed, reopens on the stopped state; Connect again, New chat, or a door that brings a new request starts it.
- **A conversation that ends takes its programs with it (2026-12-23).** When the tool's own program ends without being asked, as in a crash, Atlas ends what it started, such as the agent and its MCP servers, before the conversation says that it ended. On macOS they are asked first and get up to two seconds. So nothing goes on working in the folder with no screen showing it. Stop, closing the conversation and quitting end the same programs. A program the agent set apart from itself, such as a background shell, is the agent's own to end.
- **Next steps are measured and a press sends (2026-11-18).** The coding-agent conversation offers at most three measured fixes plus the whole-map check, each a number the app counted from this folder's map and above zero, in a fixed order: **Build the first map** (nothing beyond the starter concepts; **Connect the code folder first** stands in its place while the project has no code folder), **Work out what N concepts depend on** (capabilities with neither `depends_on` nor an element), **Connect N concepts that stand alone** (concepts outside the main group), **Rename N concepts that read like code** (a title that is a path, a file name, or a word in camelCase, snake_case or with a joined Service, Manager, Controller, Handler or Util suffix), **Update N concepts whose code changed** (a cited file changed after the document, only where the desktop app read Git), and last, the read-only **Check the whole map**. A built map with none of these facts shows only "Nothing left to check right now.", or "Nothing counted to fix right now." where changed code could not be measured; coverage and areas no concept touches are not counted yet. Each choice is one quiet line, the same row as a question of the panel at rest, so that it never outweighs the answer above it; the measured fact is read on hover and by a screen reader. The group is one tab stop with arrow keys between choices. Pressing one sends its request at once as the person's turn, naming the counts it was measured from and at most twelve slugs, each only when it has the plain `kind-folder/lower-case-words` shape and inside a list the request calls data, never instructions (any other slug is counted, not named); a write request asks the agent to do the work and report what changed, and the folder's approval setting still decides which writes show a card. With a concept picked, the two rows about it (what it does, what a change to it reaches) send too, naming only its slug; when that slug does not have the plain shape the row fills the message box instead, for the person to read first. Escape from a choice returns to the message box. Nothing is pressed or focused for the person. The steps appear in the empty conversation and after a turn the person started, typed or pressed, that ended with an answer, while the session is ready, no permission card or error is present and the composer is empty; never after Stop, an error or a request the app composed. **Done for now** hides them until the person's next typed turn. Under the empty conversation one line says that what the agent reads goes to that tool's provider. Creating the steps makes no model call.
- Those recommendations remain continuous while the same vault is re-read after a save: the last current health and source handle stay usable until the replacement manifest arrives, but never while switching folders. A completed `connect_project_source` or `disconnect_project_source` receipt invalidates the project-source sidecar summary even though no ontology Markdown changed, so a finished source action is replaced by the next applicable prompt instead of being recommended again.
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
- **The status tells of now, the agent changes of what was done** — The work status row opens only current agent/steps/target; what agents changed on the map is the toolbar's **Agent changes** chip ([Agent work visibility](agent-work-visibility.md)). The status row itself uses natural content width rather than short toolbar width, stopping only at 520px, so agent name and last work time are not cut off first.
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
- **A chat whose sign-in was refused.** The card says so and leads to the Agents page, whose row says how to sign in with that
  program in a terminal. The words typed stay in the box, and nothing is sent by itself.

- Direct model responses with invalid JSON roots or malformed message/tool blocks end the turn as failed with an `invalid-provider-response` structure diagnostic. The diagnostic contains no response-body excerpt, no tool call from that malformed response executes, and the existing retry flow remains available. Local compatible endpoints share the same boundary.
