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
Agents. Without `?tab=` the page opens on the tab the person chose last for this folder in this run,
else on Agents (`useAgentsLanding`). Doors that ask for a chat agent (the map
dock, a chat that failed to launch, Review's Unverified check) name `?tab=agents`
(`AGENTS_CHAT_ADDRESS` in `src/shared/config/destinations.ts`). A tab a link opened is remembered as a
chosen one is, and pressing the rail on this screen keeps the tab on show.

**One sentence on what this screen does**: which agents can reach this folder, and by which of
its two paths: a conversation inside the app (Agents), or MCP from the agent's own
terminal (MCP).

**Agents** is one page (`src/views/agents/ui/chat/AgentsBoard.tsx`): a plate for each agent on this computer and the two a chat
opens for, Claude and Codex, then a plain list of every other agent of `listed-agents.json`, a line each and none folded away
(`OtherAgents.tsx`), which ends with a line for an agent the list does not hold. Claude and Codex are
large (`ClaudeAgent.tsx`, `CodexAgent.tsx`, `SignInPrompt.tsx`): one line of the name and its presses, and a row for each account under
it (`AccountRow.tsx`). Any other, and one that is not installed, says its name, its state and one fact, with its one press beside them.
Where nobody is signed in, the command that signs in stands in the row, and a press anywhere on it copies it. An agent Atlas
also writes MCP config for carries that tool's name. Where another screen named an agent, the page scrolls to it. The bar holds the
name search, which narrows every agent on the page, knows the well-known ones by the name the page's language writes (`board.shelf.alsoCalled`), and reads the maker's line only when no name matches, and **Find agents again**.

**Connecting any agent** (`ConnectSheet.tsx`) takes two steps on one sheet. *Install*: Atlas installs the ones it has a pinned
package for (`INSTALLABLE_CLI`: Gemini CLI, GitHub Copilot, Grok Build, Qwen Code) into the app's own folder, on one press after the
command is on screen; where the computer has no npm it shows and gets Node.js first. The others lead to the maker's page, and one
whose program nobody recorded says that Atlas cannot tell. A copy in the app's folder is not found by name in a terminal, so the
sheet gives its path. *Connect this folder*: the entry for the agent's own MCP settings, to copy. Agents differ in the format of
that file and Atlas cannot read it back, so the sheet says both and never says connected. An install goes on when the sheet or the
page is left; its line in the list says Installing, or that it stopped, until the next Find agents again (`use-agent-installs.ts`).

**Accounts** are the ones Claude Code uses in a terminal, on macOS and Linux (`src/features/agent-accounts/`). The first is the
terminal's own, called Terminal account until the person names it; with a name of its own a Terminal mark stands by its address, or under it where the column has no room for both, and an empty name takes it back. The chat's sheet of who answers, the status bar and the menu bar's panel call it by that name too. A row says the name, whether somebody is signed in, the address,
the projects that have the account for their own, and how much of the five-hour and the weekly limit is used, each as a percentage with a bar and the time left until it starts anew; amber from 85 %.
A line on a bar marks how much of the window is over (`time-passed.ts`): a bar short of it lasts at this pace, one past it may run out before the reset, and one sentence under the rows says so.
There is no line where the reset is past or further away than the window is long, where the clock stands before the reading, or beside a reading of more than an hour ago; those figures are dimmed and say when
they were read. No figure shows where another account, a key of one account, or nobody is signed in now, nor where the shell decides the
terminal's account (an exported `CLAUDE_CONFIG_DIR`, an alias, a function or a script); that row then names no address, and the
other accounts can still be chosen. Figures come only from terminals Atlas opened for a task, so without one the row says to start a task, and with several accounts to start it with that one. One account has the same row as several, without the ring before it. A signed-out terminal's row gives the command to copy. With two accounts or more, a radio picks the one new tasks
and new chats open with, by a press anywhere on the row or the arrow keys; a task or a chat that began keeps its own. What needs a person stands in the figures' place with at most one press: signed out,
another account than before (**Use the new account**), a folder that is gone (**Choose the folder again**). A key that is used
before every account is said once under Claude's name. Every account is asked again by itself when the person comes back to
the window, and before figures newer than its last answer show, so nobody's figures stand under another's name. Adding an
account or taking a changed one records the address the row showed, which is also an added account's name until the person renames it; when it changed since, the row shows the new one first. A pressed check of a sign-in says so in the row for at least 400 ms, moves nothing and keeps the address and the figures; the page's own checks say nothing. A row's menu has that check and Rename and, on an account that was added, Show folder and Take off the list, which
the row can undo in place. A page opened again starts with what its last visit showed, kept in memory, and then asks anew.

**Add account** opens a dialog that starts with the command that signs in to a new account. Under it stand the accounts already signed in on this computer (`~/.claude-*` and terminal profiles), and
the person may choose another folder. Whether another app manages a found folder is told by the place where it stands, which the search says (`is_another_apps`, `src-tauri/crates/agent-accounts/src/accounts.rs`), never by its name. An account is used where it is: Atlas neither reads nor copies the sign-in. A press on Add closes the dialog and opens the new account's name on the list, its address selected: Enter keeps what is typed, Escape the address. The
command is `CLAUDE_CONFIG_DIR=~/.claude-work claude` with the first folder name no listed account uses; the dialog looks again when the
person comes back to the window. Signing in to a new account inside Atlas is not built. Codex has one block, which says whether it is signed in (and, once a chat was refused with that
sign-in, to sign in again until a chat is answered, since `codex login status` calls an expired one signed in), and how to sign in where nobody
is, also while its chat lacks Node.js; its usage shows in [the menu bar](menu-bar.md#plan-use) and the usage panel at the foot of the window.

**The chat** of an agent has one press, which moves it forward. A chat runs the person's own Claude Code or Codex with the
settings and sign-in it has in a terminal, so Atlas signs in nothing: a new chat with Claude Code opens with the account chosen above, or the project's own. An
account that was added opens with its own sign-in alone, so with another sign-in or a key there the block does not call it ready (`ClaudeAgent.tsx` with `chatInTerminalOf`; `CodexAgent.tsx`). Signed in opens the chat beside the page, in the panel the page's talk has, with the keyboard in its message box (`usePageTalk`); a conversation there that another of Claude's accounts answers makes room for a new one, with the words in the box kept and a question before a running turn ends (`chat-on-chosen-account.ts`); an agent the talk does not list yet opens on the map; signed out gives the command to copy,
`claude` or `codex login`; a missing program links to its maker's install page. While Claude or Codex is missing, the page looks at the disk as the person
comes back to the window, at most once in ten seconds, and asks for sign-ins only when a new program stands there (`use-finds-installed.ts`).

**What an earlier Atlas left** goes from Claude's menu (`src/features/agent-setup/`), which stands only while there is
something: Remove deletes the Claude Code, Node.js and files that Atlas itself installed, and Remove Atlas's sign-in deletes the
Claude sign-in it kept, which chats no longer use. Each asks once, says why it stopped, and refuses while a chat works, naming
its folder; an idle one ends first. The person's own `claude` or `codex` is never offered, and Atlas never kept a Codex sign-in.

**Details** is a dialog: where the program is, the licence, "not verified" where that is so, and the website. The registry's
one-line description, which it writes in English only, shows for an agent no chat opens for. The list and state models are pure
functions (`src/views/agents/model/`). A chat opens for Claude Code and Codex alone; every other agent keeps its MCP connection
and, where Atlas may install it, its install row. The chat error card's Agents door lands here.

**An agent that is not here.** Claude Code and Codex are installed the maker's way, from the link in their row. The other listed
agents have an Install press in their own sheet where the version is pinned: it shows the exact command first, gets Node.js into
the app's own folder after a hash check where that is missing, and goes on while the page is closed.

**When an install fails.** A failed, stopped or cut-off run takes away what it added: its own
package and programs, and the Node.js it installed unless another agent has come to use it.
Nothing of another agent goes, and quitting waits up to 3 seconds for this. A run that never ended
leaves a note beside its program, so the next start does not count that program as installed and
the next Install starts clean. The card then says what happened, what is on the computer and the
one thing to do, with the program's own words under Details: no room, a disk that filled up,
offline, refused with its HTTP status, not found, too slow, dropped, a certificate, a proxy, a
closed folder, a file that differs from the published one, or a program that does not start. The
reason stays with the sheet until the next Install, so a person who was away reads it; it is kept in memory only. Codes: `src-tauri/crates/agent-setup/src/install/failure.rs`.

**What counts as installed.** `claude` counts when `claude --version` answers, and `node` when its
version is at least the one the pinned program states in `engines.node`. A
program that gives no answer in 15 seconds still counts and is asked again after 5 minutes; a
usable one is asked again only when its file changes. An unusable Node.js gives its place on the
search path to the first usable one, Atlas's own included; a folder that also holds an agent
program an earlier folder already has does not move, so an older `claude` never answers for the
person's own. The older copies of Atlas's Node.js are deleted once a newer one answers, one a program still runs
from at a later start of the app. One Node.js install runs at a time.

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

**Find agents again**, in the bar of both tabs, reruns detection with the login probe, and asks about every
account anew: an answer of the last minute, which screens share, does not stand in for it. Detection, the
folder's config status and the connection check are the existing ones; the page adds no
detection and no network call, and detection runs only while Agents or MCP is open.

Opening a conversation preserves the selected runner across the quick detection and subsequent login scan. A temporarily empty usable-runner list does not replace the requested tool with the first later result. The existing readiness and isolation checks still apply.

A chat at rest has no agent: its terminal opens with the first message, or with a press on the terminal button, which sends nothing. A pressed request is held while the program starts, one at a
time, and sent once; **Edit** puts it back in the box. It is never sent to an agent or folder it was not written for: a change of
agent or folder, Stop or a failed start puts it back in the box unsent. A seated suggestion still needs a press.
While a turn runs, a line above the composer says what the turn has written
(concepts and relations its finished Atlas writes report as written; deletions
and removals are not counted) beside the reported plan; the turn's elapsed time stays in the composer's status words.

A chat shows no usage or limit figures: the program says them in its own terminal.

- In-app chat opens only for Claude Code and Codex, whose talk Atlas hears in the terminal. A round of the Library, a check, an answer refresh and a fix run only with Claude Code, because only that program can be held to what a screen allows; with only Codex, the screen says so.
- **App-specific installation** — Downloads Node and tools only inside the app folder. Fixes versions, and after downloading Node, **compares hashes** (if mismatched, delete and stop). Shows the original text before executing anything. Progress and completion remain on screen — even if you close and reopen the window.

**Why it came out of settings**: Settings is **where you choose values**, and this is **an operational task with progress state**. A modal blocks the background and owns Esc, preventing you from seeing the map while receiving 52MB. **The ontology folder remains in settings** (the axis a folder answers is different). API keys live in the Models tab below.

**Where MCP lives**: MCP is **attached to the folder**, not the screen, so an agent connected over MCP needs none of the chat launch machinery. It has its own tab: the folder's server, the four config targets with the file each one writes, and the outside servers the in-app chat uses. An agent no chat opens for is connected from its own sheet on Agents (before 2026-12-26 it led to this tab, `docs/records/decisions/2026-12-11-agents-three-tabs-54365be5-4344-4491-b235-69d76c894f36.md`).

**Layout.** Three tabs: Agents (`?tab=agents`), MCP (`?tab=mcp`) and Models (`?tab=models`), under one bar whose frame is `page`, so its title stands where every other page's does. Agents is one page as wide as `--page-max` that scrolls as a whole; the agents in use take the most of it. Claude leads, then Codex, each across the page; the ones without accounts stand under them, two beside each other from 56rem of page width where there are several. On a page under 1100px the two limits of an account stand under its name, and under 44rem one under the other. The list under them fits as many columns of 13rem as the page holds, 15rem and taller lines from 90rem, its names on the plates' text edge. For somebody new, with Claude signed out, the page fits a MacBook's window (1728×1085) and an external display's (1920×1050) without a scroll. MCP holds the folder's server band, the config targets beside the chosen one's detail, then the outside MCP servers; it wears `PAGE_FRAME`, and Models `PAGE_FRAME_FORM`, the 960px column centred at every width. Past `--page-max` the bar's words and all three bodies move right together.

A chat goes by the person's own settings of the program. **Ask before every write**, and a screen that only reads, hold it tighter than that
([agent panel](map/agent-panel.md)).

### The API-key agent's tools

A conversation with an API key or a local model calls the bundled MCP server
through the installed app, with the tools Claude Code and Codex get: the
construction profile plus `get_constellation`, without delete, merge or rename
(`docs/features/map/agent-panel.md`). Its writes follow Atlas's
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

- **Atlas runs none of them.** The descriptor is passed to the program as it starts and the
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
  its row changes. A Claude chat gets the added servers, and its own settings say
  whether a call asks. No Codex chat gets them: it has the folder's own server and those of the
  person's Codex settings, and the panel says so.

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
  (Notion's, Atlassian's, GitHub's, and the rest) is **not** offered: such an address handed
  to a chat reports "requires authentication" and no tool registers. The generator refuses that shape. What remains is a **local
  program** that asks for exactly one credential, with a link to the page that issues it,
  and an **address that asks nothing** (Context7). The entries are the generated file
  named above. The hosted rows return when a chat is measured running the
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
