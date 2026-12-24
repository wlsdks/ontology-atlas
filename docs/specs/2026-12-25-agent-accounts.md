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

Build, in small slices. A person lists the accounts they already use with Claude Code and Codex, gives each project one, and
can pick another for a single task. Atlas opens the terminal on that account and shows who the tool itself reports.

An account is a name and a folder, never a sign-in. Atlas holds no sign-in and never changes accounts by itself. Asked for
were connection settings for agents in terminals, and connecting accounts: both stand in one section of an agent's detail on
`/agents`, and the choice stands in the box of Work.

## Person and moment

A developer with a company account and a personal one presses Start in a project and needs the right account to open.

- *Request* (owner, 2026-12-25): both of the above. They keep more than one account.
- *Episode* (`d9954ecc`, `e0c8ea7b`, 2026-12-02): Claude was signed in in the owner's terminal, Atlas showed it signed out and
  sent them to a second sign-in.
- *Belief*: work on the wrong account hurts. No episode of the owner's was found. Users of another tool ask for an account per
  project because the wrong one was billed and nothing showed it (stablyai/orca#23227). Remembered for: *the right account
  opens, and I can see which.*

## Today

No policy brief was read, only `pnpm decisions:find`. Outside facts come from the research of 2026-12-25.

- `/agents` shows one agent's chat steps and its MCP path (`src/views/agents/ui/chat/ChatAgentDetail.tsx`), nothing on
  terminals.
- A terminal of Work gets none of the variables Atlas was started with (`src-tauri/crates/terminal-host/src/environment.rs`,
  on `feat/terminal-host`). So `claude` opens on `~/.claude` unless the person's shell files say otherwise.
- Chats copy a terminal's sign-in and, among several, take the one whose token lapses last. `e0c8ea7b` names that as its weak
  point.

Tried with Claude Code 2.1.358 and Codex 0.163.0, a throwaway home, a scripted model and made-up keys:

| Tried | Result |
|---|---|
| Resume a task from another account's folder | "No conversation found"; Continue would then send the first message again |
| A skills folder linked from the first account | The skill works |
| MCP servers the person added | They do not come along, in either tool |
| A key in the environment or in a linked settings file | `claude auth status` names the key, not the account |
| Who is signed in to Codex | `codex login status` does not say; `account/read` of `codex app-server` has email and plan |

## Problem and alternatives

- **Nothing.** Claude Code documents one folder per account behind an alias. Start runs plain `claude`, so the alias is not
  used.
- **Copy sign-ins into Atlas.** Lost: a renewal token works once, so two copies can sign each other out, and Anthropic's
  documentation says other developers may not keep them.
- **Point the tool at a folder.** Chosen: the documented way, and each account has a store of its own.

**What would sink it:** *a second account feels like an empty tool.* In a bare folder it does. So accounts already in use come
first, and a new one shares skills and instructions. **Probe before slice 3:** the owner does one real task on a second
account. Pass: they do not go back to their old terminal for something missing.

## Three choices

**1. What stays of "connection settings".** The tab Chat agents becomes **Agents**, since it holds more than chats. The
section `heading` has:

- where the program is and its version, the first question when Start fails;
- who is signed in, or which key is used instead, the reason for the section;
- `again`, which asks in the person's own shell as Start would; no model is called, so it costs nothing;
- `choose`, only when the shell finds no program, and `unchoose` after it;
- the default for new tasks, which is an account and so decides the tool too: no separate default agent.

Cut: a permission mode (the tool has its own, and Harness shows it), start arguments and variables (they could switch off its
checks), an on and off switch (an agent that is not chosen is off), and a trial message.

**2. Folders already signed in are used in place.** `add.here` lists them above the way to sign in anew.

- *Gain:* no new sign-in, and their conversations, skills and settings are there. *Writing:* only the tool writes there, what
  it writes when their other terminal opens it. Atlas offers no sign-in, sign-out or sharing for such a folder.
- *Two programs, one sign-in:* it is the same tool on the same store, as with two windows. Users report that several processes
  renewing at once can still lose it. So Atlas asks who is signed in only when a person looks, never on a timer, one question
  at a time, and never cuts one off.
- *No dependence on the other app:* Atlas keeps the path only. It says so when the folder is gone or its sign-in changed.
- *The path is kept letter for letter,* because Claude Code finds its store by the exact text. For the same reason `computer`
  sets no variable: naming the default folder opens an empty one.

**3. What comes along is a switch they see, not a rule to guess.** `add.share`, on at first, stands before the sign-in with
`shareWhat` under it and `apart` for the rest; it stays in the account's row. It links each personal skill, the instruction
file and Claude's `rules`, `commands` and `agents`, and looks again at each start. Off removes only the links. Settings stay
apart because they can hold a key that outranks the account; conversations and memory, because they would mix clients.

## Flow

1. When the person opens Claude Code or Codex in Agents, Atlas shows the program, `computer` and the accounts, and asks each
   once.
2. When they press `add.action`, a panel lists the folders found and asks each in turn. `add.use` adds one, named by its email
   until renamed.
3. When they choose `add.fresh`, type a name and press `add.signIn`, a terminal in the panel runs the tool's own sign-in in a
   new folder of Atlas. The account is added once the tool reports it. One already on the list is not added again
   (`add.same`).
4. When they open the box in Work, the line `label` shows the tool, the account's name and who it is: the project's account,
   else the default. Pressing it lists all accounts by tool. A choice counts for this task (`once`); `keep` makes it the
   project's.
5. When they press Start, the agent and the task's plain terminals open on that account. The task's head names it once there
   are two. Continue uses the same one for good; changing the project's account touches new tasks only.

## States

Website: none. Windows and Linux: no section, since terminals need a Mac.

| State | What the person sees | What they can do |
|---|---|---|
| Asking; shell slow | `checking` in that row; after 20 s `noAnswer`, and the row still fills when the answer comes | go on; `again` |
| No program; wrong file chosen | `missing`; `notIt` | `choose`, `again` |
| Signed in, account not named | `unnamed` | rename it |
| Signed out, or ending within 7 days | `signedOut`, `endsSoon`; the box says the tool will ask first | `signInAgain` for Atlas's folders; Start |
| Another sign-in than the one last accepted | `switched`; Start waits | `accept`, or another account |
| A key outranks the account | `keyUsed` | Start goes on |
| Folder gone: Agents; a task | `folderGone`; `gone`, without Continue | take it off; open a plain terminal |
| The project's account left the list | `pickOne`; Start is off | choose |
| Largest case, 16 folders found | the panel scrolls; rows stand at once and fill one by one | `add.use` |
| Signing in | `add.waiting` over the terminal | `add.stop`; nothing stays behind |

## Copy

The words are in `messages/{en,ko}/agents.json`, group `accounts`, and `workStatus.json`, group `taskAccount`; Japanese and
Chinese are drafts. The keys above are from these groups. With slice 1, `agents.workspace.agents` becomes "Agents" and
`agents.chat.mcpTitle` "MCP", or two cards would speak of a terminal. No tool's name or mark stands in a feature's name.

## Mistakes and edge cases

- Taken off by mistake: `putBack`; the folder was not touched. An account a running task uses cannot be taken off (`inUse`).
- `signOut` is only for Atlas's folders, after one question, by the tool's own command; the conversations stay. A new Codex
  sign-in revokes the old one in its folder, so another account always gets a new folder.

## Slices

| Slice | True when it lands | Checks, all new |
|---|---|---|
| 1 Who is signed in | Agents and the box say which program and account Start would use | With a planted alias, slow shell file, key and missing program, the row says what a terminal of Work then shows. Ten openings in a minute ask each folder once; no question is cut off |
| 2 Accounts in use | Folders used in place; the project's account; another for one task; Work sees their sessions | Criteria 1 to 3 |
| 3 A new sign-in | A second account in Atlas's folder, sharing skills and instructions | Criterion 4. The first task gets its message once, after the tool's own first questions |
| 4 Codex | The same for Codex, and a task can start with it (slice 5 of Start work moves here) | The checks above with Codex, and a planted `CODEX_ACCESS_TOKEN`. After Quit no Codex program is left |
| 5 Chats | A chat uses the project's account; Atlas stops copying sign-ins | No code reads a sign-in store; exception fifteen is gone |

Start work's slice 3 keeps the account in the task's line, so slice 2 lands before it or with it.

## What needs the owner's yes

Nothing here is approved. One question can ask 1 to 5.

1. **Ask in their shell** (slice 1). When they look at Agents or the box, Atlas runs their shell files and asks the tool for
   its version and sign-in. Held in memory: signed in or not, email, plan, end date, and the name of a key's source, never the
   key.
2. **Keep on this computer** (slice 2): each account's name, tool, folder and last accepted email; each project's account; the
   account in a task's line.
3. **Use folders made elsewhere** (slice 2). Atlas lists the names `~/.claude-*` and `~/.codex-*` and the one place it already
   lists for terminal profiles, and takes any folder they choose. The tool writes there as usual.
4. **See the sessions in those folders** (slice 2) as Work does for `~/.claude`, or a waiting task would not show.
5. **Make a folder for a new account** (slice 3), in Atlas's data, linked to their skills and instructions.
6. **Chats** (slice 5), asked then: one more sign-in per account, in exchange for the end of copying.

Rules: `local-first.md`, promise 3; the thirteenth exception (variable, question, folders); the fifth and its Session files
(homes); the fifteenth goes with slice 5. Each needs its record.

**Terms a person must settle, not an agent.** (a) Whether opening the person's own Claude Code in an app needs Anthropic's
Commercial Terms; this covers Start work too. (b) Whether chats may use a plan's sign-in at all: the Agent SDK page says not
without approval. It decides slice 5. (c) OpenAI's terms on several accounts, which no agent may read; slice 4 offers no new
Codex sign-in before it.

## Out of scope

- Changing accounts at a usage limit, which is what the terms make risky. Showing usage is another question; the tool can give
  it.
- Moving a task to another account: the conversation is not there.
- Pay-by-use Console accounts: folders do not keep two apart, and signing in to one can end the Claude sign-in on this
  computer. Gemini and others keep today's hint.

## Acceptance criteria

1. Given two signed-in folders, shell files that name neither, and a project set to the second, when Start is pressed, then
   `claude auth status`, typed after the agent ends and in a plain terminal of the task, names the second folder. After a pick
   for one task, the next box shows the project's again.
2. Given a task begun on the second account, when the project's account changes and Continue is pressed, then the same
   conversation goes on. With that folder moved away there is no Continue, and no message is sent.
3. Given a folder used in place and a stand-in tool that writes nothing, when it is added, used and taken off, then the folder
   is byte for byte the same, and no code of slices 1 to 4 opens a sign-in file or the keychain.
4. Given a new account that shares, then a personal skill and an instruction of the first account work in it, and a key in the
   first account's settings does not reach it. With sharing off, only the links are gone.
5. The owner, on five tasks after slice 2, uses two accounts and never opens a terminal to find out which one is used. With
   fewer than five in a week, the lead asks them why.

## Risks

- **The wrong account still opens**, because a shell file names a folder. So the agent's line sets it after those files, and
  slice 1 asks in that same shell.
- **A sign-in is lost and Atlas is blamed.** So questions are rare and never cut off. Claude Code before 2.1.317 could lose
  one to such a question; there Atlas shows the folder's name and does not ask.

## Forecast

65% that criterion 5 holds. The lead reads it with the owner a week after slice 2 lands.

## Later

The MCP servers a person added, shared too, if the probe misses them. Then Harness reading memory per account.

## Guesses

- That `claude auth status` gives an email: not seen, since no real sign-in was used. Slice 1 checks it first; else `unnamed`.
- That `account/read` names the person: tried signed out only. Asking it writes state files into the Codex folder. A path from
  the folder dialog may differ from the one the sign-in was made with; then the folder looks signed out.

## Owner question

The five points above, as one. None on the design.

## Revisions

- 2026-12-25: first draft.
