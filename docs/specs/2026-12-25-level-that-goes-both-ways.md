---
title: "Level and abilities that go up and down"
doc_type: spec
status: draft
area: product
date: 2026-12-25
decisions: [889161ed-45bc-4f5a-86c2-c0431cccdec0]
---

# Level and abilities that go up and down

## Decision

**Test first for a day, then build two abilities and one level.** Yes, it is possible: Git already holds the evidence for one ability and Improve's numbers most likely for a second. What builds up is a record of judged work, which never shrinks. What moves, both ways, is how well the recent work went. This spec is mostly the rules, because they are what the owner asked for. The owner decided all four of its questions on 2026-12-25 (*What the owner decided*); building waits for the test, which has no date yet.

| Asked for (the owner, 2026-12-25) | Where it went |
|---|---|
| Something like a score for agentic coding; building more through Atlas builds something up, like a reward | *What builds up*, *What a level gives* |
| The conditions and the scoring system are what matters | *The rules*, tried on this repository's own history |
| It need not grow; used badly, the level or an ability falls | Every ability moves both ways, by the same rule |
| Whose level it is | One for each project, in *What the owner decided* |

## Person and moment

A developer who hands changes to Claude Code (decision `1c8b10e1`), a few weeks in, asking: am I getting better at this, and what am I doing wrong? *Request*, twice on 2026-12-25. **No episode found** of anyone looking for such a figure. No policy brief was read and the planner's three places were not walked. Remembered for: *it told me my merges had stopped holding, and which ones.*

## Today

Read at `e38cc3686`.

- Improve judges each kept note Helped, No change or Worse, and shows weekly figures. It says "no score, points or streak" (`docs/features/harness.md`), as do [its spec](2026-11-27-harness-self-improvement.md) and [the weeds lens](2026-12-19-weeds-lens.md).
- **The companion game** counted what had been *made* (concepts, links, wiki pages) into experience points that only rose, and paid in gear. The owner retired it on 2026-10-02 as expendable; the record says that this "does not establish that enjoyment hypotheses failed" (`e9cdf138`). This plan counts whether finished work held, goes both ways, and pays with a reason and one safeguard less, beside the work it judges.

## Problem and alternatives

| Way | What speaks for and against it | Verdict |
|---|---|---|
| Do nothing | free; the question stays open | loses |
| Points for volume (commits, hours, tokens) | easy. A Microsoft engineer asked questions they did not need and had prototypes made to throw away, to stay up in a token ranking ([Pragmatic Engineer](https://newsletter.pragmaticengineer.com/p/the-pulse-tokenmaxxing-as-a-weird-6b2)) | loses |
| Things to collect, or Moru growing | people missed Claude Code's `/buddy` when it went ([issue](https://github.com/anthropics/claude-code/issues/45596)); it says nothing about the work, and it is what was retired | Later 4 |
| A list of what paid back (a decision used again) | closest to "grows stronger"; Atlas does not record which lines an agent used | loses today |
| A level for each place on the map, unlocking freedom there | fits v13. **Tried here:** a place with a miss among its last ten pieces missed 5.3% of the next ones, any other 5.2% | loses: the record does not carry over |
| **Abilities and a level for the project, both ways** | what the owner described; can be computed again from Git | **chosen** |

**Patterns borrowed, the mechanism only.** A golf handicap goes both ways and allows for a hard day ([USGA](https://www.usga.org/content/dam/usga/pdf/Handicap/Quick%20Reference%20Placemat%20-%20WHS-2022.pdf)). Chess ratings (Glicko) make a rest lower the *certainty*, not the rating ([overview](https://en.wikipedia.org/wiki/Glicko_rating_system)). An error budget changes what happens next and is "not intended to serve as a punishment" ([Google SRE](https://sre.google/workbook/error-budget-policy/)). Factory gives repositories five levels for the files they have ([docs](https://docs.factory.com/agent-readiness/overview)) and shows there no evidence that a higher one works better; ours judges results.

**What the research warns of.** Feedback that informs raised people's own interest (d = 0.66), feedback that controls lowered it (-0.44), and a reward that shows people they fell short lowered it most (-0.88) ([Deci, Koestner and Ryan 2001](https://www.selfdeterminationtheory.org/SDT/documents/2001_DeciKoestnerRyan.pdf)). When GitHub removed streaks, weekend work and one-commit days fell ([Moldon et al. 2021](https://arxiv.org/abs/2006.02371)). So: no streak, no praise or blame, no notice when it falls.

**The belief that would sink it:** a fall names something the person agrees was wrong. Reading only the titles of 20 of the 41 misses below, 12 were plainly a repair of that work and 8 were a change of mind or another job. **The test, before any app code:** the scripts run on the owner's Mac on two of their projects, and the owner marks 20 misses. Pass: at least 14 are right, and they would act on one. The same day sets the cut for Lean from Improve's stored numbers. Nothing leaves the Mac.

## The rules

**A piece** is what one judgment is about. For Checking it is everything that reached the main branch in one part of the code (one folder of the project) on one day: at least 10 changed lines, no tests or generated files. **A miss** is a piece that went wrong.

| Ability | Question | A miss | Evidence | State |
|---|---|---|---|---|
| **Checking** | Did merged work hold? | within 14 days, on a later day, a fix or revert replaced 5% or more of its lines | Git | tried here |
| **Lean** | Was the agent run without waste? | one of Improve's seven habits took over 10% of a session's tokens or time (cut unmeasured) | Improve's numbers, Claude Code on macOS | needs the test |
| **Map** | Is what the map says true? | a statement about changed code that a fresh agent finds wrong | nothing today | record first: ten statements a week, checked by an agent that did not write them |
| **Handing over** | Do my instructions stick? | a task where the person had to repeat a correction Atlas already keeps | nothing today | record first: [Learn from corrections](2026-12-25-learn-from-corrections.md) |

An ability without evidence is not drawn, and counts neither for nor against the level.

1. **Five steps.** By share of misses: 5 is under 3.5%, 4 under 7%, 3 under 12%, 2 under 20%, 1 the rest. More steps would pretend: with a full memory a measured 5% can be anything from 1.5% to 10%. Over their spans three public projects missed 8% (Vite, Vue) and 11% (Nuxt).
2. **The level is the lowest ability**, so it cannot be bought by doing one thing often, and it points at what to do next.
3. **Enough evidence first.** No step before 15 full pieces have been judged; 100 lines or more is a full piece, fewer count for their share.
4. **Slow to move.** A step changes when the evidence says with 80% certainty that the other side of the line is right, by one step, at most once a week and once per 10 full pieces. The same bar holds up and down. The share is (0.75 + misses) / (10 + pieces) on the faded counts; the certainty is the Beta distribution of those two counts.
5. **Old evidence fades by new work, never by time.** After 50 newer full pieces a piece counts half. A rest changes nothing; after 90 days the sheet says which day the level is from.
6. **Hard and easy work.** The 5% line does it: a 15-line piece fails by one repaired line, a 3,000-line piece by 150. A change across twelve folders is twelve pieces, so one fault costs a twelfth.
7. **Looking hard is not punished.** A repair that touches more than 8 places at once, as a walk through the whole app does, counts against nobody.
8. **The person can object.** "This was not a repair of it" strikes a miss; the sheet says how many are struck.
9. **Never counted:** commits, hours, tokens as such, messages, agents, concepts, presses of Approve, days in a row, speed, and how often the person steps in. Experienced users interrupt more, 9% of turns against 5% ([Anthropic](https://www.anthropic.com/research/measuring-agent-autonomy)).

### Tried on this repository

`origin/main` from 2026-10-01, pieces landed up to 2026-12-11 so that each had its two weeks: **1,295 pieces, 41 misses (3%).** Checking would have read, by the day the work landed (each step shows two weeks later):

| Oct 2 | Oct 23 | Nov 14 | Nov 21 | Nov 29 | Dec 9 |
|---|---|---|---|---|---|
| 5 | 4 | 3 | 4 | 5 | 4 |

The same misses in random order gave five moves or more after the first step in 3 of 200 tries, so this is more than chance. Three first tries failed and shaped the rules:

| First rule | What went wrong here | Now |
|---|---|---|
| Any repaired line is a miss | 10% of small changes and 81% of the largest failed: big work was punished | 5% of the lines: 3 to 4% at every size |
| Each merge is a piece | splitting each into one merge per file cut the misses from 11.5% to 4% | one place, one day |
| Every repair counts | two repair passes over the whole app made early December miss 16%, against 4% in late November | rule 7 |

### Worked examples

From 60 clean pieces of 80 lines, Checking stands at 5. One miss, or two in a row, moves nothing and is listed. A third in a row makes it 4. Instead, one miss in every 8 pieces makes it 4 after 25 pieces. After 72 pieces with one miss in 6 it stands at 2; clean work brings 3 after 31 pieces and 4 after 79. A new project with 18 such pieces has no step yet (14.4 of 15). A slip from 4% to 25% misses shows after 8 days at three pieces a day and 22 days at one, from 4% to 12% after 30 and 65 (medians), plus the two weeks each piece waits. At steady quality the step still moves by chance about once a year at one or three pieces a day, one to four times at ten.

### Ways to fool it

| Trick | Tried | Answer |
|---|---|---|
| Split work into many merges | no gain on the same day and place; spread over days it helps some | a task started in Atlas counts once |
| Twenty 12-line crumbs a day | same end here; in a project with two pieces a day, 2 becomes 3 | small pieces count for their share |
| Ten 100-line fillers a day | in a small project 2 becomes 5: **it works** | none; it is real work for a private figure that wins nothing |
| Not calling a repair a fix | half of them renamed: 4 becomes 5 | none; the sheet says how many fixes it saw |
| Repairing on day 15 | misses within 30 days would be 5%, within 14 are 3% | none; a longer wait makes everything slower |

So it is honest only for someone who wants to know. That is why it is never shared, compared between people or used as a condition.

## What builds up, and what a level gives

- **The record**: "1,295 pieces judged since Oct 1", with every move and its reason. It only grows. It makes the level surer, not higher.
- **A fall offers one safeguard** for what fell, such as "have a fresh agent read each piece before it is merged", as an unsent request in the chat beside the map.
- **A rise offers to take that safeguard off again.** That is the reward: less checking because the record earned it, v13's dial.

## Flow

1. When the person first opens Harness › Improve after this ships, one line says what is read and offers **Work out my level**. Nothing is computed before the press.
2. When they press it, Atlas reads the main branch's history on this computer and shows the sheet: level, abilities, the line of moves.
3. When an ability moved, its row opens on the pieces that moved it: place, day, what was merged, what repaired it, both links into Review.
4. When a miss is wrong, they press **Not a repair of it**. The step is worked out again at once.
5. When they press the offer, the request stands in the chat, unsent.
6. When a repair lands, its piece is listed under "Not counted yet" with the day it will be. Nothing falls earlier, because clean pieces wait as long.
7. When the model, the harness version or the rules change, the line of moves carries a mark. New rules recompute the whole history and say so.

```
 Level 4                        1,295 pieces judged since Oct 1
 Checking   ■ ■ ■ ■ □   4   was 5 until Dec 9          why
 Lean       ■ ■ ■ ■ ■   5
 Next: have a fresh agent read each piece before merging   [Put it in the chat]
```

## States

| State (Website: none) | What the person sees | What they can do next |
|---|---|---|
| Empty: too few pieces | `few` with the count, no step | work on |
| Loading; Git cannot be read | `reading`, the rest of Improve works; the reason, over the last sheet with its day | leave the page; try again |
| Partial: one ability has evidence; a clone cut short; under 5% of the last 100 titles say fix | that ability and no level; `cut`; `noFixes`: Checking is not drawn | fetch the rest |
| Largest real case | 1,295 pieces; the last 20 misses, the rest behind one press | |

## Copy

Keys under `harnessImprove.level`; the Korean is drafted beside this spec. Words are provisional until a picture is picked.

| Key | English |
|---|---|
| `start`, `reads` | Work out my level / Atlas reads this project's Git history and Improve's numbers on this computer. Nothing is sent. |
| `level` / `record` | Level {level} / {count} pieces judged since {date} |
| `checking` / `checking.line` | Checking / {held} of your last {count} merged pieces held for two weeks |
| `lean` / `lean.line` | Lean / {held} of your last {count} sessions ran without a costly habit |
| `down` / `up` / `strike` | Was {step} until {date} / {step} since {date} / Not a repair of it |
| `offerGuard` / `offerRelease` | Have a fresh agent read each piece before merging / {count} pieces held. You can stop the extra reading. |
| `reading` / `waiting` / `few` | Reading the history / Not counted yet, {date} / {count} of 15 pieces. A step needs that many. |
| `noFixes` / `cut` | The commit titles do not say which changes are fixes, so Atlas cannot tell what held. / This copy holds only part of the history. |

## Out of scope

- What the other plans hold. [Several projects](2026-12-25-several-projects-at-once.md) says what a project is and leaves the level to this spec: levels of several projects may stand side by side and are never added up. [Harness versions](2026-12-25-harness-versions.md) gives the marks in step 7 and must not read a level as "v2 is better": it is far too coarse.
- A leaderboard, sharing or a team view; a level for an agent or a model; a level of the map's places (it did not predict anything here). Changing permissions by level. A celebration, a sound, a notice or a count on the rail.

## Acceptance criteria

1. (new) Given `origin/main` at `e38cc3686` cut at 2026-10-01, the Rust count gives 1,295 pieces, 41 misses and the six steps above.
2. (new) Given one merge and the same change as ten merges on that day, the sheet is the same.
3. (new) Given 60 clean pieces, two misses move nothing and a third moves one step; given 90 days without work, no step moves.
4. (new) Given a struck miss, the step is what it would be without it, and `git status` in the project is unchanged.
5. The owner opens the reasons of the first fall on their Mac and says for each miss whether it is right. Under 14 of 20: Checking is taken out.

## Risks

- **It feels like a grade.** Hence no notice, no words of praise or blame, and nothing drawn before the press. The figure of -0.88 above is the strongest argument against the whole plan.
- **People stop repairing to keep a step.** If the share of merges titled fix falls by a third in the eight weeks after release, remove the level and keep the list of misses.
- **It speaks two weeks late.** The list under "Not counted yet" shows a repair at once; the step waits, because counting misses before clean pieces would always fall first.
- **It measures the taste of the week.** 8 of 20 misses were not faults. Striking and the test are the answer; a stricter rule was tried (a repair of at most 3 places) and left 21 misses.

## Forecast

55% that the test passes. If it does, 45% that the owner still opens the sheet unasked in the fourth week after release; the lead asks. If not, remove it.

## Later

1. **Map**, once the owner allows ten checked statements a week. Counting touched documents is no substitute: 48% were touched in two weeks, which proves nothing about truth. 2. **Handing over**, when corrections are kept. 3. Codex sessions in Lean. 4. Moru on a rise, if the picture round wants it.

## Guesses

"Fix" and "revert" at the start of a title mark a repair; a repair that only adds lines is not seen. In a shared repository only pieces the person authored count. Strikes are the one thing kept that Git does not hold, so the build brings a decision record for keeping them in app data. Once the test passes, "no score" in the two specs and `docs/features/harness.md` becomes "no points, no streaks, no score of files or places".

## What the owner decided

Asked and answered on 2026-12-25, all four as recommended (record `889161ed`). It settles the plan, not the start of building.

1. **A level only suggests.** It offers a safeguard or its removal and never changes a permission by itself.
2. **The level follows the lowest ability**, not the average, which falls less often and hides what to do.
3. **If the test on the Mac passes, levels alone are allowed.** Points, streaks and rankings stay ruled out.
4. **Each project has its own level.** It says where to look, and a new project starts with none. One level for the person would feel more like one's own, but it would move when the mix of projects changes and nothing else did.

## Owner question

None.

## Revisions

- 2026-12-25: first draft; the owner then decided its four open questions as recommended, three at first and whose level it is later that day.
