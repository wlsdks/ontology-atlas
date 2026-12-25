---
title: What Orca and its closest rivals do for agents in worktrees, and where their users lose out
doc_type: research
status: current
area: agents
date: 2026-12-25
---

# What Orca and its closest rivals do for agents in worktrees, and where their users lose out

**Question.** As of December 2026, what does Orca let a developer do with
terminals, agent work in worktrees, agent status and rules for agents, and where
do its users, and those of Conductor, Superset, Claude Code's desktop app and
agent view, cmux, Warp and Terax, say they lose time, work or trust?

**Answer.** Orca covers all four areas broadly, so more features will not beat
it. The repeated complaints are about a computer overrun by leftover agents and
simultaneous builds, a status that cannot be believed, restarts that lose agents
or flood the machine, and cleaning that removes too much or nothing. One of its
most-supported open requests is finding one's way through the code that agents
wrote.

**How to read the counts.** Reactions and comments were read on 2026-12-25. They
show who pressed, not how often a thing happens. Orca's tracker holds 25,095
issues, so one to three reactions there is weak support; "one report" marks a
single account. Orca releases almost daily, so an old complaint may be fixed.

## What Orca does today

Seen in the documentation at version 1.4.322, released on 2026-12-24 (S12).

| Area | Present | Limits |
|---|---|---|
| Terminals | xterm.js with splits, search, inline pictures, a floating terminal, and saved commands per project (S1) | Reopening a closed terminal does not bring its agent back (S23) |
| Starting and following work | Worktree made in the background from a branch, commit, pull request or issue (S2); agents outlive a quit, an update and an app crash, not a reboot (S9); supervised workers, experimental (S11) | One worktree per window view (S20); the documentation names an archive action (S2), a request says it is not switched on (S19) |
| Status | Working, waiting on you, done, failed, idle (S4); a feed across worktrees (S6); system pings (S5); processor and memory by session, disk by workspace (S10) | A successful turn in a structured chat gives no ping (S5); sleep of idle agents is experimental and off (S8) |
| Rules and setup | Set-up and archive scripts, linked folders, copied ignored files (S3); permission modes and one list of MCP servers (S10) | `CLAUDE.md` and `AGENTS.md` are plain files to it (S7); some skipped settings give no warning (S3) |

## Ten complaints and requests

Orca first, each group by strength.

1. **Reading what agents wrote.** Finding references and definitions: 62
   reactions (S25), 49 (S26) and 47 (S27). One comment with 15 reactions says only
   these two matter now that agents write the code (S25). Orca shipped both by
   syntax and text search on 2026-12-11 (S25, S27); type-aware references are open
   (S26), held back for the memory a language server would need per worktree (S25).
2. **Worktrees forced on people, and their disk.** Turning them off: 30
   reactions; a comment with 10 says its writer is leaving over it (S17). Archiving:
   32 (S19). One report counts about 160 worktrees and 242 GB of dependencies (S18).
3. **Seeing several worktrees at once.** 30 reactions, open. Someone
   with 30 workers counts them by script (S20). Several windows, with 126
   reactions, shipped on 2026-12-14 (S21).
4. **Leftover agents fill memory.** Only 2 thumbs up, but 17 comments with repeats
   on three systems: 8 sessions shown, about 46 running (S13). Closed on 2026-12-24
   with one case left. A second report has 48 idle agents at 19.7 GB (S14).
5. **Ended sessions return, closed ones do not.** 15 comments; one setup logged 136
   duplicate resumes of live sessions in 35 hours (S22); fixes were announced on 2026-12-15. The
   reverse has 6 reactions and is open (S23).
6. **Builds and resumes of several agents stop the computer.** Three reports and one
   request, no reactions. Load
   of 100 to 670 on a 16 GB Mac (S24). Cold type checks of 9.1 GB each, run
   together, killed every agent (S16). Up to 78 agents resumed at once, then a
   restart loop (S15). A request for a load limit is open (S28).
7. **cmux, Claude desktop: the status is wrong or missed.** cmux: 45 reactions,
   open since March, wrong in both directions (S33). Claude desktop: 14 reactions
   and 15 comments; one person misses waiting sessions from about six on (S41).
8. **Warp, cmux, Superset, Claude desktop: memory and lag.** Warp: 69 reactions,
   more than 100 comments and events, open since 2023 (S39). cmux: 21, one release withdrawn (S34).
   Superset (its tracker is at ParadevAI/Paradev): 18, with a restart every 30 minutes at 17
   workspaces (S37); one process above 30 GB (S38). Claude desktop: 44 to 84 loaded
   sessions of about 450 MB, then a 12-minute freeze (S40).
9. **cmux, Claude Code, Terax: a restart or sleep loses agents.** cmux: 50 for
   keeping the layout, since shipped (S35), but agents still come back as empty
   shells (S36). Claude Code: background agents vanish after sleep without a word, 6
   reactions, 12 comments (S43). Terax: 6,
   for keeping tabs and terminal sessions (S46).
10. **cmux, Claude desktop: cleaning removes other people's folders.** One report
    each, very high harm: 58 worktrees in 70 minutes (S31), which could be restored,
    and ten (S42), some in use. Warp is the reverse: it does not ask to
    remove a worktree when its tab closes, 8 reactions (S47).

**Weaker than expected.** Garbled Orca terminals are reported often, but with few
reactions; one macOS report is open with 3 (S30). Orca's own speed is a poor target:
it reports slow typing (p99) down from 3,443 to 74 ms under heavy load (S29).
Conflicts and merging: nothing with strong support was found in Orca's tracker.

## What nobody does well yet

**With evidence**

- **Holding heavy commands back until the machine has room.** Requests are
  open for a load limit on new workers at Orca (S28) and for throttling at Claude
  desktop (S44). One small MIT plugin for Orca, Hostslot, does
  it through agent hooks, so the idea can be built; that people want it is not shown
  (S32). cmux has load-based placement that looks like its own tooling (S45).
- **A status one can believe.** Subagents break it in cmux (S33) and broke it in
  Orca (S48).
- **A restart that is complete and calm.** cmux has gone from resuming all at once
  into a crash loop (S49) to resuming too few (S36).
- **Cleaning that is safe and still cleans.** cmux removed too much (S31). Orca's
  rule refused every merged worktree on one machine (S50), while its "Discard all"
  deleted worktrees nested in the folder, with unsaved work; a fix was merged on
  2026-12-22 (S51).
- **Old rules in old worktrees**, one report: 11 of 12 worktrees held outdated agent
  instructions, and an agent followed them (S52).

**Our guess**

- A map of meaning could show what an agent changed, and what that change touches,
  better than jumping between files. People ask for navigation; nobody we read asks
  for a map.
- Naming the agent and command that slow the computer, beside a queue, would be
  worth more than either alone.

## What Atlas should do far better, in order

1. **Protect the computer.** Load per agent and command, a queue for heavy commands,
   a reason for each wait. *Risk:* it needs hooks in each agent, and a wrong guess
   delays work.
2. **One list of who waits for you, with the reason.** Never "done" while a child
   runs; "unknown" when unsure. Terax 1.0.1 already lists sessions started elsewhere
   (S53). *Risk:* the agents' own signals are incomplete.
3. **Restart and sleep without loss or flood.** Resume a few at a time, on demand.
   Claude Code already stops idle background sessions and keeps the conversation
   (S54). *Risk:* resuming costs time and tokens.
4. **Clean with proof.** Only folders Atlas can account for, the reason shown, and
   Put back.
5. **Review by meaning.** The most distinctive and the least proven; test it first.

## Not proven, not read

- **How often** any of this happens. Trackers hold complaints, not rates, and many
  reports are written with an agent's help.
- **Whether a queue helps.** Settle it by running four builds together and in turn
  on one Mac, and comparing total time and the delay of typing.
- **Whether the map helps review.** Settle it with three people and the same change,
  by files and by map.
- **Whether Orca limits parallel workers.** Hostslot's readme says four at a time by
  default (S32); a request says there is no limit (S28); the part of the page we read
  names none (S11).
- **Conductor.** No public tracker was found. Its terms forbid automated collection
  and competitive analysis by customers, so its site is not used here (S55). The one
  account is a 2025 comment about cloning again and reinstalling dependencies (S56).
- **Not opened, by our own list:** Reddit, X, YouTube, Discord. Some Orca issues are
  copies of Discord threads made by its maintainers.
- We ran none of these apps. Orca's abilities are what its documentation claims.
- Comments were read shortened, so a fix named late in a thread may be missed.

## Sources

Issue text carries no licence of its own, so it is used for facts and ideas only.

| Id | Source | Author, published | Read | Licence or terms | What we took | Words | Strength |
|---|---|---|---|---|---|---|---|
| S1 | [Terminal](https://github.com/stablyai/orca/blob/v1.4.322/docs/site/content/docs/terminal.mdx) | Orca maintainers, 2026-12-24 | 2026-12-25, full, api | MIT | Terminal abilities | ours | rule |
| S2 | [Worktrees](https://github.com/stablyai/orca/blob/v1.4.322/docs/site/content/docs/model/worktrees.mdx) | Orca maintainers, 2026-12-24 | 2026-12-25, full, api | MIT | Creation and cleanup | ours | rule |
| S3 | [Project file](https://github.com/stablyai/orca/blob/v1.4.322/docs/site/content/docs/model/orca-yaml.mdx) | Orca maintainers, 2026-12-24 | 2026-12-25, full, api | MIT | Set-up, sharing, copying | ours | rule |
| S4 | [Agents and sessions](https://github.com/stablyai/orca/blob/v1.4.322/docs/site/content/docs/model/agents-sessions.mdx) | Orca maintainers, 2026-12-24 | 2026-12-25, full, api | MIT | States | ours | rule |
| S5 | [Notifications](https://github.com/stablyai/orca/blob/v1.4.322/docs/site/content/docs/notifications.mdx) | Orca maintainers, 2026-12-24 | 2026-12-25, full, api | MIT | Pings and their gap | ours | rule |
| S6 | [Agents feed](https://github.com/stablyai/orca/blob/v1.4.322/docs/site/content/docs/activity.mdx) | Orca maintainers, 2026-12-24 | 2026-12-25, full, api | MIT | Feed across worktrees | ours | rule |
| S7 | [Hooks and memory](https://github.com/stablyai/orca/blob/v1.4.322/docs/site/content/docs/agents/hooks-memory.mdx) | Orca maintainers, 2026-12-24 | 2026-12-25, full, api | MIT | Rule files left alone | ours | rule |
| S8 | [Hibernation](https://github.com/stablyai/orca/blob/v1.4.322/docs/site/content/docs/agents/hibernation.mdx) | Orca maintainers, 2026-12-24 | 2026-12-25, full, api | MIT | Off by default | ours | rule |
| S9 | [Session restore](https://github.com/stablyai/orca/blob/v1.4.322/docs/site/content/docs/model/session-restore.mdx) | Orca maintainers, 2026-12-24 | 2026-12-25, full, api | MIT | What survives | ours | rule |
| S10 | [Settings](https://github.com/stablyai/orca/blob/v1.4.322/docs/site/content/docs/settings.mdx) | Orca maintainers, 2026-12-24 | 2026-12-25, part, api | MIT | Resource Manager, permissions | ours | rule |
| S11 | [Orchestration](https://github.com/stablyai/orca/blob/v1.4.322/docs/site/content/docs/cli/orchestration.mdx) | Orca maintainers, 2026-12-24 | 2026-12-25, part, api | MIT | Supervised workers | ours | rule |
| S12 | [Release 1.4.322](https://github.com/stablyai/orca/releases/tag/v1.4.322) | Orca maintainers, 2026-12-24 | 2026-12-25, part, api | MIT | Newest version | ours | rule |
| S13 | [Old daemons keep running](https://github.com/stablyai/orca/issues/9138) | an issue reporter, 2026-07-17 | 2026-12-25, part, api | no licence seen; ideas only | Hidden agents, repeats, fixes | ours | measured |
| S14 | [Idle agents exhaust memory](https://github.com/stablyai/orca/issues/40261) | an issue reporter, 2026-11-09 | 2026-12-25, part, api | no licence seen; ideas only | 48 agents, 19.7 GB | ours | measured |
| S15 | [Everything resumes at once](https://github.com/stablyai/orca/issues/73080) | an issue reporter, 2026-12-18 | 2026-12-25, part, api | no licence seen; ideas only | 78 agents, restart loop | ours | measured |
| S16 | [Type checks run together](https://github.com/stablyai/orca/issues/28662) | an issue reporter, 2026-10-14 | 2026-12-25, part, api | no licence seen; ideas only | Memory per cold check | ours | measured |
| S17 | [Turn worktrees off](https://github.com/stablyai/orca/issues/13846) | an issue reporter, 2026-08-11 | 2026-12-25, part, api | no licence seen; ideas only | Demand | ours | asserted |
| S18 | [Shared dependencies](https://github.com/stablyai/orca/issues/50238) | an issue reporter, 2026-11-27 | 2026-12-25, part, api | no licence seen; ideas only | 242 GB | ours | measured |
| S19 | [Archive workspaces](https://github.com/stablyai/orca/issues/19673) | an issue reporter, 2026-09-09 | 2026-12-25, part, api | no licence seen; ideas only | Demand; not shipped | ours | asserted |
| S20 | [Several worktrees in view](https://github.com/stablyai/orca/issues/8377) | an issue reporter, 2026-07-12 | 2026-12-25, part, api | no licence seen; ideas only | Demand | ours | asserted |
| S21 | [Multiple windows](https://github.com/stablyai/orca/issues/6074) | an issue reporter, 2026-06-22 | 2026-12-25, part, api | no licence seen; ideas only | Demand; shipped | ours | asserted |
| S22 | [Ended session resumed](https://github.com/stablyai/orca/issues/14228) | an issue reporter, 2026-08-13 | 2026-12-25, part, api | no licence seen; ideas only | 136 in 35 hours | ours | measured |
| S23 | [Reopen a closed agent terminal](https://github.com/stablyai/orca/issues/10377) | an issue reporter, 2026-07-24 | 2026-12-25, part, api | no licence seen; ideas only | An empty shell returns | ours | asserted |
| S24 | [Commands time out under load](https://github.com/stablyai/orca/issues/77916) | an issue reporter, 2026-12-22 | 2026-12-25, part, api | no licence seen; ideas only | Load 100 to 670 | ours | measured |
| S25 | [Code navigation](https://github.com/stablyai/orca/issues/3035) | an issue reporter, 2026-05-29 | 2026-12-25, part, api | no licence seen; ideas only | Demand; what shipped | ours | asserted |
| S26 | [Language servers](https://github.com/stablyai/orca/issues/14872) | an issue reporter, 2026-08-16 | 2026-12-25, part, api | no licence seen; ideas only | What is still missing | ours | asserted |
| S27 | [Find references](https://github.com/stablyai/orca/issues/961) | an issue reporter, 2026-04-23 | 2026-12-25, part, api | no licence seen; ideas only | Demand; closed 2026-12-11 | ours | asserted |
| S28 | [Load limit for workers](https://github.com/stablyai/orca/issues/24058) | an issue reporter, 2026-09-30 | 2026-12-25, part, api | no licence seen; ideas only | Request, still open | ours | asserted |
| S29 | [Performance updates](https://github.com/stablyai/orca/issues/43246) | Orca maintainers, 2026-12-06 | 2026-12-25, part, api | no licence seen; ideas only | Their own typing figures | ours | measured |
| S30 | [Garbled after focus](https://github.com/stablyai/orca/issues/9115) | an issue reporter, 2026-07-17 | 2026-12-25, part, api | no licence seen; ideas only | Open, few reactions | ours | asserted |
| S31 | [cmux removed 58 worktrees](https://github.com/manaflow-ai/cmux/issues/85944) | an issue reporter, 2026-12-16 | 2026-12-25, part, api | no licence seen; ideas only | Harm of cleaning | ours | measured |
| S32 | [Hostslot](https://github.com/ryusenkei-inc/hostslot) | Ryusenkei, a vendor, 2026-11-10 | 2026-12-25, part, api | MIT | Queue for heavy commands | ours | asserted |
| S33 | [cmux status unreliable](https://github.com/manaflow-ai/cmux/issues/1027) | an issue reporter, 2026-03-06 | 2026-12-25, part, api | no licence seen; ideas only | Wrong both ways | ours | asserted |
| S34 | [cmux memory leak](https://github.com/manaflow-ai/cmux/issues/4529) | an issue reporter, 2026-05-22 | 2026-12-25, part, api | no licence seen; ideas only | Release withdrawn | ours | asserted |
| S35 | [cmux keeps no layout](https://github.com/manaflow-ai/cmux/issues/480) | an issue reporter, 2026-02-25 | 2026-12-25, part, api | no licence seen; ideas only | Demand; shipped | ours | asserted |
| S36 | [cmux agents not resumed](https://github.com/manaflow-ai/cmux/issues/21177) | an issue reporter, 2026-10-16 | 2026-12-25, part, api | no licence seen; ideas only | Empty shells after restart | ours | measured |
| S37 | [Superset typing lag](https://github.com/ParadevAI/Paradev/issues/2861) | an issue reporter, 2026-03-25 | 2026-12-25, part, api | no licence seen; ideas only | Restart every 30 minutes | ours | asserted |
| S38 | [Superset performance tracker](https://github.com/ParadevAI/Paradev/issues/5602) | Paradev project, 2026-07-11 | 2026-12-25, part, api | no licence seen; ideas only | Above 30 GB | ours | asserted |
| S39 | [Warp memory use](https://github.com/warpdotdev/warp/issues/2611) | an issue reporter, 2023-02-05 | 2026-12-25, part, api | no licence seen; ideas only | Open for years | ours | asserted |
| S40 | [Claude desktop hangs](https://github.com/anthropics/claude-code/issues/111313) | an issue reporter, 2026-11-20 | 2026-12-25, part, api | no licence seen; ideas only | Memory per idle session | ours | measured |
| S41 | [Claude desktop rows by state](https://github.com/anthropics/claude-code/issues/102988) | an issue reporter, 2026-10-17 | 2026-12-25, part, api | no licence seen; ideas only | Waiting sessions missed | ours | asserted |
| S42 | [Claude desktop removes worktrees](https://github.com/anthropics/claude-code/issues/96162) | an issue reporter, 2026-09-22 | 2026-12-25, part, api | no licence seen; ideas only | Ten lost | ours | asserted |
| S43 | [Background agents vanish](https://github.com/anthropics/claude-code/issues/63023) | an issue reporter, 2026-05-28 | 2026-12-25, part, api | no licence seen; ideas only | No word after sleep | ours | asserted |
| S44 | [Limits for Claude desktop](https://github.com/anthropics/claude-code/issues/117923) | an issue reporter, 2026-12-16 | 2026-12-25, part, api | no licence seen; ideas only | Request, still open | ours | asserted |
| S45 | [cmux load reading](https://github.com/manaflow-ai/cmux/issues/64312) | cmux project, 2026-11-28 | 2026-12-25, part, api | no licence seen; ideas only | Placement by load | ours | asserted |
| S46 | [Terax sessions](https://github.com/crynta/terax-ai/issues/134) | an issue reporter, 2026-05-11 | 2026-12-25, part, api | no licence seen; ideas only | Tabs lost | ours | asserted |
| S47 | [Warp worktree removal](https://github.com/warpdotdev/warp/issues/11409) | an issue reporter, 2026-05-20 | 2026-12-25, part, api | no licence seen; ideas only | None offered | ours | asserted |
| S48 | [Finished while subagents run](https://github.com/stablyai/orca/issues/25663) | an issue reporter, 2026-10-05 | 2026-12-25, part, api | no licence seen; ideas only | Early signal; closed 2026-11-01 | ours | asserted |
| S49 | [cmux resume loop](https://github.com/manaflow-ai/cmux/issues/8446) | an issue reporter, 2026-07-19 | 2026-12-25, part, api | no licence seen; ideas only | 48 at once | ours | measured |
| S50 | [Merged workspaces kept](https://github.com/stablyai/orca/issues/79864) | an issue reporter, 2026-12-24 | 2026-12-25, part, api | no licence seen; ideas only | Cleaning refused all | ours | asserted |
| S51 | [Discard deletes worktrees](https://github.com/stablyai/orca/issues/76941) | an issue reporter, 2026-12-22 | 2026-12-25, part, api | no licence seen; ideas only | Unsaved work lost | ours | measured |
| S52 | [Old instructions in worktrees](https://github.com/stablyai/orca/issues/12544) | an issue reporter, 2026-08-04 | 2026-12-25, part, api | no licence seen; ideas only | 11 of 12 behind | ours | measured |
| S53 | [Terax 1.0.1](https://github.com/crynta/terax-ai/releases/tag/v1.0.1) | Terax project, 2026-12-24 | 2026-12-25, part, api | Apache-2.0 | One list of sessions | ours | rule |
| S54 | [Agent view](https://code.claude.com/docs/en/agent-view) | Anthropic, undated | 2026-12-25, part | no licence seen; ideas only | Idle sessions stopped | ours | rule |
| S55 | [Conductor terms](https://www.conductor.build/terms) | Conductor, undated | 2026-12-25, part | the terms themselves; facts only | Limits on collection | ours | rule |
| S56 | [Comment on Conductor](https://hacker-news.firebaseio.com/v0/item/44628011.json) | a commenter, 2025-07-20 | 2026-12-25, part, api | official API; ideas only | Clone and reinstall | ours | asserted |
