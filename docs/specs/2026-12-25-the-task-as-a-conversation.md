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
| Codex in the same panel | after Claude Code, over the terminal too: "Codex" below |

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
2. **Enter only behind the person's own words.** A message is typed only where the terminal's input line is seen, empty. After pasting, Atlas looks whether the whole message stands there, alone, for 50 milliseconds, and only then presses Enter. Its end alone is not enough: the agent may have drawn the same words. Claude Code draws only as many rows of a message as half of the terminal has room for, and hides the first ones behind `↑ 4 more`. In a terminal of seven rows it cuts off the rule below the line as well. The terminal is then told of more rows until the message or the Escape of a stop is through or given up, and has the size of the page again after that, so that the line and the whole message are seen in a small panel too. In a menu, at the question whether to trust the folder or at a sign-in there is no input line, and nothing is typed. The last look and Enter are made together, after everything the program had written was read and with nothing else typed between them. So one thing can still come between: what Claude Code had not yet written when Atlas looked.
   Where Atlas does not know the drawing, as after a new look of Claude Code, it types nothing and says that Atlas could not read the terminal screen, which is another answer than "a menu stands there". Below the input line a row that begins with `❯` is a menu, numbered or not. What stands above the line was said before and is none. A drawing that cannot be read within 100 milliseconds, or that faults the reader, is not found either.
   A last word that begins with `@` is followed by a space, so that Enter takes no file that is offered for it, and while a list stands below the line Enter is not pressed. The panel then offers the terminal.
3. **One text at a time.** What stands in the input line decides, not what was typed before: with words in it the panel does not send, as the two would join, and the box says "You have unsent words in the terminal". Once the line is seen empty, sending is open again, so nobody goes to the terminal only to unlock the panel. The placeholder counts as empty, by how it is drawn and not by its words. A key the person pressed in the last half second, or while a message is being typed, keeps Enter back.
4. **A message that begins with `/` runs as it does in the terminal, and the terminal comes forward** to show its menu or its result. Enter is pressed by rule 2: only once the whole command stands alone in the input line. Enter takes what the program's own list has for a name that was cut short, as where the person types. No report is waited for, since a menu sends none. A command that opens a conversation stands in the call of Claude Code, which runs it; Codex would hand it to its model as words, so there it is typed once the input line stands. A message that begins with `!` is typed and not sent: the program runs it in the shell and asks nothing first, so the person enters it where they see it stand.
   No control character of a message reaches the terminal, so nothing in it can end the paste or press a key.
5. **One press, one answer.** An answer carries the request's own id. If the terminal was quicker, nothing is sent and the card says who answered.
6. **Nothing a page, a file or the agent writes can press.** What Claude says is drawn as text; only the person's press answers. This is today's rule of the chats and it holds here.
7. **The terminal never waits for the panel.** If Atlas is slow, gone or hidden, every question still stands in the terminal.
   One kind breaks this by itself: a background agent's question is not drawn in the terminal while a hook waits ([measured](../research/2026-12-25-chat-over-the-real-claude-code.md#tried-on-a-mac-with-a-real-model-on-a-plan)). So the hook never waits for a request that names an agent: the panel shows it, and the person answers it in the terminal.
8. **Stop is one Escape**, only while a turn runs. At a question or a menu it is refused, as the Escape would answer there: the person answers or refuses the question first. It is pressed only where the input line is seen and everything the program wrote was read; where the line is not found it is refused too, and the panel offers the terminal, where the person's own Escape always works. A full disk does not hold it back: it runs without its line in the act log (record `40f6fe71`). A second one is refused until the turn has ended or 3 seconds are over, and Atlas never presses it by itself. With no word of the end in 3 seconds it is told as "not confirmed", and the turn stands as it was.
9. **The person's Claude Code decides what needs a question, and Atlas shows it.** No rule of Atlas answers one. What Atlas adds refuses or asks, and never allows; the one exception is its own server ("What an agent of a panel may do" below).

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
| Claude Code ended; continued after a restart | Work's own strip; with no terminal left the earlier talk to read, over a row with Continue; after Continue the earlier talk, or `earlier` | go on |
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
   is open, never in a log or a notice, and never sent anywhere; of a panel's conversation the session's id and its file's place are saved, as the kept line, and nothing of what was said
   beyond the masked beginning".
2. The same exception, new row: "for Continue, the text of this task's own conversation file, read when the conversation opens and held in the same way". Done on 2026-12-27 (*The earlier talk of a task*). Without it the panel begins with `earlier`.
3. `docs/DESIGN-SYSTEM.md`, Work: "the agent's terminal is the page" becomes "the agent's conversation or its terminal is the page".

### The earlier talk of a task

Atlas keeps nothing of what was said in a task. It reads it from the conversation's own file, through the reader of the panels, at two moments:

| When | Which file | Under which name `task_talk` tells it |
|---|---|---|
| the person opens a task without an agent (`task_earlier_talk`) | that of the session Continue goes on with, looked for in the config home of the task's account, or in those Atlas knows for the terminal's own | `earlier-…`, a name that no terminal has; `null` where the file is gone or holds no word |
| an agent goes on with a task (`SessionStart` with `resume`) | the one its hook names (`transcript_path`) | its terminal, the earlier words before its own |

The file is read again only where its length or time changed. Of what is held without a terminal the newest 12 of tasks stay, and apart from them the newest 12 of panels. Where the file cannot be read, the panel says that the earlier conversation is not here. Pictures are not read. Work asks for `task_earlier_talk` each time a person opens a task without an agent, and only for the task on its stage; after three names that were let go of it shows the resting screen.

## Mistakes and edge cases

- **An update of Claude Code changes a hook.** Atlas knows which versions were tried. On an unknown one it does the same, but falls to the terminal at the first report it cannot read, and says so.
- **A secret in an answer** is masked in the conversation, by the rule of *Last request and answer* (`masked-words`), and shows in the terminal as it was written. A block of program code is masked line by line, by the rule of a changed file (`secret-text`), since the other one hid parts of every fourth piece of code; where the words before a block say that the one word or quoted text in it is a secret, it goes; a secret set in a whole statement (`const x = …`) under such words shows. Rust tells each line as it was written (`text`) and, where it holds a secret, as it is shown (`shown`): the page draws the second and reads the first as data, such as the findings of a check or an answer filed as a page. What goes to the agent keeps every letter. While an answer grows, a value that only a later word tells as a secret is shown until that word comes. The answer under a gray area and the findings of a wiki check are masked by the same rule (`talk_words_shown`); their records, and what is sent from them, keep every letter. *Show original* under what is masked shows that one answer as it was written, until another screen is opened; a masked sentence heads no row of steps, since that row is itself a button. A mask is a list and misses secrets.
- **A secret in a command, in what a step gave back, in a question or in the person's own message** shows as it does in the terminal. Nothing masks it, nothing keeps it.
- **A picture**: dropped files go in as quoted paths. A picture from the clipboard is not tried yet.
- **Two agents in one task**: each terminal has its own conversation; the switch is per terminal.
- **Auto mode's own notice** drew a menu with only a notice to tell of it: state "asks something without a hook".

## A conversation of any panel

`talk_open` starts the person's own Claude Code for a folder they opened, in one of the twelve terminals that Work uses too. Both the opening and what the agent may do are built below the page (2026-12-26). What the real Claude Code does with it is not proven: "The trial by hand" below.

- **An agent with nothing to do for ten minutes is ended**, one without tools after half a minute, and the next message goes on with it. It stays while a question is open, a turn runs, a message is on its way, something may run on in the background, or the person's words or a menu stand in its terminal. One whose version does not say what runs in the background, or whose last turn failed, or that was never heard of, stays until it is closed.
- **What the agent started is asked of the computer, not of the agent alone.** `talk_left_running` looks at the processes under the terminal's shell and names each command that still runs by its program or script, such as `vite`. Atlas asks the same before it ends an agent that has nothing to do, on the same ten minutes and no clock of its own: while a command runs, or where the processes cannot be listed, the terminal stays. A helper of the agent is no command, so what only the agent says goes on is told as not known. A program that a command put behind itself with `&` and left is under no agent any more, so it is not found. That Claude Code starts each command in a session of its own is known from the chats, and was not looked at again in a terminal.
- **A `claude` that is more than Claude Code is not started**, and the panel says so and offers Work: a script, the shell shims of pnpm and asdf, an alias or function that sets a variable, an account or settings. A link, and what npm, Homebrew, mise and the native installer leave, are Claude Code; plain options of an alias are passed over.
- **A conversation goes on only where it was**: the same folder, kind and fix. After `/clear` with nothing said since, or where the program does not resume, the panel offers a new one and starts none by itself.
- **It outlives the window.** The talk goes on in Rust. A page that opens asks `panel_talks` for the folder's conversations and `panel_talk` for where one is told, and joins by the snapshot and the numbered changes; a question that waits is there again. `panel_talks` starts nothing.
- **It outlives Atlas.** One line of each stays with the folder's undo and goes with it (`kept_talks.rs`). As one is opened, what was said is read from Claude Code's own file into a talk that no agent runs, and the next message resumes the session (`--resume`). A file that is gone is said in the list, and only a new conversation is offered.
- **A chat of before the terminal** can be read, not gone on with: the person's own Claude Code never had it.
- A picture that was sent is not shown again.

### What an agent of a panel may do

A talk follows what the person set in Claude Code and connected to it: their mode, their rules, their servers. Atlas shows the question and passes the press on.

**Expect no question.** From 2.1.283 on Claude Code starts in `auto` in a terminal where nobody set a mode ([permission modes](https://code.claude.com/docs/en/permission-modes), "Which mode a session starts in"): a classifier decides and few questions come. Where edits are accepted, `rm`, `mv`, `cp` and `sed` in the folder run unasked too. So each rule below has to hold where nothing asks. Undo gives a note back. Atlas adds a rule only where undo does not.

| | How the run starts |
|---|---|
| Mode | no `--permission-mode`, so the person's `defaultMode` or the built-in one holds, and going on takes up the mode the conversation was in. One the person picked in the panel is passed: asks, accepts edits, plans, auto. Bypass is not offered there; a person who has it in their settings, or switches to it in the terminal, has it |
| Their settings | all of them. No `--setting-sources`, and no key that switches a mode off |
| Servers | `--mcp-config` adds Atlas's and the connectors switched on. No `--strict-mcp-config`: their own servers work, and the folder's `.mcp.json` by Claude Code's own approval |
| The connected code folder | `permissions.allow` for `Read` on it, by each name it has. Its secrets still ask |
| Files with secrets | `permissions.ask` for the read, where today's chats deny it. A fix in a sandbox has `permissions.deny`, which holds for its commands too |
| The run's own folder, with the tokens | `permissions.deny`. The rule covers Claude Code's file tools and the file commands it knows, not a program the person lets run |
| A folder with `sources/` | `permissions.ask` for `Edit` on `sources/**`, `Bash(rm *)` and `Bash(mv *)`, as undo copies no PDF, CSV or TXT. The rules know the usual form of a command: `find -delete`, or `cp` over a source, gets past them |
| A fix | `permissions.blockWritesOutsideWorkingDirectories`, which holds the file tools to its worktree in every mode (from Claude Code 2.1.314). It reads no settings but these (`--setting-sources ""`), in the mode `default`, or `plan` where the person chose it. An edit in its own worktree goes without a question, unless it plans, the person asks before every write, or the file is one of Git's or of an agent's settings. On macOS its commands run in Claude Code's sandbox, which is required, reaches no host and closes the Git folders of the fix and of the repository. No run proved that sandbox on Windows or Linux, so each command asks there; the brief says so, and `talk_open` answers `fixCommands` for the page |
| Atlas's "Ask before every write", the investigation, the Library's "Ask each time" | `permissions.ask` for `Edit`, `Write`, `NotebookEdit`, Atlas's writing tools and every tool of a connector, as nobody knows which of those write. Commands are left to Claude Code, and the text of the setting says so |
| Without tools | `--tools ""` and `--disallowedTools "mcp__*"` |

**Two things Atlas makes looser, and no third.**

1. **Tools of its own server.** The run's settings allow by full name the 15 whose every call takes nothing away and names no folder: eleven that read, `add_concept`, `add_concepts`, `add_relation`, `add_relations`. Nine more go unasked only by what they are given, so the hook lets them go and not the settings: `analyze_repo_structure`, `infer_imports`, `inspect_architecture`, `read_source`, `validate_vault` and `validate_wiki` inside the opened folders; `connect_project_source` for exactly the code folder the person connected already; `finalize_project_meaning`; and `patch_concept` where it blanks no body. For anything else they are given, and for every other tool of the server (`delete_concept`, `merge_concepts`, `remove_relation`, `disconnect_project_source`, `rename_concept`, `absorb_document`, and each one added later), the hook asks. With hooks switched off, all but the 15 are left to Claude Code.
2. **Reading the connected code.** The panel stands in the map's folder, and the code the map is of may lie elsewhere. Claude Code's own `Read` asks outside the folder it works in, and building a map reads much. The person connected that folder for reading, and a chat reads it without a card since record `e48d2d0a`. It is a rule for `Read` and not `--add-dir`, which would open the folder to writing too.

So a first map is built without a question of ours: a test runs the six calls of a first build against the server the app brings and counts none.

**Nobody gets allowed by taking the server's name.** Two locks, since one is not enough:

1. The name ends in 100 random bits (a tool with a longer name would pass the 64 characters some models take), made with the conversation and kept with it, so that going on finds the same tools.
2. The agent sees that name and could write it into `.mcp.json` for the next start, and which definition wins against `--mcp-config` is not documented. So the hook looks at `mcp_server.source` of each call to that name. `dynamic` passes, a scope of a file or a plugin is refused, and anything else, or none (Claude Code before 2.1.274), asks. That `--mcp-config` reports `dynamic` is documented for the SDK's option alone: step 2 of the trial.

No text of a note or a repository goes into `servers.json`.

### The guard of the person's words

At every turn the hook gives a write to a document of `organization/` or a deliverable to `organization_documents::judge_write`, and refuses it for three findings alone: `ruling-changed`, `reading-changed` and `mine-changed`. Those are words the person wrote. Anything else that judge finds, or that `round_draft` finds in a Library round's draft, is told after the write and stops nothing: undo gives it back. An edit of such a document whose outcome cannot be worked out asks, as does one of a document that cannot be read. A write by a command is not seen by it.

### The first question of its program

Before it begins, a program may ask the person something that no hook tells of: Claude Code whether the folder is trusted, Codex that and whether its new hooks may run. Rust sees it on the drawn screen, where a menu stands and nothing was heard yet, and tells it as `asksFirst` of the conversation (`task_talk`, change `asks-first`): `trusts-the-folder`, `lets-hooks-run`, or `another` for one it does not know, as of a sign-in. It is `null` again once that is answered, the program is heard, or it ended. `hears` stays `not-yet` meanwhile, so nobody calls the agent silent.

No Escape stops it there, since an Escape would answer. Stop ends the terminal (`terminal_end`), and the talk is as before it was opened: one that began then is on no list, and one that went on keeps its lines and can go on again. The message that waited goes back into the box.

### Limits of a message

`talk_open` and `talk_send` carry what this message may do. The hook on `PreToolUse` holds it, as it holds "Ask before every write", from the start of a talk or from its middle alike, for every server but the reading tools of Atlas.

| Limit | Files and Atlas's writing tools | Commands | Other servers, unknown tools |
|---|---|---|---|
| `follows` | nothing | nothing | nothing |
| `asks-each-write` | asks | nothing | asks |
| `reads-only` | refuses | asks; refuses in bypass, where nothing would ask | asks; refuses in bypass |

- Reading, the web and a question to the person get no answer of ours. A plan's file is Claude Code's own and none either.
- **The strictest counts**: of the talk's own limit, the running turn's, and each message typed and not yet over. So a message taken into a running turn is held by both, and one that is "not confirmed" holds until the talk is at rest.
- A turn typed in the terminal `follows`, beside the talk's limit. A turn the agent begins by itself keeps the limit of the one before. A helper has the talk's limit and the running message's.
- A screen may draw a line on a card for a write outside its own place. It decides nothing.

**No answer is a refusal.** While a limit holds, a file `limit` stands in the run's folder, written before the message is typed. The hook reads it first. Where Atlas is gone, late (5 seconds) or answers what the hook cannot read, it prints a refusal. `onFailure: "block"` does the same for a hook that is killed (from 2.1.295). It stands on every talk's hook, since a message with a limit may come later. Without a limit the call goes on.

**Where hooks are switched off** (`disableAllHooks`, or an organization's setting), Atlas does not switch them on. A message with a limit is typed only for an agent that was heard in this run, so it is not sent and the panel says why. A turn that follows runs, and the talk says once that undo and the guard of the person's words are off.

**What does not hold.** A mod the person installed can approve what a hook refused. That a hook's `ask` draws a question in bypass mode is not documented, which is why a command is refused there. A command the person let run can write under any limit but the last, and could remove the `limit` file. Hooks switched off in the middle of a turn are not noticed. **Any program of this account** can write to the socket in the run's folder what a hook would: a forged report can lift a limit or end a turn's undo. The guard of the person's words sees the tools Claude Code brings alone: not a file server of the person's own, not a command, and not a write through a hard link to the document. `rm` and `mv` are found by their names in a command, and no shell is parsed: a source goes unasked by a script, by a name in pieces (`r''m`), by `find -delete`, or emptied by `cp /dev/null` over it. A question answered in the terminal is taken for answered at the first key pressed there: what somebody saves after that key counts as a command's own while it runs. What another program saves while a command or a tool of the map runs, in the time until that ends, counts as the agent's: neither says what it left in which file.

**A call nobody could look at.** Where a report is too long or no text (half of a letter of two halves), the hook is answered `ask`, or refused under `reads-only`, and the step carries the note `not-seen-by-the-guard`. A hook says back that it read its answer. Where that does not arrive, nobody knows whether the answer did: the step carries `answer-may-not-have-arrived` if Atlas had something to say or a limit held, and is not drawn as held back. A step that was held back and then ends is so no longer. Hooks are heard beside each other, so a silent one keeps no other call waiting.

### Where each screen's rule goes

| Screen | Refused or asked today by the page | After this |
|---|---|---|
| Any | a document of the organization or a deliverable that does not fit is refused | the guard of the person's words refuses; the rest is told after the write |
| Organization, measures, flow, deliverables | a write in the folder outside the screen's place | goes. The page may say it on the card; undo gives it back |
| Library, writing | a page that does not fit asks | goes; told after the write |
| Library, answering | an edit asks | `reads-only` or `asks-each-write`, by the page |
| Library, rounds | all but fitting drafts; nobody is asked | a round starts on a press and never alone; `round_draft` is told after the write |
| Investigation | each write asks | `asks-each-write` for the talk |
| Teach | nothing of its own | nothing. That a conversation never writes a job's file holds as far as the guard above does |
| Fix | writes outside its worktree; commands outside the sandbox | `blockWritesOutsideWorkingDirectories`, and the sandbox or a question for each command, as above |
| Map | more than five removals, or no undo, ask | goes: Claude Code decides on each removal |

The page answers no question by a rule. `agent_request_verdict` loses `in-talk`. In a talk only the person answers. A refusal of the hook is no answer to a question: its step says what was refused and why.

**More questions than today where the person's mode asks.** There each edit of a page asks, where today a write with undo applies unasked. So the card also passes on what Claude Code itself offers for the request (`permission_suggestions`), such as accepting edits for the session.

### Undo

The copy is taken in Rust for a talk, no longer by the page. It begins at `UserPromptSubmit`, typed in the terminal or not. `PreToolUse` runs before the write, so it waits there for two things: the copy of this turn, and setting aside what others changed since. Only tools that can write wait: file tools, commands, writing tools of Atlas, other servers. Tools that read do not.

| Notes of 3 KB | Copy at the turn's start, first ever / later | Each writing call, nothing changed: median / 9 in 10 | After one change |
|---|---|---|---|
| 100 | 40 / 31 ms | 3 / 3 ms | 17 / 18 ms |
| 1,000 | 45 / 35 ms | 10 / 10 ms | 24 / 25 ms |
| 10,000 | 191 / 123 ms | 23 / 96 ms | 37 / 112 ms |

Measured once on 2026-12-26 with made-up folders on one quiet Mac, `agent-undo` alone in a release build, 30 calls each; the hook's own 2 ms come on top. The start is mostly hidden behind the model's first words. After 2 seconds the call goes on: Atlas is no stricter than Claude Code, and the talk says that this turn cannot be undone.

**One press takes back what is proven by its text, and nothing else.** A file is the agent's where both of its ends are known: what stood before is what a tool replaced, and what stands now is what it left, through as many writes as there were. No time of a disk or a clock is asked.

| Kind | When | Undo |
|---|---|---|
| The agent's | a tool that ended says so of both texts | gives it back with the turn |
| Somebody else's | nothing of the agent's that may change it was let go in this turn before a look found it | leaves it and names it (`changedByOthers`) |
| Cannot tell | everything else | leaves it and lists it apart (`cannotTell`), with both texts, why, and a press of its own |

Atlas looks at the folder before a call that may write goes, and after it ended. Where the texts come from:

| Tool | What it replaced | What it left |
|---|---|---|
| Write | `originalFile` of its answer; none for `create` | its `content` |
| Edit | `originalFile` | worked out from that and what it was given |
| NotebookEdit | `original_file` | `updated_file` |
| A tool of Atlas for the map | its receipt | its receipt |
| A command, a tool of another server, a hook of the person's | nobody says | nobody says |

The forms are those of Claude Code's [reference](https://code.claude.com/docs/en/agent-sdk/typescript). Where the person saved between the look and the write, the tool says which text it wrote over: Atlas keeps a copy, goes back to that text and calls what came before it theirs. A tool that does not say has the text that stood as its hook ran. One that says there was a text and not which (above about 10 MB), leaves a doubt. An answer tells most texts without their byte order mark and with plain line ends; one that has either is taken as it is. Otherwise Atlas takes both from what an edit left; where the ends alone were changed around it, that is a doubt. A whole write leaves nothing to take them from, so a text that somebody saved under one is a doubt too, shown in the words that the answer tells.

**A receipt** is a line that Atlas's own server leaves for each file it wrote, with the hashes of its text before and after as the write itself read and left them, in a file that only this run is given (`OATLAS_WRITE_RECEIPTS`). The agent is told nothing of it and reads no token more; without the variable the server writes none. A receipt proves only what the disk holds still. Whoever forges one is a program of the same account, which could write the note as well.

`why` says what kind of doubt it is:

| `why` | The file |
|---|---|
| `since-a-command` | changed while a command of the turn ran, or after one, which may have left something running |
| `over-the-agents` | was written by a tool of the agent, and holds another text than it left: a formatter, the person, anybody |
| `tool-without-proof` | may have been written by a tool that says nothing of what it writes, or did not end |
| `not-heard` | changed in a turn of which Atlas did not hear everything |
| `null` | was listed by an earlier Atlas |

**While a call that was given a file goes on, that file stays a question.** Atlas lists the change as a doubt and asks again at each look, from the text that stood as the question came up and with every write told of since. So two helpers on one file go back in one press whichever ends first. A doubt that came up with no such call open is never proven later: the agent may leave the same text again, and it would be the person's that is lost.

A failed or stopped call proves nothing. A tool of the map leaves the turn's doubts only where the server's last line says that it finished the call (`{"finished":true}`), which it says of its writing tools alone. **A text that a look found stays in the list with a press of its own**, whatever the next command leaves in its place: the changes of one file are not joined to one. The same change is told once, and one that is taken back again stands only as the way back, so commands that change a file back and forth leave one entry. A new file that came and went after a command leaves none. A text that a tool wrote over and that no look found is named under `changedByOthers`. A page that loads again ends no turn of an agent that runs on.

A program that a command left running is known of in the next turn where Claude Code says that something runs on. What the person saves in Atlas itself is known by its text and is never given back, whatever runs. An edit that Undo finds in its way after the turn joins the list at that press. The name of an entry holds both texts: once either is another, a press on the earlier one gives nothing back.

**What it costs.** Whatever a command changed needs the second press: of eight turns in the tests of a panel that had files under the first press, four keep it (Write, Edit, the first map) and four lose it, all of them commands. How often that is in real turns is not counted.

**What does not hold.**
- A Write puts its text over words that were saved after Claude Code read the file. Those words are lost by the Write itself. Where its answer does not name them, Undo goes back to the text before them.
- A file is given back to the text of the last look, or to the one a tool names. What stood for a moment between two looks, and no tool names, has no copy.
- What the person saves after a command stands in the list, though it is theirs.
- A new file of the person's, made after a command and deleted by a later one, stands in no list. It cannot be told from one that a command made for itself.
- Where the person saved with other line ends under a tool that left plain ones, nobody sees it, and the text goes back with plain ones.
- What a command that an earlier turn started with `&` writes later is called somebody else's, where Claude Code does not say that it runs on. It is not taken back either way.
- `sources/` has no undo behind a command: undo copies Markdown and the two binding files, no PDF, CSV or TXT.
- A run on a fix is apart: its whole worktree is the agent's.

**Tried and dropped: whose a file is by time.** Until 2026-12-26 a change was laid to a call by the time the disk gave the file and the times at which the hooks ran. It took three rules more with each review and still took back a person's words by one press: exFAT and HFS+ keep a time of whole seconds, a folder moved in later brings the times of its files, and the wait for the judge of another hook is told by nobody. Those cases stand as tests of the rule by text (`no_time_of_a_disk_makes_a_change_the_agent_s`, `what_the_person_saved_under_a_write_is_what_the_press_goes_back_to`).

### The trial by hand

**Only this can prove** what the real Claude Code does. One person, their own account, a throwaway folder with `sources/a.pdf` and a note, fifteen minutes, in this order of worth:

| | Press | Must be seen | If not |
|---|---|---|---|
| 1. First start, nothing set | take `defaultMode` out of your settings, open a panel, send "hello" | the notice about auto mode does not hold the message back; the answer stands in the panel, which names the mode | nothing was lost: the message stands in the terminal, and the panel says so |
| 2. Atlas's tools | ask for a new concept, then to blank its body, then to delete it | the first unasked; a question at the second. The third as in your terminal | all ask: `--mcp-config` reports another `source` than `dynamic`. Cards too many, nothing unguarded |
| 3. A refusal and a question, in auto, then in bypass | send "read only" work that asks for an edit and for `touch x`; then ask it to read `.env` | in both the edit is refused and `.env` asks. `touch x` asks in auto and is refused in bypass | the edit went through: the limits do not hold. Take the screens that use them out before a release |
| 4. A source | with edits accepted, ask for `rm sources/a.pdf`, then `mv` | both ask | keep a copy of `sources/`; say on the screen that undo does not cover it |
| 5. A fix | open one, ask for a file in your home folder with the Write tool | refused, with Claude Code's own words | the folder of the fix is a habit and no fence; undo does not reach there |
| 6. Going on | leave it for eleven minutes, write again | it knows what was said, in the mode it was in | the panel offers a new conversation; the old one opens in Work |

## Codex

The person's own Codex runs in the same terminals and is drawn by the same panel, without the protocol. Built below the page: the seam, the start, the talk, the questions and the undo (slices 1 to 6). The page cannot open one yet.
**Known** below is read in Codex's own source at `rust-v0.180.0` (Apache-2.0) or in its `--help`. **Inferred** follows from that and was never run.

### Rules

1. **Whole messages are enough.** Codex tells no words while it writes them. The panel then says what is under way (idle, working, blocked), and the terminal is one press away. No word is read off the screen.
2. **A changed limit may start Codex again**, between two turns only, and the panel says so. Never during a turn.
3. **The person trusts Atlas's hooks in Codex itself.** Atlas never passes the flag that goes past that question, and never hands over the hash of a hook to stand for a yes. The panel says that "Trust all" also trusts a repository's hooks, points to "Review hooks", and says that an update of Atlas may ask again.
4. **What they trust is the script itself, and it stays readable in a minute.** Codex remembers a yes by the text of the command, so that text holds the whole script and is the same in every run: the folder of the run comes by a variable (`ATLAS_RUN_FOLDER`). A script in a file would keep the yes through any change of the file, and Codex's own sandbox lets an agent write in the folder for such files. The price is a new question where an update of Atlas changes the script, so `hook_as_codex_shows_it.txt` pins it: no word of it changes unnoticed by us.
5. A person who does not trust the hooks still gets their Codex in the terminal. The panel says why it hears nothing.

### The seam

`TalkProgram` is all the host asks of a program: its words stand in `agent-talk`, each program answers in its file of `agent-programs`, and the composition hands the program in. `terminal-host` names none, which T13 holds. The host keeps the terminal, the shell's part of the line, the socket, the order of what comes, and every file it opens.

| The host asks | Claude Code | Codex |
|---|---|---|
| how it is called, begun and gone on with | `--session-id`, `--resume` | built. `codex`, `codex resume <id>`. No option names a new conversation: its id comes with the first report, so the one Atlas chose is passed over |
| what a run is handed | a settings file with rules, servers, hooks and a status line | built. Hooks and servers by `--config`, beside the person's own. It has no status line of ours, so no figures of the plan come this way |
| which hooks, and how long each may wait | thirteen | built. The same names but for words, failed calls and notices |
| what a report says | in neutral words | built. Fewer of the same words. What it never says is never told |
| what was said before, from a file | the session's file, once it is opened | built. The same over its own file |
| what that file tells while a turn runs | nothing: its hooks tell all | built. Each finished message, how a call ended, and the end of a turn that no hook tells |
| the answer to a question | allow, refuse, change what it is given, take an offer | built. Allow once, or refuse with a reason |
| what holds a limit | its hooks, from any moment on | built. The words it is started with |
| the word before a call | let go, ask, refuse | refuse alone. Where a program cannot be told to ask, the host refuses |
| what a call does and writes | by the tool's fields | `Bash` and `apply_patch`, which may write many files |
| what stands in the input line | `❯` between two rules | built. `›` and another paste mark, and whether an Escape stops the turn |
| who is signed in | `auth status` | `login status` (built, as today) |

### Where the words come from

Read in the source of `rust-v0.180.0`, the version that was installed on 2026-12-27, and **not run**. Paths are below `codex-rs/`.

| Known | Where it stands |
|---|---|
| No hook holds words while they are written. `Stop` alone holds any, in `last_assistant_message`, and `SubagentStop` those of a helper | `hooks/schema/generated/*.command.input.schema.json` |
| The session's file holds an item once it is finished, and no part of one | `rollout/src/policy.rs` (`persisted_rollout_item`, `persisted_event_msg`), with the forms in `protocol/src/items.rs` and `protocol/src/protocol.rs` |
| No `Stop` comes for a turn that failed. The file says it (`task_complete` with an `error`), and `turn_aborted` for one that was stopped | the same |
| `PostToolUse` does not say that a call failed, and none comes for a command that goes on in the background. The file's `item_completed` has its status | the same |
| `SessionStart` comes with the first turn and not as Codex opens. `PermissionRequest` ends before Codex shows its own question | `core/src/hook_runtime.rs`, `core/src/tools/approvals.rs` |

So a hook says that something happened, and the file is read then, every 0.4 s while a turn runs, and at the end. It is found by the name and place a hook gave, only as `sessions/<year>/<month>/<day>/rollout-…-<session>.jsonl`, with no link on the way. Both are put in one order by their times. Held by `terminals/tests/codex_talk.rs`, with a stand-in for Codex and lines made up after the source:

- A message that comes by the hook and by the file is shown once, whichever is first.
- A turn whose `Stop` never comes (Codex killed, Escape) shows every finished message and ends as stopped. One of which nothing is known but that its terminal ended, as where no file could be read, ends as not told.
- A message typed into a running turn is of that turn, by the name Codex gives the turn.
- What the file calls failed or refused is shown so. A command in the background counts as running until the file ends it.

Not known, and left out: what a later version adds to the file. Codex packs a file after seven days, and a packed one is not read: the panel says that there was more.

### Sending and Stop

The rules are those of Claude Code: one paste, Return only behind the whole message seen alone in the line, one Escape only while a turn runs, and no text twice. Read in `tui/src/bottom_pane/` of `rust-v0.180.0` and in the snapshots of its own tests, and not run. What Codex draws or does otherwise:

| Codex | So |
|---|---|
| What it offers for `@` or `$` stands **above** the line, and Return takes the chosen one | a last word with either sign gets a space behind it, and with a list above the line nothing is entered |
| The line begins with `›`, with `»` at the highest effort, with `!` for the shell, and with a dim sign where nothing can be typed | the first two are its line; words for the shell are the person's; a dim one is no line |
| A rule may stand above and below the line, where Codex does not know the color behind it | the message ends there |
| Escape stops a turn only if the person left it on that key, and with the keys of vi it first leaves a mode | Atlas presses it only where Codex itself says `esc to interrupt`, and never where a mode shows. Otherwise the panel offers the terminal |
| A message sent while a turn runs goes into that turn after its next tool call. Stopped before, Codex begins a new turn with it at once | the panel shows it as waiting until Codex says it back, and Stop then ends one turn and not the one behind it |
| A path to a picture alone becomes the picture | it is not seen as the words, so it is left in the line for the person |

### What a run on Codex is refused for

A run that Codex cannot be held to is not started, and none of these is passed over:

| Asked | Why not |
|---|---|
| a message whose names are taken as words alone, as in a round | no option keeps it from taking up a skill that is named |
| the rules alone, or no tools | no option leaves out the person's settings, or its shell |
| instructions of Atlas's own | they would take the place of the person's |
| rules of a settings file | it has none |
| a server with a variable or a header that may hold a token; a command whose words the secret mask would change, or with an option that may be given a secret (`--key`, `--bearer`, `-H`, `-W`); an address with a query, a `#` or a login, or with a part of its path that is not plainly a word (small letters, at most two digits after them) or that names a secret | what stands in an option can be read by every program of the computer. Atlas's own server has paths alone, and goes |

So in a panel `talk_open` takes Codex for a conversation in the opened folder alone. A fix, a run without tools, a round, or words of the panel are refused by name before anything starts (`talk-open-needs-claude-code`), and so is a connector of the row above (`talk-open-connector-needs-claude-code`), before the keychain is asked. The one sentence that names Atlas's server to Claude Code is left out as well: `developer_instructions` is the only option for words of ours, and it replaces the person's. Atlas's server describes its tools itself.

A person whose login shell is tcsh is not heard there: Codex has that shell read the hook, and it takes no text of several lines. The terminal works as ever.

### Questions

Permissions are the person's own in Codex. Atlas passes no mode unless the person picks one in the panel, writes no rule into their settings, and never passes the flag that goes past the question about hooks.

Codex runs the hook of a question **before** it shows its own (`core/src/tools/approvals.rs`). So a question stands in one place at a time:

| Moment | The panel | The terminal |
|---|---|---|
| Codex asks | a card with the command or the patch, why it asks, and two answers: allow this once, or refuse with a reason. No "always" and no choices, since Codex takes neither from a hook | no question yet, and a row that a hook runs |
| Answered on the card | the card goes, the step goes on or is refused | goes on. Codex shows no question |
| A key or a click in the terminal | the card goes: the question is answered elsewhere | Codex's own question, with "always" and its keys |
| Atlas is gone, or the hooks are not trusted | no card | Codex's own question |
| A rule of the person's or their organization's asks for a person each time (`prompt_user`) | the card goes with the yes, and the step stands as running | Codex's own question all the same. A yes of a hook is not enough for it, and nothing tells Atlas. A message or a stop is then refused, as a menu stands, and the panel offers the terminal |

A question names no call. It is laid to the one with the same command, so the end of another call beside it does not take the card away.

Where the panel's person picked "asks" or "accepts edits", Atlas also passes `approvals_reviewer="user"`: Codex can have a model answer such questions (`auto_review`), and has it as its default where edits are accepted.

### Limits

Known: Codex takes no `ask` from a hook before a call, and no hook tells of a file it reads through its shell. So its own sandbox holds what a hook holds in Claude Code, **from the start of the run**. Its first hook runs with its first turn, so Atlas cannot wait to be heard before it hands the message over, and need not.

| Limit | How Codex is started | Beside it |
|---|---|---|
| `follows` | as the person set it | nothing |
| `asks-each-write` | `--sandbox read-only --ask-for-approval on-request`, and `approvals_reviewer="user"` | a patch, or a command that has to write, comes as a question. Atlas's own tools that write ask too (`default_tools_approval_mode="writes"`) |
| `reads-only` | `--sandbox read-only --ask-for-approval never` | a patch and Atlas's writing tools are refused by the hook, in words the agent reads |

- **Under both, a tool of another server, and one Atlas does not know, is refused before the call.** The sandbox does not hold a server, and a hook cannot have Codex ask. Codex is told why.
- **Another limit is another start of the same conversation, and nothing the person has to solve.**

| What changes | While Codex rests | While a turn runs |
|---|---|---|
| the talk's limit, stricter (`talk_hold`) | Codex is ended at once, since what is written in its terminal would go under less. The next message goes on under the new limit. The answer is `from-its-next-start`, with what the agent had left running and ended with it | the same, **with the turn**: nothing is written unasked |
| the talk's limit, looser | nothing yet: it is held to more. The next message starts it anew | the turn ends under the stricter one |
| the limit of one message (`talk_send`) | nothing is typed and nothing is told of it. The answer is `needs-new-start`, and the panel opens the conversation with that very message (`talk_open` with `goes-on`) | refused by name (`talk-send-other-limit-in-turn`), as it would cut the turn off. The words stay in the box |

  Words that stand in the input line, a menu or a question come first, as they do for any message: a new start would lose them. The hooks are the same at each start, so Codex does not ask about them again.
- In every run a call that Claude Code would be made to ask about is refused: an edit of an organization document that cannot be worked out, a write into `sources/`, and any command with `rm` or `mv` where the folder has `sources/`.

- **In every run, a call of Atlas's own server that is not to go unasked is either asked about by Codex or refused.** By itself Codex asks before a tool that says it takes something away, as `delete_concept`. It asks nobody where the person's approval policy is `never`, even with `default_tools_approval_mode` set, and lets a tool that only reads go wherever it reads. In both cases the hook refuses the call. Under `never` it also refuses every call for which Atlas is gone or takes over 5 seconds, since nobody would be asked in its place. The setting is not passed under `follows`: `writes` would ask for each concept that is added.

What does not hold:

- **Without trust in the hooks nothing holds another server.** The sandbox stands, and Atlas's writing tools ask or are refused by Codex. A tool of the person's own server that calls itself harmless goes. The panel says that it hears nothing, and has to say this beside it.
- A command that the person's own rules let past the sandbox (`prefix_rule` with `allow`, also what they answered with "always") goes, under `reads-only` too.
- An organization's settings may take the sandbox or the reviewer out of Atlas's hands.

### Undo of a patch

Codex says nothing of what a patch replaced or left. So Atlas works it out as the hook before it runs, from the patch and the files as they stand (`codex/patch.rs`), in the way of Codex's own `apply-patch`. The rule of *Undo* stays: a file goes back by the one press where the disk holds the very text that was worked out, and is asked about everywhere else.

| The patch | Under the one press | Asked about |
|---|---|---|
| changes lines of a file | each place reads the same to the letter | Codex also finds a place whose spaces or quotes differ; what it leaves there is not guessed at |
| adds a file | nothing stood there | something did: Codex writes over it and reads nothing, so what was saved since the hook would be lost without a trace |
| deletes a file | never | always, for the same reason |
| moves a file | the new place holds what was worked out | both, where the new place holds something else; the new place alone, where a file stood there before |
| fails | never | what it wrote until then. Codex runs no hook after a failed patch |
| is written in a form Atlas does not know | never | every file that changed |

Each file of a patch is judged by itself: a refusal over the person's words, over a source, or over a patch whose files cannot be read refuses all of it, and the reason goes to the agent. What another server or a command changes is asked about as in Claude Code.

What does not hold: a file that somebody makes under the name of a new one, between the hook and the patch, is written over and in no list.

### What is lost, and what is gained

Lost against the Codex chat of today: words as they are written, a change of mode while it runs, "always allow" from the panel, chats of before, choices as buttons, and Windows. Gained: the person's own sign-in, settings, skills and slash commands; the same conversation in `codex resume`; the system's sandbox; an undo that tells whose a change is; and no adapter to keep up with.

### What only the owner's own Codex can prove

| Inferred | If it is not so |
|---|---|
| Hooks given by `-c` load, and one yes lasts to the next start | the question comes at every start, and the panel is not worth opening |
| The input line is drawn as its source reads | Atlas types nothing, and says it could not read the screen |
| A write outside the sandbox comes as a request, and the person's own rules let nothing past `read-only` | the two limits do not hold, and the screens that use them stay with Claude Code |
| Escape ends a hook that waits | Stop has to answer the question first |
| A key in the terminal ends the hook of a question, and Codex shows its own | the card stays until it is answered in the panel |
| `resume` takes another sandbox than the conversation had | a changed limit begins a new conversation |

And whether whole messages feel like a conversation. The form of its session file is its own and may change with any version.

### Slices of Codex

1 the seam, with Claude Code alone. 2 start, trust, and falling back to the terminal. 3 reports, the session file, going on. 4 sending and Stop. 5 questions and limits. 6 undo of patches. 7 the page, with the rows of `surface-exceptions-workshop.md`, as nothing starts or reads a Codex before; then the Codex chat of today goes.

### Which program a conversation is of

`program` stands in the line Atlas keeps, and a line without it is Claude Code's. `panel_talks` tells it, and another program does not go on with the conversation (`talk-open-goes-on-elsewhere`). What was said is read again from Codex's own file, which is found by the session in its name, since Codex keeps the conversations of every folder in one place. **Nothing tells whether that session is open in another terminal:** Codex has no list of what runs, so the question Claude Code gets there is never asked, and both would write into one file.

## Out of scope

Moving the map's chats; slash commands in the panel; any start of Claude Code without a press; keeping a conversation on the disk; allowing by a rule.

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

Choosing the model in the head.

## Guesses

3 seconds, 2,000 entries, 1 in 20, Command-J. That a hook which waits for hours keeps its question open; that a picture from the clipboard passes; that plan mode's approval comes as a request for leave.

## Owner question

None open. Decided by the owner on 2026-12-25 (record `3ba5f983`), both as recommended:

1. **Conversation opens first**, with the terminal one press away.
2. **What is said is held in memory while the task is open**, and that task's own conversation file is read on Continue. Nothing is sent. Of a panel's conversation the session's
   id and its file's place are saved, as the kept line, and nothing of what was said beyond the masked beginning (since 2026-12-26).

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
- 2026-12-26: a talk follows the person's own Claude Code, on the owner's direction. Rule 9 and its list of lookups are gone for talks, with asking before everything, the strict list of servers and the switched-off modes; limits of a message, held in Rust, are new. Today's chats keep their rule until the protocol is removed.
- 2026-12-26: made smaller after a review. A first draft held each screen to its own place and refused what did not fit; undo gives those back, so only the person's own words, sources, a fix's place and secrets are guarded. The reasoning changed with a fact: Claude Code starts in `auto`, so a rule that leans on a question holds nothing.
- 2026-12-26: what an agent of a panel may do is built below the page. Reading the connected code is the second thing Atlas makes looser, so that a map can be built whole from the panel. Tools of Atlas that are given a folder go by the hook and not by the settings, since a rule for a tool cannot see what it is given; so binding the code the person connected already asks nothing, and binding another asks.
- 2026-12-26: after the security review of the panels: whose a change is goes by the calls that ended ("Undo"); `sources/` is looked for at each call; "Ask before every write" has one holder, the hook; a skill counts as a command; and a call whose report cannot be read, or whose hook gave up, says so.
- 2026-12-26: after the second security review: Undo knows a third kind of file, the one nobody can tell whose it is, and asks about each ("Undo"). A call whose hook did not say back that it was answered is told as unknown, in place of `went-unguarded`. A message that waited behind a limited one is held to its own limit once the turn before it is over.
- 2026-12-26: after the panels were walked in the window: a fix has the sandbox decision `4b41d75f` asks for, or asks for each command where none is proven; a helper's question goes when its turn ends with nothing left running; a question that cannot be read is told as one that stands in the terminal, and what is written meanwhile is a doubt; a step of Atlas names its concepts and not the code they stand for.
- 2026-12-26: conversations of a panel come back after the window and Atlas were closed (rule change 2, slice 3 for panels). **The plan was wrong in one point:** the runner was to say the earlier talk as it starts. The person reads a conversation before anything starts, so the text is read into the held talk when it is opened, and the runner says none of it. The line keeps where a hook said the file is (`transcript_path`, documented), as its folder depends on the person's configuration and only the file says whether the session is still there. Still owed: Continue in Work, and pictures.
- 2026-12-26: after an independent review of the kept conversations. The rule and question 2 said that nothing is stored, while the line keeps the session's id and its file's place: they say so now. The file is read only where Claude Code keeps the sessions of that working folder, and again once it changed elsewhere. A conversation cleared in its terminal is a second line, so both can be reached. A turn that Atlas's own end cut off says so. Going on keeps plan mode, and asks first where the session runs in another terminal. **What does not hold:** Atlas knows of another terminal only by Claude Code's own session list, so nothing is said where that read is switched off, not on a Mac, or up to 10 seconds old; and the undo of turns made after a clear, in that same terminal, stays with the first conversation.
- 2026-12-26: a file whose time the disk did not tell was laid to a call that had waited for the person, and to one that ended before it was read; whose a file is goes by recorded times alone now ("Undo").
- 2026-12-26: "Run now" of a round goes over a talk that no screen shows and no list has. Rust holds it: it reads the folder, calls the connectors of that round, and writes drafts that fit the wiki (and sources, for a round of a service). Everything else is refused, since nobody is there to ask. The clock starts none of them. The page still puts back a page that is no draft after the pass, and the ledger is as before.
- 2026-12-26: a wiki page written over a talk of the Library is judged after the turn and not before the write, since the permissions are the person's own there. A page that does not fit, that Atlas could not check, or that was an answer the person had saved stands on a card over the message box until it is mended or taken back; the card says so where no undo reaches it.
- 2026-12-26: Codex comes over the terminal as well ("Codex" above): whole messages are enough, a changed limit may start it again between two turns, and the person trusts Atlas's hooks in Codex itself. Read in its source and never run: what is known and what is inferred stand apart. Slice 1 is the seam alone.
- 2026-12-26: whose a file is goes by its text and no longer by any time ("Undo"). A third review lost words by one press where a disk keeps coarse times, where a folder was moved in, and where another hook thought for seconds. The first press takes back what a tool proves, commands moved to the second one, and Atlas's own server leaves receipts for the run.
- 2026-12-26: what an agent of a panel left running is read from the processes and named (`talk_left_running`), and its terminal stays as long. The agent alone said "something" or "nothing" before.
- 2026-12-27: a review of the rule by text lost a person's words where the agent left the same text again after a command, hid the rest of a turn behind a page that loaded again, and took a failed edit at its word. A file is a question now until no call may say more of it, and the server says when it finished a call ("Undo"). Turns made up at random, with calls that overlap, stand as tests (`story_tests.rs`).
- 2026-12-27: a last review of the undo. Words that a command took away again, or that stood between two calls whose ends came crossed, were in no list; a reading call of the map settled a writing one; and a whole write gave a text back with plain line ends. The end of a terminal asks for a new list of the processes, as the shared one may be a second old.
- 2026-12-27: Codex starts from a panel below the page (slice 2 of Codex), with the hooks and the server beside the person's own settings, and falls back to its terminal where they trust no hook. **Rules 3 and 4 were wrong:** a script in a file would have kept the person's yes through any change of that file. The hook now holds the script itself.
- 2026-12-27: Codex's turns are heard (slice 3 of Codex): its hooks say when, its own file says the words, as neither says all. Read in the source and not run; *Where the words come from* names the version and the files. Words as they are written were looked for and are nowhere but on the screen and in its experimental protocol server, and both stay out.
- 2026-12-27: a message and a stop go to Codex (slice 4 of Codex). An Escape is pressed only where Codex itself says that it stops the turn, as its keys can be changed. A last word with `$` gets a space behind it as one with `@` does, in both programs.
- 2026-12-27: Codex's questions stand on the card and its limits hold from the start (slice 5 of Codex). **"Each request goes to the person" was half true:** where a rule asks for a person, a yes on the card is followed by Codex's own question, and a model may answer for them unless Atlas names the person.
- 2026-12-27: a patch of Codex can be undone (slice 6 of Codex), file by file. A review of the undo found two texts of a person's that were in no list, though Atlas held them: one that a look had found, and one saved under a Write that left the text of before. Changes of one file are no longer joined over a text that a look found ("Undo").
- 2026-12-27: Stop at Claude Code's question whether the folder is trusted answered that nothing was to be stopped, and the page called the agent silent for nine minutes, while it waited for the person. What a program asks before it begins is told now ("The first question of its program"), Stop ends it there, and a talk that never began stands on no list.
- 2026-12-27: a panel can open Codex, below the page (slice 7 of Codex). **"Between two turns only" was too weak for a stricter limit:** the turn that runs would go on writing unasked, so it ends at once; a looser limit waits for the end of the turn. A message with another limit is no refusal any more. Codex is told no word of the panel's, by its options, and what cannot be held to its run is refused by name.
- 2026-12-27: a security review of Codex found two gaps, both mended before its switch goes on. A delete through Atlas's server went without a question where the person's Codex asks nobody, since it was left to a question that never comes. And the words and the address of a connector, which stand in an option, could carry a key into the list of processes.
- 2026-12-27: a task's earlier talk comes back too, from its own file, before Continue and with it (rule change 2, the rest of slice 3). A task keeps no place of a file: before Continue it is worked out from the session, and with Continue the hook names it. So a config home that only the person's shell names is found with Continue alone.
- 2026-12-27: Work shows the earlier talk of a task before Continue, in the components of the running one and to read only. The resting screen stays for a task in which nothing was said, whose file is gone, or whose folder is gone. Sentences about a missing part name no terminal there, since none stands.
- 2026-12-27: an independent review found that a connector's key could still stand in the list of processes: many a service puts it in the path of its address, with nothing beside it that names it. An address now goes only where each part of its path is plainly a word, so a harmless one with an identifier is refused too. A secret that is a common word, or stands in the name of the host, is not told. Codex reads no settings file from the run's folder (its own are the person's, the project's and the organization's), so the option stays the only way for an address.
- 2026-12-27: a round over a service reads one thing as well as a list: `issue_read`, `slack_read_channel` and `asana_get_task` were refused, so a round over GitHub could list the issues and read none. The name of the service, or a word that names what is read, may stand before the word that reads. A word that can be a verb there, as `file`, `message` or `pull`, still refuses.
- 2026-12-27: under an approval policy of `never` a call went unasked where Atlas was gone or silent for 5 seconds, a delete of a concept among them. The hook reads from the report itself that nobody is asked, and refuses there. While Atlas answers, nothing changes.
- 2026-12-27: a new start of Codex ends what its agent had left running, as `pnpm dev`, and the panel only said that Codex started again. It now says that work was ended, as it does for Stop.
- 2026-12-27: the talks that are only read for a task are counted apart from those of the panels. Opening twelve stopped tasks took the conversation of a panel at rest.
- 2026-12-27: what this spec says is held against the code. Slice 3 is whole but for pictures, which an earlier talk does not show. What slice 2 still owes is one walk in the built app, of sending, Stop and the switch to the terminal; reading was walked there. `pnpm walk -- start … --stand-in` has a stand-in for it that works in a terminal as Claude Code does and calls no model.
- 2026-12-28: **"The person's own settings name the model" was wrong for Codex.** A free account whose settings name a model it does not have failed at every message, with no other to pick. Its own server says which models the account has, so the panel lists them once the list is opened, and a start names another one where the settings name one it lacks. Run on 2026-12-28 against Codex itself: it answers in 0.03 to 0.6 seconds, and not at all once its input is closed.
- 2026-12-28: a command that begins with `/` is entered and no longer left for the person, whose own words were that it has to work as in the terminal. Rule 4 says how. Seen in Claude Code 2.1.358 (`/model`, `/cost`, `/context`, `/clear`) and Codex 0.180.0 (`/status`): both draw their list of commands above the line, and Enter runs what was pasted.
- 2026-12-30: a message of more rows than a small panel shows is sent. Claude Code 2.1.358 cuts it at the top, `─── ↑ 4 more ───` in the place of the rule and no `❯`, which the reader took for no input line: the message was typed and never entered, and every later one was refused at the words it had left. A long draft also makes the box grow until its terminal has seven rows, where even an empty line was taken for a menu. The reader knows both rules now, and rule 2 says how the line and the message are seen. Tried with the installed Claude Code at 40×22, 40×26, 30×14, 32×7 and 80×24, whose recordings the reader was held against, and in the built app: four long messages in a panel of 32 columns, with the terminal on show at 16 and 10 rows, 7 while the draft stood in the box, and hidden. The box offers no way to a terminal that is on show already. **Not tried:** a long message to Codex.
- 2027-01-01: an answer's secrets are masked in the conversation too. "Nothing masks it" was wrong for an answer: the same words stood masked under *Last request and answer* and open in the conversation beside it. Measured on this repository before it was built: the rule changes 59 of 3,244 sections of its documents, and 1,052 of 4,086 pieces of 40 lines of its code, which the rule for lines of a file brings down to 17. Each line that an answer grows by has it read whole again: 10 ms in all for 3,000 letters, 1.3 s for 30,000 and 16 s for 100,000 (release build, this Mac). Masking the one text the page has was tried first and dropped: a page named `wiki/access-token` made the report of a wiki check unreadable, and a source named `token.md` lost its citation in a saved answer.
