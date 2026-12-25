---
title: Atlas shares the computer between agents
doc_type: idea
status: draft
area: harness
date: 2026-12-25
description: "A switch that holds an agent's heavy command for at most a minute while others are running, so that a busy computer does not make good work look broken."
---

# Atlas shares the computer between agents

**In one minute.** Several agents work on one computer. They all start a build or a test run in the
same minute. Everything becomes slow, and some tests fail although nothing is wrong with the change.
The owner wants a switch: turn it on, and Atlas coordinates this by itself.

**Verdict: do not build the switch now.** Taking turns will not make agents much faster:
the figures below promise at most about 4%, for whole check runs and for the commands agents type
themselves, and a limit that is too low makes both slower. What could still justify it is something else, that a crowded computer produces *false
failures*. The records of the same day show few: at most about 8 of 68 failed steps could be one, and
none is proven. A count from now on can reopen this idea.

**The strongest argument against it.** Half the commands agents type here are over in 15 seconds. Make
such a command wait behind a long build and the person has lost time, and the switch gets the
blame. Building less often saves more than building in turn.

**Words.** A *heavy command* is a build, a compile or a test run. *Taking turns* means that only so many
heavy commands run at once and the others wait. A *share* is how many processor cores one command may
use. A *false failure* is a failed test that passes when it is run again at once, alone, on the same
files. A *hook* is a small program that Claude Code or Codex runs by itself before each command.

## Person and moment

1. **A developer who hands changes to Claude Code or Codex.** Four agents are working. At eleven all
   four test their change. A run that took three minutes takes eight, and two agents say "tests fail".
   One of them begins to repair code that was never broken.
2. **Someone who handed work to agents and does not program.** The fans are loud, the browser stutters
   and an agent reports a failure. They cannot tell a broken product from a tired computer.

**What was observed.** One person, the owner, on 2026-12-25: many sessions build, compile or test at
the same time, and that is when things go wrong. The same was seen on 2026-12-12 with a load of 104 on
12 cores ([the spec of that day](../specs/2026-12-12-shared-machine-resources.md)). The second person is
an assumption.

**Before and after the press.** Before: the line above the switch says "4 heavy commands are running at
once." After: "2 running, 1 waiting for 20 s", with the agent and the command. Nothing else changes.
On a computer with one agent the switch does nothing, and says so.

## Problem

Measured on one Mac with 18 cores and 64 GB, in one repository, with one person. 121 recorded check
runs since 24 December, 18:00.

| The same check, middle time in seconds | Alone | 1 other run | 2 others | 3 or more |
|---|---|---|---|---|
| Contract tests | 17 | 25 | 37 | 48 |
| Structure rules | 14 | 19 | 43 | 64 |
| Rust lint | 27 | 35 | 45 | 148 |
| The app's Rust tests | 172 | 214 | 216 | 286 |

These times can hold a wait for a turn, and builds started by hand are not counted among the others.
For half the busy time (51%) only one run was going on, and a switch would have changed nothing.

**Speed is the weaker half.** A run took 7.6 minutes on average. Had each been alone, it would have
been 4.9 (calculated), but the runs must happen some time, so nobody can have that. We replayed the
recorded runs with a limit, under three assumptions about how much runs slow each other down:

| Whole check runs, at once | Average, waiting included | Slowest tenth begins at |
|---|---|---|
| As it was | 6.9 min | 17.3 min |
| At most 3 | 6.7 to 7.0 | 17.3 |
| At most 2 | 6.7 to **8.6: 3% better or 25% worse** | 15.5 to 20.6 |

The first replay of the day had promised 12% for two at once. It used one favourable assumption, and
this one replaces it. It holds 117 runs and counts only the time of their steps, so its average is 6.9
minutes and not 7.6. The assumptions are 1.45, 2.2 and 3 times for two, three and four at once, then
1.3, 1.8 and 2.4, then 1.2, 1.45 and 1.7. For this reason our own check command gets no such limit.

**Nearly half the heavy work goes around our turns.** In the same 13 hours, agents typed 11.6 hours of
heavy commands themselves, beside 13.2 hours of steps in 113 recorded check runs. That is 47%. While at
least one hand-typed Rust or test command over 15 s ran, two or more ran 41% of the time, and three or
more 16%.

**For those typed commands, taking turns gives almost nothing.** Counted for this file: 1,738 commands
since 24 December, 18:00, 34 s on average and 15 s in the middle. We replayed them, each agent starting
its next command only after its last one ended:

| Typed commands, at once | Average, waiting included | Waited over 10 s |
|---|---|---|
| As it was | 34 s | none |
| At most 3 | 32 to 35 s | 131 to 198 |
| At most 2 | 36 to 47 s: **worse** | 402 to 615 |
| One at a time | 120 to 214 s | about 1,200 |

The two values come from two assumptions about how much commands slow each other down: 1.25, 1.5 and 2
times for two, three and more at once, and 1.34, 1.9 and 3.3 times, near our own checks. Check runs are
not in this replay. It finds commands by their names, so its total differs a little from the row above.

**Failures looked like the stronger half.** 11 of 46 runs failed alone, and 31 of 75
with others beside them: 24% against 41%. Nine test files that had failed in busy runs all passed when
run by themselves. That fits false failures, but does not show them: a busy hour may also hold larger
changes. Each false failure costs a second run and an agent looking for a fault that is not there.

So we read why each of the 68 failed steps in 117 of those runs had failed. Most are lint, types, language, lists
and contract rules, which answer the same on a full computer. All nine Rust steps failed twice in the
same place, because our test runner tries a failed test again; eight of them had broken a rule or a
recorded answer. What is left is at most about 8 steps that load *could* explain: one Rust test, five
steps of screen tests, one browser step and one contract step without a noted reason. **A full computer makes our
work slower. It rarely makes good work look broken.**

**What people do today.** They start fewer agents, wait, or run the test again. Ours take turns in two
places through [a lock](../improvements/checks/heavy-steps-share-the-cores.md) that only our own scripts use.

## Does the earlier "no" still stand?

[Many agents at once](many-agents-at-once.md) rejected "Atlas conducts" on 24 December.

| Its reason | For this smaller wish |
|---|---|
| A wrong merge costs more than the waiting | **Falls away.** Nothing is merged or put in order. |
| It needs write rights in every repository | **Changes.** No repository is written. One entry goes into the agent's own settings instead, which Atlas only reads today. |
| Every agent must obey, also those Atlas did not start | **Half answered.** A hook in the account's settings reaches every Claude Code session, and Codex after the person approves it. It misses what a person types, other agents, and a build that starts under a name it does not know. |
| We do not know which builds go around our turns | **Answered here:** the ones agents type, nearly half. |

So the "no" stands for the whole of it. For this half the reasons no longer decide it, and the test
does. What does not stand is the hope that it makes work much faster.

## Idea

> While this is on, an agent's heavy command waits up to a minute when others are running. Then it
> starts anyway.

**It must never claim** that work gets faster by a figure, that tests stop failing, that every command
is seen, or that a failure was the computer's fault.

**How it would act.** Four rules, each there because of something above:

1. *Only the start waits.* A running command is never paused, slowed or stopped.
2. *A minute at most.* Then it starts, whatever else runs. A short command never stands behind a long one.
3. *Three at once on this computer.* Two can slow both our check runs and the typed commands.
   Another computer's number comes from its cores.
4. *When in doubt, start.* If Atlas is closed, has crashed or does not answer, nothing waits.

### Ways to reach an agent Atlas did not start

| Way | What it writes, and where | What breaks | Off, closed or crashed |
|---|---|---|---|
| **A. A hook that holds the command** | One entry in the settings file of Claude Code and one in that of Codex, for this account | It must know a heavy command by its name. In a session started before, or a folder with its own settings, it may be missing | Off removes the entry. Closed or crashed: the hook hears nothing from Atlas and lets go. If Atlas was deleted while on, the entry stays and each command shows an error, but runs |
| **B. A smaller share in terminals Atlas opens** | Nothing on disk; a few settings such as `CARGO_BUILD_JOBS` in the new terminal | Reaches only those terminals. One command alone gets slower, and half the time it is alone. Each build tool needs its own setting | Ends with the terminal |
| **C. Lower the priority of a running build** | Nothing | Everything still runs at once, so memory stays full. The build that is held back may pass its time limit. An ordinary program may lower a priority but not raise it again | On a Mac, background mode can be taken back, but after a crash of Atlas nobody does it |
| **D. Pause a build** | Nothing | The clock of a test goes on, so it fails: the fault we want to avoid | **A crash leaves the build stopped for good.** Refused |
| **E. Only tell the agent** | A note, on a press | It must remember to look. [Block](https://engineering.block.xyz/blog/the-missing-piece-for-local-ai-development) saw agents skip its queue to be quick | Remove the note |
| **F. Rewrite the command so that it takes a turn** | As A | The agent runs something it did not write. Claude Code can refuse a changed command in auto mode | As A |

**Recommended for the test: A.** E exists already: Harness › Improve proposes the note "Take turns on
heavy commands". B is the second candidate, if waiting turns out to be the cost.

**Can a hook really make a command wait?**

- *Claude Code:* yes. [Its documentation](https://code.claude.com/docs/en/hooks) gives a hook before a
  command 600 seconds unless set otherwise. When that time runs out, or the program is missing, the
  command goes on. So the hook fails in the direction we want. Its spinner can carry our sentence.
- *Codex:* yes, from [its open code](https://github.com/openai/codex/tree/main/codex-rs/hooks) (Apache-2.0):
  600 seconds too, and an error does not stop the command. A new or changed hook is skipped until the
  person trusts it, so one press in Atlas is not enough there. OpenAI's own page does not allow
  automatic reading. A person must confirm this on it.
- *The time limit.* A typed command in Claude Code gets 2 minutes by default and at most 10
  ([page](https://code.claude.com/docs/en/tools-reference)). A turn taken *inside* the command, as our
  scripts do it, eats that time. A hook waits before the command starts, so it should not. The page
  does not say so in words: the first hour of the test must show it.
- *What a hook cannot do.* It ends before the command starts, so it cannot hold a lock for as long as
  the command runs. It leaves a ticket, and a second hook takes it away. A crash can leave a ticket
  behind, so an old one stops counting after ten minutes.

## Which screen, and for whom

- **Monitor › Resources owns the switch**, because it answers "what goes on now". It names who runs and
  who waits, and **Start now** lets one go.
- **Harness shows the hook** among the others, and Improve's note points to the switch. It gets no
  second switch.
- **General, with a gap.** Nothing depends on our repository. A list of known programs (Cargo, Gradle,
  Xcode, npm test, pytest, Go, Make) covers the common languages. A project's own script with its own
  name goes unseen. For someone who does not program, "3 agents are building at once" must be enough.

## What the owner has to decide

Nothing now. The first only if Step 0 finds false failures, the others only if Step 1 passes.

1. **May we run the test in this repository?** Its dates are examples
   and move with the answer. Step 0 changes nothing for the agents. Step 1 puts a hook into this repository's own settings, for
   everyone who works in it, for six days.
2. **May Atlas write a hook into the settings of Claude Code and Codex?** Today it only reads hooks
   (`4923bef1`).
   This is the largest step here: a program of ours would then run before every command.
3. **May Atlas act without a press each time?** `ed30a160` says never. The rule for build output
   (`7367e8e8`) opened that for one act whose loss is made again. A wait is smaller, but new.
4. **May the hook read the command's words?** Monitor never reads what a program was started with.
   Here the agent hands them over. Nothing would be kept or sent.

B needs a record too, because a new setting in a terminal does. C and D would overturn `ed30a160` and
`80f8a6cb`, which refuse pausing and dropped priority; I do not ask for that. `forbidden.md` is
met: the program is ours, not a plugin, and nothing leaves the computer.

## The smallest test, without a screen

**Step 0, 25 to 27 December. Count false failures. It changes nothing for the agents.** When a check
run fails, a script runs only the failed test files again, once, alone, on the same files. It writes
down passed or failed, and how many heavy commands ran beside the first run.
*Judged 28 December.* Fewer than 5 false failures in 100 runs, or as many alone as in company: **stop,
and drop this idea.** The records above already give at most 7 in 100 with every doubtful step counted, so
this step has a small chance, and nobody has to hurry it.

**Step 1, 29 December to 3 January. The hook, on and off in turns of four hours**, so that both see
mornings and nights. While on: at most three heavy commands at once, typed ones and our checks counted
together, and a wait of a minute at most.

*Judged on 4 January 2027.* All must hold, on against off:

| Figure | Today | Must be |
|---|---|---|
| False failures in 100 check runs | Step 0 gives it | **Half or less** |
| A typed heavy command, wait included, on average | 34 s | No more than 34 s |
| A whole check run, on average | 7.6 min | No more than 7.6 |
| A command that failed or was given up because it waited | none | None |
| Heavy commands the hook did not see | not known | Under a fifth |

If the failures halve but typed commands get slower, try B before giving up. If everything holds, the
next step is a spec, and then ten people who run three or more agents. Until then this is one person
on one large Mac, and a small one with 8 cores may need it more.

## What is new

Read on 2026-12-25, on their own pages; ideas only.

- **The operating system** already shares cores fairly between programs. It does not know that two
  finished builds are worth more than four half done, or that a test has a time limit.
- **Build tools** share within one build. [Nix](https://nix.dev/manual/nix/latest/advanced-topics/cores-vs-jobs)
  has the two dials apart: how many builds at once, and how many cores each. Make can hold new steps
  while the computer is loaded (`-l`, its manual page). Neither sees another agent's tool.
- **mbx** gives all Rust builds on a computer one pool, as we read on 19 December
  ([our list](build-once-across-worktrees.md)). For Rust alone it is the better answer.
- **[Agent Task Queue](https://github.com/block/agent-task-queue)** (Block, Apache-2.0) is the closest.
  Agents hand it a command, and it runs one at a time unless told otherwise. Its first version waited
  inside the command and ran into time limits. It works when the agent chooses to use it.
- **Queues for checks on a server** let a run wait for a place, and
  [GitHub](https://docs.github.com/en/actions/how-tos/write-workflows/choose-when-workflows-run/control-workflow-concurrency)
  by default drops the older waiting run for the newer. A useful idea for later: an agent's newer test
  run makes its older one pointless.

New would be: it needs no agreement from the agent, covers any language, and a person sees who waits.
We found no program that does this; we did not search long.

## If it shipped and failed

- **People switch it off because an agent "hangs".** So a minute at most, and the reason on the
  spinner. Without that sentence it must not ship.
- **It costs time on a calm computer.** The hook runs before every command. It must answer in
  under 50 ms when nothing heavy is going on, and the test records that.
- **Atlas is blamed for a broken setup.** So it changes its own entry only, and shows it before writing.

**Forecast:** 35% that the test passes, given before the failed steps were read; less since. And 25%
that the owner still has the switch on two weeks after it ships.

**Where the time really is.** Without any crowding, typed commands would take a quarter to a third less
and check runs 35% less. That is the ceiling of this whole idea, so an aim of 80% cannot come from it.
It has to come from running less: [build the same thing once](build-once-across-worktrees.md) and never
repeat a check that passed.

## Words on screen

English candidates; test them with readers.

| Place | First choice | Others |
|---|---|---|
| Switch | **Take turns on heavy work** | Share this computer between agents · Ease the rush |
| Under it | **When several agents build or test at once, the next one waits up to a minute, then starts anyway.** | Agents start heavy work one after another, never more than a minute late. |
| Before the first press | Atlas adds one entry to the settings of Claude Code and Codex. Turning this off removes it. | |
| Row | {agent} waits for its turn, {time} · **Start now** | |
| One agent only | One agent is working. Nothing has to wait. | |
| The agent's spinner | Waiting for {n} other builds, a minute at most | |

## Where the figures come from

Check runs: the record our own check command keeps. Typed commands: the start and end of each command
in the agents' session files on this computer, those that wait or run in the background left out. The
time is that of the whole command, so a chain of commands may hold more than the build. The replays are
calculations, not trials. All samples are small.
