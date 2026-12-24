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

Build, in small slices. First, Atlas stops copying a Claude sign-in for its chats. Then a person lists the Claude accounts
they already use, gives each project one, and can pick another for a single task. Codex follows with the one account it has
here.

An account is a name and a folder, never a sign-in. Atlas holds no sign-in and never changes accounts by itself. Asked for
were connection settings for agents in terminals, and connecting accounts: both stand in one section of an agent's detail on
`/agents`, and the choice stands in the box of Work.

## Person and moment

A developer with a company account and a personal one presses Start in a project and needs the right account to open.
Remembered for: *the right account opens, and I can see which.*

- *Request* (owner, 2026-12-25): both of the above.
- *Episode* (`docs/DECISIONS.md`, 2026-09-08): after the owner changed accounts in the terminal, Atlas's chats stayed on the
  old one and stopped at its limit. On 2026-12-02 (`e0c8ea7b`) Atlas showed Claude signed out while the terminal was signed
  in.
- *Belief*: an account per project is the right size. Users of another tool ask for it most, with no silent fallback, because
  the wrong one was billed and nothing showed it (stablyai/orca#23227).

## Today

No policy brief was read, only `pnpm decisions:find`. Outside facts come from the [research of 2026-12-25](../research/2026-12-25-agent-accounts-without-credentials.md).

- `/agents` shows one agent's chat steps and its MCP path (`src/views/agents/ui/chat/ChatAgentDetail.tsx`), nothing on
  terminals. A terminal of Work gets none of the variables Atlas was started with, so `claude` opens on `~/.claude` unless the
  person's shell files say otherwise.
- Chats copy a terminal's sign-in between keychain items (`src-tauri/src/acp/isolation/credential_mirror.rs`) and, among
  several, take the one whose token lapses last.
- Atlas's own sign-in button allows a subscription only: `--claudeai` in `src-tauri/src/acp/isolation/sign_in.rs:307`. The
  tool also offers Console and SSO.
- Atlas ends its own sign-in questions after 5 seconds: `LOGIN_PROBE_TIMEOUT`, `src-tauri/src/acp/bounded_command.rs:36`, used
  in `detection/login_probe.rs:59` and `isolation.rs:378` and `:418`. A question ended halfway has signed people out (Claude
  Code's changelog).
- The email in `claude auth status` is a cached copy, not read from the sign-in (measured, 2026-09-08). The detection code
  keeps it out of memory on purpose (`detection/login_probe.rs:8`).

Tried with Claude Code 2.1.358 and Codex 0.163.0, a throwaway home, a scripted model and made-up keys:

| Tried | Result |
|---|---|
| `CLAUDE_CONFIG_DIR` set to the default folder; the same with a slash at the end | Each asks the keychain for another item than with nothing set, so each is another sign-in |
| Resume a task from another account's folder | "No conversation found"; Continue would then send the first message again |
| A skills folder linked from the first account; MCP servers the person added | The skill works; the servers do not come along |
| A key in the environment or in a linked settings file | `claude auth status` names the key, not the account |

## Problem and alternatives

- **Nothing.** Claude Code documents one folder per account behind an alias. Start runs plain `claude`, so the alias is not
  used.
- **Copy sign-ins into Atlas.** Lost: a renewal token works once, so two copies can sign each other out. Anthropic's legal
  page says developers "may not collect, store, or intermediate Claude.ai credentials or session tokens".
- **Point the tool at a folder.** Chosen: the documented way, and each account has a store of its own.

**What would sink it:** *a second account feels like an empty tool.* In a bare folder it does. So accounts already in use come
first, and a new one shares skills and instructions. **Probe before slice 4:** the owner does one real task on a second
account. Pass: they do not go back to their old terminal for something missing.

## The choices

**0. Chats sign in for themselves.** This overturns `e0c8ea7b` and the two sign-in records of 2026-09-08, whose reason was to
spare the owner a second sign-in. The price is that sign-in, once.

- *Someone who only used chats*, on the day it goes: their next chat opens on the card `ownSignIn`, before any browser. It
  offers every way the tool offers, side by side and none chosen: `plan`, `console` with `consoleWarn`, and `sso`. After
  Claude's own page the chat opens. The words they typed, past chats and the terminal's sign-in stay. The update's notes say
  it too.
- *Someone who signed in from Atlas before*, or whose organization signs in the whole computer, sees nothing.
- *What goes:* the copying code, the link to Claude's sign-in file, exception fifteen, and the profile listing used for it.
  The listing for session files stays. So does the Codex chats' link to Codex's own file, until its terms are read.
- *The copy is deleted, never signed out:* it is the terminal's own sign-in, and signing it out could end the terminal's.
- *The chat's name.* For what is built on the Agent SDK, Anthropic allows "Claude Agent", or "Claude" inside a menu of agents,
  not "Claude Code". So the row in Agents reads "Claude" and a chat "Claude Agent". The program and its terminals stay "Claude
  Code".

**1. What stays of "connection settings".** The tab Chat agents becomes **Agents**, since it holds more than chats. The
section `heading` has:

- where the program is and its version, the first question when Start fails; `choose` only when the shell finds none;
- who is signed in, or which key is used instead, the reason for the section;
- `again`, which asks in the person's own shell as Start would; no model is called, so it costs nothing;
- the default for new tasks, which is an account and so decides the tool too: no separate default agent.

`computer` is the absence of a setting: Atlas sets no variable. Cut: a permission mode (the tool has its own, and Harness
shows it), start arguments and variables (they could switch off its checks), an on and off switch, and a trial message.

**2. Folders already signed in are used in place.** `add.here` lists them above the way to sign in anew.

- *Gain:* no new sign-in, and their conversations, skills and settings are there. Only the tool writes there, what it writes
  when their other terminal opens it. Atlas offers no sign-in, sign-out or sharing for such a folder.
- *Two programs, one sign-in:* it is the same tool on the same store, as with two windows. Users report that several processes
  renewing at once can still lose it. So Atlas asks only when a person looks, never on a timer, one question at a time, and
  never ends one: it stops waiting, and the tool finishes.
- *No dependence on the other app:* Atlas keeps the path only, letter for letter. It says so when the folder is gone or the
  reported account changed. The report can lag behind a sign-in the other app swapped, and `add.elsewhere` says so.

**3. What comes along is a switch they see, not a rule to guess.** `add.share`, on at first, stands before the sign-in with
`shareWhat` under it and `apart` for the rest; it stays in the account's row. It links each personal skill, the instruction
file and the folders `rules`, `commands` and `agents`, and looks again at each start. Off removes only the links. Settings
stay apart because they can hold a key that outranks the account; conversations and memory, because they would mix clients.

## Flow

1. When the person opens Claude in Agents, Atlas shows the program, `computer` and the accounts, and asks each once. Codex
   shows its program and whether it is signed in; signed out, it asks for that itself when it opens.
2. When they press `add.action`, a panel lists the folders found and asks each in turn. `add.use` adds one, named by its email
   until renamed.
3. When they choose `add.fresh`, type a name and press `add.signIn`, a terminal in the panel opens the tool itself in a new
   folder of Atlas, and the tool offers its own ways to sign in. The account is added once the tool reports it. One already on
   the list is not added again (`add.same`).
4. When they open the box in Work, the line `label` shows the tool, the account's name and who it is: the project's account,
   else the default. Pressing it lists the accounts, and Codex with its one. A choice counts for this task (`once`); `keep`
   makes it the project's.
5. When they press Start, the agent and the task's plain terminals open on that account. The task's head names it once there
   are two. Continue uses the same one for good; changing the project's account touches new tasks only.

## States

Website: none. Windows and Linux: no section, since terminals need a Mac.

| State | What the person sees | What they can do |
|---|---|---|
| Asking; shell slow | `checking` in that row; after 20 s `noAnswer`, and the row still fills when the answer comes | go on; `again` |
| No program; wrong file chosen | `missing`; `notIt` | `choose`, `again` |
| Signed in, account not named (Codex always) | `unnamed` | go on |
| A chat without its own sign-in | `ownSignIn` | one of its three ways |
| Signed out, or ending within 7 days | `signedOut`, `endsSoon`; the box says the tool will ask first | `signInAgain` for Atlas's folders; Start |
| Another account than the one last accepted | `switched`; Start waits | `accept`, or another account |
| A key outranks the account | `keyUsed` | Start goes on |
| Folder gone: Agents; a task | `folderGone`; `gone`, without Continue | take it off; open a plain terminal |
| The project's account left the list | `pickOne`; Start is off | choose |
| Largest case, 16 folders found | the panel scrolls; rows stand at once and fill one by one | `add.use` |
| Signing in | `add.waiting` and `add.consoleWarn` over the terminal | `add.stop`; nothing stays behind |

## Copy

The words are in `messages/{en,ko}/agents.json`, group `accounts`, `workStatus.json`, group `taskAccount`, and
`agentSetup.json`, group `ownSignIn`; Japanese and Chinese are drafts. The keys above are from these groups.

- Slice 1 rewrites the lines that say a Claude chat uses the terminal's sign-in: `acpChat` (`hintTerminal`, `signInHint`,
  `credentials-link`), `agentSetup.remove.bodySignIn`, `agents.chat.signedInCopied`. It also rewrites those that call the chat
  Claude Code, such as `agentSetup.sheet.stepConnector`.
- Slice 2 makes `agents.workspace.agents` "Agents" and `agents.chat.mcpTitle` "MCP".
- No tool's name or mark stands in the name of a feature.

## Mistakes and edge cases

- Taken off by mistake: `putBack`; the folder was not touched. An account a running task uses cannot be taken off (`inUse`).
- `signOut` is only for Atlas's folders, after one question, by the tool's own command; the conversations stay.

## Slices

| Slice | True when it lands | Checks, all new |
|---|---|---|
| 1 Chats sign in for themselves | Atlas copies no Claude sign-in, ends no sign-in question halfway, offers every way to sign in and names the chat Claude Agent. Needs no other slice | From a home whose chats used a copy: the card comes before any browser, the typed words are sent once after it, the terminal's keychain item is byte for byte the same, and Atlas's copy is gone. A stand-in that answers after 8 seconds is not ended. A planned run that comes first ends with the reason and works after the sign-in |
| 2 Who is signed in | Agents and the box say which program and account Start would use | With a planted alias, slow shell file, key and missing program, the row says what a terminal of Work then shows. Ten openings in a minute ask each folder once |
| 3 Accounts in use | Folders used in place; the project's account; another for one task; Work sees their sessions | Criteria 1 to 3 |
| 4 A new sign-in | A second Claude account in Atlas's folder, sharing skills and instructions | Criterion 4. The tool's own list of ways shows whole. The first task gets its message once, after the tool's own first questions |
| 5 Codex, one account | Its program, signed in or not, and a task can start with it (slice 5 of Start work moves here) | The checks of slice 2 with Codex. After Quit no Codex program is left |

Start work's slice 3 keeps the account in the task's line, so slice 3 here lands before it or with it.

## What needs the owner's yes

Nothing here is approved. Point 1 can be asked alone and first; 2 to 6 fit one question.

1. **Chats need a sign-in of their own, once** (slice 1), Atlas deletes the copy it made, and the chat's name changes.
2. **Ask in their shell** (slice 2). When they look at Agents or the box, Atlas runs their shell files and asks the tool for
   its version and sign-in. Held in memory: signed in or not, email, plan, end date, and the name of a key's source, never the
   key. This lifts today's rule that the email never enters memory.
3. **Keep on this computer** (slice 3): each account's name, folder and last accepted email; each project's account; the
   account in a task's line.
4. **Use folders made elsewhere** (slice 3). Atlas lists the names `~/.claude-*` and the one place it lists for terminal
   profiles, now to ask the tool there, and takes any folder they choose. The tool writes there as usual.
5. **See the sessions in those folders** (slice 3) as Work does for `~/.claude`, or a waiting task would not show.
6. **Make a folder for a new account** (slice 4), in Atlas's data, linked to their skills and instructions.

Rules: exception fifteen goes with slice 1; `local-first.md`, promise 3; the thirteenth exception (variable, question,
folders); the fifth and its Session files (homes). Each needs its record.

**Open risk: chats.** Chats reach Claude through the Agent SDK's adapter, and Anthropic's page for that SDK does not let other
developers offer a claude.ai sign-in without its approval, while its page for the Claude Code program lets people sign in to
it themselves. Whether Atlas's chats may use a plan is not clear to us, and slice 1 leaves the button that signs in to one as
the chats' main way.

**Open: two pages for a person, not an agent.** Anthropic asks for its Commercial Terms from products that run Claude Code; it
does not say whether an app on the person's own computer is one, and Start work has the same question. OpenAI's terms on
several accounts are unread, so several Codex accounts wait.

## Out of scope

- Accounts for chats, while the risk above is open. They keep one sign-in.
- Changing accounts at a usage limit, or suggesting it.
- Moving a task to another account: the conversation is not there.
- Telling two Console sign-ins apart: folders do not, says the tool's page. Signing in that way stays possible.
- Gemini and others keep today's hint.

## Acceptance criteria

1. Given two signed-in folders, shell files that name neither, and a project set to the second, when Start is pressed, then
   `claude auth status`, typed after the agent ends and in a plain terminal of the task, names the second folder. After a pick
   for one task, the next box shows the project's again.
2. Given a task begun on the second account, when the project's account changes and Continue is pressed, then the same
   conversation goes on. With that folder moved away there is no Continue, and no message is sent.
3. Given a folder used in place and a stand-in tool that writes nothing, when it is added, used and taken off, then the folder
   is byte for byte the same, and no code of slices 2 to 5 opens a sign-in file or the keychain.
4. Given a new account that shares, then a personal skill and an instruction of the first account work in it, and a key in the
   first account's settings does not reach it. With sharing off, only the links are gone.
5. The owner, on five tasks after slice 3, uses two accounts and never opens a terminal to find out which one is used. With
   fewer than five in a week, the lead asks them why.

## Risks

- **The wrong account still opens**, because a shell file names a folder. So the agent's line sets it after those files, and
  slice 2 asks in that same shell.
- **The name shown is not the account used**, because another app swapped the sign-in. So such a row says that the name can
  lag, and nothing on screen says who is billed.
- **A sign-in is lost and Atlas is blamed.** So questions are rare and never ended halfway. Claude Code before 2.1.317 could
  lose one to such a question; there Atlas shows the folder's name and does not ask.

## Forecast

65% that criterion 5 holds. The lead reads it with the owner a week after slice 3 lands.

## Later

1. Several Codex accounts, once a person has read the terms.
2. The limits of a terminal task, from the tool's own status line: only plans have them, and only after a first answer. Until
   then nothing is shown, never a zero.
3. The MCP servers a person added, shared too, if the probe misses them.

## Guesses

- That `claude auth status` names the email when signed in: read in the records, tried signed out only.
- That deleting Atlas's copy leaves the terminal signed in: nothing revokes it, but no real sign-in was used to try it.
- That a chosen folder's path matches the one the sign-in was made with. If not, the folder looks signed out.
- Work's session list also ends `claude agents --json` after 5 seconds. Whether that can hurt a sign-in is not known.

## Owner question

Point 1 above now, then 2 to 6 as one. None on the design.

## Revisions

- 2026-12-25: first draft. After the research, the end of copying sign-ins became slice 1, chats lost their choice of account,
  and Codex keeps one account until a person has read OpenAI's terms.
