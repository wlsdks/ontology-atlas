---
title: Why a developer would choose Atlas over Orca, herdr or another agent environment
doc_type: research
status: current
area: agents
date: 2027-01-02
---

# Why a developer would choose Atlas over Orca, herdr or another agent environment

**Question.** As of 2 January 2027, what does Atlas offer a developer that the
well-known environments for coding agents do not, what does it lack against
them, and what should it be known for?

**Answer.** Running agents side by side is no reason to choose Atlas: every
rival does it, and Orca does more of it. The open ground is the moment an agent
says it is done. The rivals we read show the change or, at most, have another
agent judge it. Atlas already hears every command its agents run, so it can show
what was really tested, beside the agent's own words. That is a head start, not
a lasting lead.

**In one sentence.** When your agent says it is done, Atlas shows which tests
really ran, and whether they passed after its last edit.

## What every rival has already

Twelve projects were read through GitHub's API on 2 January 2027. Stars show
attention, not use.

| Project | Stars | Licence | How it introduces itself, in our words |
|---|---|---|---|
| Orca (S1) | 229,464 | MIT | Many agents in worktrees, review with notes on lines, bots in chat and trackers, phone |
| Warp (S2) | 66,480 | AGPL-3.0 | A terminal grown into an agent environment |
| herdr (S3) | 57,109 | Apache-2.0 | A terminal tool that watches many agents |
| cmux (S4) | 29,378 | not stated by the API | A terminal with tabs, notifications and pull request state |
| Paradev, once Superset (S5) | 17,795 | MIT | Worktrees, changes and merging, also from a phone |
| Terax (S6) | 9,542 | Apache-2.0 | Agents that hand each other work, pull requests beside the terminal |
| herdr app (S7) | 4,507 | Apache-2.0 | The desktop window of herdr |
| Synara (S8) | 2,499 | MIT | Conversations beside changes and pull requests |
| agtx (S9) | 1,772 | Apache-2.0 | A task board where different models plan, build and review |
| Frame (S10) | 476 | Apache-2.0 | Specifications that become the memory of each session |
| iCode Workbench (S11) | 320 | Apache-2.0 | Worktrees with bots, rooms and repository workers |
| wicked-studio (S12) | 134 | MIT | A second agent checks the first against the team's rules and leaves evidence |

Worktrees, agent state, notes on changed lines and coming back after a restart
are the entry fee. So are memory and a map of the project: four requests in
Orca's tracker for a knowledge graph or lasting memory have no reaction at all
(S13), so a map alone is no reason to change tools. It can be a reason to stay.

## Where the ground is open

- **Agents' words are often wrong about their own work.** One study read 435
  reports by coding agents and found at least one unfaithful claim in 37%.
  Success that was overstated was the most common kind. In conversations where
  an agent later admitted such a report, sorting it out took 4.3 more messages
  and 12.7 minutes on average (S14). Those are its reports and agents, not ours.
- **Developers say so unasked.** Three people wrote to Claude Code's tracker
  that it calls work done without testing, or that they check each answer
  against the real output themselves (S15, S16, S17). Three accounts show that
  the trouble exists, not how common it is.
- **The closest rival answers it another way.** wicked-studio has a second agent
  review the first (S12). That judges more than a test does, costs a second run
  and is again an agent's word. Recording what ran costs nothing and judges
  nothing. The two would fit together.

## What the recorded facts say when replayed

We replayed 400 finished runs from an openly licensed set of agent runs (S18)
through the code Atlas now uses. They held 13,228 commands. The agent is another
one, its tests nearly all Python, in 2025, so the shares are not a forecast for our
users.

| What the newest test runs say after the last lasting edit | Runs | Of these, the agent's last message says that tests pass |
|---|---|---|
| Passed | 208 | 197 |
| A test command failed and was not run again | 85 | 65 |
| A file changed after the last test run | 93 | 43 |
| No test command seen | 10 | 6 |
| Found no test, or the result could not be known | 4 | 1 |

- **No failed test was called passed** among the 1,663 runs called passed. Five
  of them held a word of failure in their output. Each was read by hand: a
  skipped test, or an error that a passing test printed on purpose.
- **The replay alone was not enough.** A reviewer who had not written the code
  twice found ways to have a check called passed that had failed or not run,
  which the replay had not shown: a test file that did not load behind `tail`, a
  command moved to the background, a filter that skipped every test and still
  ended well. They were closed and the runs replayed: the table is of that
  version.
- **The first version cried wolf.** It took the removal of an agent's own trial
  script for an edit, which alone would have made 155 of 390 tested tasks look
  untested. It also called a mistyped test name a failure. Both were mended.
- **A failed command is not always the agent's fault.** Many were old failures
  or a missing package, and some messages said so. Atlas therefore shows the
  command and never says that the agent was wrong.

## What Atlas lacks, coldly

| Lack | Who has it | What we do |
|---|---|---|
| Results of a pull request's checks in the app | Orca, Frame (S1, S10) | Later: the next piece of the same evidence |
| New tasks with agents other than Claude Code | nearly all | Close, for Codex first |
| A known name, and proof that many use it | Orca, Warp, herdr | Cannot be built, only earned |
| Phone, remote computers | Orca, Paradev (S1, S5) | Leave: it is their ground and needs a server or an open port |
| Bots in Slack, Linear or GitHub | Orca (S1) | Leave, for the same reason |
| An editor with a language server | asked of Orca too (S13) | Leave |
| Undoing one file of a task's change, not all of it | most leave it to Git | Next, found in our own walk through the app |

Atlas also asks more of a new person: several of its places, such as the harness
and the constellation, mean nothing on the first day.

## What to say, and what not

- Say that Atlas **saw** tests run. Never that it checked, verified or proved
  the work, catches every false claim, or is the only one.
- Never set the 37% of the study beside the feature as what Atlas finds.
- The sentence goes on the public pages once the feature is in a stable release
  and keeps saying the same after a restart.

## What stays unproven

- Whether anyone changes tools for this. The belief that would sink it is "my
  build server tells me anyway". It fails if, of the first ten people who finish
  five tasks in Atlas, fewer than three can name a time when this line changed
  what they did next.
- How often it has something to say of Claude Code on people's own work.
- Checks inside a script of the project's own are not recognised, and a check
  that Atlas did not hear is said to be unseen, not missing.

## Sources

| Id | Source | Author, published | Read | Licence or terms | What we took | Words | Strength |
|---|---|---|---|---|---|---|---|
| S1 | [stablyai/orca](https://github.com/stablyai/orca) | Stably AI, 2026-12-31 | 2027-01-02, part, api | MIT | What its README names at v1.4.329, stars | ours | rule |
| S2 | [warpdotdev/warp](https://github.com/warpdotdev/warp) | Warp, undated | 2027-01-02, part, api | AGPL-3.0; facts only | What it says it is, stars | ours | rule |
| S3 | [herdrdev/herdr](https://github.com/herdrdev/herdr) | herdr, undated | 2027-01-02, part, api | Apache-2.0 | What it says it is, stars | ours | rule |
| S4 | [manaflow-ai/cmux](https://github.com/manaflow-ai/cmux) | Manaflow, undated | 2027-01-02, part, api | no licence named by the API; facts only | Features its README names, stars | ours | rule |
| S5 | [ParadevAI/Paradev](https://github.com/ParadevAI/Paradev) | Paradev, undated | 2027-01-02, part, api | MIT | Features its README names, stars | ours | rule |
| S6 | [crynta/terax-ai](https://github.com/crynta/terax-ai) | Terax, undated | 2027-01-02, part, api | Apache-2.0 | Features its README names, stars | ours | rule |
| S7 | [herdrdev/herdr-app](https://github.com/herdrdev/herdr-app) | herdr, undated | 2027-01-02, part, api | Apache-2.0 | What it is, stars | ours | rule |
| S8 | [Emanuele-web04/synara](https://github.com/Emanuele-web04/synara) | Synara, undated | 2027-01-02, part, api | MIT | Features its README names, stars | ours | rule |
| S9 | [fynnfluegge/agtx](https://github.com/fynnfluegge/agtx) | agtx, undated | 2027-01-02, part, api | Apache-2.0 | Features its README names, stars | ours | rule |
| S10 | [kaanozhan/Frame](https://github.com/kaanozhan/Frame) | Frame, undated | 2027-01-02, part, api | Apache-2.0 | Features its README names, stars | ours | rule |
| S11 | [icodehq/icode-workbench](https://github.com/icodehq/icode-workbench) | iCode, undated | 2027-01-02, part, api | Apache-2.0 | Features its README names, stars | ours | rule |
| S12 | [mikeparcewski/wicked-studio](https://github.com/mikeparcewski/wicked-studio) | wicked-studio, undated | 2027-01-02, part, api | MIT | A second agent reviews, evidence is kept | ours | rule |
| S13 | [Orca's issues](https://github.com/stablyai/orca/issues) | its users, 2026 | 2027-01-02, part, api | no licence seen; ideas only | Reactions on requests 59734, 22963, 70167, 47989 and for a language server, 3035 | ours | measured |
| S14 | [arXiv 2611.25760](https://arxiv.org/abs/2611.25760) | Wenhao Yang and others, 2026-11-20 | 2027-01-02, part | CC BY 4.0 | 435 reports, 37.24% with an unfaithful claim; 4.3 turns and 12.71 minutes for admitted ones | ours | measured |
| S15 | [Claude Code issue 115447](https://github.com/anthropics/claude-code/issues/115447) | a user, 2026-12-08 | 2027-01-02, full, api | no licence seen; ideas only | Wants claims held against real output | ours | asserted |
| S16 | [Claude Code issue 72480](https://github.com/anthropics/claude-code/issues/72480) | a user, 2026-06-30 | 2027-01-02, full, api | no licence seen; ideas only | Has to check each answer | ours | asserted |
| S17 | [Claude Code issue 60177](https://github.com/anthropics/claude-code/issues/60177) | a user, 2026-05-18 | 2027-01-02, full, api | no licence seen; ideas only | Work called done without testing | ours | asserted |
| S18 | [SWE-rebench OpenHands trajectories](https://huggingface.co/datasets/nebius/SWE-rebench-openhands-trajectories) | Nebius, 2025-12-27 | 2027-01-02, part | CC BY 4.0, open without a login; code inside keeps its licence | The first 400 runs of revision 35455389, replayed on our computer; no text kept | ours | measured |
