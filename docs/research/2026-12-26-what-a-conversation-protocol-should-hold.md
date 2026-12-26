---
title: What a conversation protocol between window, engine and agents should hold
doc_type: research
status: draft
area: agents
date: 2026-12-26
---

# What a conversation protocol between window, engine and agents should hold

**Question.** How do products that show a coding agent's conversation in their own window join the window, the
engine and different kinds of agents, and which properties of that protocol proved right or wrong for them?

**Answer.** The makers are moving the same way: one owner holds the conversation, a window gets its present state and then
numbered changes, and a separate adapter speaks to each kind of agent. Most of the repairs we read were for windows that
came late, questions answered elsewhere, and a request that stood for a whole turn. Atlas's written design already has
this shape; three things to add are a name for the engine's run beside each position, a marker for "you are caught up",
and row ids that survive a reload.

Marks: **[maker]** the maker says it, **[code]** seen in source, **[user]** a user's report that we did not reproduce,
**[ours]** our inference. We ran none of these products.

## 1. How each one does it

| | Who owns the state | What travels | A late or returning window | A permission question | A slow window |
|---|---|---|---|---|---|
| Agent Host Protocol (AHP), VS Code | the host (S1) | a snapshot, then numbered actions (S2) | the missed actions, or a new snapshot when they are gone (S3) | part of the state; the first answer counts, a later one is rejected with a reason (S4, S43) | credit per subscription (S6) |
| Codex app server | the server (S10) | events for thread, turn and item | resume, then each unfinished item again; called best effort (S10) | sent again under its old id; a "resolved" notice goes out; a late answer is only logged (S11, S12) | over a WebSocket: 128 messages, then closed; over plain pipes it waits (S13) |
| Agent Client Protocol (ACP), version 2 preview | the agent (S43) | updates by id (S17) | the whole kept history, then an end marker (S18) | a request to the client; the agent can take it back (S19, S20) | nothing found on the transport page (S21) |
| OpenCode | the server | a live stream without repair, and an experimental numbered log (S26, S27) | its client reads again; the log gives all after a number (S27, S28) | kept in memory and listed; a second answer gets "not found" (S29) | the stream fails (S26) |
| Qwen Code daemon | the daemon | numbered events (S31) | the missed ones from a buffer, else "rebuild", with the reason (S31, S32) | the first answer counts by default; a later one is told the outcome (S33) | warned at 75 %, then dropped (S32) |

**Capabilities and versions.** The Debug Adapter Protocol gives every feature a flag, and a missing flag means "not
supported" (S37). The Language Server Protocol also uses flags, tells clients to ignore ones they do not know, and
wants an answer to a cancelled request too (S38). AHP adds a feature as a capability first and may require it later
(S7). ACP version 2 made most lists of values open, so that an old reader keeps a new value instead of failing (S17, S22).
Codex asks each connection to opt in to what is experimental (S10).

**An older answer to the late window.** The terminal multiplexer tmux can pause a pane whose reader is some seconds
behind, tells the reader so, and says how old the text was (S47).

## 2. Five properties to have, in order

1. **One owner, and a snapshot joined to numbered changes.** The snapshot says up to which number it holds; the
   changes go on from there; a marker says when the window is caught up. *Value:* AHP builds on it (S2, S3) [maker]. ACP
   added the marker because a window could not tell a whole history from one cut short; the answer it had to wait for
   came 0.7 to 1.9 s after the history on an idle machine and 4 to 9 s on a cold or loaded one (S18) [maker, measured].
   *Harm without it:* OpenCode's page stood still after a lost connection until it was loaded again (S30) [user].
   Qwen Code showed "done" over an empty answer (S31) [maker]. **The number needs two companions:** it counts for one
   conversation, because one number for all lets a fast one hide what a slow one missed (S8, a draft by a maintainer), and it names the
   run of the engine, because after a restart the same number means something else (S9, open) [user]. Qwen Code names the run (S32).
2. **A question is part of the state: one id, one answer, closed everywhere.** *Harm without it:* in Codex, windows
   that resumed needed to see open questions, and stale ones had to go; the fix of February 2026 sends them again
   under the old id and tells every window when one is settled (S11) [maker]. That notice runs in the same queue as
   the question, to keep their order (S12) [code]. The best late answer is Qwen Code's: "already settled", with
   the outcome, for as long as it keeps the question (the last 512); after that, "unknown request" (S33) [maker]. The answered question must also stay in the history: AHP first lost it (S44) [maker].
3. **"Received", "working", "waiting for you" and "finished" are separate facts.** *Harm without it:* in ACP version 1
   the answer to a prompt was the end of the turn. The makers say this made replay, several clients, background work
   and queued messages awkward, and version 2 splits it (S17, S23) [maker]. It also has a state "unknown", and a key
   with which a prompt whose answer was lost can be sent again and, while the agent keeps the key, runs once (S17, S24) [maker].
4. **Every item has a lasting id, and a change can be applied twice.** *Harm without it:* ACP version 1 at first gave messages no
   id, so two in a row could not be told apart (S25) [maker]. In AG-UI a replayed "started" added the same tool call
   twice (S34, open) [user]. ACP version 2 sets the rule: patch by id, and the first sight of an item fixes its place
   (S17, S20) [maker]. Pieces of text are the exception, since they are added on; those need the number of point 1 [ours].
5. **A bound in bytes, and a stated rule for when it is full.** Text that goes on may be joined; a question or an end
   may not be lost [ours]. *Value:* AHP forbids an endless queue and lets a chat join pending text (S6) [maker].
   *Harm without it:* a chat arrived as one frame of 9.8 million characters after 13 s, and one over 26 MiB never came
   (S35) [user]. Qwen Code found that a bound by number of events, or of turns, does not bound memory (S36) [maker].

Capabilities come sixth for Atlas. Its window and engine ship as one app, so differing versions matter at the agent's
side, and only later between an updated app and a program that outlived it [ours].

## 3. Common choices to avoid

1. **A live stream whose gaps the window must notice.** OpenCode calls its own stream volatile and now keeps a numbered log
   beside it (S26, S27).
2. **The whole history on every attach.** After a reload Codex Desktop asked for page upon page: 1,275 of the last 2,000
   answers in one log were turn lists (S14) [user]. AG-UI users ask how to show a long thread that comes as one snapshot
   (S39). Send the last part, and bodies when asked for.
3. **A window's identity that carries the turn.** In VS Code, a new client id after a lost connection ended the
   requests on screen while the turns ran on (S16, open) [user].
4. **A bounded queue with an unbounded one in front of it.** Codex's embedded client has one, so that unread events
   cannot hold up an answer (S15) [maker]. Give answers and stops their own way instead [ours].
5. **The agent's words in the window's protocol, or one road per window.** Goose wired every feature twice, once for
   its command line and once for its desktop app, and moved to one protocol (S40) [maker]. AHP keeps the agent's vocabulary behind the
   host (S1) [maker].
6. **Taking over AHP or ACP whole as the inside protocol.** AHP describes ACP as made for one client and one agent, and places itself
   above it (S43). AHP also lets a window guess its own action before the host confirms (S3); with one window in the same
   app that adds a second state to repair and gains little [ours].

## 4. Where Atlas could be measurably better

| | What we found | The measure |
|---|---|---|
| 1. An answer holds only for what was shown | In all five, the answer names the question and a choice, and nothing ties it to the content shown (S5, S19, S29, S33, S45) [code or maker]. An open proposal by an AHP maintainer names this gap (S41). Atlas's design has a hash of what was shown | Change the command or file between showing and answering, in every recorded kind of question: 0 changed ones run |
| 2. Catching up is exact, and shown to be | Codex calls it best effort (S10); AHP has two open holes (S8, S9). We found no published figure for exactness | Cut each recording at every position, and once with an engine restart: 0 differences from a window that never left. Also the time and bytes to the first screen of a long conversation |
| 3. The window never states more than it knows | It did in S16 and S31. ACP's "unknown" is the only such state we found (S17) | Break the link at each step: 0 times "finished" or "stopped" while the agent works |
| 4. A stopped window costs the agent nothing and loses no question | Codex over a WebSocket and Qwen Code cut the slow reader off (S13, S32) | Window stopped for 60 s: the agent goes on, a stop still takes effect, at most 256 KiB waits (Atlas's own Q27), no question lost |

"Nobody does it" is not proven: closed products were not read, and OpenCode and AHP have tests of their own that we did
not study.

## 5. What this means for Atlas

- Already in the written design: one owner for each conversation, a snapshot and then items, positions, a card that is state, and a
  byte bound ([events](../architecture/events.md), [turn engine](../architecture/turn-engine.md)). None of it is changed by this file.
- To add: the run's name beside a position; the "caught up" marker; for a late answer, the outcome and not only
  `request-not-open`.
- To look at: a conversation told again gets new row ids today (`turn-engine/src/conversation/rows.rs`), so a window
  cannot match what it holds. ACP does not promise ids across restarts either (S46), so the engine must keep its own.

**What would prove this wrong.** If a page reload is the only way a window ever comes late, and one snapshot of the
longest real conversation is quick and small, then the numbers are needless and a new snapshot each time is enough.
Measure that first.

## 6. Not read

OpenAI's own articles and developer site (our list leaves them to a person); Zed's code (it carries both a GPL and an
Apache licence, so none was read); closed products such as Cursor. The GitHub article was read only through a tool's
summary, and nothing here rests on it (S42).

## Sources

GitHub repositories were read on their main branch (OpenCode: `dev`) as it stood on 2026-12-26; the last AHP commit was of 2026-12-14.

| Id | Source | Author, published | Read | Licence or terms | What we took | Words | Strength |
|---|---|---|---|---|---|---|---|
| S1 | [AHP doctrine](https://github.com/microsoft/agent-host-protocol/blob/main/docs/guide/doctrine.md) | Microsoft, undated | 2026-12-26, full, api | MIT | State first; the host decides; the agent's words stay behind it | ours | rule |
| S2 | [AHP subscriptions](https://github.com/microsoft/agent-host-protocol/blob/main/docs/specification/subscriptions.md) | Microsoft, undated | 2026-12-26, full, api | MIT | Snapshot with its number, then actions | ours | rule |
| S3 | [AHP reconciliation](https://github.com/microsoft/agent-host-protocol/blob/main/docs/guide/reconciliation.md) | Microsoft, undated | 2026-12-26, full, api | MIT | Replay or a new snapshot; guessed actions | ours | rule |
| S4 | [AHP chat channel](https://github.com/microsoft/agent-host-protocol/blob/main/docs/specification/chat-channel.md) | Microsoft, undated | 2026-12-26, part, api | MIT | An answer counts only while the question waits | ours | rule |
| S5 | [AHP chat actions](https://github.com/microsoft/agent-host-protocol/blob/main/types/channels-chat/actions.ts) | Microsoft, undated | 2026-12-26, part, api | MIT | The fields of an approval | ours | rule |
| S6 | [AHP windowed delivery](https://github.com/microsoft/agent-host-protocol/blob/main/docs/specification/windowed-delivery.md) | Microsoft, undated | 2026-12-26, part, api | MIT | Credit; no endless queue; joined text | ours | rule |
| S7 | [AHP versioning](https://github.com/microsoft/agent-host-protocol/blob/main/docs/specification/versioning.md) | Microsoft, undated | 2026-12-26, part, api | MIT | Capability first, then required | ours | rule |
| S8 | [AHP pull request 494](https://github.com/microsoft/agent-host-protocol/pull/494) | A maintainer, 2026-10-02 | 2026-12-26, part, api | MIT | One number for all channels skips changes; still a draft | ours | asserted |
| S9 | [AHP issue 785](https://github.com/microsoft/agent-host-protocol/issues/785) | A user, 2026-12-18 | 2026-12-26, full, api | GitHub terms; facts only | A restart makes old numbers wrong; open | ours | asserted |
| S10 | [Codex app server guide](https://github.com/openai/codex/blob/main/codex-rs/app-server/README.md) | OpenAI, undated | 2026-12-26, part, api | Apache-2.0 | Resume, best effort; opt-in for experiments | ours | rule |
| S11 | [Codex pull request 12560](https://github.com/openai/codex/pull/12560) | OpenAI, 2026-02-27 | 2026-12-26, full, api | Apache-2.0 | Open questions sent again, settled ones told | ours | asserted |
| S12 | [Codex thread state](https://github.com/openai/codex/blob/main/codex-rs/app-server/src/thread_state.rs) and [outgoing messages](https://github.com/openai/codex/blob/main/codex-rs/app-server/src/outgoing_message.rs) | OpenAI, undated | 2026-12-26, part, api | Apache-2.0 | Order of the notice; a late answer is logged | ours | asserted |
| S13 | [Codex transport](https://github.com/openai/codex/blob/main/codex-rs/app-server/src/transport.rs), [its bound](https://github.com/openai/codex/blob/main/codex-rs/app-server-transport/src/transport/mod.rs) and [its WebSocket](https://github.com/openai/codex/blob/main/codex-rs/app-server-transport/src/transport/websocket.rs) | OpenAI, undated | 2026-12-26, part, api | Apache-2.0 | 128 messages; which connection is closed | ours | asserted |
| S14 | [Codex issue 34890](https://github.com/openai/codex/issues/34890) | A user, 2026-07-23 | 2026-12-26, part, api | GitHub terms; facts only | The rush of reads after a reload; open | ours | measured |
| S15 | [Codex embedded client](https://github.com/openai/codex/blob/main/codex-rs/app-server-client/README.md) | OpenAI, undated | 2026-12-26, full, api | Apache-2.0 | An unbounded queue and its reason | ours | asserted |
| S16 | [VS Code issue 342862](https://github.com/microsoft/vscode/issues/342862) | A user, 2026-10-20 | 2026-12-26, full, api | GitHub terms; facts only | Requests end on screen, turns go on; open | ours | asserted |
| S17 | [ACP: from version 1 to 2](https://github.com/agentclientprotocol/agent-client-protocol/blob/main/docs/protocol/v2/migration.mdx) | ACP maintainers, undated | 2026-12-26, part, api | Apache-2.0 | What changed and why; states; patches | ours | rule |
| S18 | [ACP: end of a replay](https://github.com/agentclientprotocol/agent-client-protocol/blob/main/docs/rfds/v2/session-replay-complete.mdx) | ACP contributors, 2026-12-23 | 2026-12-26, full, api | Apache-2.0 | The marker, and the time measured without it | ours | measured |
| S19 | [ACP: permission requests](https://github.com/agentclientprotocol/agent-client-protocol/blob/main/docs/rfds/v2/permission-requests.mdx) | ACP maintainers, 2026-11-20 | 2026-12-26, full, api | Apache-2.0 | The answer names an option | ours | rule |
| S20 | [ACP: life of a prompt](https://github.com/agentclientprotocol/agent-client-protocol/blob/main/docs/protocol/v2/prompt-lifecycle.mdx) | ACP maintainers, undated | 2026-12-26, part, api | Apache-2.0 | Place of an item; questions taken back | ours | rule |
| S21 | [ACP: transports](https://github.com/agentclientprotocol/agent-client-protocol/blob/main/docs/protocol/v2/transports.mdx) | ACP maintainers, undated | 2026-12-26, part, api | Apache-2.0 | No rule for a slow reader found | ours | rule |
| S22 | [ACP: open lists of values](https://github.com/agentclientprotocol/agent-client-protocol/blob/main/docs/rfds/v2/enum-variant-extension.mdx) | ACP maintainers, undated | 2026-12-26, part, api | Apache-2.0 | Unknown values are kept | ours | rule |
| S23 | [ACP: why the prompt changed](https://github.com/agentclientprotocol/agent-client-protocol/blob/main/docs/rfds/v2/prompt.mdx) | ACP maintainers, undated | 2026-12-26, part, api | Apache-2.0 | What one answer for a turn made hard | ours | asserted |
| S24 | [ACP: keys for a repeated prompt](https://github.com/agentclientprotocol/agent-client-protocol/blob/main/docs/rfds/v2/idempotency-keys.mdx) | ACP maintainers, 2026-11-20 | 2026-12-26, part, api | Apache-2.0 | A repeated prompt runs once while the key is kept | ours | rule |
| S25 | [ACP: message id](https://github.com/agentclientprotocol/agent-client-protocol/blob/main/docs/rfds/message-id.mdx) | ACP contributors, undated | 2026-12-26, part, api | Apache-2.0 | Messages could not be told apart | ours | asserted |
| S26 | [OpenCode live events](https://github.com/anomalyco/opencode/blob/dev/packages/protocol/src/groups/event.ts) | OpenCode maintainers, undated | 2026-12-26, full, api | MIT | Volatile; a slow reader fails | ours | rule |
| S27 | [OpenCode session log](https://github.com/anomalyco/opencode/blob/dev/packages/protocol/src/groups/session.ts) and [bus](https://github.com/anomalyco/opencode/blob/dev/packages/core/src/bus.ts) | OpenCode maintainers, undated | 2026-12-26, part, api | MIT | Numbered per conversation; one marker | ours | asserted |
| S28 | [OpenCode client data](https://github.com/anomalyco/opencode/blob/dev/packages/client/src/solid/data.ts) | OpenCode maintainers, undated | 2026-12-26, part, api | MIT | Reads again after a return | ours | asserted |
| S29 | [OpenCode permission](https://github.com/anomalyco/opencode/blob/dev/packages/core/src/permission.ts) and [its routes](https://github.com/anomalyco/opencode/blob/dev/packages/protocol/src/groups/permission.ts) | OpenCode maintainers, undated | 2026-12-26, part, api | MIT | Kept in memory; second answer not found | ours | asserted |
| S30 | [OpenCode issue 13947](https://github.com/anomalyco/opencode/issues/13947) | A user, 2026-02-17 | 2026-12-26, part, api | GitHub terms; facts only | Missed events never came back; closed | ours | asserted |
| S31 | [Qwen Code: resumable stream](https://github.com/QwenLM/qwen-code/blob/main/docs/design/daemon-acp-http/sse-resumable-stream.md) | Qwen, undated | 2026-12-26, part, api | Apache-2.0 | Empty answers after a cut; replay | ours | asserted |
| S32 | [Qwen Code: event schema](https://github.com/QwenLM/qwen-code/blob/main/docs/developers/daemon/09-event-schema.md) | Qwen, undated | 2026-12-26, part, api | Apache-2.0 | Name of the run; reasons to rebuild; warning | ours | rule |
| S33 | [Qwen Code: permission among clients](https://github.com/QwenLM/qwen-code/blob/main/docs/developers/daemon/04-permission-mediation.md) | Qwen, undated | 2026-12-26, part, api | Apache-2.0 | A late answer is told the outcome | ours | rule |
| S34 | [AG-UI issue 1524](https://github.com/ag-ui-protocol/ag-ui/issues/1524) | A user, 2026-04-15 | 2026-12-26, part, api | GitHub terms; facts only | A replay added a call twice; open | ours | asserted |
| S35 | [AHP issue 556](https://github.com/microsoft/agent-host-protocol/issues/556) | A builder of two clients, 2026-11-01 | 2026-12-26, part, api | GitHub terms; facts only | Sizes of snapshots; open | ours | measured |
| S36 | [Qwen Code: memory bounds](https://github.com/QwenLM/qwen-code/blob/main/docs/design/2026-07-31-daemon-capacity-model-and-memory-bounds.md) | Qwen, 2026-07-31 | 2026-12-26, part, api | Apache-2.0 | Counts do not bound memory | ours | asserted |
| S37 | [Debug Adapter Protocol overview](https://github.com/microsoft/debug-adapter-protocol/blob/main/overview.md) | Microsoft, undated | 2026-12-26, part, api | Text CC BY 3.0 US, code MIT | A flag per feature, no version numbers | ours | rule |
| S38 | [Language Server Protocol 3.17](https://github.com/microsoft/language-server-protocol/blob/gh-pages/_specifications/lsp/3.17/specification.md) | Microsoft, 2022-05-10 | 2026-12-26, part, api | CC BY 4.0 | Flags; a cancelled request is still answered | ours | rule |
| S39 | [AG-UI issue 2475](https://github.com/ag-ui-protocol/ag-ui/issues/2475) | A user, 2026-08-20 | 2026-12-26, part, api | GitHub terms; facts only | A long thread as one snapshot; open | ours | asserted |
| S40 | [Goose 2.0 beta](https://github.com/aaif-goose/goose/blob/main/documentation/blog/2026-04-08-goose-acp-and-new-tui/index.md) | Alex Hancock, 2026-04-08 | 2026-12-26, part, api | Apache-2.0 | Two roads, each feature wired twice | ours | asserted |
| S41 | [AHP issue 266](https://github.com/microsoft/agent-host-protocol/issues/266) | A maintainer, 2026-06-25 | 2026-12-26, part, api | GitHub terms; facts only | An approval is not tied to what was shown; open | ours | asserted |
| S42 | [Building the Agent Host Protocol](https://blog.github.com/engineering/building-the-agent-host-protocol-for-sessions-that-continue-across-devices/) | Connor Peet and Rob Lourens, 2026-11-17 | 2026-12-26, part | All rights reserved; ideas only | Nothing | none | none |
| S43 | [AHP and ACP](https://github.com/microsoft/agent-host-protocol/blob/main/docs/guide/ahp-and-acp.md) | Microsoft, undated | 2026-12-26, full, api | MIT | One client below, many above; the first answer wins | ours | rule |
| S44 | [AHP issue 324](https://github.com/microsoft/agent-host-protocol/issues/324) | A maintainer, 2026-07-08 | 2026-12-26, part, api | GitHub terms; facts only | An answered question left no record; closed as done | ours | asserted |
| S45 | [Codex items](https://github.com/openai/codex/blob/main/codex-rs/app-server-protocol/src/protocol/v2/item.rs) | OpenAI, undated | 2026-12-26, part, api | Apache-2.0 | An approval's answer holds a decision only | ours | asserted |
| S46 | [ACP: resume and replay](https://github.com/agentclientprotocol/agent-client-protocol/blob/main/docs/rfds/v2/session-resume-replay.mdx) | ACP maintainers, 2026-11-20 | 2026-12-26, full, api | Apache-2.0 | Whole history; ids may change | ours | rule |
| S47 | [tmux manual](https://github.com/tmux/tmux/blob/master/tmux.1) | tmux maintainers, undated | 2026-12-26, part, api | ISC; its public manual only | A late reader is told of the pause and the age | ours | rule |
