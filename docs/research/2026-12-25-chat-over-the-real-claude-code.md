---
title: A chat panel over the real Claude Code in Atlas's own terminal
doc_type: research
status: draft
area: agents
date: 2026-12-25
---

# A chat panel over the real Claude Code in Atlas's own terminal

**Question.** Atlas's Claude chats run through an adapter built on Anthropic's Agent SDK. Can Atlas offer the same chat without it: open the person's own,
unmodified Claude Code in its terminal, signed in by the person, and draw a chat panel from what that program reports?

**Answer.** Yes for the core. Runs with Claude Code 2.1.358 carried messages in, the answers line by line, a permission, a refusal, a choice
and a stop, with the terminal open under it. Not everything Claude Code shows reaches a panel, so the terminal must stay one press away.

## Why it matters

- Anthropic lets no other developer offer a claude.ai sign-in for products built on the Agent SDK without approval
  (S2). Use through the SDK and other apps
  draws on the plan for now; a change to that is paused, not dropped
  (S3).
- A person signing in to the unmodified Claude Code with their own plan is allowed
  (S1). This is our reading, not legal advice.
- Others already draw a chat over the running program: Caprock (S5) switches a tab between terminal and chat, and
  lpm (S6) draws the chat from the transcript. Orca had such a view and since September 2026
  starts new chats by talking to the agent directly instead (S7); its stated reason is
  settings that contradicted each other. Whether the terminal view also worked worse is not said.

## What was run

Claude Code 2.1.358 on Linux, in a pseudo-terminal, against a stand-in for the model on the same machine: no account, no plan, no real model.
A settings file for each run named one hook for fifteen events, as the hooks page describes them (S4). About 25 runs, the same day; scripts in `probe/terminal-chat/` in the plan folder.

| Part of a chat | Result |
|---|---|
| The person's words go in | pasted into the terminal and sent, two lines with Korean; `UserPromptSubmit` gave back the same text |
| The answer appears as it is written | `MessageDisplay` came once for each finished line, with a message id and a number, Markdown as written. Lines, not letters |
| The panel is slow | with a hook that took 1 s for each line, the terminal's text went on |
| Allow or refuse a command or a file | `PermissionRequest` waits for the panel while the question stands in the terminal. Allow ran it; a refusal's reason reached the model |
| The terminal answers first | on Yes the hook runs on and its late Allow changed nothing; on Escape the hook is ended and `Interrupt` comes |
| Claude asks the person to choose | `PermissionRequest` comes for `AskUserQuestion` too, with the choices still shown in the terminal, and takes the answer in `updatedInput`. Answered from either side. Through `PreToolUse` it also works, but then the terminal shows nothing until the hook ends |
| A second message while it works | queued by Claude Code itself, `UserPromptSubmit` at once |
| Stop | Escape gives `Interrupt` with the reason `stop`; the next message goes on |
| The end of a turn | `Stop` with the last message, just before the last line's `MessageDisplay` in most runs: order by id, not by arrival |
| The person's own hook beside it | both ran |
| Hooks switched off by the person | **nothing is reported**, not the start either |
| The folder's trust question | **no hook before the answer** |
| A menu of the program (`/model`) | **no hook.** Words pasted there are dropped and not shown, so an Enter behind them would choose |
| A notice about auto mode | **a menu with no hook** but `Notification` (`agent_needs_input`) after 6 s |
| Half-typed words in the terminal | **they join the panel's message** and go out as one |
| Pasting while a question is open | the words go to the input line, and a pasted `1` chose nothing |
| Continued with `--resume` | the terminal shows the earlier talk; the hooks tell only of the start |
| What a hook costs | 2 ms of processor time as a line of `/bin/sh`, 14 ms as Python, each time it is called |

## Tried on a Mac, with a real model on a plan

2026-12-25, the same Claude Code 2.1.358 on macOS 27.3, mostly Sonnet 5.6, hooks from a settings file for the run. Every case of the first table that was tried again held.

| Case | Figure or what was seen | Holds |
|---|---|---|
| the terminal answers first, Yes and Escape | a late answer from the hook changed nothing | yes |
| nobody answers | the question stayed in the terminal. By default the hook ends after 600 s; with a timeout of 86,400 s its answer still counted after 640 s and after 3,660 s | yes |
| a plan's approval | `PermissionRequest` for `ExitPlanMode`, with the plan's text; answered from the hook | seen |
| **a background agent asks** | `PermissionRequest` comes and Allow works, but **the terminal shows no question while the hook waits** (looked at after 10, 30 and 60 s), and no notice; it appears 0.1 s after the hook ends | **against rule 7 of the plan** |
| a picture from the clipboard | Ctrl-V in the terminal; the event names it and the model saw it | seen |
| Korean with the system's input method | five sentences, one message, heard letter for letter with Atlas's own rule for typed text (`attach-typed-text.ts`); the terminal library alone broke them | yes, 1 message |
| hooks off; the owner's own beside | the terminal works; both run | yes |
| time of a `/bin/sh` hook for a line | 3.3 ms, 95 of 100 under 3.8 ms; through a socket with `nc` 4.1 ms, 95 of 100 under 4.5 to 5.4 ms. Line: 5 ms | yes, the socket way narrowly |
| part 2: needed the terminal because no hook told | 1 of 370 messages and answers (58 in, 67 out, 245 permissions); the one was a folder's trust question. Line: 1 in 20 | yes |

The 370 came from scripts, most of them permissions for one kind of task, not from a person's day. The hook's raw events held the test messages' words until the trial's folder was deleted that evening, against the plan's rule for part 2; only counts were kept. The trust question's preselected answer is "No, exit".

## What Atlas has, and what is missing

- Has: a terminal service in Rust that opens the person's Claude Code with a settings file for one run (`terminal-host/src/hand_over.rs`), marks that
  tell when it runs and ends, and a turn engine whose conversations run behind one runner trait
  ([turn engine](../architecture/turn-engine.md), section 2.2). This would be a third runner; the page and the judge stay.
- Missing: the hook's way back to Atlas, the runner, and a "see the terminal" switch.
- Not known: sign-in, and a person's own working day.

## So

1. Leave today's Claude chats as they are until the new way does what they do.
2. Build it first as a view on the terminals of Work, where Claude Code already runs, then decide about the chats
   ([spec](../specs/2026-12-25-the-task-as-a-conversation.md)).
3. Codex needs none of this: OpenAI lets local and open-source apps use a person's plan.

**What would prove this wrong.** Anthropic counting a panel over the unmodified program as an app of its own kind, or an update of Claude Code that
drops or changes these hooks.

## Sources

| Id | Source | Author, published | Read | Licence or terms | What we took | Words | Strength |
|---|---|---|---|---|---|---|---|
| S1 | [Claude Code legal page](https://code.claude.com/docs/en/legal-and-compliance) | Anthropic, undated | 2026-12-25, full | All rights reserved; ideas only | Who may sign in where; the unmodified program | ours | rule |
| S2 | [Agent SDK overview](https://code.claude.com/docs/en/agent-sdk/overview) | Anthropic, undated | 2026-12-25, part | All rights reserved; ideas only | No claude.ai login for SDK products without approval | ours | rule |
| S3 | [Use the Claude Agent SDK with your Claude plan](https://support.claude.com/en/articles/15036540-use-the-claude-agent-sdk-with-your-claude-plan) | Anthropic, 2026-10-30 | 2026-12-25, part | All rights reserved; ideas only | The change is paused | ours | rule |
| S4 | [Hooks reference](https://code.claude.com/docs/en/hooks) | Anthropic, undated | 2026-12-25, part | All rights reserved; ideas only | Events, their fields and answers | ours | rule |
| S5 | [Caprock](https://github.com/dspv/caprock) | its author, undated | 2026-12-25, part | Apache-2.0 | A tab switches between terminal and chat | ours | asserted |
| S6 | [lpm, chat view](https://lpm.cx/claude-code-terminal-ui) | lpm, undated | 2026-12-25, part | All rights reserved; ideas only | The chat is drawn from the transcript | ours | asserted |
| S7 | [Orca pull request 22933](https://github.com/stablyai/orca/pull/22933) | Orca maintainers, 2026-09-25 | 2026-12-25, part, api | MIT (repo-wide) | New chats no longer open as a terminal drawn as chat | ours | asserted |
