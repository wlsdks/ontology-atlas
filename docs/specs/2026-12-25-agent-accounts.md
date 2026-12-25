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
lists the Claude accounts they already use, gives each project one, and can pick another for a single task. Codex follows with
the one account it has here. An account is a name and a folder, never a sign-in. Atlas never changes accounts by itself.

## Person and moment

A developer with a company account and a personal one presses Start in a project and needs the right account to open.
Remembered for: *the right account opens, and I can see which.* The owner asked for it on 2026-12-25.

*Episode* (`docs/DECISIONS.md`, 2026-09-08): after the owner changed accounts in the terminal, Atlas's chats stayed on the old
one and stopped at its limit. *Belief*: an account per project is the right size. Users of another tool ask for it most, with
no silent fallback, because the wrong one was billed and nothing showed it.

## Today

No policy brief was read, only `pnpm decisions:find`. Outside facts:
`docs/research/2026-12-25-agent-accounts-without-credentials.md`.

A terminal of Work gets none of the variables Atlas was started with, so `claude` opens on `~/.claude` unless the person's
shell files say otherwise. Until slice 1, chats copied a terminal's sign-in between keychain items
(record `e0c8ea7b`), and Atlas ended its own sign-in questions after 5 seconds. A question ended halfway has signed people out, says Claude
Code's changelog.

Tried with Claude Code 2.1.358, a throwaway home and made-up sign-ins. The default folder named in `CLAUDE_CONFIG_DIR` is
another sign-in than with nothing set, and so is the same path with a slash at the end. A signed-in folder moved to another
path reports nobody signed in, though its conversations are still in it. A task resumed from another account's folder finds no
conversation. A skills folder linked from the first account works; the MCP servers a person added do not come along.

## Problem and alternatives

Chosen: point the tool at a folder. It is the documented way, and each account has a store of its own. Lost: doing nothing,
because Start runs plain `claude` and so passes by an alias of another name; and copying sign-ins into Atlas, because a
renewal token works once, so two copies can sign each other out, and Anthropic's legal page says developers "may not collect,
store, or intermediate Claude.ai credentials or session tokens".

**What would sink it:** *a second account feels like an empty tool.* In a bare folder it does. So accounts already in use come
first, and a new one shares skills and instructions. **Probe before slice 4:** the owner does one real task on a second
account. Pass: they do not go back to their old terminal for something missing.

## The choices

**Chats sign in for themselves** (slice 1). This overturns `e0c8ea7b` and the two sign-in records of 2026-09-08. The price is
one sign-in, on Claude's row in Agents (`ownSignIn`), before any browser opens; the typed words, past chats and the terminal's
sign-in stay. Nobody signs in inside a chat: it says so and leads to that row (`inAgents`). The row offers the ways that sign in Atlas's own folder and nothing else, and picks none; Anthropic Console, which signs in the whole computer, is made in a terminal. The copy is deleted,
never signed out, since it is the terminal's own. What is built on the Agent SDK may be called "Claude Agent", or "Claude" in
a menu of agents, so the row in Agents reads "Claude" and a chat "Claude Agent". The program stays "Claude Code".

**Accounts are rows with a radio.** The filled one opens new tasks: one for all agents, so choosing Codex's empties Claude's.
A project with an account of its own is named on that account's row (`usedIn`, `usedInMany`). A green dot with an address
means signed in; where the tool names none, as Codex, the word stands there. `computer` is the absence of a setting: Atlas
sets no variable for it.

**Folders already signed in are used in place.** Only the tool writes there. Atlas signs nobody in or out there and shares
nothing into it. It looks for the names `~/.claude-*` and in the one place it already lists for terminal profiles, and takes
any folder they choose. It keeps the path letter for letter, asks only when a person looks, one question at a time, and never
ends one. It stops waiting, and the tool finishes.

**What comes along is a checkbox they see.** `add.share`, on at first, with `shareWhat` and `apart` behind its mark. It links
each personal skill, the instruction file and the folders `rules`, `commands` and `agents`, and looks again at each start.
Settings stay apart because they can hold a key that outranks the account; conversations and memory, because they would mix
clients.

## Flow

1. When the person opens Claude in Agents, Atlas shows the accounts under `newTasks`, then the chat, MCP and program rows
   (`missing` when the shell finds none), and asks each account once. Codex shows whether it is signed in.
2. When they press `add.action`, the pane lists the accounts already signed in. `add.use` adds one, named by its address until
   renamed.
3. When they press `add.fresh`, a terminal in the pane opens the tool itself in a new folder of Atlas. The account is added
   once the tool reports it. One already on the list is not added again (`add.same`).
4. When they open the box in Work, its line shows the tool, the account's name and its address: the project's account, else
   the one with the radio. With one account, no Codex and nothing wrong, it shows the tool alone. A pick counts for this task
   (`once`); `keep` makes it the project's.
5. When they press Start, the agent and the task's plain terminals open on that account. With two or more accounts the agent's
   tab names it. Continue uses the same one for good; changing the project's account touches new tasks only.

## States

Website: none. Windows and Linux: no accounts, since terminals need a Mac. *Words only*: no picture yet.

| State | What the person sees | What they can do |
|---|---|---|
| Asking (*words only*) | the address last accepted, grey and without a dot; `checking` when there is none; after 20 s `noAnswer`. The row still fills when the answer comes | go on. Start pressed now waits up to 5 s, then opens |
| Signed out (in the box: *words only*) | hollow dot, `signedOut`; under the box `taskAccount.signedOut` | `signIn`, on Atlas's own folders only. Start: the tool asks first, and the message goes once, after it |
| Another account than the one last accepted | amber dot, the new address, `before`; `switched` in the list and under the box | `accept`; in the box `startSwitched`, or another account |
| A key outranks one account, or all | the key's name in the address's place, and `keyUsed`; for all, once above the list, with the radios off | Start goes on, on the key |
| Folder gone, in Agents | amber dot, `folderGone`, the path; no radio | `repick`; `takeOff` in the menu |
| Folder gone, in a task | `gone`, the path, `goneKept`; no Continue | `repick` first, open a terminal, `manage` |
| The project's account left the list (*words only*) | the box's line reads the tool and `pick`; under it `pickOne`; Start is off | pick one: it becomes the project's, without `once` |
| Looking for accounts; the largest case, 16 | `add.looking`; rows join from the top as each answers, and the pane scrolls; a signed-out folder is not listed | `add.use`, `add.chooseFolder` |

**`repick` takes a folder** where the tool reports the same account, or nobody. A moved folder always reports nobody, because
the sign-in belongs to the old path, so the tool then asks once. In a task the folder must also hold its conversation. If
someone else signs in there, `switched` says so. A folder signed in to another account is refused with `otherAccount`.

## Copy and mistakes

The words are in `messages/{en,ko}`: `agents.json` (`accounts`), `workStatus.json` (`taskAccount`) and `agentSetup.json`
(`ownSignIn`); Japanese and Chinese are drafts. The box takes `switched`, `before` and `keyUsed` from `accounts`. Slice 1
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
| 4 A new sign-in | A second Claude account in Atlas's folder, sharing skills and instructions | Criterion 4. The tool's own list of ways shows whole |
| 5 Codex, one account | Signed in or not, and a task can start with it | The checks of slice 2 with Codex. After Quit no Codex program is left |

One person or agent builds 2 and 3, in that order and as two commits that each work alone: both own the question to the tool,
the Agents pane and the line in the box. They start from `feat/work-screen` with slice 1 merged in, since the terminal host
and the box are there.

## What the owner approved

Asked by the lead and answered yes on 2026-12-25, to build as drawn and improve later. They were told that passwords and
sign-in data are not looked at. Slice 1 they left to the lead, who chose it; they see its card before it lands.

1. Asking Claude or Codex, through a terminal, which account is signed in, to show it on screen.
2. Keeping on this computer only the account's name, folder and email, and the account chosen per project and per task.
3. Using folders already signed in elsewhere in place, uncopied, and reading the conversation state there, to show such tasks.
4. Making a folder for a new account and linking skills and instructions.

**Not in that yes, so not built until asked:** keeping a program the person picked (`change`, `choose`, `unchoose`, `notIt`;
until then the program row only shows), and showing when a sign-in ends (`endsSoon`; the field was empty in the trial).

**Rules that change, each with its record:** exception fifteen goes with slice 1; `local-first.md`, promise 3; the thirteenth
exception (the question, the variable, the folders); the fifth and its Session files (homes).

**Open risks.** Anthropic's page for the Agent SDK, which chats use, does not let other developers offer a claude.ai sign-in
without its approval. Whether Atlas's chats may use a plan, and whether its Commercial Terms reach an app on the person's own
computer, is not clear to us. No person has read OpenAI's terms on several accounts, so several Codex accounts wait.

## Out of scope

Accounts for chats, while the risk above is open. Changing accounts at a usage limit, or suggesting it. Moving a task to
another account, since the conversation is not there. Telling two Console sign-ins apart, since folders do not. A permission
mode, start arguments, an on and off switch and a trial message.

## Acceptance criteria

1. Given two signed-in folders, shell files that name neither, and a project set to the second, when Start is pressed, then
   `claude auth status`, typed after the agent ends and in a plain terminal of the task, names the second. After a pick for
   one task, the next box shows the project's again.
2. Given a task begun on the second account, when the project's account changes and Continue is pressed, then the same
   conversation goes on. With that folder moved away there is no Continue and no message is sent; with it picked again, the
   conversation goes on after a sign-in.
3. Given a folder used in place and a stand-in tool that writes nothing, when it is added, used and taken off, then it is byte
   for byte the same, and no code of slices 2 to 5 opens a sign-in file or the keychain.
4. Given a new account that shares, then a personal skill and an instruction of the first work in it, and a key in the first
   one's settings does not reach it. With sharing off, only the links are gone.
5. The owner, on five tasks after slice 3, uses two accounts and never opens a terminal to find out which one is used. With
   fewer than five in a week, the lead asks them why.

## Risks

- **The wrong account opens**, because a shell file names a folder. So the agent's line sets it after those files, and the
  question runs in that same shell.
- **The address shown is not the account used**, because the tool reports a cached copy (measured, 2026-09-08) and another app
  can swap the sign-in. `add.elsewhereWhat` says it can lag, and nothing on screen says who is billed.
- **A sign-in is lost and Atlas is blamed.** So questions are rare and never ended. Before Claude Code 2.1.317 one could lose
  a sign-in even so; there Atlas shows the folder and does not ask.

## Forecast and later

65% that criterion 5 holds. The lead reads it with the owner a week after slice 3 lands.

Later: several Codex accounts, after a person has read the terms. The limits of a terminal task from the tool's own status
line, with nothing shown before its first answer. The MCP servers a person added, if the probe misses them.

Guessed: that deleting Atlas's copy leaves the terminal signed in, since no real sign-in was used to try it; and that ending
`claude agents --json` after 5 seconds, as Work does today without network, cannot hurt a sign-in. Owner question: none.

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
