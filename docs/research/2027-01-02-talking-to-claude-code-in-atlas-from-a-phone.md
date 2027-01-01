---
title: Talking to Claude Code in Atlas from a phone, and the trial that is left
doc_type: research
status: draft
area: agents
date: 2027-01-02
---

# Talking to Claude Code in Atlas from a phone, and the trial that is left

**Question.** Can a person go on with a Claude Code that Atlas started from the Claude app on their phone?

**Answer.** By its maker's pages, yes: Claude Code's own Remote Control does it, and we found nothing in Atlas that turns it
off. **Nobody has tried it in Atlas yet.** It needs a sign-in to claude.ai and a phone, so the trial below is for the owner and an
agent together. Atlas needs no code for the trial.

## What its maker says

Read on 2027-01-02; nothing here was tried.

- **To start it** in a session that runs, type `/remote-control`, or `/rc`. `claude --remote-control` starts a new session with it (S1, S2).
  `remoteControlAtStartup: true` in the person's own settings has every session start so; in a project's settings `true` is ignored (S3).
- **It needs** a claude.ai sign-in on a Pro, Max, Ultra, Team or Enterprise plan; on the last two an Owner enables it first. An API key, a
  long-lived token, another provider or another `ANTHROPIC_BASE_URL` does not do (S1).
- **From the phone** one can write, send pictures and files, and answer permission prompts and questions. Not from there: `/resume` and lines that begin with `!` (S1).
- **Notices on the phone** come from the Claude app once switched on in `/config`, and are left out while somebody types in the terminal (S1).
- **The Mac stays awake and the program running.** After a sleep or a lost network it connects again; closing the terminal ends it (S1).
- **What leaves the computer:** the whole conversation passes through Anthropic and is stored there while connected. No port is opened (S1).
- **Turned off by** `disableRemoteControl`, `CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC` and `CLAUDE_CODE_DISABLE_FEATURE_FLAGS` (S1, S3).

## What we looked up here

- Claude Code 2.1.358 on the owner's Mac lists `--remote-control [name]` in its help.
- Atlas sets none of the variables that turn it off for the agents it starts. It sets the first only for its own short call that lists the sessions
  (`src-tauri/crates/session-reading/src/agent_sessions/call.rs`), which talks to nobody. A variable of the person's own shell does reach an agent. It gives each Claude Code a
  `--settings` of its own, which holds hooks, and for another account a `CLAUDE_CONFIG_DIR`.
- Its pages do not say whether Remote Control works with another `CLAUDE_CONFIG_DIR`, or whether hooks run for what the phone sends. Both decide what Atlas shows, so both are in the trial.

## The trial, about 20 minutes

Use a project with nothing private in it, since the conversation is stored at Anthropic. Needed: the Mac on power, a phone with the Claude
app, signed in to the same account.

| | Do | It works if |
|---|---|---|
| 1 | In a terminal, `claude auth status` | it names a claude.ai plan and no API key |
| 2 | In Atlas, start a task with "Say hello, then wait". When it rests, type `/remote-control` in its terminal | it shows an address or a code |
| 3 | On the phone, open the Claude app's Code tab | the session stands there; note under which name |
| 4 | Send "List the files here" from the phone | the answer comes on both, and Atlas's list shows the task at work, then at rest |
| 5 | With Atlas behind another app, send a short message again | one notice of Atlas says that the task finished |
| 6 | Send "Make a file hello.txt". When it asks, allow it on the phone | the file is there, and the question in Atlas goes away by itself |
| 7 | The same again, but allow it in Atlas | the question on the phone goes away |
| 8 | Send a picture from the phone | the agent says what it shows |
| 9 | In Settings › Agents, turn on the switch that keeps the Mac awake, send a task of several minutes, lock the Mac | the answer reaches the phone with the Mac's display off |
| 10 | Turn off the phone's network for a minute, then on | the conversation goes on |
| 11 | With a second Claude account in Atlas: 2 to 4 with a task of that account | the same, or a clear refusal |
| 12 | `/remote-control` once more in the terminal, and disconnect | the phone can write no more |

Steps 4, 6 and 7 are the ones Atlas can fail: there Atlas learns of a turn or an answer that it did not see typed.

## What follows from it

- All of it works: a line in the guide on how to do it is enough, and [Moru on the phone](../ideas/moru-on-the-phone.md) has to beat it.
- 4, 6 or 7 fail: a repair in how Atlas hears an agent, before anything is offered.
- 2 or 3 fail: note the words it shows, and try the same outside Atlas to tell whose fault it is.
- A button in Atlas that turns it on would send a conversation to Anthropic's store on a press in Atlas. That needs a decision record and a row in the list of what leaves the computer.

## Sources

| Id | Source | Author, published | Read | Licence or terms | What we took | Words | Strength |
|---|---|---|---|---|---|---|---|
| S1 | [Remote Control](https://code.claude.com/docs/en/remote-control) | Anthropic, undated | 2027-01-02, full | Anthropic's documentation; no licence stated on the page, so only facts in our words | what it needs, does, stores and refuses | ours | asserted |
| S2 | [CLI reference](https://code.claude.com/docs/en/cli-reference) | Anthropic, undated | 2027-01-02, full | the same | the start flag | ours | asserted |
| S3 | [Settings](https://code.claude.com/docs/en/settings) | Anthropic, undated | 2027-01-02, full | the same | the settings that turn it on and off | ours | asserted |
