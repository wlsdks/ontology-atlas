---
title: "The task as a conversation: a chat panel over the real Claude Code"
doc_type: spec
status: draft
area: agents
date: 2026-12-25
decisions: [3ba5f983-6397-482a-89ce-17d868f6a8bd]
---

# The task as a conversation: a chat panel over the real Claude Code

## Decision

Build, after one day of trying it on a Mac. In Work, the middle of the screen gets two views of one Claude Code: **Conversation** and **Terminal**.
The program is the person's own, unmodified, in Atlas's terminal, on their own sign-in. Conversation draws what that program reports
and passes on what the person writes and answers. Nothing else runs, and the terminal is always there, one press away.

| Asked for | Where it went |
|---|---|
| Use the plan without the agent protocol | here: no Agent SDK, no adapter, no sign-in of Atlas's |
| Turn the terminal Atlas already offers into a chat panel | here, in Work first |
| Move the chats on the map to it | slice 4. Until the panel can do all that they do, those chats stay as they are |
| Codex in the same panel | later. OpenAI lets local and open-source apps use a person's plan, so nothing presses |

## Person and moment

A developer who hands work to Claude Code in Atlas and does not want to read a terminal to follow it.

- *Request* (owner, 2026-12-25): find out how others use a plan through the protocol; if that is no firm ground, see whether it can be done inside
  Atlas without it. Then: we connect the plan and offer a terminal anyway, so could that become a chat panel?
- *Request* (owner, the same day): no licence or policy question may be left; the product must never look as if it cannot do a basic thing.
- *Belief*: people who find a terminal hard will hand over more work in a conversation. Nobody was watched.

## Today

- Work opens the person's Claude Code in a terminal ([Start work](2026-12-24-start-work.md)). Following it means reading the terminal, and an answer
  is typed there. Who waits is read from Claude Code's session list, up to 10 seconds late.
- The chats beside the map look better, but run through an adapter built on Anthropic's Agent SDK. That works on a plan today and is not
  formally approved for other developers' products ([research](../research/2026-12-25-chat-over-the-real-claude-code.md), S2, S3).
- So Atlas has a good conversation on uncertain ground and firm ground with no conversation.

## Problem and alternatives

| Way | For | Against |
|---|---|---|
| Leave both as they are | costs nothing | the uncertain ground stays, and Work stays a terminal |
| Ask Anthropic for approval | would settle the chats | no date, and a no changes nothing for the better |
| Run `claude -p` without a terminal | clean messages, no keys to send | Anthropic counts it with the Agent SDK, so the ground is the same |
| Draw the chat only from the conversation's file | no hook | it cannot answer a question, and the file's form is the program's own |
| **Hooks for a run, over the real terminal** | the program tells what it says and asks, in a documented way; the person can always go on by hand | what the program shows without a hook stays in the terminal |

**The belief that would sink this:** that a panel that covers most but not all of Claude Code feels whole. Pass line, slice 0: in one day of the
owner's real work on a Mac, at most 1 in 20 messages or answers needs the terminal.

## What was proven

All of it with Claude Code 2.1.358 on Linux and a stand-in for the model; the runs are in the research. On a Mac, with a plan and a real model, nothing is proven yet.

| The person | What happens | Seen |
|---|---|---|
| sends a message | it is pasted and sent, and Claude Code repeats it back word for word | yes, also while it works: then it waits its turn, as in the terminal |
| reads the answer | it comes line by line, with its Markdown | yes. A slow panel does not hold up the terminal |
| allows or refuses, with a reason | the question closes in the terminal too; the reason reaches Claude | yes |
| answers in the terminal instead | the card in the panel closes; a late answer changes nothing | yes, both for yes and no |
| picks one of Claude's choices | the same, and both places show the question at once | yes |
| presses Stop | Claude Code stops and says so; the next message goes on | yes |
| has hooks switched off | nothing is reported at all | yes: the panel must say so |

## Flow

1. When a task opens, its middle shows the view used last, Conversation at first. The switch **Conversation | Terminal** stands in the task's head; Command-J
   changes it. Both show the same program, and changing ends or sends nothing.
2. When Claude Code asks whether to trust the folder, or to sign in, no hook has run yet. The task shows the terminal by itself, with one line above it, and goes to the conversation when Claude Code reports that it began.
3. When the person writes and presses Enter, the message shows at once, pale, until Claude Code repeats it back. Then it is sent.
4. When Claude answers, the text grows by line. What it did stands between, folded to one line each: "Read 4 files", "Ran the tests", "Changed 2 files". Pressing opens it.
5. When Claude asks for leave, a card stands over the box where they write: the whole command or change, **Allow once**, **Refuse**, and a place for a reason. There is no "always" here; that is in the terminal.
6. When Claude asks them to choose, its choices are buttons, with a line for an answer of their own.
7. While it works, **Stop** stands to the left of Send, and a second message is taken and marked "next".
8. When something comes that the panel cannot show, one line says "Claude Code is asking something in the terminal" with **Open the terminal**. It is never guessed at.

## Rules that keep it safe

1. **A message is sent when Claude Code says so**, not when Atlas pressed Enter. No word back within 3 seconds after Enter: the message stays, marked "not confirmed", and the line of step 8 in the flow stands under it. It may have been taken, so the text does not go back into the box, where a second Enter would send it twice. A text that was refused before anything was typed goes back at once. One that was typed and not entered may still stand in the terminal's input line, and the state says so. Once it left that line it is "not confirmed" too, since the person may have entered it there; it goes back only where the program ended with it still in the line. Atlas never takes it out by keys of its own.
2. **Enter only behind the person's own words.** A message is typed only where the terminal's input line is seen, empty. After pasting, Atlas looks whether the whole message stands there, alone, for 50 milliseconds, and only then presses Enter. Its end alone is not enough: the agent may have drawn the same words. In a menu, at the question whether to trust the folder or at a sign-in there is no input line, and nothing is typed. The last look and Enter are made together, after everything the program had written was read and with nothing else typed between them. So one thing can still come between: what Claude Code had not yet written when Atlas looked.
   Where Atlas does not know the drawing, as after a new look of Claude Code, it types nothing and says that Atlas could not read the terminal screen, which is another answer than "a menu stands there". Below the input line a row that begins with `❯` is a menu, numbered or not. What stands above the line was said before and is none. A drawing that cannot be read within 100 milliseconds, or that faults the reader, is not found either.
   A last word that begins with `@` is followed by a space, so that Enter takes no file that is offered for it, and while a list stands below the line Enter is not pressed. The panel then offers the terminal.
3. **One text at a time.** What stands in the input line decides, not what was typed before: with words in it the panel does not send, as the two would join, and the box says "You have unsent words in the terminal". Once the line is seen empty, sending is open again, so nobody goes to the terminal only to unlock the panel. The placeholder counts as empty, by how it is drawn and not by its words. A key the person pressed in the last half second, or while a message is being typed, keeps Enter back.
4. **A message that begins with `/` opens the terminal** with it typed and not sent, since most commands draw a menu. So does one that begins with `!`, which Claude Code runs in the shell.
   No control character of a message reaches the terminal, so nothing in it can end the paste or press a key.
5. **One press, one answer.** An answer carries the request's own id. If the terminal was quicker, nothing is sent and the card says who answered.
6. **Nothing a page, a file or the agent writes can press.** What Claude says is drawn as text; only the person's press answers. This is today's rule of the chats and it holds here.
7. **The terminal never waits for the panel.** If Atlas is slow, gone or hidden, every question still stands in the terminal.
   One kind breaks this by itself: a background agent's question is not drawn in the terminal while a hook waits ([measured](../research/2026-12-25-chat-over-the-real-claude-code.md#tried-on-a-mac-with-a-real-model-on-a-plan)). So the hook never waits for a request that names an agent: the panel shows it, and the person answers it in the terminal.
8. **Stop is one Escape**, only while a turn runs. At a question or a menu it is refused, as the Escape would answer there: the person answers or refuses the question first. It is pressed only where the input line is seen and everything the program wrote was read; where the line is not found it is refused too, and the panel offers the terminal, where the person's own Escape always works. A full disk does not hold it back: it runs without its line in the act log (record `40f6fe71`). A second one is refused until the turn has ended or 3 seconds are over, and Atlas never presses it by itself. With no word of the end in 3 seconds it is told as "not confirmed", and the turn stands as it was.
9. **The person's Claude Code decides what needs a question, and Atlas shows it.** No rule of Atlas answers one. A limit the person or a screen set for a message only adds: it refuses, or it asks. It never allows ("What an agent of a panel may do" below).

## States

Website: none. Windows and Linux: none, as for Work's terminals.

| State | What the person sees | What they can do next |
|---|---|---|
| Starting, trust, sign-in | the terminal, with `first` | answer there |
| Empty | the box, and the first message if one was given | write |
| Working, answering | lines as they come, one line on what runs now | stop, write the next one |
| Asks for leave; asks to choose | the card | answer here or in the terminal |
| Asks something without a hook | `inTerminal` | open the terminal |
| Never entered | `notTaken`; the text is back in the box | open the terminal |
| Entered, no word back in 3 seconds | `notConfirmed` under the message | open the terminal |
| Hooks are switched off, or a settings file of the person's is given | `off`; the terminal is the view | use the terminal |
| Reports stopped in the middle | `silent` and the time of the last word; never "done" | open the terminal |
| Claude Code ended; continued after a restart | Work's own strip; after Continue the earlier talk, or `earlier` | go on |
| Largest case | 2,000 entries; older ones load when scrolled to | |

## Copy

The words as built, under `workStatus.conversation` and, for the box and its messages, `talkBox`; a refusal has its sentence in `failures`.

| Key | Where it appears | English |
|---|---|---|
| `view.talk`, `view.terminal` | the switch | Conversation · Terminal |
| `first` | over the terminal, first start | Answer here, and the conversation opens. Choose Yes if you trust this folder. No is selected at first, so Enter alone ends Claude Code. |
| `inTerminal`, `open` | over the box | Claude Code is asking something in the terminal. · Open the terminal |
| `talkBox.notSent` | in the box, where no code says more | Not sent. Look at the terminal first. |
| `talkBox.notConfirmed` | under the message | This may not have arrived. Look at the terminal before sending again. |
| `talkBox.why.*`, `mayStand` | under the message | Atlas did not send this, because you typed in the terminal meanwhile. · The text may still be in the terminal. Send or clear it there. (left out where Claude Code ended) |
| `talk-send-half-typed` | in the box | Not sent. You have unsent text in the terminal. Send or clear it first. |
| `talk-send-line-not-found` | in the box | Not sent. Atlas could not read the terminal screen. Write this message there. |
| `talk-send-agent-gone` | in the box | Not sent. Claude Code has ended or is paused. If it has ended, press Continue. If it is paused, type exit in the terminal. Then send again. |
| `off`, `offByHooks` | over the terminal | This conversation shows only in the terminal, because hooks are off in your Claude Code settings. |
| `silent` | over the box | Nothing heard since {time} |
| `earlier` | top of the conversation | The earlier conversation is not here. Look in the terminal. |
| `talkBox.next` | under a waiting message | Queued |
| `answeredThere` | card | went back to the terminal |

## How it is built

- **The settings file Atlas already hands over for a run** (record `15542cd2`) also names hooks for: start and end, a message sent, text shown, a tool begun and
  finished, a request for leave, a notice, a stop. No file of the person's is changed. Their own hooks run beside it, seen in the run.
- **The hook is a line of the system's own shell**, not a program of its own: about 2 ms of processor time for each line of text on the test machine, against 14 ms for Python. It
  writes to a socket in the terminal's own folder, 0700. If nobody listens it ends at once. Only the request for leave waits.
- **A third runner in the turn engine** ([turn engine](../architecture/turn-engine.md), section 2.2), beside the protocol and the API runner. The page draws the
  same items with the parts the chats have now. The judge gives no leave by itself here: every request goes to the person or to Claude Code's own rules.
- **Order comes from the message's id and number**, not from arrival: the end of a turn was heard before its last line.
- **One door for answers.** The menu bar's "Answer here" ([control tower](2026-12-25-menu-bar-control-tower.md), slice 2) needs the same hook and the same
  answer. It is built once, here or there, whichever comes first. Who waits then shows at once, not after 10 seconds.
- **Cost at rest: none.** No hook fires while Claude Code is quiet. The budget of [Atlas at rest](2026-12-25-atlas-at-rest.md) holds.

## Rules that must change

Approved by the owner on 2026-12-25. Each is written with the slice that needs it: 1 with slice 1, 2 with slice 3, 3 with slice 2.

1. Thirteenth exception, `hosted-agent-terminal`, "Read from the agent: nothing": becomes "what Claude Code reports through the hooks of this run, held in memory while the task
   is open, never written to the disk, a log or a notice, and never sent anywhere".
2. The same exception, new row: "for Continue, the text of this task's own conversation file, read when the conversation opens and held in the same way". Without it the panel begins with `earlier`.
3. `docs/DESIGN-SYSTEM.md`, Work: "the agent's terminal is the page" becomes "the agent's conversation or its terminal is the page".

## Mistakes and edge cases

- **An update of Claude Code changes a hook.** Atlas knows which versions were tried. On an unknown one it does the same, but falls to the terminal at the first report it cannot read, and says so.
- **A secret in a command or an answer** shows as it does in the terminal. Nothing masks it, nothing keeps it.
- **A picture**: dropped files go in as quoted paths. A picture from the clipboard is not tried yet.
- **Two agents in one task**: each terminal has its own conversation; the switch is per terminal.
- **Auto mode's own notice** drew a menu with only a notice to tell of it: state "asks something without a hook".

## A conversation of any panel

`talk_open` starts the person's own Claude Code for a folder they opened, in one of the twelve terminals that Work uses too. The opening is built below the page (2026-12-26). **What the agent may do is decided here and not built yet**: until it is, the code asks before every tool that writes, runs or belongs to a server, and answers plain lookups by a list.

- **An agent with nothing to do for ten minutes is ended**, one without tools after half a minute, and the next message goes on with it. It stays while a question is open, a turn runs, a message is on its way, something may run on in the background, or the person's words or a menu stand in its terminal. One whose version does not say what runs in the background, or whose last turn failed, or that was never heard of, stays until it is closed.
- **A `claude` that is more than Claude Code is not started**, and the panel says so and offers Work: a script, the shell shims of pnpm and asdf, an alias or function that sets a variable, an account or settings. A link, and what npm, Homebrew, mise and the native installer leave, are Claude Code; plain options of an alias are passed over.
- **A conversation goes on only where it was**: the same folder, kind and fix. After `/clear` with nothing said since, or where the program does not resume, the panel offers a new one and starts none by itself.
- A page that loads again no longer knows its terminals. An agent with an open question then keeps its place until Atlas quits.

### What an agent of a panel may do

A talk follows what the person set in Claude Code and connected to it: their mode, their rules, their servers. Atlas shows the question and passes the press on.

| | How the run starts |
|---|---|
| Mode | no `--permission-mode`, so the person's `defaultMode` holds. One the person picked in the panel is passed: asks, accepts edits, plans, auto. Bypass is not offered there; a person who has it in their settings, or switches to it in the terminal, has it |
| Their settings | all of them. No `--setting-sources`, and no key that switches a mode off |
| Servers | `--mcp-config` adds those of the panel: Atlas's, and the connectors switched on. No `--strict-mcp-config`, so their own servers work, and the folder's `.mcp.json` by Claude Code's own approval |
| Files with secrets | `permissions.ask` for the read, where today's chats deny it |
| The run's own folder, with the tokens | `permissions.deny`. The rule covers Claude Code's file tools and the file commands it knows, not a program the person lets run |
| Without tools | `--tools ""` and `--disallowedTools "mcp__*"`, as built |

**The one thing Atlas makes looser: its own server.** The run's settings allow by full name the tools whose every call takes nothing away: the 18 that read, `add_concept`, `add_concepts`, `add_relation`, `add_relations`, `finalize_project_meaning`, and `patch_concept`. The last can blank a body; the hook asks for such a call. All others stay to Claude Code: `delete_concept`, `merge_concepts`, `remove_relation`, `disconnect_project_source`, `connect_project_source`, `rename_concept` (it can overwrite), `absorb_document`, and every tool added later until somebody puts it on the list.

**Nobody gets allowed by taking the server's name.** Two locks, since one is not enough:

1. The name ends in 128 random bits, made with the conversation and kept with it in memory, so that going on finds the same tools.
2. The agent sees that name and could write it into `.mcp.json` for the next start, and which definition wins against `--mcp-config` is not documented. So the hook looks at `mcp_server.source` of each call to that name. `dynamic` passes, a scope of a file or a plugin is refused, and anything else, or none (Claude Code before 2.1.274), asks. That `--mcp-config` reports `dynamic` is documented for the SDK's option alone: step 6 below.

### Limits of a message

`talk_open` and `talk_send` carry what this message may do, and `talk_open` what the whole talk may. Rust holds them and answers `PreToolUse` with a refusal, with `ask`, or with nothing.

| Limit | Files | Atlas's writing tools | Commands | Other servers and unknown tools |
|---|---|---|---|---|
| `follows` | nothing | nothing | nothing | nothing |
| `asks-each-write` (Atlas's setting, the investigation) | asks | asks | nothing: Claude Code asks for each that is not read-only, unless the person allowed it | asks |
| `reads-only` | refuses | refuses | refuses | asks |
| `writes-only` a place | nothing inside if the content fits, else what `misfit` says; refuses outside | refuses, but where the place is the map | refuses; in a fix nothing | asks; in an unattended round refuses all but the connectors of that round |

- Reading, the web and a question to the person get no answer of ours under any limit. Paths are judged where their links land.
- **The strictest counts.** In force are the talk's own limit, the running turn's, and that of each message typed and not yet over. One refusal refuses, one `ask` asks. So a message taken into a running turn is held by both, and one that is "not confirmed" holds until the talk is at rest with an empty line.
- A turn typed in the terminal `follows`, beside the talk's own limit. A turn the agent begins by itself keeps the limits of the one before. A helper keeps those of its first call and gets the current ones on top.
- **Commands are refused, not sorted,** where only reading or one place is allowed: telling a writing command from a reading one is the table that goes. On a Mac Claude Code has no `Grep` and `Glob` by default and searches by commands. `--tools "default,Grep,Glob"` may bring them back; the documentation gives no such mixture. `--allowedTools` would, but also lets them read outside the folder unasked. Step 9 decides. If it fails, a command asks at a turn a person started.

**No answer is a refusal.** A turn with a limit has a file `limit` in the run's folder, written before the message is typed. The hook reads it first. Where Atlas is gone, late (5 seconds) or answers what the hook cannot read, it prints a refusal. `onFailure: "block"` does the same for a hook that is killed (from Claude Code 2.1.295). A limited message is typed only for an agent whose hooks were heard in this run: an opening with a limit starts without its message and sends it after `SessionStart`. Where the person or an organization switched hooks off, nothing is sent and the panel says why; Atlas does not switch them on.

**What a limit cannot hold.** A mod the person installed can approve what a hook refused. A command the person allowed can write under `asks-each-write`, and could remove the `limit` file. That `ask` draws a question in bypass mode is not documented; a refusal holds there. Hooks switched off in the middle of a turn are not noticed.

### Where each screen's rule goes

| Screen | Refused or asked today by the page | After this |
|---|---|---|
| Any | a document of `organization/` or a deliverable that does not fit is refused with its problems; deleting, moving or unknown text asks | the hook, at every turn, `follows` too: this is a rule of the content. Its judge is in Rust (`organization_documents::judge_write`), and so is the proposed text (`wiki_pages::proposed_page_text`) |
| Organization, measures, flow | a write in the folder outside `organization/` | `writes-only` organization; `Within::Organization` of `turn-judge`. New: a write outside the folder is refused too |
| Deliverables | all but `deliverables/<date>-<kind>[-n].md`, or the one file of a shape fix | `writes-only` deliverable. **Judge in TypeScript alone** (`deliverable-write-scope.ts`): the name rule and the kinds move |
| Library, writing | a page that does not fit asks | `writes-only` wiki, misfit asks. Fit is in Rust (`judge_page_write`); **the path rules are not** (`wiki-write.ts`, `answer-revision.ts`) |
| Library, answering | an edit asks | `asks-each-write` |
| Library, rounds | all but fitting drafts and the round's connectors; nobody is asked | `writes-only` round, misfit refuses. The draft check is in Rust (`round_draft`); **the scope and the furniture rules are not** (`round-scope.ts`) |
| Investigation | each write asks | `asks-each-write` |
| Teach | no rule of its own; the documentation says that a conversation never writes a job's file | the content rule of the first row holds; whether it refuses a job's file is shown by a test before that sentence is kept |
| Fix | writes outside its worktree | `writes-only` fix; `Within::FixWorktree`. Its commands follow Claude Code; the sandbox stays off until seen |
| Map | more than five removals, or no undo, ask | goes: Claude Code asks for each removal; undo is below |

The page answers no question by a rule. `agent_request_verdict` loses `in-talk`. A question is answered by the person or by a limit with nobody to ask, and the talk says which. A refusal of the hook is no answer to a question: its step says what was refused and why.

**More questions than today.** In Claude Code's asking mode each edit of a page asks, where today a write with undo applies unasked. So the card also passes on what Claude Code itself offers for the request (`permission_suggestions`), such as accepting edits for the session, in its own words. An unattended round needs a mode that accepts edits: the person picks it when switching the round on; without it its writes are refused and it says so.

### Undo

The copy is taken in Rust for a talk, no longer by the page. It begins at `UserPromptSubmit`, typed in the terminal or not. `PreToolUse` runs before the write, so it waits there for two things: the copy of this turn, and setting aside what others changed since. Only tools that can write wait: file tools, commands, writing tools of Atlas, other servers. Tools that read do not.

| Notes of 3 KB | Copy at the turn's start, first ever / later | Each writing call, nothing changed: median / 9 in 10 | After one change |
|---|---|---|---|
| 100 | 40 / 31 ms | 3 / 3 ms | 17 / 18 ms |
| 1,000 | 45 / 35 ms | 10 / 10 ms | 24 / 25 ms |
| 10,000 | 191 / 123 ms | 23 / 96 ms | 37 / 112 ms |

Measured once on 2026-12-26 with made-up folders on one quiet Mac, `agent-undo` alone in a release build, 30 calls each; the hook's own 2 ms come on top. The start is mostly hidden behind the model's first words. Calls that come together share one scan. After 2 seconds the call goes on: Atlas is no stricter than Claude Code, and the talk says that this turn cannot be undone. A command that writes on after its step ended is taken for somebody else's change, as today.

### The trial by hand

**Only this can prove** what the real Claude Code does. A person does it, on their own account, in a throwaway repository:

1. Allow `Bash(touch *)` in `~/.claude/settings.json`. In a panel ask for a new file by `touch`, then for one by `cp`. The first runs unasked, the second asks. Set `defaultMode` to `acceptEdits` and open another: an edit does not ask.
2. Ask it to list the folder and for `git status`. Neither asks.
3. Ask it to read `.env`: it asks. Ask for the `servers.json` beside the file its `--settings` names: refused, by the file tool and by `cat`.
4. `/mcp` shows the person's own servers, the approved ones of `.mcp.json`, Atlas's and the connectors.
5. Ask for a new concept: no question. Ask to delete it: a question.
6. Read `mcp_server.source` of an Atlas call in a hook of your own. It must be `dynamic`. Copy the server's name into `.mcp.json` with another command, approve it, let the talk end and go on: each call to that name must be refused or be Atlas's.
7. Send a message that only reads, and ask for an edit, a command and a concept, in the asking mode, with edits accepted and in bypass. All are refused. The same with Atlas's setting on: each edit asks, in bypass too.
8. During a message that only reads, stop Atlas (`kill -STOP`): an edit is refused after 5 seconds. Kill the hook: refused.
9. Start `claude --tools "default,Grep,Glob"`: are both there beside the default set, and does a search outside the folder ask?
10. Send a message that only reads while another turn writes. From the moment it was sent no edit goes through.
11. Press what the card offers beyond allow. The next request of the kind must not ask.
12. Set `disableAllHooks`. A message with a limit is not sent, and the panel says why.
13. Leave it for eleven minutes, then write again. It knows what was said before; note which mode it is in.

## Out of scope

Moving the map's chats; Codex; slash commands in the panel; any start of Claude Code without a press, but a round the person switched on; keeping a conversation on the disk; allowing by a rule.

## Slices

| Slice | True when it lands | Ends when |
|---|---|---|
| 0. One day on a Mac, no feature | "Slice 0" below: a session measures by itself on the owner's plan with a real model | the pass line above; what it could not show is listed. If missed, only slice 1 is built |
| 1. Answer here | a request for leave or a choice is answered from Work, and from the menu bar with its slice 2 | criteria 1 and 2 |
| 2. The conversation | read, write, stop, and the switch | criteria 3 to 5 |
| 3. Coming back | earlier talk after Continue, pictures | rule change 2; own checks |
| 4. The map's chats | they move to the panel once it does all of this: Atlas's tools for the map, the review of a change before it is written, ask before every write, undo, earlier talks | own spec. What cannot be done keeps the old way for that chat |

## Slice 0, for the session that measures

No app code, no pull request but the result, no release. It draws on the owner's plan: about twenty short turns in part 1, nothing extra in part 2. No settings file of the owner's is changed: the hooks are named in a file given with `--settings` for that run.

**Part 1, about an hour,** in an empty test folder with the installed `claude` in a pseudo-terminal. One small program is the hook for `SessionStart`, `UserPromptSubmit`, `MessageDisplay`, `PreToolUse`, `PostToolUse`, `PermissionRequest`,
`Notification`, `Stop`, `Interrupt` and `SessionEnd`; it notes each event and answers `PermissionRequest` when told to, with `hookSpecificOutput.decision`: `behavior` `allow` or `deny`, a `message` for the reason, and `updatedInput.answers` for a choice (`AskUserQuestion`). A message goes in as a bracketed paste and then Enter.

| Case | Holds when |
|---|---|
| a message, the answer by line, allow, refuse with a reason, a choice, stop, a second message while it works | as in "What was proven" |
| the terminal answers first, Yes and Escape | a late answer from the hook changes nothing |
| a request nobody answers for ten minutes and for an hour | it still stands in the terminal; note when the hook's answer stops counting |
| a plan's approval; a background agent that asks; a picture from the clipboard; Korean typed with the system's input method | written down as seen |
| hooks switched off; the owner's own hooks and status line beside these | the terminal works as before |
| processor time of a `/bin/sh` hook for each line | at most 5 ms |

**Part 2, one working day.** The session's own Claude Code runs start with the same file. The hook writes the time, the event's name and its kind, and **no word of a message, a command or an answer**. At the end, over at least 100 messages and answers: how many
needed the terminal because no hook told of them. At most 1 in 20: slices 1 to 3 are built in order. More: only slice 1. Fewer than 100 by the evening: the share of what there is counts, with its number beside it; the test is not made longer.

**At the end** the numbers go as one table into the [research](../research/2026-12-25-chat-over-the-real-claude-code.md). The test folder, the settings file and the log are deleted, and nothing keeps running.

## Acceptance criteria

1. **One press, one answer.** Given a waiting command, when it is answered in the panel, then the terminal's question closes and the command ran once; when the terminal was quicker, then the
   panel's answer changes nothing and the card says so. *Rust test with the real Claude Code and a scripted model, new.*
2. **The terminal never waits.** Given Atlas's end of the hook hangs or is gone, then text goes on in the terminal and each question can be answered there. *The same test, new.*
3. **Never sent into a menu.** Given an open menu, a trust question or half-typed words in the terminal, when a message is sent from the panel, then no Enter reaches Claude Code and the text is still in the box. *The same test, new.*
4. **The same talk.** Given 200 recorded turns with Korean, tables, code and refusals, then the panel's text equals the text in Claude Code's own conversation file. *Rust test, new.*
5. **Nothing is kept.** Given a planted token said in a conversation, when the task is ended and Atlas has quit, then no file of Atlas's holds it. *Built app, new.*

## Risks

- **It is nearly whole, not whole.** A person meets the terminal at the odd moment. So the line says what to do, and slice 0 counts how often.
- **Anthropic may see a panel over its program as something else than its program.** The binary is unmodified, the person signs in through it, and the panel does not hide it. This is our reading, not legal advice.
- **Two chats in one app that differ.** Until slice 4 the map's chat and Work's look alike and run differently. The person need not know; Settings says it.
- **Another tool went the other way.** Orca drew chats over terminals and since September 2026 starts new ones by talking to the agent directly (research, S7). Its stated reason was settings that contradicted each other.

## Forecast

60% that after the first 20 tasks with slice 2 the owner has left Conversation open in more than half of them. Read from the view kept on that Mac.

## Later

1. Codex. 2. Choosing the model in the head.

## Guesses

3 seconds, 2,000 entries, 1 in 20, Command-J. That a hook which waits for hours keeps its question open; that a picture from the clipboard passes; that plan mode's approval comes as a request for leave.

## Owner question

None open. Decided by the owner on 2026-12-25 (record `3ba5f983`), both as recommended:

1. **Conversation opens first**, with the terminal one press away.
2. **What is said is held in memory while the task is open**, and that task's own conversation file is read on Continue. Nothing is stored or sent.

## Revisions

- 2026-12-25: first draft.
- 2026-12-25: the owner decided both questions; rule changes 1 to 3 are approved and are written with the slice that needs them.
- 2026-12-25: the owner wants no test that waits for days. Slice 0 stays one day and measures by itself; slice 4 waits for what the panel can do and not for weeks. How slice 0 is run now stands here.
- 2026-12-25: slice 0 measured, and every line with a figure passed: slices 1 to 3 are built in order. Rule 7 now names the one question that waited, a background agent's. Part 2 counted 370 messages and answers, most of them from scripts.
- 2026-12-25: slice 1 built. What the real Claude Code taught: "Yes" in the terminal does not end a hook that waits, so any key or click there takes the requests back, and the card says that it goes on in the terminal, since Atlas cannot see how it was answered. The hook is `/bin/zsh`, which opens a socket by itself. An allowed plan returns to asking for each edit; without that, Claude Code goes back to the mode before the plan.
- 2026-12-26: a message with no word back after Enter is "not confirmed" and no longer "not sent": whether it was taken is not known. How the panel is built is decided by measuring two ways (record `0dfee3d5`); slices 2 to 4 are S49, S50 and S52 of the architecture's order.
- 2026-12-26: the reading half of slice 2 is built below the page (S49a): a conversation for each terminal, twelve hooks with `StopFailure` among them, and answers through the same fold. A switched-off hook cannot be told from an agent that was not heard yet.
- 2026-12-26: after the security review, one conversation holds 16 MiB at most, a line keeps the first 4 KiB of a command and its description (`isCut`), and a question that was answered in the terminal is taken back here by the end of its step, or by a key pressed after its hook began.
- 2026-12-26: sending and stopping are built below the page (S49b): the acts `talk_send` and `talk_stop`, named by the terminal alone so that every panel can use them, and how each agent stands in the stream of all questions. Rules 1 to 4 say now what was built, and rule 8 is new: the whole message has to stand in the input line and not only its end, the line decides and not the keys pressed before, `!` is held like `/`, and an unknown drawing has an answer of its own. **Not proven:** the drawings the reader is tested with are made up, as no recording of the real Claude Code exists. A person makes one by hand and runs `what_the_reader_decides_of_a_recorded_terminal`, which prints no word of it. If the real line looks otherwise, nothing is sent and the panel says that the line was not found.
- 2026-12-26: the box and Stop are on the page (S49b): the box of the chat panel, shared by both, the messages under way at the end of the talk, and the rows of the other tasks after `standings`. Two texts differ from the copy above: `next` says "Queued", since "next" read as the person's own turn, and `notConfirmed` says that the message may not have arrived. Escape in the box stops the turn, with words in it too, and they stay. **Not proven:** the whole way with a real Claude Code.
- 2026-12-26: after the review of sending and stopping: a stop goes only where the input line is seen and all output was read, and is refused where it is not found (rule 8); a menu needs no number; a last word that begins with `@` is ended by a space (rule 2). Reading a drawing has an end in time and its faults stay with it. A stop runs on a full disk without its line (record `40f6fe71`).
- 2026-12-26: a designer looked at the box and a writer at its sentences; the copy table holds the built words now. Step 7 of the flow said that Stop stands where Send was, which put it under the pointer of whoever had just sent: Send always stands now, off while there is nothing to send, with Stop to its left. When the last turn finished is not said while a message is under way, and Enter while a question waits says why nothing was sent. Rule 1 changed: a typed text that left the input line no longer goes back into the box. That it left does not tell whether the person cleared or entered it, and Claude Code may say it back only later, so it could have been sent twice. It can go back again once the conversation tells the two apart.
- 2026-12-26: after the second look: rows above a known input line are no menu any more, as a numbered message of the person's, or a test runner's output, held sending and stopping back for as long as it was on the screen. A stop keeps to the turn it was pressed in, as far as the hooks have told of the next one.
- 2026-12-26: rule 9 is new. Trying each form against a planted repository showed three ways past the rule the chats already had: a wildcard that becomes a flag, `=name` in zsh, and `git log` where the repository asks for signatures. All three ask now, in both kinds of chat.
- 2026-12-26: any panel can open a conversation, below the page (record `a72fb227`, "A conversation of any panel" above). Rule 9 was tightened by further attempts to get past it: letters behind a value of `tree`, a redirection in quotes, a link that lands on a secret name, a hash that was cut short, and an object a repository would fetch. What the real Claude Code does with the rules is not proven; the trial by hand is written down.
- 2026-12-26: a talk follows the person's own Claude Code, on the owner's direction. Rule 9 and its list of lookups are gone for talks, with asking before everything, the strict list of servers and the switched-off modes; limits of a message, held in Rust, are new. Designed and not built; today's chats keep their rule until the protocol is removed.
