---
title: Agent setup
doc_type: feature
status: current
area: agents
routes: [/agents]
---

# Agent setup

### `/agents` — Agent setup

Agent setup connects this computer's agent tools to Atlas; it is not part of Harness, which is
what an agent meets in the repository (decision "Agent setup returns to Agents", 2026-12-21, which
undoes the Harness › Setup tab of 2026-12-20). The page opens at `/agents` on every folder, with
`?tab=`, `?mcp=`, `?install=` and `?returnTo=` kept, and by `G A`; a shipped
`/architecture?view=setup` address redirects here on its section.

Every rail but the example's draws its tile, **Agent setup** (the Korean and Japanese tiles
keep the shorter agents word, which fits the rail), after a gap below the work loop (decision
`5b83163d`, 2026-12-21). The tile always opens this page
and nothing else, and counts an install that finished elsewhere until the page is opened. The
board of running sessions is another tile, [Work](./work-status.md).

The page's tabs are Agents, MCP and Models, in the order of
`src/views/agents/lib/agents-tab-state.ts`. `?tab=mcp` (or the old `?mcp=connectors` and
`?install=` addresses) selects MCP, `?tab=models` selects Models, `?tab=agents` selects
Agents. Without `?tab=` the page opens on its landing tab (`landingTabOf`): MCP for an open folder
whose agents read nothing yet (neither `.mcp.json` nor `.codex/config.toml` connects it), since one
Connect there lets a coding agent read the map before it works; otherwise, with no folder, for a map
connected by a command (below), and
before the folder's config files are read, Agents. Doors that ask for a chat agent (the map
dock, a chat that failed to launch, Review's Unverified check) name `?tab=agents`
(`AGENTS_CHAT_ADDRESS` in `src/shared/config/destinations.ts`). A tab a link opened is remembered as a
chosen one is, and pressing the rail on this screen keeps the tab on show.

**One sentence on what this screen does**: which agents can reach this folder, and by which of
its two paths: a conversation inside the app (Agents), or MCP from the agent's own
terminal (MCP).

**Agents** is one page (`src/views/agents/ui/chat/AgentsBoard.tsx`): a block for each agent a chat opens for, Claude and
Codex first, with its accounts as rows and the Atlas chat below them. Every other agent of `listed-agents.json` is listed too, none folded
away (`OtherAgents.tsx`): those whose program is on this computer on one plate, the rest as cells under it, then a cell for an
agent the list does not hold. An agent Atlas also writes MCP config for carries
that tool's name, except Claude's: the block reads "Claude" and its chat "Claude Agent", while "Claude Code" names only the
program and what runs in its terminal. Where another screen named an agent, the page scrolls to its block. The bar holds the
name search, which narrows every agent on the page and reads the maker's line only when no name matches, and **Find agents again**.

**Connecting any agent** (`ConnectSheet.tsx`) takes two steps on one sheet. *Install*: Atlas installs the ones it has a pinned
package for (`INSTALLABLE_CLI`: Gemini CLI, GitHub Copilot, Grok Build, Qwen Code) into the app's own folder, on one press after the
command is on screen; where the computer has no npm it shows and gets Node.js first. The others lead to the maker's page, and one
whose program nobody recorded says that Atlas cannot tell. A copy in the app's folder is not found by name in a terminal, so the
sheet gives its path. *Connect this folder*: the entry for the agent's own MCP settings, to copy. Agents differ in the format of
that file and Atlas cannot read it back, so the sheet says both and never says connected. An install goes on when the sheet or the
page is left; its cell says Installing, or that it stopped, until the next Find agents again (`use-agent-installs.ts`).

**Accounts** are the ones Claude Code uses in a terminal, on macOS and Linux (`src/features/agent-accounts/`). The first is the
terminal's own. A row says the name, the address, and how much of the five-hour and the weekly limit is used, each as a
percentage with a bar and the time it starts anew; brighter from 70 %, amber from 85 %. The two heads show only while a row has a
figure. No figure shows where another account, a key of one account, or nobody is signed in now, nor where the shell decides the
terminal's account (an exported `CLAUDE_CONFIG_DIR`, an alias, a function or a script); that row then names no address, and the
other accounts can still be chosen. Without a figure the row says that none came yet. With two accounts or more, a radio picks the one new tasks open
with; a task that runs keeps its own. What needs a person stands in the figures' place with at most one press: signed out,
another account than before (**Use the new account**), a folder that is gone (**Choose the folder again**). A key that is used
before every account is said once above the rows. Every account is asked again by itself when the person comes back to
the window, and before figures newer than its last answer show, so nobody's figures stand under another's name. Adding an
account or taking a changed one records the address the row showed; when it changed since, the row shows the new one first. A row's menu has the check of its sign-in and, on an account that was added, Rename, Show folder and Take off the list, which
the row can undo in place.

**Add account** opens a dialog with the accounts already signed in on this computer (`~/.claude-*` and terminal profiles) and
lets the person choose another folder. An account is used where it is: Atlas neither reads nor copies the sign-in. Signing in to a
new account inside Atlas is not built. Codex has one row, which says whether it is signed in (and, once a chat was refused with that
sign-in, to sign in again until a chat is answered, since `codex login status` calls an expired one signed in), and how to sign in where nobody
is, also while its chat lacks Node.js; its usage is not shown yet.

**The chat's row** gives the one press that moves the chat forward. Claude signs in for itself (`OwnSignInPlate.tsx`, its
state from `ownSignInStateOf`): once signed in, the row names the address of the chat's own sign-in, which Rust takes
from the answer it already asks for, and which is neither stored nor logged. Sign in opens the ways, which are open already
when a chat's "Connect in Agents" led here; the browser's sign-in waits in the row with Open the page again and Stop;
an install, and why one failed, stand in the same row. The row's menu holds **Check connection**, **Details** and, while
Atlas's folder holds a sign-in, **Sign out…**, which asks once and answers in the row. Codex uses the terminal's sign-in, so its account row shows `codex login`
with Copy. An agent that needs Node.js or uv says so in a sentence with one press. A missing Node.js or uv turns the press
into Check and fix, whose result installs Node.js into the app's own folder after a hash check, never a link to a download page.

While `IS_CLAUDE_IN_TERMINAL` is on, Claude's plate is `ClaudeInTerminalPlate.tsx`: the chat runs the person's own Claude
Code, so Atlas installs and signs in nothing, and the row goes by the terminal's account above it (`chatInTerminalOf`). Signed in opens the
chat, signed out points to the terminal, and a missing program links to its maker's install page.

**Details** is a dialog: where the program is, the connector, whether the app's permission check guards it, the licence, "not
verified" where that is so, what a chat puts on this computer, the website and **Remove…**. **Check connection** is a dialog
of its own. What Remove did or could not do stands in the chat's row. The registry's one-line description, which it writes
in English only, shows for an agent no chat opens for. The list and state models are pure functions
(`src/views/agents/model/`). A runtime that is ready but runs without the app's permission guard says the app has no in-app
chat for it; MCP still connects it. The chat error card's Agents door lands here.

**Claude from nothing.** With no chat agent on this computer the page says so above the blocks, and Claude's
block offers **Set up Claude**, which opens this setup in place. When Claude Code, the Node.js it runs on or its sign-in is missing, the
block says what is on this computer and what is not, and that Claude needs a paid account (`src/features/agent-setup/`). The sheet that opens lists the steps in order (Node.js with its size and hash check,
Claude Code, the connection tool with its size, then the browser sign-in), says that downloads
come from nodejs.org and the person's npm registry and that signing in goes to Anthropic, and folds the exact commands under Show the commands. Install runs those same
lines: Rust builds one plan (`src-tauri/crates/agent-setup/src/install/setup.rs`) that both the sheet's lines
and the installer come from, refuses a command that differs from its line, and refuses the run
when the plan changed since the sheet. Node.js and Claude Code land in the app's folder, pinned,
Node.js hash-checked (decisions 88 and 89); the connection tool lands in npm's cache. The card follows the run as step n of m with that
step's own size, a bar that fills while Node.js arrives and only moves while npm works, since npm
reports no bytes, and a Stop. When it ends the card on this page asks how to sign in: a Claude subscription or a
company sign-in (SSO), none chosen, because no browser opens before the person said how. One line below says that an
Anthropic Console sign-in made in a terminal is used here too: Atlas offers none of its own, since that one signs in the whole
computer and can end its Claude subscription sign-in. Beside the map the same card ends in one button that opens Claude here, because this page
is the only place that signs in. While the browser is open the card asks every 3 seconds whether the
sign-in landed. Then the page says that the chat can be opened, and opens none by itself. The card can open the sign-in page again, the same way, which
takes the place of the one that waits, or cancel the sign-in, which it says is ending until it has. A
person who leaves during the install comes back to the step that runs, and during the sign-in
finds the card still waiting; when that sign-in lands the page refreshes where it is. A card that finds
the agent ready by reading the plan tells the page to look again, and no chat opens by itself. When
`claude` gives no answer about the sign-in it is asked again before the sign-in counts as not
finished; an agent left unconfirmed has **Sign in** beside **Open chat**. Short of disk is said before the first byte, for
the disk of Atlas's folder and the disk of npm's cache apart; offline is said by the download
itself, so a proxy or a private registry works. Codex keeps its guide, because its sign-in still
needs the terminal.

**When an install fails.** A failed, stopped or cut-off run takes away what it added: its own
package and programs, and the Node.js it installed unless another agent has come to use it.
Nothing of another agent goes, and quitting waits up to 3 seconds for this. A run that never ended
leaves a note beside its program, so the next start does not count that program as installed and
the next Install starts clean. The card then says what happened, what is on the computer and the
one thing to do, with the program's own words under Details: no room, a disk that filled up,
offline, refused with its HTTP status, not found, too slow, dropped, a certificate, a proxy, a
closed folder, a file that differs from the published one, or a program that does not start. The
reason stays with the card until the next Install or until nothing is left to install, so a person
who was away reads it; it is kept in memory only, and gives way to what a Remove just said. Codes: `src-tauri/crates/agent-setup/src/install/failure.rs`.

**What counts as installed.** `claude` counts when `claude --version` answers, and `node` when its
version is at least the one the pinned Claude Code and connector state in `engines.node`. A
program that gives no answer in 15 seconds still counts and is asked again after 5 minutes; a
usable one is asked again only when its file changes. An unusable Node.js gives its place on the
search path to the first usable one, Atlas's own included; a folder that also holds an agent
program an earlier folder already has does not move, so an older `claude` never answers for the
person's own. When the pin moved and only Atlas's
older Node.js is here, the card says that Node.js needs a security update; the older copies are
deleted once the new one answers, one a program still runs from at a later start of the app.
Remove takes them too, also where the Node.js itself stays for another agent; a copy a program
still runs from stays, and the card says so. When the person has a Node.js the agents cannot use, the card does not
mention Node.js and the sheet names the one Atlas installs. The connector counts where npm keeps
its cache: a place the person's `~/.npmrc` names goes first; otherwise a fetch asks npm for it
once (`npm config get cache`) and Atlas keeps the answer. One Node.js install runs at a time, from the setup or from Check connection, and the second finds the first's.

**Whose sign-in.** Claude's chats sign in for themselves, in Atlas's own folder. No code of Atlas
reads, copies, links or compares a Claude sign-in made in a terminal. Opening a screen changes nothing itself; it asks
`claude` whether that folder is signed in, and `claude` may refresh its own files when asked. Claude counts as signed in
when Atlas's folder is, or when the sign-in is this computer's: an Anthropic Console sign-in made in a terminal, or an organization's
managed settings, answers in an empty folder too, so nobody is asked. Where that is the only one, the chat's row
says that chats use it. With both, `claude` uses the plan signed in inside Atlas, and the page reads as any signed-in one. One question runs at a time for a folder. After 5 seconds Atlas stops waiting, but never ends
the question, also when the app quits, because one ended halfway can sign a person out. No answer is not read as signed out,
and Agent setup still offers the chat. A chat whose folder has no sign-in does not start: it says over the box
that Claude has to be connected once here, with one button to this row, and the typed words stay ([agent panel](map/agent-panel.md)). An automation
that runs before the sign-in ends with the reason; the next one works. On the Mac the
sign-in is an item in the login keychain, named `Claude Code-credentials-` and a hash of the folder's path; on Windows and
Linux it is a file in the folder.

**The copy older versions made.** Before 2026-12-25 Atlas copied the terminal's sign-in into its folder. The first time the
folder is prepared after that, Atlas deletes that copy, and never signs it out, because it is the terminal's own. It deletes only
the keychain item named after its own folder, or its own link to the terminal's file, and only when the person did not sign in there
from Atlas (the file `.atlas-signed-in-here`). In any doubt it leaves what is there, but no chat uses
a sign-in without that file, such as a copy that an older Atlas, run once more, brought back: it asks to connect Claude, also when the computer has a sign-in of its own. The person's press of a sign-in there deletes that one first: only the
item named after Atlas's own folder and the `.credentials.json` in it, never behind a link, only without that file, never signed out, because `claude` may sign the old one out before it
stores the new, and it may be the terminal's. When it cannot be deleted, no sign-in starts and the page says so. If the keychain does not let the copy go,
no chat starts on it, and it asks to connect Claude here.

**Sign out** is in the menu of the chat's row while Atlas's folder holds a sign-in. Where only the computer's own answers,
a line says that Atlas cannot sign it out, and no Sign out is offered. After one question it deletes that sign-in from Atlas's folder, with an API key stored for that folder, and
ends its open chats, by the same path as Reconnect; the programs, past chats and the terminal's sign-in stay. It is a deletion on this
computer, not `claude auth logout`. Atlas then asks again, and says so when chats are still signed in through the computer or when it could not tell.

**Remove** is a press in Details while Atlas holds more of this agent than its sign-in: programs,
or a file an earlier press left. It is not offered because a keychain is silent, when
nothing else of Atlas's is there. Its press asks once, in a dialog whose first Enter or Space
deletes nothing; the question names only what goes, so Node.js only when it is Atlas's own. It deletes the sign-in first, keychain item included, then the rest of Claude's folder
except past chats, then Claude Code, then Node.js. If the sign-in may still be stored it stops
there and says so, and the reason stays on screen. macOS may ask for the password first: the press
waits up to two minutes for it, and after two seconds the row says what it may be waiting for. It
leaves the connection tool in npm's cache,
a Claude Code installed in the terminal and its sign-in, and a Node.js another agent runs on (its
package is in Atlas's npm folder, or it starts through npx and this computer has no other
Node.js). While a Claude chat works, starts or waits for an answer it deletes nothing and names
the folder by its last two names; while any agent is being installed it deletes nothing and names
that agent. It ends idle chats and a waiting browser sign-in itself, with every process that
sign-in started, waits for a chat that is just looking for its programs, and no install, chat or
sign-in begins until it is over
(`src-tauri/crates/agent-setup/src/install/clearing.rs`). An agent in one of Atlas's terminals, of a panel, a fix, a round
or a started task, counts as such a chat where a program Atlas installed runs in that terminal; while its terminal still
starts, it counts as well, since what it will run on is not known yet, and words of the person's in its input line keep it as work
does. One on the person's own `claude` or `codex` goes on, and so does what they start themselves in a plain terminal. What it did, a Node.js that stayed included, stands in the row's
place until the person leaves the page, and the connection check made before it goes, also when Remove stopped partway. Deleting the app deletes none of this, except on Windows
when Delete the application data is ticked in the uninstaller. Installing Atlas again brings Remove back, because it reads what is on the disk.

**MCP** opens with this folder's server band: the folder path, whether the app carries the
server, when the folder was last read ("just now" under a minute) and how many agents are
connected, with Check again, which reads the files again and says so, How to check (the restart step, the connection status those files add up to and the first-contact
proof packet, in one dialog) and Copy a question that tests the connection. Below it, the four config targets (Claude
Code, Codex, Cursor, Antigravity) list beside the chosen one's detail, drawn as its file: the
path, what Atlas does with it, one press and under it the exact entry (launching the app's bundled server). The press is Connect (which writes the folder's MCP entry into Claude Code's
`.mcp.json` or Codex's `.codex/config.toml`), Copy the corrected config when the file cannot
be read, or Copy config; a file that starts another server says that it differs from Atlas's config. A `.mcp.json` that holds this folder's entry shows it as the file has it, `env` by
name only, and offers Disconnect: one press takes out that entry, leaves every other byte (a file with
nothing else in it is removed, which the sentence above the button says) and offers Undo, refused once
anything else wrote the file or another folder is open. An entry unlike the one Atlas writes says so
before the button. An entry named twice and a file that is a link are left alone, in words. Codex's file
has no Disconnect yet. A `.mcp.json` that names only other servers says it has no entry for this folder
and hands over the one member to add inside `mcpServers`; a Codex `config.toml` of other settings says
the same and hands over the tables to add at its end. Connect writes one that holds nothing (`{}`).
A target reads connected only when the file read back from disk holds
the entry **and** the agent is detected on this computer; a file written for an agent that is
absent reads "Written. Connects once <agent> is installed". Atlas neither writes nor reads back Cursor's
`.cursor/mcp.json` or Antigravity's `.agents/mcp_config.json`, so those show the path and Copy
config (the folder's entry with its absolute path, to paste into that file) and never turn
connected. One rule says which code folder a text names for all four agents: the project the app
confirmed as opened around the map (`<project>/atlas`), as `OATLAS_REPO_ROOT`. It is never the home
folder or one that holds it, and never guessed from a folder's name; for any other folder no text
names one, and a tool that needs the code says what to set. The agents of a map in a folder named `atlas`
start in the folder above and never read a file one folder below, so Claude Code and Codex show a command to copy
instead (`claude mcp add`, stored for the repository in place of the entry before it; `codex mcp add`,
stored for every project). For a project the app has not confirmed, Claude's command holds a place to fill in
with the folder the agent starts in, and the sentence above says so. Atlas does not run it and cannot read the result back, so nothing there
reads connected or counted, and the file check is not offered. On Windows such a folder keeps the
files, because the command is written for a POSIX shell. A note under the list says an unlisted MCP agent takes the same entry. Copy config and
Copy the corrected config hand over the entry the preview shows, never a placeholder launch. The
connectors section closes the tab (see below). The server's lifetime and
traffic (not resident, no port, no network request; the agent talks to its own provider) sit in
a hint beside the band's title.

**Find agents again**, in the bar of both tabs, reruns detection with the login probe. Detection, the
folder's config status and the connection check are the existing ones; the page adds no
detection and no network call, and detection runs only while Agents or MCP is open.

Opening a conversation preserves the selected runner across the quick detection and subsequent login scan. A temporarily empty usable-runner list does not replace the requested tool with the first later result. The existing readiness and isolation checks still apply.

Before the first session listener attaches, ACP retains at most 256 events and
1,048,576 UTF-16 code units of text. Overflow refuses startup and requests native
termination, without replaying a partial protocol queue. Explicit stop clears
the listeners and retained startup events, so late callbacks cannot resume the
conversation.

While the agent starts, the conversation's centre says what happens next.
A first-run download is its own stage: the title says the agent is being
downloaded and that this happens once for each new version, a bar sweeps without a percentage
(Rust reports only the megabytes on disk), the megabytes received sit under
it, and one sentence says the panel may close while the app stays open. The
app, not the panel, owns that download: Rust fetches the pinned adapter into
npx's cache before the session starts, a closed panel leaves it running, a
reopened panel or the agent doctor shows where it stands, and a second start
waits on it instead of downloading again. Only starting a conversation starts
it, never app launch, and only for the agents a conversation may use
(`docs/records/decisions/2026-11-24-acp-adapter-download-app-owned-d4b27660-5946-4463-a9d1-71f4f65a17da.md`).
While it downloads,
three steps stand under the progress bar with the current one marked: download,
connect, send. A start with no download has no steps, only a line that says the
agent is starting. A request waiting for the session is listed under the send
step, or stands in the conversation as the message it will be: an opening
request a button started, or one the person pressed Send or Enter on while the
agent was starting. A pressed request is held, one at a time (a second press replaces
it), and sent once when the session is ready; **Edit** puts it back in the
box. It is never sent to an agent or folder it was not written for: a runtime
or folder change, Stop, a failed start or an opening request taking the first
turn puts it back in the box unsent. A seated suggestion still needs a press.
While a turn runs, a line above the composer says what the turn has written
(concepts and relations its finished Atlas writes report as written; deletions
and removals are not counted) beside the reported plan; the turn's elapsed time stays in the composer's status words.

The agent's own usage reports, ACP `usage_update`, are the only source of the
usage figures (`src/features/acp-session/model/session-updates/usage-update.ts`).
Claude Agent sends its context window, a session cost estimate at a turn's end,
and, under `_meta["_claude/rateLimit"]`, the Agent SDK's `SDKRateLimitInfo`:
`utilization` as a fraction of a window and `resetsAt` in Unix seconds, for the
limiting window and in `unifiedWindows` for every window. Atlas draws the
5-hour and weekly windows; Codex keeps its account limits inside its adapter,
so it shows tokens only. A malformed part is dropped and the rest still count.
The latest figures per agent live in memory (`src/entities/agent-usage/`) and
change only when an update arrives: no timer, no file, no request of Atlas's
own. The rail tile, the composer's limit note and the mapping row read them.

- **Connection check** — Re-evaluate seven steps (does tool exist · can it launch · does it ask outside folder · is downloaded item intact · app-side settings · credential link · login). **Fixable things are fixed right there.** For unfixable ones, write what the human needs to do. A signed-out Claude folder offers Sign in here, which asks how first (the check in a chat leads to this page instead); the app then runs Claude Code's own `auth login` with that way (`--claudeai` or `--sso`) for its folder, and the person signs in in their browser or presses Cancel sign-in. An install that fails says so once, with the program's own words under Details. Codex keeps the terminal hint, because its folder links the terminal's login file.
  CLI and Keychain probes drain stdout while the command runs, accept at most
  1 MiB of complete UTF-8 output, and apply their existing deadline to both the
  output pipe and process exit. Expired, oversized or unreadable output remains
  unknown; a partial response cannot authorize deleting anything.
- In-app chat opens only for runtimes whose permission gate was measured.
- **App-specific installation** — Downloads Node and tools only inside the app folder. Fixes versions, and after downloading Node, **compares hashes** (if mismatched, delete and stop). Shows the original text before executing anything. Progress and completion remain on screen — even if you close and reopen the window.
- **Reconnection** — Deletes only what the app created, past chats excepted, and recreates it: Claude keeps `projects/`, Codex `sessions/`, `archived_sessions/` and `session_index.jsonl`. This is not "logout" of the terminal: it deletes the app's own keychain item first, a sign-in made in the app included, and for Codex links the terminal's login file again. Claude's next chat asks for a sign-in. If that item may still be stored, nothing else is deleted and the press fails. It is refused, waits and ends idle chats as Remove does, and says beside its press that open chats end and, where the sign-in was made in Atlas, that it goes. One that stopped partway takes the check back and keeps its own press.

**Why it came out of settings**: Settings is **where you choose values**, and this is **an operational task with progress state**. A modal blocks the background and owns Esc, preventing you from seeing the map while receiving 52MB. **The ontology folder remains in settings** (the axis a folder answers is different). API keys live in the Models tab below.

**Where MCP lives**: MCP is **attached to the folder**, not the screen, so an agent connected over MCP needs none of the chat launch machinery. It has its own tab: the folder's server, the four config targets with the file each one writes, and the outside servers the in-app chat uses. An agent no chat opens for is connected from its own sheet on Agents (before 2026-12-26 it led to this tab, `docs/records/decisions/2026-12-11-agents-three-tabs-54365be5-4344-4491-b235-69d76c894f36.md`).

**Layout.** Three tabs: Agents (`?tab=agents`), MCP (`?tab=mcp`) and Models (`?tab=models`), under one bar whose frame is `page`, so its title stands where every other page's does. Agents is one page of blocks as wide as `--page-max` that scrolls as a whole; every press ends on one of two right edges (`plate.tsx`). MCP holds the folder's server band, the config targets beside the chosen one's detail, then the outside MCP servers; it wears `PAGE_FRAME`, and Models `PAGE_FRAME_FORM`, the 960px column centred at every width. Past `--page-max` the bar's words and all three bodies move right together.

Coding-tool mode lists exclude presets that bypass the permission checkpoint,
including Codex's workspace-write preset. Codex starts in read-only mode; the
Atlas MCP write checkpoint remains separate from the adapter's filesystem sandbox.
That checkpoint now answers `allow_once` itself for the writes that apply without
a card (`docs/features/map/agent-panel.md`). Codex's own writes ask too: in 14
runs on macOS with adapter 2.18.0 (2026-12-25), nothing was written in read-only
mode without a card. Linux and Windows were not run.

### The API-key agent's tools

A conversation with an API key or a local model calls the bundled MCP server
through the installed app, with the tools Claude Code and Codex get: the
construction profile plus `get_constellation`, without delete, merge or rename
(`docs/features/map/agent-panel.md`). Its writes follow the ACP chat's
no-card rule, and every tool reply it sends to the provider is recorded in the
sent log. The app runs the turn: it composes and sends each request and runs
the tools, and the panel answers the write rule before each call. **Build from
code** starts one such turn with a fixed construction request; the earlier
local-model proposal card is removed.

### `/agents?tab=models` — Models

**One sentence on what this screen does**: which model the conversation beside the map calls,
and with whose key. The strip reads Agents | MCP | Models. Decision:
`docs/records/decisions/2026-09-25-agents-models-tab-1935d5cf-3a40-4a69-b8f0-f62b4eb4b3ff.md`.

- **Local models** — Ollama (`localhost:11434`), LM Studio (`localhost:1234`), llama.cpp
  (`localhost:8080`) and a typed address, one row each. The conversation uses one saved runner
  (`local-endpoint.ts`); the row in use names its model beside its address and reads "saved"
  in grey until a check turns it green. Nothing is probed on arrival: a row nobody checked says
  "not connected", and after Check it says the runner answered with N models, answered with
  none, answered as another program, or did not answer. A check belongs to the address it asked,
  and checking any address other than the saved one saves nothing until a model is picked there,
  so the working runner keeps answering.
- **API keys** — Anthropic, OpenAI and Gemini in the Keychain: add, check (a request with 0
  folder characters to the named host, offered only when a folder is open to record it),
  replace, and a two-press remove. Only the last four characters are ever drawn (a screen
  reader hears "key ending …"); a pasted draft lives only while its row is open.
  Saved-key lookups show their pending state per row and complete independently. A slow
  vendor lookup or experimental external-check lookup does not hold back other controls.
- **External check** — Check a sentence against its source (Jev), labelled experimental: a separate Keychain key,
  a pasted claim and passage (held read-only while a request is out), the exact JSON request on
  screen before the one press that sends it to `api.typesafe.ai` (the Rust bridge refuses any
  other shape and runs off the main thread), an audit line reserved first that counts pasted
  characters, never folder data, and an advisory answer that writes nothing. Guide:
  `docs/guide/external-judgment.md`.
- **Sent log** — one line with the whole count of Atlas's own transfers in
  `.ontology-atlas/llm-audit.jsonl` (coding agents talk to their providers themselves and are not
  in it), the newest five transfers, and a Finder button that selects the file once it exists.
  Lines a newer Atlas wrote and damaged lines are not in that count; one line each says how many.
  Native connection checks, model replies and Jev checks read at most 4 MiB of
  response per request. Larger answers fail; a truncated reply is never returned
  as a successful answer. Credentials and request content stay inside the app
  until they are written to the connection, with an audit reservation before
  sending. Stop in direct-model chat or local Compile cancels that turn's native
  request and closes its connection. Folder changes and
  caller unmounts retire unfinished requests too. A replacement for the same
  selected vault waits for the canceled request to end before sending;
  completed outcomes remain intact. How a request ended is a line of its own in the log,
  and an interrupted transfer is recorded as an error, not as unsent. Closing Atlas's connection
  does not establish that the model server stopped inference.
- **Entry points** — Settings keeps a "Models · API keys" door row in its Agents pane, and the map dock's
  no-key button opens this tab. Opening a local runner row focuses its address, so Escape closes the editor before the native window handles the key. Every way a row closes returns focus to its opener, and results
  are announced once through one polite live region.

### MCP tab addresses

On a page under 840px (the agent panel beside it) the chosen agent's file stays and the title bar's
**Agents** button brings the list of agents.

`?tab=mcp` opens the MCP tab; `?mcp=connectors` opens it on the connectors section and focuses
Add. `/mcp/` and `/mcp/?tab=connectors` redirect in with every parameter kept, so the installed
app's `ontology-atlas://mcp?install=…` deep link still opens the connectors dialog; with
`install=` set the landing only scrolls, so focus stays in that dialog. The rail has no MCP
tile; `g c` lands here.
Connection checks follow each tool independently: prepared files show that tool's check
command; missing or invalid files show that tool's setup state. Closing the check returns
keyboard focus to its opener, including when a native pointer click did not focus that button.

- **Connectors** — the attached list: one line per connector carrying the service mark, the name,
  what will actually run, the switch, and one more-actions button; that button's dialog holds the
  keychain fields and removal, and removal confirms first because forgetting a token cannot be
  undone. Adding opens one blocking dialog that searches what this machine already registers and
  takes a by-hand entry.
  A row wears a service's own mark **only where that service's published brand guideline was read
  and permits monochrome use to show an integration** — GitHub, in white or black only. Simple Icons is CC0, but CC0
  waives copyright and not trademark, so every other service falls back to the generic connector
  glyph rather than to an assumption that nobody would mind. The mark follows what runs: the
  host of the address, or the image a container runs, has to be the service's own. A name, a
  path or an argument that mentions the service earns none.

MCP attaches to **the folder**, not to an Atlas screen. Two halves are native —
reading what this machine already registers, and keeping a token in the OS keychain.

#### Connectors — the external MCP servers a folder may reach

**One sentence**: attach an outside MCP server — Notion, GitHub, Atlassian, or one
somebody wrote themselves — so the in-app conversation's agent can use it beside the
vault server.

- **Atlas runs none of them.** The descriptor is passed into the ACP handshake and the
  coding agent spawns the process or opens the connection. This is the extension
  mechanism `.claude/rules/forbidden.md` allows: MCP inside a program the person
  already trusts, never third-party code inside Atlas.
- **Found for you, in the app.** The already-registered servers in `~/.claude.json`,
  the folder's `.mcp.json`, `~/.codex/config.toml`, and `~/.cursor/mcp.json` are read
  **read-only**, and only their names, transports, commands, addresses and
  environment/header **key names** — never a value.
- **Off until switched on**, one at a time. Before the switch, the row states what will
  actually run (the command and its arguments, or the address), where the traffic goes,
  and that `.ontology-atlas/llm-audit.jsonl` records Atlas's own model calls only and
  does not cover it.
- **On waits for the token, off waits for nothing** (2026-12-24). A server that needs a token
  can be switched on, or allowed on this Mac, only once the keychain has said that the token is
  there. Each server waits for its own references. The row says why while the keychain is asked,
  and after five seconds says that it has not answered, since it may be asking for access; a
  later answer still counts. A server that is on can always be switched off.
- **The list lives in the folder**, at `.ontology-atlas/connectors.json`, which carries
  its own ignore rule. **Atlas writes no token there**: a credential's variable holds a
  keychain reference, and the writer refuses a new literal, by its name or by its shape.
- **A secret somebody typed into the file is said, and shown only when asked** (2026-12-24). Under a name
  such as `NOTION_TOKEN` its server stays off until the token is in the keychain. Under one
  Atlas did not take for a secret before (`GH_PAT`, `DB_PASS`, a password in an address), the
  server goes on working, the row warns, and the tick in its settings moves the value into the
  keychain. A secret in the arguments or the address is only warned of. A name is judged by its
  words, and a plain word or a count is no secret: `TOKEN_FILE`, `MAX_TOKENS=4096` and
  `AUTH=none` are ordinary values.
- **Nothing that is hidden can be allowed.** The card shows command, arguments, address and
  every value whole; a value that looks like a secret is hidden whole behind "Show", and
  until it is shown neither Allow nor the switch can be pressed. One press shows all of the
  server's, until its row changes. A character that does not show on screen, and every space
  but the space bar's own, has a mark, and a long value a box that scrolls and its length.
  What runs has its own line under the name, so no name can push it out of the row. The same holds before a value moves into the
  keychain, where nobody can read it any more.
- **A change is made on what the screen showed.** Saving or removing a server that somebody
  changed since is refused, the row then shows what it is now, and the keychain is left as it
  was. Each field is saved by a press, a value in the file too, and is written into the row as
  it stands in its turn, so two saves from one drawing never undo each other; in a server's
  settings the other saves wait while one runs. A value never moves over one the keychain already holds, and a token is deleted only
  once no row of the file names it and no other folder on this Mac was allowed to use a
  server of the same id, as a copy of the folder is; the question before a removal says
  which of the two will happen. A server with one name twice in a list is not edited here.
  Two rows with one id are both kept off, since neither the keychain nor this Mac's consent
  can tell them apart; one of them can be removed. Rows this Atlas cannot read, such as one
  whose `env` is an object, are counted, not passed over.
- **The folder's switch is not this Mac's consent.** A folder can arrive switched on (a
  clone, a synced drive, a pull), so in the app a connector attaches only when the folder
  has it on **and** this Mac allowed it exactly as it now reads: its name, command and
  arguments or address, and every variable and header with its value or keychain
  reference. Switching it on here allows it; anything else the folder switched on is
  listed as on in this folder, not on this Mac, with what it would pass and one press to
  allow it, and it asks again whenever what runs changes, by the folder or by a save here:
  only another name keeps the consent. A line that was changed or removed here is asked for
  again as well when a pull puts it back. That is decided as the row is written, from the row
  that is replaced (`src/shared/lib/connectors/connector-consent.ts`). The allowances live in this
  app's own storage, keyed by the folder's path, never in the folder, and hold a digest of the
  line rather than its text. A scheduled run reads the list and the consent when it begins.
- **A reference is the connector's own.** A variable pointing at another connector's
  keychain entry keeps the connector off and says why, and removing it never deletes the
  other connector's token.
- **The token stays out of the WebView too.** The reference becomes a value in
  Rust, one line before it leaves for the agent.
- **A row that asks for another command or address opens the field that takes it.** A server's
  settings change its command or its address as they change its name, by a press, and refuse one
  that could not run. Before the save the field names the saved values that go to the new
  one. This Mac's consent was for the old one, so the field also says that the server waits to
  be allowed again, and no session gets it until then. While the row
  holds a token in plain text the field waits too: a save would drop it.
- **A name another agent's settings also hold is said, with the rename beside it.** The two servers
  are set up apart, so a change of one does not reach the other. A name can be changed in the
  server's settings here: its tokens and this Mac's consent stay with it, and nothing else in
  its row changes. No Codex session carries an added server, because Atlas has not confirmed
  that Codex asks before it uses another server's tool, and the panel gives that reason.

**One list under one search.** The add dialog is one scroll: *Already on this
computer* (this machine's own config files), *Ready to attach* (the catalogue, its capture
date beside the heading), and *Not in the list? Add it by hand*, a folded row at the bottom
that unfolds the full form. One search box narrows every group at once, because somebody
typing "notion" does not yet know which of them will answer. Close is the corner control
and Escape. The record is in `docs/DECISIONS.md` (one list).

- **One rule for the button.** A press attaches what asks nothing and whose line its row
  already shows — a hosted OAuth address, a local program with no required variable — and
  the row lands in the folder switched off. Anything else unfolds a panel under the row: the
  command written out, one password field per required variable with a link to where it is
  issued, and the press. A chip for another way in names only its runtime, so it always
  unfolds that panel rather than attaching. Where there is no keychain the field is not
  offered and the sentence says what to do.
- **The whole line before the press.** Every line a press writes or switches on is shown
  verbatim and wrapped, never truncated, before that press: the catalogue row, the row found
  on this computer (a program by its command, even when its entry also names an address),
  the by-hand form's *What runs*, and an attached row beside its switch.
- **The catalogue is a committed file**, `src/shared/config/mcp/mcp-catalogue.generated.ts`,
  written by `pnpm mcp:catalogue` from the official MCP Registry (whose metadata is
  CC0-1.0) plus vendor pages a person read on a stated date. **Nothing is fetched while
  the app runs**. It
  carries no download count, no ranking and no "recommended", and the screen states its
  size, its capture date, that Atlas has audited none of it, and that *By hand* reaches
  everything it does not list.
- **A program runs the version that was checked.** Each program is pinned to the release
  current on its row's check date (`npx -y <package>@<version>`, an image by tag and
  digest), and the row says which, so a session never starts whatever was published last.
  `pnpm mcp:catalogue -- --from-snapshot` rebuilds the file from the committed capture
  without the network.
- **Only what the press can make work.** A hosted address that signs in with OAuth
  (Notion's, Atlassian's, GitHub's, and the rest) is **not** offered: measured
  against claude-agent-acp 0.75.0, such an address handed to the in-app session
  reports "requires authentication", the adapter says the session cannot open the sign-in
  window, and no tool registers; a token earned in the terminal for the same name and
  address did not carry over. The generator refuses that shape. What remains is a **local
  program** that asks for exactly one credential, with a link to the page that issues it,
  and an **address that asks nothing** (Context7). The entries are the generated file
  named above. The hosted rows return when an adapter is measured running the
  flow.
- **The program is chosen, not typed.** `resolve_connector_runtimes` resolves a fixed
  allow-list — `npx`, `node`, `uvx`, `python3`, `docker` — to absolute paths on this
  machine and shows them. It opens no file, lists no directory and executes nothing. This
  replaces a field that asked a person to type a full path, which existed because the
  agent's child inherits no `PATH`.
- **A variable is a name and a value on one row.** Marked secret, the value goes to the
  keychain and the folder's file gets the name; a credential-shaped name cannot be
  unmarked.
- **Where a row came from is recorded.** `origin` holds `catalogue:<id>@<capture date>`,
  so the folder can say which entry and which capture produced it.
- **An install link only pre-fills.** `ontology-atlas://mcp?install=<base64>` — registered
  with macOS by the installed app, and reachable as `?install=` on `/mcp` inside the app
  (opened in a plain browser, that address shows the app-only page) —
  opens the dialog filled in and waits for the press. One line in the form says that a link
  from outside Atlas filled it in, and the saved row (`origin: install-link`) and its detail
  keep saying so. The whole payload is refused, with the reason in a sentence, for an unknown
  field, a character that draws as nothing or as a blank, a user name before the host, or
  `http://` to another computer. No value survives, and every argument is rendered verbatim,
  the lesson of CVE-2025-54133. The by-hand form refuses the same characters in what runs and
  a user name before the host, and warns about `http://` to another computer without stopping it.
- **The real host stands before the press.** Under an address the form names the host the
  connection opens, as the URL parser reads it, and says when that is not the one written. An
  attached row says it too when the two differ.
  The app answers that one address and nothing else. A press while it is closed starts it
  and opens the form. A press while it runs moves the
  window already open to the form as the rail would, without loading the page again, so the
  folder stays open and a coding agent's conversation goes on; pressing the same link
  again opens its form again, and an open dialog gives way to it. Where a form or an open dialog
  holds unsaved text, Atlas first asks whether to discard it
  ([Full editor](projects.md), "Leaving with unsaved text"). A refused link is logged and dropped rather than followed.

**What is native**: finding what is already registered, resolving a runtime path, and keeping
a token are the app's own (Rust). Adding, editing and removing connectors only change the
list in the folder, which Rust reads and writes, and the catalogue and the by-hand form work from it.
