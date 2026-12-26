---
title: How Orca built its bots, and what an assistant inside Atlas can learn from them
doc_type: research
status: draft
area: agents
date: 2026-12-26
---

# How Orca built its bots, and what an assistant inside Atlas can learn from them

**Question.** How did Orca (`stablyai/orca`) build the assistant our owner calls "Orca bot", and what should Atlas take over or avoid
when its right-hand chat becomes an assistant with a name, on the person's own Claude Code?

**Answer.** Its real name is **Orca Bots** (S1, S2). There is no single built-in assistant called "Orca bot": a person makes and names each bot
(S1). A bot is the person's installed Claude Code, Codex or another supported agent with a name, a picture, a folder of notes, instructions and the
app's command line (S1, S8, S9). It does not run in a terminal with a chat drawn over it, which is Atlas's plan: Orca had that view, made direct chats
the default, and proposes to retire the old view outside WSL (S20, S21).

**Right product.** Yes. `onorca.dev` forwards to `orca.dev` (S3); the makers are Lovecast Inc., trading as Stably AI (S2). Facts are from release
1.4.323 of 2026-12-25 unless a date is given. The product was not run. "Inference" marks our own conclusion.

**Checked since.** A checker opened the links on 2026-12-26. What did not hold is mended here, after opening the files and issues again; the
mended text has not been checked again.

## 1. What it is to a person

- **Place.** A Bots section in the sidebar (S1). A bot has a Home panel beside its chat: what needs the person first, then what is in progress,
  then its automations. The guides say this only in the captions and descriptions of two pictures, one of which calls it the right panel (S1, S5).
  So Orca's right side holds the work, not the chat.
- **Start.** Announced as beta on 2026-11-19 (S4), on by default. From scratch or from one of 24 templates (S1).
- **More than a terminal agent.** It keeps notes across chats, starts workers in new worktrees, keeps items with questions, runs on a schedule
  or an event, and can be reached from Slack, GitHub and Linear (S1, S5). An ordinary agent can use the same command line for worktrees and
  terminals (S10); what the bot adds is identity, memory and wake-ups (inference).

## 2. How it runs

- **Program.** For Claude, Orca starts the person's installed program through Anthropic's Agent SDK, not in a terminal (S9).
- **Login and bill.** The person's own sign-in on that computer, counted against that plan (S1, S6). Slack, GitHub and Linear also need an Orca account (S1).
- **Conversations.** One Home Chat for each bot, and separate chats for longer work. They share notes and skills, not context (S1).
- **App closed.** On macOS and Linux a supported local chat can go on through a restart or update of the app; on Windows and on remote hosts it ends with the app
  (S1). Schedules need the computer awake (S1).

## 3. How it acts on the app

- **Acting.** Through Orca's command line, run as shell commands (S8, S10). MCP servers are for other services; the
  person's own list of servers is off for a bot until switched on (S12).
- **Instructions.** At launch Orca adds to Claude Code's own prompt: who the bot is, rules, the owner's description of the job (`SOUL.md`) and its
  notes (`MEMORY.md`), the notes marked as notes and not orders (S8, S9). Longer guides are fetched only when needed (S10).
- **Knowing the state.** It asks with commands that list worktrees, terminals and agents (S10). With a person's message Orca adds the recent chats
  and live work, only when they changed (S11).

## 4. Permissions

- **Whose rules.** Orca lays its own modes over the agent: ask, accept edits, approve for me, full access. A new bot starts in **full access** unless
  changed (S6). The person's settings files are still loaded, but a chosen mode overrides the default mode in them (S9). Full access also answers the
  person's own "ask" rules with yes; a hook that denies still holds (S7).
- **A gap to know.** With "each agent's own settings", and when Claude's settings name no `defaultMode`, a chat asked for 3 of 3 commands and a
  terminal for none, because Claude Code starts interactive sessions and SDK sessions in different modes (S22). The fix was still open on 2026-12-26 (S22).
- **Unasked.** Two jobs, and only for bots on Claude Code or Codex: a read-only look around every four hours on weekdays, and tidying of notes at
  night. Both use the plan and can be turned off (S1). The limit on the look around sits in the app: a list of allowed reads, everything else refused (S13).
- **Told, not enforced.** Merging only when asked, drafting mail instead of sending, distrust of other people's text (S6).
- **Questions.** An approval is a card in the chat (S7). A decision is put on an item under "Needs you" as one short question with choices and a
  recommended one, and the person may answer in their own words (S1, S10).

## 5. The chat drawn over a terminal

Orca has two kinds of chat (S7). A bot uses the direct kind. The older one, still there for some cases, is what Atlas plans:

- **How.** It follows the agent's session file (S14), and pastes a message into the terminal. It waits up to five seconds for the input line to show
  the text, then presses Enter whether the text showed or not (S15).
- **What went wrong.** A user saw it stuck, presumably on something the chat could not draw (S16, 2026-08-26). While the switch to the terminal
  was gone, Claude's folder-trust question could not be reached (S18). In projects inside WSL a user missed the answers of Codex sessions; the cause
  was not confirmed (S19).
- **The switch came back.** Orca had taken it out and put it back for chats over a terminal: the change was merged on 2026-09-03 (#18532), the request closed on
  2026-09-05 (S17) and the trust report on 2026-09-27 (S18). The trust question itself is still drawn only in the terminal (S18).
- **What the makers said.** Before that, that the burden is keeping the feature up (S17, 2026-09-04). Settings contradicted each other, so new chats became direct by default (S20,
  2026-10-08). An open proposal calls the old view a weaker duplicate (S21).
- **What users answer.** They want the switch on the same running session: the terminal is where they check the truth and do what the chat cannot
  (S17, S23). Two menu entries with almost the same words, one keeping and one replacing the session, confuse them (S23). A bot's chat has no such switch, and that is
  requested too (S24).

For Atlas this is a warning, not a refusal (inference). Orca maintains this for many agents; Atlas needs one, and its own trial used hooks that carry
permissions and questions ([the trial](2026-12-25-chat-over-the-real-claude-code.md)). Orca's direct way rests on the Agent SDK, and Anthropic lets no other product
offer a claude.ai sign-in without approval, SDK agents included (S25). How that applies to Orca is not ours to say.

## 6. Character

- **Name and picture.** The person's choice; Orca ships 20 drawn mascots (S35). An empty chat shows the picture, the name and the first lines of the job (S36).
- **Tone.** The first message is one short greeting that ends in a question. No tour and no list of abilities; then one small real piece of the work (S8).
- **Proactive.** Suggestions go to a list. One that was dismissed or started must not come again, and with nothing to say the bot stays silent (S37).
- **Liked.** A daily user says the mascots make each bot recognisable, and asks for faces that show the state (S26). **Disliked:** pictures take room in a long list (S27).
- **Complaints with figures.** One Home Chat used 29% of a machine's Claude use, about 450,000 tokens of context a call on average (S28). The fixed
  instructions were about 29,000 characters, 41% less without services not connected (S29); the current source already leaves some of those out (S8). Finished chats
  closed by themselves before people had read them (S30, 10 reactions). Permission cards came in spite of the setting; two causes were fixed (S31).
  Questions are spread over the bots; one list is asked for (S32).

## 7. Licence

`LICENSE` at the root is the MIT License, "Copyright (c) 2026 Lovecast Inc." (S33). No separate licence file stands in the bot, chat or skill folders, so by our reading the root
file covers them, the mascots included. Parts with a file of their own: an audio package for the phone and two bundled theme plugins, all MIT with other
owners, and the fonts of the documentation site, under the SIL Open Font License (S33). The notices of dependencies are mostly permissive; `heic-to` is
LGPL-3.0-or-later, and the dictionary data of `opencc-js` is Apache-2.0 (S33). Everything named here may be read closely. We copy nothing; Orca's name and mascots
are its brand (inference).

## Worth taking over, as ideas

1. **Identity over an unchanged agent.** Name, face, one sentence of purpose, notes the person can read; the program stays the person's own (S1, S8, S9). *Risk:* the panel must
   not pass for Claude Code; Anthropic says so of products on its SDK (S25).
2. **"Needs you" as a place.** One question, short choices, one recommended, kept until answered; one list from the start (S10, S32). *Cost:* a permission needs a quick card, not an item.
3. **State handed over, and tools that match the version.** Send what the person has open with their message, only when it changed; let Atlas's MCP server answer the
   rest (S10, S11). *Risk:* text from the vault must be marked as data.
4. **A first run of one sentence.** Greet, ask, do one small real thing on this project (S8). *Cost:* small.
5. **Speak up only read-only, into a list, and remember a no.** The app enforces it, not the prompt (S13, S37). *Cost:* it uses the person's plan, so in Atlas it should
   start switched off (inference).

## To avoid

1. **A second set of permissions over the person's own,** above all full access from the start (S6, S7, S22, S31). An interactive session in the terminal keeps Claude Code's own starting mode (inference from S22).
2. **One endless chat that everything wakes, with long fixed rules** (S28, S29). One conversation for a project, an easy fresh start, few instructions.
3. **A chat with no way to the same running terminal, or one that closes itself** (S18, S23, S24, S30). Keep one switch, the same process on both sides, and
   show at once when the program asks something the chat cannot draw.

## Not proven

- Whether people like the bots overall. The tracker holds requests and complaints; two web searches showed no independent measured report, and secondary articles were not opened.
- Whether one named assistant is better than many bots. Nobody we read compares them. A trial with three people would tell.
- Token figures are from single users' machines. A report of hidden background use is unconfirmed by the makers (S34).
- How often a chat over the terminal gets stuck today with Claude Code alone: Atlas's own hook trial is the better evidence.
- Reddit, X, Discord and YouTube were not opened, by our own list. Issues were read shortened.

## Sources

| Id | Source | Author, published | Read | Licence or terms | What we took | Words | Strength |
|---|---|---|---|---|---|---|---|
| S1 | [Bots quickstart](https://github.com/stablyai/orca/blob/v1.4.323/docs/site/content/docs/bots/index.mdx) | Orca maintainers, 2026-12-25 | 2026-12-26, full, api | MIT | What a bot is, where it runs, what it does unasked | ours | rule |
| S2 | [Orca Bots page](https://orca.dev/bots) | Stably AI, undated | 2026-12-26, part | All rights reserved; ideas only. [Terms](https://orca.dev/terms) of 2026-12-07 name no limit on reading | Name, maker | ours | asserted |
| S3 | [Old address](https://onorca.dev) | Stably AI, undated | 2026-12-26, part | as S2 | It forwards to orca.dev | ours | rule |
| S4 | [Release 1.4.265](https://github.com/stablyai/orca/releases/tag/v1.4.265) | Orca maintainers, 2026-11-19 | 2026-12-26, part, api | MIT | First announced, beta | ours | rule |
| S5 | [Bot use cases](https://github.com/stablyai/orca/blob/v1.4.323/docs/site/content/docs/bots/use-cases.mdx) | Orca maintainers, 2026-12-25 | 2026-12-26, full, api | MIT | Panel beside the chat, workers, reports first | ours | rule |
| S6 | [Bot security](https://github.com/stablyai/orca/blob/v1.4.323/docs/site/content/docs/bots/security.mdx) | Orca maintainers, 2026-12-25 | 2026-12-26, full, api | MIT | Modes, full access by default, enforced and told | ours | rule |
| S7 | [Chat UI](https://github.com/stablyai/orca/blob/v1.4.323/docs/site/content/docs/agents/native-chat.mdx) | Orca maintainers, 2026-12-25 | 2026-12-26, full, api | MIT | Two kinds of chat, cards, full access and ask rules | ours | rule |
| S8 | [Bot preamble](https://github.com/stablyai/orca/blob/v1.4.323/src/main/bots/bot-preamble.ts) | Orca maintainers, 2026-12-25 | 2026-12-26, full, api | MIT | Identity, rules, first run | ours | rule |
| S9 | [Claude launch](https://github.com/stablyai/orca/blob/v1.4.323/src/main/claude/structured/launch/claude-structured-launch-resolution.ts), [permission options](https://github.com/stablyai/orca/blob/v1.4.323/src/main/claude/structured/launch/claude-structured-permission-options.ts) and [bot options](https://github.com/stablyai/orca/blob/v1.4.323/src/main/claude/structured/launch/claude-bot-session-options.ts) | Orca maintainers, 2026-12-25 | 2026-12-26, full, api | MIT | SDK over the installed program, settings loaded, mode overrides | ours | rule |
| S10 | [Command line guide](https://github.com/stablyai/orca/blob/v1.4.323/src/cli/skills/guides/orca-cli.md), [items](https://github.com/stablyai/orca/blob/v1.4.323/src/cli/skills/guides/orca-cli/references/items.md) and [bots index](https://github.com/stablyai/orca/blob/v1.4.323/src/cli/skills/guides/orca-cli/references/bots.md) | Orca maintainers, 2026-12-25 | 2026-12-26, full, api | MIT | Commands, guides on demand, form of a question | ours | rule |
| S11 | [Turn context](https://github.com/stablyai/orca/blob/v1.4.323/src/main/bots/bot-turn-context.ts) | Orca maintainers, 2026-12-25 | 2026-12-26, full, api | MIT | Only changes ride with a message | ours | rule |
| S12 | [MCP servers](https://github.com/stablyai/orca/blob/v1.4.323/docs/site/content/docs/agents/mcp-servers.mdx) | Orca maintainers, 2026-12-25 | 2026-12-26, part, api | MIT | Host servers off for a bot | ours | rule |
| S13 | [Look-around policy](https://github.com/stablyai/orca/blob/v1.4.323/src/main/bots/bot-look-around-policy.ts) | Orca maintainers, 2026-12-25 | 2026-12-26, full, api | MIT | Allowed reads in code | ours | rule |
| S14 | [Transcript watch](https://github.com/stablyai/orca/blob/v1.4.323/src/main/native-chat/transcript-watch.ts) | Orca maintainers, 2026-12-25 | 2026-12-26, part, api | MIT | Finds the agent's session file, by the hook's path or the session id, and watches it; first 160 lines read again | ours | rule |
| S15 | [Paste check](https://github.com/stablyai/orca/blob/v1.4.323/src/renderer/src/components/native-chat/session/terminal/send/native-chat-paste-landed.ts) | Orca maintainers, 2026-12-25 | 2026-12-26, full, api | MIT | Waits at most 5 seconds for the text, then Enter anyway | ours | rule |
| S16 | [Chat-based UI](https://github.com/stablyai/orca/issues/3099) | an issue reporter and commenters, 2026-05-29 | 2026-12-26, part, api | no licence seen; ideas only | Chat got stuck | ours | asserted |
| S17 | [Bring the switch back](https://github.com/stablyai/orca/issues/17883) and [the change](https://github.com/stablyai/orca/pull/18532) | an issue reporter and maintainers, 2026-09-01 | 2026-12-26, part, api | no licence seen; ideas only | Burden of upkeep; terminal as truth; switch restored | ours | asserted |
| S18 | [Trust question blocks the chat](https://github.com/stablyai/orca/issues/18080) | an issue reporter, 2026-09-02 | 2026-12-26, part, api | no licence seen; ideas only | A question the chat cannot draw; closed 2026-09-27 | ours | asserted |
| S19 | [Answers missing in the chat](https://github.com/stablyai/orca/issues/10326) | an issue reporter, 2026-07-24 | 2026-12-26, part, api | no licence seen; ideas only | Missing Codex answers inside WSL, not reproduced by the project; closed 2026-08-08 | ours | asserted |
| S20 | [Pull request 22933](https://github.com/stablyai/orca/pull/22933) | Orca maintainers, 2026-10-08 | 2026-12-26, part, api | no licence seen; ideas only | Direct chat as default, and why; date of the merge | ours | asserted |
| S21 | [Pull request 35886](https://github.com/stablyai/orca/pull/35886) | Orca maintainers, 2026-10-29 | 2026-12-26, part, api | no licence seen; ideas only | Proposal to retire the view; not merged | ours | asserted |
| S22 | [Chat asks, terminal does not](https://github.com/stablyai/orca/issues/62882) and [open fix](https://github.com/stablyai/orca/pull/62887) | an issue reporter, 2026-12-10 | 2026-12-26, part, api | no licence seen; ideas only | 3 of 3 against 0 | ours | measured |
| S23 | [Keep the in-place switch](https://github.com/stablyai/orca/issues/33169) | an issue reporter and commenters, 2026-10-24 | 2026-12-26, full, api | no licence seen; ideas only | Same session wanted; confusing labels | ours | asserted |
| S24 | [Terminal view for bots](https://github.com/stablyai/orca/issues/47547) | an issue reporter, 2026-11-23 | 2026-12-26, part, api | no licence seen; ideas only | A bot's chat has no switch | ours | asserted |
| S25 | [Agent SDK overview](https://code.claude.com/docs/en/agent-sdk/overview) | Anthropic, undated | 2026-12-26, full | All rights reserved; ideas only | Sign-in rule; own branding | ours | rule |
| S26 | [Animated bot pictures](https://github.com/stablyai/orca/issues/47808) | an issue reporter and commenters, 2026-11-23 | 2026-12-26, part, api | no licence seen; ideas only | Faces that show the state | ours | asserted |
| S27 | [Compact bot list](https://github.com/stablyai/orca/issues/46056) | an issue reporter and commenters, 2026-11-21 | 2026-12-26, part, api | no licence seen; ideas only | Pictures take room | ours | asserted |
| S28 | [Every wake replays the chat](https://github.com/stablyai/orca/issues/56869) | an issue reporter, 2026-12-04 | 2026-12-26, part, api | no licence seen; ideas only | 29% of use, 450,000 tokens | ours | measured |
| S29 | [Shorter instructions](https://github.com/stablyai/orca/issues/52849) | an issue reporter, 2026-11-30 | 2026-12-26, part, api | no licence seen; ideas only | 29,179 to 17,067 characters | ours | measured |
| S30 | [Finished chats close](https://github.com/stablyai/orca/issues/60684) | an issue reporter and commenters, 2026-12-08 | 2026-12-26, part, api | no licence seen; ideas only | Closed before it was read | ours | asserted |
| S31 | [Bots keep asking](https://github.com/stablyai/orca/issues/73013) | an issue reporter and maintainers, 2026-12-18 | 2026-12-26, part, api | no licence seen; ideas only | Two causes fixed in 1.4.317 | ours | asserted |
| S32 | [One list of questions](https://github.com/stablyai/orca/issues/48900) | an issue reporter, 2026-11-25 | 2026-12-26, part, api | no licence seen; ideas only | Questions spread over bots | ours | asserted |
| S33 | [LICENSE](https://github.com/stablyai/orca/blob/v1.4.323/LICENSE), [notices](https://github.com/stablyai/orca/tree/v1.4.323/resources/licenses), [theme plugins](https://github.com/stablyai/orca/tree/v1.4.323/resources/plugins/launch) and [font notice](https://github.com/stablyai/orca/blob/v1.4.323/docs/site/THIRD_PARTY_NOTICES.md) | Lovecast Inc., 2026 | 2026-12-26, part, api | MIT | Licence of the parts; theme plugins MIT of Primer and Microsoft | ours | rule |
| S34 | [Hidden token use](https://github.com/stablyai/orca/issues/81349) | Orca project, 2026-12-24 | 2026-12-26, part, api | no licence seen; ideas only | Two users, unconfirmed | ours | asserted |
| S35 | [Mascot list](https://github.com/stablyai/orca/blob/v1.4.323/src/renderer/src/components/bots/avatars/bot-mascots.ts) | Orca maintainers, 2026-12-25 | 2026-12-26, full, api | MIT | 20 pictures | ours | rule |
| S36 | [Bot chat persona](https://github.com/stablyai/orca/blob/v1.4.323/src/renderer/src/components/bots/bot-chat-persona.tsx) | Orca maintainers, 2026-12-25 | 2026-12-26, full, api | MIT | What an empty chat shows | ours | rule |
| S37 | [Look-around prompt](https://github.com/stablyai/orca/blob/v1.4.323/src/main/bots/bot-look-around-prompt.ts) | Orca maintainers, 2026-12-25 | 2026-12-26, part, api | MIT | A dismissed suggestion stays away | ours | rule |
