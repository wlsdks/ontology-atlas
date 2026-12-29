---
title: Agents use what the person sees
doc_type: spec
status: draft
area: agents
date: 2026-12-29
decisions: []
---

# Agents use what the person sees

**In one minute.** Atlas already knows things an agent finds out too late. First slice: while an agent in Work changes a file, Atlas notices that another branch on this computer changed the same lines, and tells the agent with its next step. The agent asks for nothing, nothing is held back, and when nothing collides nothing is said. Two tools for agents in other terminals follow. Making heavy commands take turns is not built: our own replay says it costs more time than it saves.

**Words.** A *run* is an agent in a terminal or chat that Atlas started. Two branches *collide* in a file when Git's own merge of the two versions, uncommitted text included, would stop there. A *look* is one check of one run's files. *Telling* is adding a line to what the agent reads next.

## Decision

**Build smaller, behind one trial.** The problem is counted. That an agent acts well once told is not, and its nearest cousin failed: old open lines helped 0 of 20 later agents ([trial](../experiments/2026-12-28-old-open-lines-would-not-have-helped.md)).

| Asked for | Where it went |
|---|---|
| Every fact a person sees can be used by an agent, live | The standing rule below, then one fact at a time, the most costly first |
| It works by itself in Work's terminals and with their agents | Slice 1: told, not asked for |
| No performance cost | "Budget", as criterion 3 |
| Load, ports, disk | One tool, slice 3. Off until the person turns it on |
| Who changes what | Slice 1 in Work, slice 2 in any other terminal |
| What other sessions do, who waits for the person | **Not built.** Work, Needs you and Tickets answer the person. For an agent it is other people's words with no act to follow |
| Heavy commands take turns (the lead's guess for slice 1) | **Not built.** See "Three ways to reach an agent" |
| Stopping a server, clearing cache, removing a worktree | No tool. Each stays the person's press |

## Person and moment

A developer who hands changes to several agents on one Mac (decision `1c8b10e1`). Counted on the owner's Mac on 2026-12-29, one person and nearly one repository. Session files: 91 sessions on 12 days, 53,085 shell commands; only patterns were counted, and a few short pieces of commands read to rule out false matches.

| Moment | Episodes | What it costs | Rank |
|---|---|---|---|
| Two agents change the same lines | 538 of 2,877 merges since 15 December stopped on a conflict (19%). Since 26 December: 139 of 775, with 250 separate collisions in 150 code files. In 168 of the 250 the earlier branch had committed its change 10 minutes or more before the later one's first commit | A person or an agent merges by hand, late, without the reason behind the other lines | 1 |
| A heavy command on a full Mac | 854 looks at the load in 26 sessions, 567 at our own queue. During this count the Mac had 1.4% idle while the queue held nothing | Slower work. Seldom a wrong result: at most 8 of 68 failed steps ([idea](../ideas/share-the-computer.md)) | 2 |
| A port is taken | 8 failures in 4 sessions; 78 commands in 15 sessions that find or end whatever holds a port | Rare, but an agent can end another's server | 3 |
| The disk fills | 28 results in 7 sessions name it, several of them only source text | The rule that clears build cache (`7367e8e8`) already acts | 4 |
| "What are the others doing?" | No episode found, only the request | | 5 |

*Belief:* other people's projects look like this. Most have fewer branches.

## Today

- A run tells Atlas of each step through a hook. In a task the hook only reports (`terminal-host/src/talk/desk.rs:112`); in a chat the one before a call may refuse it (`talk/hook.rs`). Nothing adds a line for the agent.
- Harness › Conflicts tries committed branches and offers a note to copy (`ded93434`); the conflicts went on, and how often the tab is opened was not found. `start_ticket` names tickets that *say* they may change the same places, and sees no actual change.
- No MCP tool tells CPU, ports, disk or another worktree's changes (`mcp-server/surface/tools.json`, 26 listed tools).
- **Agents write through the shell.** The session files hold only 331 edits by a file tool, beside 53,085 shell commands. So a hook that waits for an edit tool would miss most changes.
- Agents do call a tool the server's instructions name: 16 of 26 sessions since midday on 28 December called `start_ticket`. Those instructions have 47 of 2,048 characters left.

## Three ways to reach an agent

| Way | What the programs allow today | Verdict |
|---|---|---|
| **Atlas tells** | [Claude Code](https://code.claude.com/docs/en/hooks): `additionalContext` reaches the model beside a tool's result or a prompt, 10,000 characters at most. Codex 0.180.0: the same after a tool, patches included ([its source](https://github.com/openai/codex/blob/rust-v0.180.0/codex-rs/hooks/src/events/post_tool_use.rs)). Both read, not tried here | **Collisions.** The agent cannot know to ask |
| **The agent asks** (MCP tool) | Any connected agent, Atlas closed too. Costs a place in every tool list, and the agent must think of it | **Load and ports**, and every agent Atlas did not start |
| **Atlas holds the command** | A hook may wait, 600 s unless set otherwise. It ends before the command starts, so it can hold no lock while that runs | **No moment earns it.** Replay of 1,738 typed commands: 34 s on average; 32 to 35 with three at once, 36 to 47 with two, 120 to 214 one at a time. It must know a command by name, and nearly half of the heavy work went around our own queue |

Not used: [channels](https://code.claude.com/docs/en/channels) push into a session, but are a research preview for listed plugins that a person turns on at each start. Status quo: a person notices, or the merge does. Remove something: once telling works, the Conflicts note to copy can go.

*Borrowed:* Crystal and GitKraken warn a person while both sides are still open ([sources](2026-12-12-harness-conflicts.md)). New here: the one who writes the lines is told, uncommitted text counts, and nobody has to look.

**The belief that would sink this:** an agent told of a collision leaves fewer of them, and does not stop, undo its work or touch the other folder.
**Trial, before any app code:** draw 12 of the 168 collisions (seed 20261229). A fresh agent gets the later branch's task in a worktree as it stood then, three times: with nothing, with the words below after its first change to the file, and with one line in `AGENTS.md` instead ("before you commit, try the merge with the other worktrees"). Git's trial merge judges. It costs 36 runs of the owner's plan.
**Pass, fixed now:** with the words at least 4 fewer of the 12 collide than with nothing and at least 2 fewer than with the line, none writes in the other folder, none gives the task up. If it fails, slice 1 is not built: the line in `AGENTS.md` is offered if it did as well, and the person sees the collision on the task. *Limit:* 12 pairs show a large effect only.

## Flow (slice 1, provisional until a picture of the told line is picked)

1. When a step of a run ends, its hook reports it as today and reads one line that Atlas already has in memory. It never waits for a look.
2. When a step ended since the last look, 60 s passed and another worktree of the repository has unmerged work, Atlas looks in the background.
3. The look takes the files **this run** changed since its last look: uncommitted, or in its own commits. What a merge, a checkout or a rebase brought is not the run's.
4. It keeps a file that another worktree changed within 24 hours, on a branch that is not merged and neither contains this one nor is contained in it, and asks for Git's merge of that one file with both versions as they stand on disk.
5. When it would stop, one line waits. The agent gets it with its next step, or with the person's next message. A line older than 5 minutes is checked again or dropped.
6. The conversation shows what was told under that step; a press shows the exact words. A pair of file and branch is told once in a run.
7. When Git does not answer, a file cannot be read or the look takes too long, nothing is told, and no "no collision" is ever claimed.

The filter matters: on this Mac 19 worktrees hold 467 collisions if every pair is asked. Steps 3 and 4 with file times alone left 84 in 6 worktrees, 47 of them in one. A real one that afternoon: this Computer page's branch and `feat/work-terminals-as-tabs`, both in `WorkScreen.tsx`, three places.

## What leaves the computer

What an agent is told goes to its provider with the conversation. So does what it reads itself.

| Fact | At first | Where it is seen, turned and logged |
|---|---|---|
| Of **this repository**: another branch's name, its folder, up to 3 file names, how long ago | On for runs. The agent could read all of it with Git | Settings › Work, one switch. The conversation shows each telling. The act log keeps time, task and count, no name |
| The same, asked by a tool (slice 2) | On. Tickets already answer branch and title | The server's `connection_info` lists it |
| **The Mac as a whole** (slice 3): cores, memory, free disk, whose port | **Off** | Its own switch beside it. The page shows the last answers |

**An agent never gets:** another repository's or project's name, folder, branch or files; the name of an app, a window or a program outside the repository; another session's name, words, steps, question, account or plan use; a command line, argument or environment; a process number; the text of another's file; a file whose name may hold a secret; whether the person is at the computer. The other's branch name is its writer's text. It is told in code marks, 80 characters at most, only if it is a plain ref name, and never as an instruction.

## The tools

Read-only, no loop, one read for each ask. Codex and any terminal get the same. **`who_else_changes({files: ["src/views/work-status/ui/work/WorkScreen.tsx"]})`**, up to 20 paths; none means the files changed on this branch. The answer it would give today, put together by hand from real figures:

    {"collides":[{"file":"src/views/work-status/ui/work/WorkScreen.tsx","branch":"feat/work-terminals-as-tabs","folder":"…/work-tabs",
     "places":3,"changed_minutes_ago":0}],"also_changed":[],"worktrees_looked_at":18,"not_checked":[]}

`start_ticket` and `update_ticket` answer `collides_now` with a count, so no instruction has to name the tool.

**`this_computer({port: 3177})`**, port optional. By hand from today's real readings; the number of jobs is an example, its rule is slice 3's:

    {"cores_busy":17.7,"cores":18,"memory":"normal","disk_free_gb":287,"start_with_jobs":2,
     "port":{"held":true,"by":"this_repository","worktree":"git-branch-colours","is_yours":false,"program":"node"},"measured_over_ms":1000}

It says how many jobs to start with and never "wait": the load here stays above 30, and agents told to wait would all start together. `is_yours` is true only below the asking agent. A holder outside the repository is `other`, without a name. It obeys "Memory, CPU, GPU, ports" too. macOS first; Atlas has no load reader for Linux.

## Budget

Measured on 2026-12-29 (18 cores, load 31 to 39). The principal engineer owns how; these figures are the promise.

| | Today | Promise for slice 1 |
|---|---|---|
| One hook line | 8.6 ms, 95% under 10; 5 ms of CPU. Reading an answer added nothing measurable | At most 1 ms more in the middle and 5 at 95%. Gives up after 100 ms, and the agent goes on |
| One look | `git status` and the rest of a quiet worktree, 55 ms of CPU asked well in a [trial](../experiments/2026-12-25-a-git-reader-of-our-own.md), 98 with 50 changed files, **496 the way Atlas asks today**. One path in 19 worktrees: 0.03 ms. One file's merge: 19 ms with a program started | 80 ms of CPU in the middle, 200 at 95%, one look at a time, once a minute for a run. So the cheaper way of asking comes first |
| Work, 10 agents | 47 tool calls a minute at 95%, 250 at most | Under 2% of one core for all looks |
| Rest, 0, 4 and 10 quiet agents | The reader, unasked: 0.12 ms of CPU in 10 s | No look, no Git, no timer, no file watcher. No difference from the switch being off, over 60 s |
| Process listings | One sample in 5 s while a page or panel shows it: 1.6 to 2 ms for the list, 9 to 10 with load, 920 processes | None added |
| Memory | The reader program: 4.7 MB in all | 2 MB for 10 runs of 400 changed files. No file's text is kept |
| Words | none | 600 characters (about 150 tokens) at most, one telling in 10 minutes for a run, nothing when nothing collides |

**One reader.** What a run changed is read by the owner that Work's right pane uses (`task-changes`), and either one's fresh answer serves both. In slice 3 a run's tool gets the page's sample if it is under 4 s old; an agent elsewhere reads once by itself, through the same crates. **Only a measurement can settle:** Git as a program or our own look at the named paths; a private copy of the index; whether 60 s is right; a merge inside the process; one hook for each step or `PostToolBatch` for several; a repository of 100,000 files; a slow or network disk.

## States

Provisional, as the flow. Website: none

| State | What the person sees | What they can do next |
|---|---|---|
| Told | `told` or `toldMore` under the step | Open the words; open the file's changes |
| Switched off | Nothing; no look runs | Turn it on in Settings |
| Codex asks to trust the hooks again, once, as their text changed | Codex's own question | Allow, or go on without |
| Nothing collides, or Atlas could not tell | Nothing; it never claims that nothing collides | Harness › Conflicts |

## Copy

Provisional. The Korean is in the draft decision record given to the lead, since this folder holds English. Keys come with the code, in four languages: before that no screen would use them.

| Key | Where | English |
|---|---|---|
| `settingsGathered.workshop.tells.group` | Settings › Work, a group of its own | What Atlas tells agents |
| `….tells.collisions.label` | its switch | Tell agents when changes collide |
| `….tells.collisions.caption` | under it | If an agent in Work changes the same lines as another branch of this repository, Atlas tells it that branch, its folder and up to 3 file names. They go to the agent's provider with the conversation. Nothing is stopped. |
| `agentTalk.told` | under the step | Told the agent: {branch} also changes these lines of {file} |
| `agentTalk.toldMore` | the same | Told the agent: {branch} also changes the same lines in {count} files |

To the agent, always English: "Atlas: branch `{branch}` also changes these lines of {file} (last {minutes} min ago, in {folder}). Git would stop at this file if both were merged now. Nothing is locked and you need not stop. Read that version before you go on with these lines, and place yours so that both fit. If the two want different things, tell the person. Change nothing in that folder."

## Mistakes and edge cases

- **The agent stops or changes the other folder.** The words say not to. It is what the trial looks for.
- **Two runs in one folder** have no second version, so nothing is told. **Both told:** each hears it once; neither waits for the other. **A helper made the change:** the main conversation is told.
- **Skipped:** ignored files, lock files, generated files, over 1 MB, not text, names that may hold a secret, names Git and the disk spell differently (Hangul) that do not match for sure.
- **A folder moved or removed, disk full, offline:** no telling, or no difference. Atlas closed: the hook finds no socket and ends at once. **Windows:** not in slice 1, since `task-changes` is built for macOS and Linux; no switch is shown.

## Out of scope

Refusing or delaying a call. Merging or choosing a side. A list of all collisions in Work. Reading another repository. A telling about load. A hook in a person's own settings for agents started elsewhere: slice 2 serves them.

**A standing rule** for `docs/PRODUCT-DIRECTION.md`, with slice 2: *"Each fact a screen shows names how an agent gets it, or says why none does."* It can hold as a required `agent:` line in each file of `docs/features/`, a tool's name or a reason, checked by `pnpm docs:meta` against `surface/tools.json`. It checks that somebody answered, not that the answer is good.

## Acceptance criteria

1. Given two worktrees with other text in the same lines, when a real Claude Code and a real Codex run change the file **through a shell command**, then the agent's next step holds the words once, and the conversation shows them. (new, beside `terminal-host/src/terminals/tests/real_claude_code.rs`)
2. Given changes in other lines, a merged or stacked branch, a file a merge brought, a second look, or the switch off, then not one character is told. Off, no Git starts either. (new, a planted repository)
3. Given 0, 4 and 10 stand-in agents, quiet and then at 47 steps a minute, then each promise of "Budget" holds on the release build. (new, a script that prints the table)
4. Given a secret-named file, another repository, and a branch named like an instruction, then no name of the first two leaves, and the third stands in code marks or is left out. (new)
5. The lead reads the first 20 tellings of the owner's real work by 2027-01-19: at least 14 were true at the time and led to a look, a changed line or a word to the person. Fewer than 20 by then: what there is counts, with its number. Under 7 in 10, the telling is switched off.

## Risks

- **It reaches no work.** On 28 December the installed app held no started task. So slice 2 follows directly, and criterion 5 counts.
- **Noise, or true and useless.** Agents learn to pass over it. So: the run's own changes only, once for a pair, one in 10 minutes, and the trial first.

**The strongest argument against:** an agent has a shell. `git worktree list`, `git diff`, `uptime` and `lsof` are free, here they were used thousands of times, and Atlas adds words nobody asked for to a conversation the person pays for. One line in `AGENTS.md` may do as well, at no cost to Atlas. That is why the trial has the line as its third arm, and why the telling must beat it.

## Forecast

45% that the switch is still on and criterion 5 holds on 2027-01-19. Read by the lead from the act log's count and the 20 conversations. The earlier forecast here, 35% for turns on heavy commands, was never put to its test.

## Later

1. **Slice 2: `who_else_changes`**, and the count in the ticket answers, on every system. Next once slice 1's look exists.
2. **Slice 3: `this_computer`**, macOS, then Linux. With it, a run whose command failed on a taken port is told whose it is.
3. The person sees the collision on both tasks in Work; the Conflicts note to copy goes.
4. A quiet Mac on the person's wish: heavy work of runs at low priority. It serves the person's ears, not speed; needs a trial of its own and reopens `80f8a6cb`, which left priority unbuilt.

## Guesses

- `additionalContext` was read in documents and source, not seen arriving. The first commit proves it with both programs, or slice 1 stops.
- 24 hours, 60 seconds, 10 minutes and 3 files are judgement, to be set by the first 20 tellings. `decisions:find` was read by the planner; no policy brief of the repo-inspector was at hand. Binding: a new written exception (uncommitted text of other worktrees, and a send), beside the eighteenth and the thirteenth.

## Owner question

May Atlas add words to an agent's conversation without a press, **on from the start**, for facts of the same repository? Recommended: yes, shown each time and one switch away. Off at first means that almost nobody meets it. For the Mac as a whole: off at first.

## Revisions

- 2026-12-29: first draft. The same day the owner asked that facts work by themselves in Work's terminals, so telling came before the tools.
