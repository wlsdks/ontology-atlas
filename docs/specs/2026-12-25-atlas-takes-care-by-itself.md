---
title: "Atlas takes care by itself: one loop of plain rules, and a model only where a rule loses"
doc_type: spec
status: draft
area: agents
date: 2026-12-25
decisions: []
---

# Atlas takes care by itself: one loop of plain rules, and a model only where a rule loses

## Decision

**Build smaller, and start now.** Atlas gets one small loop that notices, decides, acts, checks, and keeps or puts back. Plain rules decide. It
needs no model, no account and no download. The first slice keeps the map up with the code: it checks the map
without being set up, has the agent that is changing the code look at the entry for it in the same change, and shows this and the cleared build output in one list with one Pause. **Atlas itself starts no paid agent.** No model goes in now: of three small
decisions two were out of reach, and on the third a 2.7 GB model met the mark just at its edge, on messages written for the test, while missing most of the real questions
([measurements](../research/2026-12-25-rules-against-small-models.md)).

| Asked for (the owner, 2026-12-25) | Where it went |
|---|---|
| An image, and a truth, of things simply being taken care of | The loop, one act at a time, each listed and most of them undone in one press |
| "The parts that move" inside Atlas run without a person; perhaps as plain features | Yes, plain features on one loop. "The kinds" below |
| A local model as the engine that keeps it moving and improving | The engine is possible today without one. A model is only ever the judge at three named points |
| Light, small, no burden, one click after installing, no licence or policy issue | "If a model comes": what passes the licence rule, and what did not pass the test |
| "Seamless; looked after all the time, even when I do not know of it" | The standard of this plan. What can be undone or is made again, and costs nothing, is done without a question. "Where it still falls short" says what does not reach it |
| Starts with the Mac, and costs almost nothing in the background | "At rest it costs next to nothing", and a model that never stays in memory |
| Not simple, since it is an ADE | It judges what may be done alone, notices when it goes round in circles, stops, and tries again by itself |
| Nobody waits unseen | [The menu bar plan](2026-12-25-menu-bar-control-tower.md), slice 1. It reads who waits; this loop shows it under Needs you |

## Person and moment

A developer who hands work to several agents and does something else meanwhile.

- *Episode* (2026-12-24): the disk ran full and 14 of 65 checks failed for that alone. A rule now looks after it.
- *Counted in this repository's history*, 13 to 25 December: merges changed the code of a concept 430 times. **In 287 of them, two of three, its entry was already
  behind**, so whoever made the change had a map older than the code. In a sample of November 5 of 20 such entries were really out of date
  ([recheck](2026-11-27-stale-concept-recheck.md)). Today 64 of 89 entries that cite a file are behind,
  because only 34 of 430 such changes (8%) touched the entry too.
- *Episodes* (2026-12-25, the owner's Macs, from the lead's notes): programs left by tests, old build output and finished sessions were found and cleared by
  hand; several heavy builds made one Mac stall; a question to the owner sank under newer messages; a finished session looked like a paused one.
- *Request*: Atlas should never look as if it cannot do what one would expect of it, and should do more and more by itself.

## Today

Read at `076bc519c7`. Atlas already moves by itself in five places, and each has its own clock, its own idea of "busy" and its own place to say so.

| What moves | Starts | Heeds a busy computer | Says so in |
|---|---|---|---|
| Build cache cleared under an amount (`7367e8e8`) | each minute, in Rust | no; it waits for Cargo's locks | Monitor › Resources, a toast |
| Nightly map check by fixed rules | the page's schedule, when set up | yes | Automations, Review |
| Harness › Improve's check | every 1 to 24 h | yes | Improve, Needs you |
| Search index and search by meaning | 30 s after files change | no | the Wiki's line, the rail |
| Notices about agents | the page, every 30 s | not needed | Notification Center |

- **What would keep the map up is built, and must be found first.** The check by fixed rules and the recheck, where the person's agent reads an entry against its
  code, are schedules in Automations, and a code folder's rail has no Automations tile (`docs/features/automations.md`).
- **Closing the window ends Atlas** (`src-tauri/src/lib.rs`, "Closing the one window ends the app"). The owner decided on 2026-12-25, with the menu bar
  plan, that Atlas goes on in the menu bar. This loop rests on it.
- **The door already knows a rule from a person.** `Door::by_rule` compiles only for an act that removes output which is made again
  (`src-tauri/crates/act-door/src/door.rs`). Anything else waits for a press.
- **The easy thing people do instead:** tell an agent "update the map" or "clean this up", or run a script on a timer. The owner's own script crashed on 2026-12-25 at 00:09 and
  nobody was told ([build output](2026-12-25-build-output.md)).

## Problem and alternatives

| Way | Gives | Costs | Verdict |
|---|---|---|---|
| Leave it: each feature moves alone | nothing to build | a sixth clock with the sixth feature; nobody can say what Atlas did today, or stop all of it | loses |
| A small local model as the engine | nearest to the owner's picture | 0.5 to 2.7 GB and up to 7.6 GB of memory while it answers; wrong too often on most of our own decisions; it still needs every rule here to act safely | loses now |
| A paid judge (Jev) | a label with a confidence, about $0.13 a month for 100 decisions a day of 1,000 tokens | a key for every person, and their text leaves the computer | stays the optional check it is |
| A bot whose planner is the person's agent ([bot](../architecture/bot.md)) | real work, not only upkeep | the person's paid tokens; a much larger build | later, on top of the same loop |
| **One loop of plain rules over what exists** | one ear for all signals, one gate, one list, one pause; each new kind is small | five movers to bring under one roof | **chosen** |

**The belief that would sink it:** an agent at work looks at the entry when it is told to, corrects it when it is wrong, and does not wave it through. The owner ruled out
tests that wait for days, so it was tried at once, on 2026-12-25: agents that did not know what was looked at each got one small change to a cited file
([numbers](../research/2026-12-25-rules-against-small-models.md)).

| Told by | Changes | Looked | Finished: corrected, or named as still true |
|---|---|---|---|
| nothing new, today's `AGENTS.md` | 3 | 2 | 0 |
| one line in `AGENTS.md` | 6 | 6 | 4 |
| a step that stops the commit and shows the entry | 3 | 3 | 3 |

The line alone is not enough, for a reason no waiting would have shown sooner: this repository lets only the MCP server write to the map, so where that server is not there an agent saw the
wrong sentence and left it, four times. **So the commit step is built, not the line,** and that rule is loosened for words of an entry that exists. Nine and three changes are few, and
one kind of agent made all of them; what shows whether it goes on working is below, "It shows by itself when it does not help".

**Four ways that lost here**, three against a mark set before counting ([numbers](../research/2026-12-25-rules-against-small-models.md)): checking after each landing and not at
night; reading the entries first that change most; reading right after a landing (10% fewer meetings with a text behind its code, at 10 a day; the mark was 20%); and finished
worktrees, of which two readings of the owner's Mac found none (20 and 24 December; 14 idle ones stood there, not merged), because agents remove their own once merged. What helps is that entries are read again at all, and an agent at work already stands at the right one:

## The kinds

**What decides whether Atlas asks:** it can be undone or is made again, it costs nothing, and it reaches nobody else. All three: Atlas does it and lists it. One missing: it asks.

Each kind has a signal that is a fact, a rule that is code, and a most it may ever do: **Did** (done, listed), **Offers** (ready, one press) or
**Needs you** (only the person can).

| Kind | Signal and rule | At most | Way back | A wrong move costs |
|---|---|---|---|---|
| 1. An agent waits for you | its own list says so (read by the menu bar plan) | Needs you; never answered by the loop | nothing to undo | one needless look |
| 2. Build cache | free space under the person's amount (built) | Did | the next build makes it again | one slow build |
| 3. The map against the code | once a day, at the first signal of the day: the check by fixed rules (built); from the first day in a code folder, no set-up | Did (a look) | nothing changed | seconds of processor time |
| 4. Entries behind the code | a commit changes a file that an entry cites: a step before the commit names the entry and lets the commit through once the entry is corrected with it or named as still true. Any agent that commits meets it. Atlas's MCP server names the entry in its answers too | Did (stopped the commit once, told the agent). What nobody touches stays in the list | the change is in the person's Git like any other | some of the session's own tokens; a wrong "still true" |
| 5. Programs left behind | the seven conditions of [the idea](../ideas/end-what-was-left-running.md) | Offers, never by itself | none | a waiting script lost for good |
| 6. Two branches that will collide | Git tries the merge (built in Harness › Conflicts) | Needs you, with the note for either agent ready to copy | nothing changed | a line to ignore |
| 7. Heavy work at the same time | load, memory pressure, builds running | holds back Atlas's own work only | starts later | Atlas's own work is late |
| 8. A question in plain words at the end of a turn | *judge point 1.* Today: asked through a permission card or a question tool, exact; in plain words, unseen | marks the row "may be asking" | nothing to undo | a row looked at in vain |
| 9. Finished, or only paused | *judge point 1.* Today: Claude Code's own state, and whether a command it started still runs | the word on the row | nothing to undo | a wrong word |
| 10. Which concept a change touches | *judge point 2.* Today: the exact file it cites | orders Review, never hides | nothing to undo | the wrong row on top |
| 11. Which rule or place a correction belongs to | *judge point 3.* Today: none; words in common work inside one language only | fills in the place in a proposal the person keeps | Take back ([spec](2026-12-25-learn-from-corrections.md)) | one more choice to make |
| 12. Projects that belong together | the folder first, then links in code ([spec](2026-12-25-several-projects-at-once.md)) | Offers | the person's own answer | one question |

Kind 7 does not hold back agents' commands: [the study of that](../ideas/share-the-computer.md) promised at most 4% and says not to build it now.

Finished worktrees keep their button in Monitor and are no kind of their own until a reading finds some left behind. By the rule above they
would then go without a question, which needs a record that replaces the "any action while hidden or unpressed" that `ed30a160` rules out.

**Whose agent, and why Atlas does not start one.** Read on 2026-12-25: Anthropic lets a person sign in to the unmodified Claude Code with their own plan, and asks developers of other products to use API
keys; they may not offer the claude.ai login or route requests through plan credentials for their users ([legal page](https://code.claude.com/docs/en/legal-and-compliance), [Agent SDK](https://code.claude.com/docs/en/agent-sdk/overview)).
A help page says that use in third-party apps still draws on the plan, which is about billing and permits nothing. An Atlas that starts Claude on a plan by itself at night would stand on that open point. The owner wants no policy question
at all, so kind 4 works inside the session the person started in their own agent, whichever it is, through Git and MCP. This is our reading and not legal advice.

The recheck, the improvement schedule and the chats that exist already run Claude through the Agent SDK. The same open point covers them
([research](../research/2026-12-25-agent-accounts-without-credentials.md)); this plan builds nothing more on them, and widens none.

**The commit step.** It reads what is staged, the entries' `path` and `slug`, and the message; it needs no network, no model and no Atlas running. Replayed on this repository since 13 December it
would have stopped 578 of 5,654 commits, one in ten, with one entry each at the median, two at the ninth decile and 15 at most. An entry is about 2 KB, so a stop costs some 600 tokens and one more try. Merges pass.
The words of an entry that exists may be edited in the file; new entries, links and addresses still go through the MCP server. In a project of the person's own it is
added by one press that shows it, beside the hooks that are there and never in place of one.

**It shows by itself when it does not help.** Each look leaves its trace in Git, so nobody has to watch and no day has to pass; the numbers are read from the last looks, however fast they come:

| Sign, from Git alone | What it means | What happens by itself |
|---|---|---|
| 20 looks in a row, all named as still true | words are waved through: in November 5 of 20 such entries were wrong, and then 20 clean ones have a chance of 1 in 300 | from then on the step asks for the sentence that was checked, copied into the message |
| an entry named as still true is corrected later while its file did not change in between, twice in the last 20 | "still true" was said wrongly | the same |
| 20 more looks with the sentence asked for, and nothing corrected | the map is right, or asking does not help here | the next commit is asked to add one file that turns the step off everywhere, the list of entries behind stays, and Needs you says so once |
| a cited file landed with neither | the step was passed over, or the commit came from elsewhere | the entry stands in the list as behind |

At this repository's pace 20 looks are less than a day of work.

**Two records come with slice 1.** The fixed-rule check runs without this Mac's allowance, because it only reads and writes no document; today every schedule needs one. And `evidence_checked`, which
only the desktop recheck may write today, may be written when a commit names an entry as still true, with that commit. A folder can bring no dial along: they are kept on this computer.

**Never by itself, whatever the results:** start or prompt a paid agent; type into an agent's session; answer a permission; merge, push, commit or delete a
branch; end a program; change what a document means, or its receipt; change a rule file, a permission or a setting; post, send or fetch
anything new from the network. A kind that needs one of these can only offer it.

## The loop

1. **Notice.** No clock of its own: the loop sleeps until a signal comes. Signals are what Atlas is told anyway: a hook of a task it started, a file or `HEAD` that changed, a program it
   started that ended, power plugged in, memory pressure that eased, the Mac waking, and the person opening the window or the panel. Each signal wakes only the kinds it concerns. A source that cannot be read is said to be unread, never empty.
2. **Decide.** A pure function per kind: the facts in, one of Did, Offers, Needs you or nothing out.
3. **Hold.** One gate for all: memory pressure normal and both load averages under half the cores, or a kind that needs neither (1 and 2). On battery
   only those two go on. What is held keeps its place, says since when, and is looked at again with the next signal. After a day neither load nor battery
   holds the map check any more; low memory still does.
4. **Act.** One act at a time, its line written first. Build cache goes through the door by its rule; the map check changes no
   document; telling an agent is an answer it asked for. A person's press goes before the loop's own work.
5. **Check.** The kind's own fact is read again: is the space free, is the entry newer than its file?
6. **Keep or put back.** The day's list shows it, with Put back where there is one, and both stay at least until the person has seen the row, however many days that takes.
7. **Learn.** Below. Nothing in it is a trained model.

**States**, exactly one at a time: Watching, Working, Holding back, Stopped itself, Paused, Off. The menu bar item, which has its own plan, shows the
same six and the same list.

**It stops itself** for a kind when the same act on the same thing is due a third time within a day and the earlier ones did not help (for build cache: free space did not grow), when the check after an act fails twice in a
row, or when an act takes over ten times its usual time. The other kinds go on. **It comes back by itself:** one try at the first signal after an hour, one after four hours, then one a day. A try that
works returns the kind to Watching, and the list says so in one line. After three days without one it goes to Needs you, once.

**Nothing else can switch it off unseen.** What it was doing and what it stopped stand on disk, so a crash, a restart or an update goes on from there; an act found half done is checked
first and done again only if its fact still holds. A kind that failed cannot hold up another. Each kind has a day by which it must have looked; when one is over it, the
list says since when.

**At rest it costs next to nothing.** Atlas will open when the Mac starts, so this loop runs on computers where nobody asked for it that day. The budget is the menu bar plan's, for both together: at
most 0.5% of one core over 10 minutes with three agents, nothing of its own on top. The loop's share of that is 0.1%, and 5 MB of memory. How it stays there:

1. **No clock.** The loop never wakes the computer or itself; with no signal it does nothing at all, as [Atlas at rest](2026-12-25-atlas-at-rest.md) asks. It never asks for the session list: it takes the answer when that plan has asked for it.
   The one timer is that plan's shared, loose one, for free disk, and only while the person has set an amount.
2. **No page.** It lives in Rust. With no window open there is no web page, no timer in one, and nothing drawn.
3. **Nothing kept in memory** but the state, the numbers and today's rows. A check reads its files, writes its result and lets go of both.
4. **Heavy looks wait for a good moment:** the map check runs on power and with the gate open; on battery it waits up to a day.
5. **It watches its own cost.** Over the budget for 10 minutes, it gathers signals and looks at most once a minute, says so in one line, and goes back when it is cheap again.

**What signals alone miss**, said here so that nobody takes it for a fault:

| Missed or late | Why | When it is noticed |
|---|---|---|
| Load that falls | the system reports memory pressure, not load | a held act waits for the next signal, on a quiet Mac perhaps until the person comes back |
| A session started outside Atlas that ends or hangs without writing | it has no hook of Atlas's | when its files change again or the person looks; its row says when it was last heard |
| A program left behind by something Atlas did not start | nothing tells of it | when the person opens the panel or the window |
| Changes in a folder that sends no file events, such as some network drives, or lost while the Mac slept | the system does not tell | on opening, `HEAD` and the files' times are compared once |
| The daily map check, on a day with no signal | nothing changed, so there is nothing to find | the next day with one |

At most 20 acts a day, build cache not counted; past that it offers instead and says so. It sends no notice for what it did; the one toast of the
build cache stays, since its record asks for it.

## The dial, and how it gets better or worse

Each kind stands on **Off**, **Ask me** or **By itself**, and nobody has to touch it. A kind that can be undone, costs nothing and reaches nobody else starts on By itself. One with
no way back stays on Ask me. The line in the project's agent rules is written after one press that shows it, since that file is the person's.

- **Down.** Two acts of a kind put back within 20 put it on Ask me, at once and in words, as record `eea49c8a` asks.
- **A dial the person set is never moved up.** When kinds that ask today should move up by themselves is for later, once one of them has a record to go by.
- **Is it better?** Two numbers per week, always read together: **how often the person had to press or do by hand** something of a kind Atlas knows, and **what was left lying**, such as entries behind and
  hours below the disk amount. The first alone would be best in a week when nothing was done. Beside them stand acts put back. Atlas says "better" or "worse" only when chance would explain the difference in fewer than 1 of 10 cases, the bar of the corrections spec, and "not enough yet" before.

Learning a small model from few answers was tried on the history of merges: on whether users must hear of a change it was right in 56% of the cases after 20 answers and 67% after 368,
where guessing gives 56% and our plain rule 58%. On the end of an agent's turn it reached 79% after 120. Counting per kind needs none of that and learns from the first answer.

## If a model comes

It may only sort, mark or fill in at a judge point; it raises attention and never lowers it, and it starts no act. The rule stays in place and answers beside it on
the same cases, so the two can always be compared.

| Judge point | Best plain rule | Smallest models (0.35 to 0.8 billion parameters) | 2 billion | 4 billion | Meaning search, 0.3 or 0.6 billion |
|---|---|---|---|---|---|
| 1. Asks, paused or done, from an agent's last words, Korean and English | 61% | 34 to 36% | 51% | 71% | 73% and 77%, learned from 144 answers |
| 2. The concept a change touches | 61% | 22% | 14% | not run | 45% and 33%; with the rule 67% and 53% |
| 3. The rule file a correction belongs to, said in Korean | 5% | 7 to 12% | 13% | 11% | 27% and 31%; among the first three 51% and 68% |

*The mark, fixed before any model ran:* ten points better than the best rule, and right in 90% of the half it is surest of. Points 2 and 3: nobody met it. Point 1: two did, on messages an AI
wrote for the test. The 4-billion model stands exactly on the first half of the mark (127 against 109 of 180) and well over the second (97%). It tells paused from finished very well, 58 of 60 paused
ones, and **misses the case that costs most: it knew 16 of 60 messages that ask the person, the rule 34.** The 0.6-billion meaning model with a learned head reached 77%, and 91% of the surest half. With what a
model may weigh (below), only the second is left, and it does not earn a place yet.

**What would reopen it**, an evening and no waiting, not planned now: the last messages of 100 real sessions on the owner's Mac, read there only; the owner marks asks, paused or done; the rule, Atlas's
own meaning search with a learned head and the 0.6-billion one answer the same 100. The same mark holds.

**When one passes, it comes in one press**, on the dialog that search by meaning has today:

1. The installer never carries it. Settings and the judge point offer one model, the one that fits this computer's memory and free space.
2. Before the press stand its size, maker, licence, the folder it goes to, the server it comes from and what that server learns: this computer's address, nothing of
   the person's.
3. The press downloads with pause and resume, checks the SHA-256 that is compiled in, starts the model in a process of its own and asks it one question
   with a known answer. If any step fails, Atlas says which, and everything goes on as before.
4. **It never stays in memory.** Questions gather, and the rule answers each at once. When ten wait, or at the first signal after the oldest has waited an hour, on power and with the gate open, the model starts, answers all of
   them and ends. Here starting took 1 to 4 s and ending 0.1 s, while a waiting model would hold 1.2 to 5.6 GB. On battery or a busy Mac only the rule answers.
5. One press removes it.

**What it may weigh**, set on 2026-12-25 after the owner asked for almost no cost in the background, and so after the first runs: at most 2 GB of memory at its peak and an eighth of the computer's, and ten
answers within 15 s, starting included. The 4-billion model (5.6 GB, 32 s) is out by this; the 0.6-billion meaning model (1.6 GB, 3 s) is in. Energy could not be measured here.

**No licence or policy issue, taken strictly.** In: Apache-2.0 or MIT, said by the maker's page at that revision, no gate, no terms of the maker's own. That leaves
Qwen 3.5, Granite 4 and Gemma 4 (all Apache-2.0), with llama.cpp (MIT) as the runner. Out: Kakao's Kanana, which is made for Korean and small, under a licence of its own;
Gemma 3; Ollama, whose terms for "software" need a lawyer's reading. IBM publishes its own converted files; those of Qwen 3.5 and Gemma 4 come from a third party
under the same licence. The file would come from Atlas's own release page, with licence and notice, so that no other party's terms or records are involved.
The page allows files under 2 GiB, so the 4-billion one, 2.74 GB, would lie there in two parts.

**With no model, a weak computer, no network or a wrong answer** nothing is missing: the rule answers, as in the first version. Somebody without a model gets every kind in the table above; a model would only add a mark at points 8 to 11.

## Flow

1. On the first day in a code folder the check runs by itself when the computer is free. When entries are behind, one offer stands in the list: "64 entries are older than their code. Have your agents look
   at them as they work?" The press shows the commit step and adds it. From then on nothing is asked.
2. A small mark with the state stands beside the bell in the toolbar row. It carries a number only for what needs the person.
3. When the person presses it, one sheet opens: what waits for you, what is ready for one press, and what Atlas did today, over a line of the day.
4. After hours away the sheet opens with one sentence: what waits, and how many things were done.
5. **Pause** stops everything for an hour, until tomorrow or until turned on. An act under way finishes the thing it holds.
6. In Settings › What Atlas does by itself, every kind has its dial, when it last looked and what it needs to read.

The menu bar panel shows the same list and the same Pause. Three ways were drawn in a pressable page: this quiet line, a control board with all dials, and messages in words. The board is right for deciding and wrong for
every day, so it is the Settings pane. The messages would speak dozens of times: main took 115 merges on 2026-12-25, 34 of them on code a concept cites.

## States

Website: none

| State | What the person sees | What they can do next |
|---|---|---|
| First day, nothing done yet | "Nothing needs you. Atlas is watching 3 things." | open Settings |
| Holding back | the reason and how many wait | Run now |
| Stopped itself | the kind, what repeated, when it tries again by itself | nothing needed; See why, Try now |
| No agent uses Atlas's MCP server here | "Your agents do not see the map here." The list of entries behind goes on | connect it, one press, as today |
| Could not look | "Git did not answer since 10:40", never "nothing found" | Try again |
| Windows, Linux | kinds 3 and 4 as they work today; build output says that it needs a Mac | the rest goes on |
| Largest case | 20 acts and 64 entries: rows of one kind fold into one with a count | unfold |

## Copy

Keys under `takesCare`. The Korean is drafted beside this spec, outside `docs/`.

| Key | English |
|---|---|
| `state.*` | Watching / Working / Holding back / Stopped itself / Paused / Off |
| `needsYou` / `offers` / `did` | Waiting for you / Ready for one press / Done by itself today |
| `putBack` / `madeAgain` / `noWayBack` | Put back / The next build makes it again / This cannot be undone, so Atlas always asks |
| `away` | While you were away: {waits} waiting, {did} done. |
| `dial.down` | You put this back twice, so Atlas asks again. |
| `stopped` / `back` | Stopped by itself: {thing} came back {count} times today. Tries again at {time}. / Working again since {time}. |

## Acceptance criteria

1. (new) Given a code folder opened for the first time and no schedule, the check has run within 10 minutes when the gate is free, and otherwise with the first signal that finds it free, and no document of the folder has
   changed. Given an entry behind its file, the answer of the MCP server about that file or concept names the entry and asks for it once a session; Atlas starts no agent process for it.
2. (new) Given two kinds that heed the gate due at once, the second starts after the first ended; given a busy gauge, neither starts, and both do with the first signal that finds it free. Given an hour without a signal, the loop has not run once.
3. (new) Given an act due a third time in a day that did not help twice, nothing is done and the state is Stopped itself, across a restart too; at the first signal after an hour one try is made, and when it
   works the state is Watching with no press.
4. A guard, nothing new: `Door::by_rule` still refuses to compile for an act whose output is not made again. (exists)
5. (new) Installed app started at login, no window, three agents, 10 minutes: Atlas as a whole stays within the menu bar plan's 0.5% of one core, and with the loop paused it is at most 0.1% and 5 MB less; no web page process exists.
6. (new) Given a commit that changes a cited file with its entry neither changed nor named, the commit is refused and the message names the entry; given either, it passes; a merge passes. Given 20 looks without a correction
   planted in a repository, the step asks for the sentence; given 20 more, it is off and Needs you says so once.

## Where it still falls short of "even when I do not know of it"

1. **Atlas must be running.** With the menu bar plan it goes on after its window closes; until that is built, closing the window ends it. After a restart of the Mac
   Atlas opens by itself, as the owner decided with that plan; where that is switched off, nothing is looked after until the person opens it. A Mac asleep stays unattended.
2. **One press for the commit step**, because the repository is the person's. After it nothing is asked.
3. **Entries nobody works near stay behind.** They are listed, not read, until an agent changes their code. A change that is committed past the step is only listed.
4. **Entries that are really out of date** are corrected by the agent at work as part of its change, and stand in the same pull request for the person to see.
5. **Programs left behind** always ask, since ending one cannot be undone. **Build cache** starts only after the person picks an amount, once for each repository (`7367e8e8`).
6. **An agent that waits for a permission** is shown, never answered.

## Risks

- **The list becomes one more thing to read.** It has no number for what was done, and rows of one kind fold. Criterion 6 can end it.
- **It makes Macs warm and people angry.** The owner's own worry. Hence the budget, the criterion for it, and that the loop slows itself down.
- **It makes every session a little dearer.** One commit in ten here, some 600 tokens each and one more try.
- **"Still true" said too easily** makes the map look fresher than it is. The two signs above catch it from Git. In the runs one of two entries named so was found out of date by another agent.
- **"By itself" goes wrong quietly.** Hence one list, one act at a time, the stop, and the dial that goes down by itself.

## Forecast

75% that after the first 100 looks in this repository neither sign has turned the step off. Read from Git by the daily check.

## Later

Kinds 8 to 12 are in no slice yet; each comes with the plan it names.

1. **Slice 2:** programs left behind, as an offer; and the menu bar's report. Next when slice 1 has landed and 20 acts have gone by
   without a stop nobody could explain.
2. **Slice 3:** kind 6. Next when slice 2 has landed.
3. **The judge at point 1**, if that evening is ever worth it.
4. **An engine for the Atlas repository itself.** It would share the loop, the dial, the stop and the list. It differs in what it does: it writes code, so it
   needs a paid agent, a worktree, tests as its outside judge and a person's merge. That is a bot under [bot.md](../architecture/bot.md), with a
   daily ceiling on tokens, and not this loop.

## Guesses

Twenty acts, 0.1%, 5 MB and the limits for a model are first guesses.

## Decided by the owner, 2026-12-25

1. **The agent that changes the code looks at its entry in the same change and corrects it when it is wrong.** Atlas starts no agent for it. **No test that waits for days** (19:45): think it through and start, so the commit step comes at once and shows by itself when it does not help.
2. **No policy question may remain.** So the first way, Atlas having entries read on the person's plan, was dropped.
3. **It looks after things without the person knowing**, starts with the Mac, and costs next to nothing in the background.

Rules alone and no model in the first version was recommended with this plan; the owner agreed to plain features first on the same day. No model is planned.

## Revisions

- 2026-12-27: kind 2 has its line in the menu bar's panel, before the loop is built: what was cleared, how much, when. It stays for a day, and until the panel was opened once.
- 2026-12-26: `Door::by_proof`, for a change a judge proved, is gone with the conversations that used it (slice S16, dropped).
- 2026-12-25: first draft. The same evening the owner's words on being looked after without knowing became the standard: a question after 20 right acts was dropped, and
  the loop comes back by itself after it stopped.
- 2026-12-25, 18:50: the owner asked whether the first way, Atlas having 10 entries a day read on the person's plan, had a policy question. It had one, so it was dropped for kind 4 as it stands.
- 2026-12-25, 18:47: the owner decided that the agent at work corrects the entry too.
- 2026-12-25, 19:45: the owner ruled out the five-day trial. Twelve changes by agents took its place the same evening. The line in the agent rules became a step before the commit, with signs read from Git that tighten it or turn it off.
- 2026-12-25, 20:00: the loop's clock went out, to agree with *Atlas at rest* and the owner's word that the background costs almost nothing. It moves on signals only, and what they miss is listed.
- 2026-12-25, 20:50: the commit step was built for this repository (`.githooks/commit-msg-map.mjs`, `pnpm map:looks`). Four reviews changed three things: a commit counts as one look however many entries it
  meets; a commit that cannot wait says `not read: <slug>`, which counts for neither sign; and the step is turned off by a file a reviewer sees, not in silence.
