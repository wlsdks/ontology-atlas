---
title: "Agent accounts: which account a task runs on"
doc_type: spec
status: draft
area: agents
date: 2026-12-25
decisions: []
---

# Agent accounts: which account a task runs on

## Decision

Build, in small slices. **Approved to build on 2026-12-25**, for what *What the owner approved* lists; the frontmatter stays
`draft` until it is built, as the message check asks. First, Atlas stops copying a Claude sign-in for its chats. Then a person
lists the Claude accounts they already use, gives each project one, and can pick another for a single task, and sees how much
of each plan is used. Codex follows with the one account it has here. Signing in happens in Agents alone, never in a chat. An
account is a name and a folder, never a sign-in. Atlas never changes accounts by itself.

## Person and moment

A developer with a company account and a personal one presses Start in a project and needs the right account to open.
Remembered for: *the right account opens, and I can see which.* The owner asked for it on 2026-12-25.

*Episode* (`docs/DECISIONS.md`, 2026-09-08): after the owner changed accounts in the terminal, Atlas's chats stayed on the old
one and stopped at its limit. *Belief*: an account per project is the right size; users of another tool ask for it most.

## Today

Outside facts: `docs/research/2026-12-25-agent-accounts-without-credentials.md`. No policy brief was read. A terminal of Work
gets none of the variables Atlas was started with, so `claude` opens on `~/.claude` unless the person's shell files say
otherwise. Until slice 1, chats copied a terminal's sign-in between keychain items (record `e0c8ea7b`), and Atlas ended its
own sign-in questions after 5 seconds, which has signed people out, says Claude Code's changelog.

Tried with Claude Code 2.1.358, a throwaway home and made-up sign-ins. The default folder named in `CLAUDE_CONFIG_DIR` is
another sign-in than with nothing set. A signed-in folder moved to another path reports nobody, though its conversations are
still in it. A task resumed from another account's folder finds no conversation. A linked skills folder works; MCP servers the
person added do not come along. A `statusLine` in a `--settings` file gets both percentages and both reset times after the
first answer. The person's own line is then gone; run by Atlas's line on the same data, it shows as before. A second
`--settings` drops the whole first one, and with `disableAllHooks` nothing comes.

## Problem and alternatives

Chosen: point the tool at a folder, the documented way, where each account has a store of its own. Lost: doing nothing, since
Start runs plain `claude` and passes by an alias of another name; and copying sign-ins, since two copies can sign each other
out, and Anthropic's legal page forbids developers to "collect, store, or intermediate Claude.ai credentials or session
tokens".

**What would sink it:** *a second account feels like an empty tool.* In a bare folder it does. So accounts already in use come
first, and a new one shares skills and instructions. **Probe before slice 5:** the owner does one real task on a second
account. Pass: nothing missed.

## The choices

**Chats sign in for themselves** (slice 1). This overturns `e0c8ea7b` and the two sign-in records of 2026-09-08. The price is
one sign-in, on Claude's row in Agents (`ownSignIn`), before any browser opens; the typed words, past chats and the terminal's
sign-in stay. Nobody signs in inside a chat: it says so and leads to that row (`inAgents`). The row offers the ways that sign in Atlas's own folder and nothing else, and picks none; Anthropic Console, which signs in the whole computer, is made in a terminal. The copy is deleted,
never signed out, since it is the terminal's own. What is built on the Agent SDK may be called "Claude Agent", or "Claude" in
a menu of agents, so the row in Agents reads "Claude" and a chat "Claude Agent". The program stays "Claude Code".

**Accounts are rows with a radio.** The filled one opens new tasks: one for all agents, so choosing Codex's empties Claude's.
A project with an account of its own is named on that account's row (`usedIn`, `usedInMany`). A green dot with an address
means signed in; where the tool names none, as Codex, the word stands there. For `computer` Atlas sets nothing.

**Folders already signed in are used in place.** Only the tool writes there; Atlas signs nobody in or out. It looks for the
names `~/.claude-*` and in the one place it already lists for terminal profiles, and takes any folder they choose. It keeps
the path letter for letter, asks only when a person looks, one question at a time, and never ends one; the tool finishes. One that hangs has its turn for a minute: then the next press asks anew, and its late answer is dropped.

**A listed account opens past the person's shell.** A task on it starts the program itself with the folder named at the call,
`env CLAUDE_CONFIG_DIR=<folder> claude`, so no alias, function or exported variable of theirs has a say. **Their own options do
not apply there either**: what an alias adds, as `--model`, belongs in the account's settings. The terminal's own account opens
exactly as typed; where their shell names a folder for it, Atlas says so (`shellDecides`) and names no address.

**Asked before each start.** What is left is a `claude` on the search path that is itself a script. So before Start's agent and
each Continue on a listed account, that same program is asked in the task's folder who is signed in. The same address, nobody
signed in, or a first address starts it. Anything else starts nothing and says why: another account (both named), a key, no
program, a version too old to ask, no clear answer in 30 s. The folder, the branch and the message stay, and Continue tries
again and sends the message. The question adds one start of
the person's shell and about 0.1 s for the tool, 0.4 s the first time (Claude Code 2.1.358, signed out and without a network; a
signed-in answer was not measured).

Where nobody was signed in, the person may sign in as anyone in that terminal. So it is handed no status line and gives no
figures; the next Continue asks who it is. **What remains:** someone who changes the sign-in inside a running task. Its figures
count for the listed account until Atlas asks again, in Agents or before the next start, and are dropped then.

**What it cannot see.** `claude auth status` does not name a key that a project's own `.claude/settings.json` sets under `env`
(`ANTHROPIC_API_KEY`, `ANTHROPIC_AUTH_TOKEN`, `CLAUDE_CODE_OAUTH_TOKEN`, `ANTHROPIC_BASE_URL`), before or after the folder is
trusted; it does name `apiKeyHelper` and a provider switch there. Measured with 2.1.358, planted values and no network. Not
seen: an interactive session that uses such a key. It is the project's own choice, applies only once the person trusted the
folder, and holds in every terminal, not through Atlas; Claude Code's first lines name the billing. So no text of ours says that
an account pays, only that a task opened with that sign-in.

**How much of the plan is used, only as the tool says it** (slice 4). Atlas starts the agent of a task with a settings file of
its own for that run. Its status line passes on four figures, the five-hour and the weekly percentage and when each starts
anew, then runs the person's own line on the same data and shows what that prints. So Atlas reads their `statusLine` entry,
and nothing else of those files, when a terminal opens. Where the program is a script or, on the terminal's own account, what
their shell calls `claude` is more than Claude Code with plain options, as with `--settings`, Atlas hands over nothing. A figure is as of the last answer and says its time; it goes when its window starts anew. Codex's
own server answers the same (`account/rateLimits/read`), asked in slice 6 when a person looks.

**What comes along is a checkbox they see.** `add.share`, on at first, with `shareWhat` and `apart` behind its mark. It links
each personal skill, the instruction file and the folders `rules`, `commands` and `agents`, and looks again at each start.
Settings can hold a key that outranks the account, so they stay apart.

## Flow

1. When the person opens Agents, each agent has one block: its accounts as rows, with a radio under `column.newTasks` from two
   on, then its chat. Atlas asks each account once. Codex shows whether it is signed in.
2. When they press `add.action`, a dialog lists the accounts already signed in, under `add.here` and `add.hereWhat`. `add.use` adds one, named by its address until renamed.
3. When they press `add.fresh`, a terminal in the pane opens the tool in a new folder of Atlas. The account is added once the
   tool reports it, unless it is on the list (`add.same`).
4. When they open the box in Work, its line shows the tool, the account's name and its address: the project's, else the one
   with the radio. With one account, no Codex and nothing wrong, the tool alone. A pick is for this task (`once`) unless
   `keep` is pressed.
5. When they press Start, the folder is made, a listed account is checked (`taskAccount.checking`, and End stops it), and the
   agent opens on it. With two or more accounts the agent's tab names it. The task's plain terminals, and the shell after the
   agent, start on it too, but they are the person's own shell: a startup file that exports `CLAUDE_CONFIG_DIR` has the last
   word there. Continue uses the same account for good; changing the project's account touches new tasks only.
6. When the agent has answered, the account's row in Agents shows both limits, when each starts anew and as of when. In Work
   one line above "This computer" shows them for the open task's account, or the box's: its name, `usageFiveHour`,
   `usageWeekly`. After an hour it is grey. Its time shows on hover, and a press opens Agents.

## States

Website: none. Windows and Linux: no accounts, since terminals need a Mac. *Words only*: no picture yet.

| State | What the person sees | What they can do |
|---|---|---|
| Asking (*words only*) | the address last accepted, grey and without a dot; `checking` when there is none; after 20 s `noAnswer`. The row still fills when the answer comes | go on. Start asks anew |
| Checking before a start, in a task (*words only*) | `taskAccount.checking` | End |
| A start that the check refused, in a task (*words only*) | `taskAccount.notStarted`, with one of `notChecked`, `otherAccount`, `keyUsed`, `noProgram`, `tooOld`, `scriptDecides` | `tryAgain`, which is Continue; `manage` |
| Signed out (in the box: *words only*) | hollow dot, `signedOut`; under the box `taskAccount.signedOut` | `signIn`, on Atlas's own folders only. Start opens the tool, which does not ask: it answers the message with "Please run /login". In Agents `signInEnded` says to type that |
| The terminal's own account signed out, in Agents | `signedOut`, and `signInByTerminal` in the figures' place | sign in where they always do; Atlas asks again by itself when they come back to the window. A press that opens a terminal comes with slice 5 |
| Another account than the one last accepted | amber dot, the new address, `before`; `signInChanged` in the list and under the box; no figure | `accept`; in the box `startSwitched`, or another account |
| A key outranks one account, or all | the key's name in the address's place, and `keyUsed`; for all, `keyForAll` once above the list, with the radios off | start on the terminal's account, on the key. A listed one starts nothing |
| Their shell decides the terminal's account, or a script a listed one (*words only*) | `shellDecides` in the address's place, without a dot; no usage | start on the terminal's account, as before, or choose a listed one, which opens past the shell |
| Claude Code too old to ask, or its answer not readable (*words only*) | the grey address, and `updateToSee` or `notRead`; never `signedOut` | go on |
| Usage in Agents | two columns, `column.fiveHour` and `column.weekly`: the percentage used, a bar, when the limit starts anew. Brighter from 70 %, amber from 85 %. The heads show only while a row has a figure | go on |
| No figure (*words only*) | before an answer, or once both windows started anew: `usage.afterAnswer`; after an answer without one (another plan, a key, hooks off): `usage.none`. In Work nothing | go on |
| Folder gone, in Agents | amber dot, `folderGone`, the path; no radio | `repick`; `takeOff` in the menu |
| Folder gone, in a task | `gone`, the path, `goneKept`; no Continue | `repick` first, open a terminal, `manage` |
| Folder there, made anew without the task's conversation, in a task (*words only*) | `noConversation`, the path, `goneKept`; no Continue | the same |
| The same folder, but Claude Code removed the conversation (*words only*) | `taskAccount.removed` | Continue: a new conversation in the same task |
| The project's account left the list (*words only*) | the box's line reads the tool and `pick`; under it `pickOne`; Start is off | pick one: it becomes the project's, without `once` |
| Looking for accounts; the largest case, 16 | `add.looking`; rows join from the top as each answers, and the pane scrolls; a signed-out folder is not listed | `add.use`, `add.chooseFolder` |

Claude Code removes a conversation that was not used for a while: "The default is 30 days and the minimum is 1"
(`cleanupPeriodDays`, https://code.claude.com/docs/en/claude-directory, read on 2026-12-25). Atlas takes a folder made after the
task began, by its creation time, for another one.

`noProgram` promises no way out: the installer puts `claude` in `~/.local/bin` but leaves the search path to the person
(https://code.claude.com/docs/en/troubleshoot-install, read on 2026-12-25), so an update alone may not end it.

**`repick` takes a folder** where the tool reports the same account, or nobody, as a moved folder always does; the tool then
asks once. In a task the folder must also hold its conversation. Another account's folder is refused (`otherAccount`).

## Copy and mistakes

The words are in `messages/{en,ko}`: `agents.json` (`accounts`), `workStatus.json` (`taskAccount`) and `agentSetup.json`
(`inAgents`, `ownSignIn`); Japanese and Chinese are drafts. The box takes `signInChanged`, `before` and `keyUsed` from `accounts`. Slice 1
rewrites the lines that say a Claude chat uses the terminal's sign-in, and those that call the chat Claude Code. The redrawn page made
`agents.workspace.agents` "Agents" and `agents.chat.others` "{count} other agents".

An account taken off by mistake is put back (`putBack`); its folder was not touched. One a running task uses cannot be taken
off (`inUse`). `signOut` is only for Atlas's folders, after one question, by the tool's own command; the conversations stay.

## Slices

| Slice | True when it lands | Checks, all new |
|---|---|---|
| 1 Chats sign in for themselves | Atlas copies no Claude sign-in and ends no sign-in question halfway | From a home whose chats used a copy: the chat leads to Agents, the typed words wait there and Send sends them after it, the terminal's keychain item is the same, Atlas's copy is gone |
| 2 Who is signed in | Agents shows `computer`, its address or key, and the program | With a planted alias, slow shell file, key and missing program, the row says what a terminal of Work then shows. Ten openings in a minute ask once. A stand-in that answers after 8 s finishes, also when Atlas quits at 2 s |
| 3 Accounts in use | Folders used in place; the project's account; another for one task; Work sees their sessions | Criteria 1 to 3 |
| 4 Usage | Each Claude account shows its two limits, in Agents and in Work | With a made-up sign-in and a stand-in service: both figures and times arrive after one answer, on the right one of two accounts. The person's own line, from their settings and from the project's, prints what it prints without Atlas. An alias with `--settings` keeps all of it. No other field of the status line's data is kept, and no request of Atlas's own leaves |
| 5 A new sign-in | A second Claude account in Atlas's folder, sharing skills and instructions | Criterion 4. The tool's own list of ways shows whole |
| 6 Codex, one account | Signed in or not, its limits, and a task can start with it | The checks of slice 2 with Codex. After Quit no Codex program is left |

## What the owner approved

Asked by the lead and answered yes on 2026-12-25, to build as drawn. They were told that passwords and sign-in data are not
looked at. Slice 1 they left to the lead, who chose it; they see its screen before it lands.

1. Asking Claude or Codex, through a terminal, which account is signed in, to show it on screen.
2. Keeping on this computer only the account's name, folder and email, and the account chosen per project and per task.
3. Using folders already signed in elsewhere in place, uncopied, and reading the conversation state there, to show such tasks.
4. Making a folder for a new account and linking skills and instructions.
5. Later that day: signing in only in Agents, the chat apart from the terminal; and showing how much of the plan is used.

6. Reading the one `statusLine` entry of the person's Claude settings as Atlas opens a terminal, so that their own line goes on
   showing; and keeping on this computer the last percentages, when each limit starts anew and when they were read. Nothing
   else of a settings file is read or kept, and none is written.

**Waiting for the owner's word:** the press "Change" beside the program, which earlier pictures showed (its words are gone
until then); and when a sign-in ends (`endsSoon`).

**Rules that change, each with its record:** exception fifteen goes with slice 1; `local-first.md`, promise 3; the thirteenth
exception (the question, the variable, the folders, and for slice 4 the settings file and the read of `statusLine`, allowed
since `15542cd2`); the fifth and its Session files (homes).

**Open risks.** Anthropic's page for the Agent SDK, which chats use, does not let other developers offer a claude.ai sign-in
without its approval. Whether Atlas's chats may use a plan, and whether its Commercial Terms reach an app on the person's own
computer, is not clear to us. No person has read OpenAI's terms on several accounts, so several Codex accounts wait.

## Out of scope

Changing accounts at a usage limit, or suggesting it. Anthropic's usage
address, costs and token history. Figures of a `claude` the person starts by hand. Moving a task to another account. Telling
two Console sign-ins apart. A permission mode, start arguments and a trial message.

## Acceptance criteria

1. Given two signed-in folders, shell files that name neither, and a project set to the second, when Start is pressed, then
   `claude auth status`, typed after the agent ends and in a plain terminal of the task, names the second. The next box shows
   the project's again.
2. Given a task begun on the second account, when the project's account changes and Continue is pressed, then the same
   conversation goes on. With that folder moved away there is no Continue and no message is sent; picked again, it goes on.
3. Given a folder used in place and a stand-in tool that writes nothing, when it is added, used and taken off, then it is byte
   for byte the same, and no code of slices 2 to 6 opens a sign-in file or the keychain.
4. Given a new account that shares, then a personal skill and an instruction of the first work in it, and a key in the first
   one's settings does not reach it. With sharing off, only the links are gone.
5. The owner, on five tasks after slice 3, uses two accounts and never opens a terminal to find out which one is used. With
   fewer than five in a week, the lead asks them why.

## Risks

- **The wrong account opens**, because a shell file or a script names a folder. So the program is started past the shell, and
  asked first.
- **Nothing opens although all is well**, because `claude` is known to an alias only, as an older installer left it, or a shell
  takes over 25 s. The row says so, and the terminal's own account stays offered.
- **The address shown is not the account used**, because the tool reports a cached copy and another app can swap the sign-in.
  `add.elsewhereWhat` says that another app manages the folder, and nothing on screen says who is billed.
- **A sign-in is lost and Atlas is blamed.** So questions are rare and never ended; before Claude Code 2.1.317 Atlas does not
  ask. A tool that hangs therefore holds the next question back, a minute at most, and a start pressed meanwhile may answer that
  the account could not be checked. Its process stays, so only a press puts the same question again, one a minute and ten at most
  until the tool answers; the page's own rounds put none beside it. A shell that hangs before the tool does not: it is ended first.

## Forecast and later

65% that criterion 5 holds. The lead reads it with the owner a week after slice 3 lands. Later: several Codex accounts, after
a person has read the terms. The MCP servers a person added, if the probe misses them. Guessed, since no real sign-in was
used: that deleting Atlas's copy leaves the terminal signed in, and that a real plan's figures arrive as the made-up ones did.

## Revisions

- 2026-12-25: after the research, the end of copied sign-ins became slice 1 and Codex kept one account. Then approved, and
  brought to the accepted pictures: rows with a radio, no name asked first, `repick`.
- 2026-12-25: slice 1 built (`cbd5ffbb`). The three rows are flags of `claude auth login`, which has none for Bedrock, Vertex or
  Foundry: an organization that sets one for the whole computer gets no card. Two things the plan had not listed: the
  Settings line on what stays on this computer (`settingsMenu.runtimes.diskNote`) also said that chats use the terminal's
  sign-in, and automations did not look again after a sign-in until Atlas restarted. A Claude never used in Atlas keeps the
  setup card, whose install now ends at the same three rows.
- 2026-12-25: the owner saw the built card in the chat and moved signing in to Agents. The chat and the setup card beside it end
  in one button to Claude's row, the words typed wait for the person's own Send, and that row has Sign out.
- 2026-12-25: a security review took Anthropic Console out of the ways to sign in inside Atlas. `claude auth login --console`
  stores its sign-in outside Atlas's folder, so Sign out here did not undo it and it can end the computer's subscription sign-in.
  One made in a terminal still works for chats. Sign out now asks again before it says anything, and is not offered
  while the computer's own sign-in answers. A sign-in in Atlas's folder without the mark of one made in Atlas is not used, and stays until
  the person presses a sign-in: that deletes it first, since `claude` could sign it out and it may be the terminal's, or starts none. A
  waiting chat opens whenever Agents finds Claude signed in, also from a terminal. Slice 3 has to decide on `consoleWarn` again.
- 2026-12-25: the Agents page was redrawn before slice 2, since a card per fact left no place for accounts. A list on the frame's
  ground, one page of lines, and a section per question. Built first: the chat's section with every state of slice 1, and Details,
  which took Check connection, the website and Remove. The section of the accounts new tasks open with comes with slice 2.
  Taken out: the setup steps, the logos, the page's introduction and the card that repeated the MCP tab.
- 2026-12-25: with an Anthropic Console sign-in on the computer and a plan signed in inside Atlas, `claude` uses the plan. The row
  had said that chats use the computer's and hid Sign out; it now says that the computer has one, and offers Sign out whenever Atlas's
  folder holds a sign-in. A sign-in there without the mark asks for a sign-in also when the computer has its own, as the chats do, and the
  press deletes it as a file too, on Windows and Linux as on the Mac.
- 2026-12-25: while the page's form is drawn anew, slices 2 and 3 have the part any form needs, `src/features/agent-accounts`: asking in
  turn, the state of each account, choosing, adding, renaming, taking off and putting back, usage, and their words. No screen reads
  it yet. One state was added: shell settings that decide the account, where only the terminal's own still opens a task. A window
  whose reset has passed is not shown, also before the list is read again; the list is read each minute while the screen shows.
- 2026-12-25: the owner asked for usage, now slice 4, and approved reading `statusLine` and keeping the last figures. The Rust
  side and the link of slices 2 to 4 are built (`faba1f0b`, `276d65d0`, `15542cd2`); no screen is joined yet. A changed
  `statusLine` shows from the next agent on.
- 2026-12-25: a review found that a shell function which picks the folder opened another account than the one shown. Now the
  person's shell comes first (`14172c8d`): no address, no usage and no choice there. Figures count only from a terminal opened
  after the last change of the sign-in, and Continue needs the conversation in the account's folder.
- 2026-12-25: a second review opened a task on another account in five more ways: an alias to a script, an alias of an alias, a
  function through a second one, one that zsh loads later, and a shell slower than the wait. Reading the person's shell is a guess, so
  for listed accounts it went. The program is started past the shell, and asked before each start (`8f45d319`).
- 2026-12-25: overturned: "A key outranks one account: Start goes on, on the key". A listed account now starts nothing then,
  since another would pay than the account shown. The terminal's own still starts.
- 2026-12-25: Continue was refused wherever the conversation's file was gone, so also after Claude Code's own 30 days. Now only
  where the account's folder was made anew. Plan figures wait for no lock, and those from before the first known address are dropped.
- 2026-12-25: a third review signed in as someone else inside a task that had started signed out, and their figures stood at the
  listed account. Such a terminal gives no figures now.
- 2026-12-25: the owner chose the page's form, and it is built: everything on one page, a block for each agent with its accounts as
  rows, then its chat. It replaces the list and its page of lines. The chat's row names the address of the chat's own sign-in. That is new for the page: Rust takes it from the answer of
  `claude auth status` it already asks for in Atlas's folder, hands it over with the setup plan, and stores and logs it nowhere. A
  terminal's own `CLAUDE_CONFIG_DIR` question and this one stay two questions. Not joined yet: Work's box and its usage line.
- 2026-12-25: tried with Claude Code 2.1.358 in a made-up home without a network: in a folder that was set up before and is signed
  out, it does not ask for a sign-in. It takes the first message, answers "Not logged in · Please run /login" and leaves the message
  unanswered. The row in Agents says so now; Work has to say that the message must be sent again.
- 2026-12-25: a fourth review signed in as somebody else in a terminal while Agents was open: the row kept the address and figures of
  before for as long as the page stood. Every account is now asked again as the person comes back, and before figures newer than its
  answer show; those wait for the answer. `accept` and `add` take the address the person saw, and answer `signInChanged` where the
  tool named another since. The chat's row names an address only where the tool says that it used Atlas's folder.
- 2026-12-25: a tester used the built app. An exported `CLAUDE_CONFIG_DIR` read as a changed sign-in; it is `shellDecides` now, as an
  alias is. Listed accounts can be chosen beside it: they open past the shell since `8f45d319`, so the "no choice there" of the first
  review no longer holds. An account added and moved in one run was asked about in its old folder until a restart; the list's folder
  counts now. The keyboard stays on the row a press was made in.
- 2026-12-25: the tester let `claude auth status` hang once; every later start waited for that question, and the tool was not asked
  again before a restart. A press now goes past it after its minute. On coming back to the window an answer older than ten seconds is
  not taken any more: it showed the person of before for up to a minute.
- 2026-12-28: chats open with the chosen account too. They were left out because they ran on another program; since then a chat is
  the person's own Claude Code in a terminal of Atlas, as a task is. A new one takes the account of a new task of its project, keeps
  it for good, and refuses where that account cannot be used. The question whether a chat may use a plan was one of the Agent SDK,
  which no chat runs on now. Taking an account off the list still counts the tasks that run on it, and not the chats.
