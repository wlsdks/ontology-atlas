---
title: Workarounds on the map (weeds lens), first slice
doc_type: spec
status: draft
area: map
date: 2026-12-19
decisions: [ba95a928-0f7f-40d1-bca4-d2818d51c997]
---

# Workarounds on the map (weeds lens), first slice

**In one minute.** On the Flat map, one press shows where code puts a problem off instead of
fixing its cause (on screen *workarounds*; the team says weeds), the worst five places numbered,
what grew in eight weeks, and a 12-week replay. One more press hands the most copied shape to the
person's coding agent in its own worktree; when the result returns, the count falls, the fixed
lines are struck through, and the check that keeps them out is named. The lens itself reads only.
Direction A, chosen by the owner on 2026-12-19.

## Person and moment

- **Who** (core person, decision 1c8b10e1): a developer who hands changes to Claude Code or Codex
  and wants to see the project's structure fast. **Scene**: Monday, after a week of agent sessions
  merged into `main`; they open the map to learn where agent-written code keeps deferring problems,
  which place is worst, and to hand it to an agent without writing a prompt.
- **Owner** (2026-12-19, translated): "Where the weeds are, which features' verification is weak,
  and where we can hand over: nobody can see this, and it really matters. Make how we show it fun
  from our side, because users must want to keep using it. The user should only need one press.
  Keep improving it through experiments."
- **Remembered for**: "Atlas showed me where my agents' code rots, and I watched it shrink."
  **Observed**: the owner's words, the audit and four mockups; nobody has used a lens (criterion 1).
- **First visit**: the chip, the lens's one line, a folded "How workarounds are counted". **Every
  day**: `W` toggles the lens, `1`-`5` select ranked places, `?lens=workarounds` links it, and the
  chip shows the change and waiting fixes. The keys live only in the shortcut sheet.

## Today

- 349 raw timer calls in 210 non-test files of `src/`; 157 defer a root cause (P1 36 state set a
  tick later, P2 14 wait for layout, P3 89 focus or scroll later, P4 9 wait for another store, P5 9
  other), 3 unsure (timer audit, 2026-12-19, session scratchpad; its labels become the fixture of
  criterion 2). `docs/specs/2026-12-19-agents-verify-facts.md:189` records the same.
- 61 `eslint-disable` comments in non-test `src/` (grep, 2026-12-19): 24 `exhaustive-deps`, 23
  `no-restricted-syntax` ("hand-built tabs not yet moved to TabBar"), 5 `set-state-in-effect`,
  which `eslint.config.mjs:688` keeps at warn; no rule covers raw timers. Total by this spec: 218.
- The mockups count raw calls (346), not shapes: `src/views/change-briefing` holds 37 P3 of 38
  calls, `src/views/work-status` 1 P2 of 10 (its mocked "20" is not a workaround count).
- Every concept with code names one `path` file, never a folder (32 of 33 capabilities, 48 of 48
  elements; `docs/ontology/capabilities/library-workspace.md:10`). By the folder rule below about
  50 of the 157 fall under a concept and 107 outside (estimate from the audit and the paths).
- The map's top row has one analysis chip (`docs/features/map/README.md:21-42`). The View menu
  offers Flat, Hex and Neural (`src/widgets/search-hint/ui/View3dMenu.tsx:28`; Hex returned on
  2026-12-17 with five numbered "check first" tiles, decision 0b5c2103), the Recent lens (`:60-61`)
  and a growth Replay only Flat draws (`:241-242`). `src/shared/lib/render-timing/use-count-up.ts`
  counts to a target.
- An agent write applies without a card only for in-folder Markdown with undo ready; code edits
  and commands wait on cards (`docs/features/map/agent-panel.md:150`). Nothing in `src/` or
  `src-tauri/` creates a worktree ("a new worktree on a press" is Later 10 of
  `docs/specs/2026-12-01-workshop-terminals.md:1255`).
- The direction put weeds last (`docs/specs/2026-12-19-agents-verify-facts.md:247`), after this
  repository's foundation (`:236`); choosing A makes the lens how slice 2's fixes are started.

## Patterns that already worked

| Pattern | Mechanism, why it worked | How it fails | Atlas borrows |
|---|---|---|---|
| GitHub contribution graph ([docs](https://docs.github.com/en/account-and-profile/how-tos/contribution-settings/viewing-contributions-on-your-profile)) | a year as equal cells; change reads at a glance, a cell opens its day | streak anxiety, empty commits to fill cells | equal weekly cells, a cell opens its week; no streak, no goal |
| Coverage sunburst ([Codecov](https://docs.codecov.com/docs/graphs)) | the measure painted on the code's own structure | assertion-free tests raise coverage; red everywhere stops meaning | counts on reviewed concepts; a fix counts only if its check fails on the old code |
| Lighthouse opportunities ([web.dev](https://web.dev/articles/discover-performance-opportunities-with-lighthouse)) | fixes ranked by what each saves; re-audit after one fix | chasing the score | rank by amount, one fix at a time, recount and show before and after |
| Time-lapse ([Gource](https://raw.githubusercontent.com/acaudwell/Gource/master/README.md)); burndown (assumption: common practice) | compressed weeks make slow change visible; a falling line rewards work | spectacle with no decision | a replay that ends on the week that grew most, selected |

Inside Atlas, Hex's numbered "check first" five (0b5c2103, not yet proven) gives the ranking.
New in the combination: counts sit on reviewed meaning, code outside every concept is its own
place, and "fixed" needs a check run by someone other than the fixer.

## Problem and alternatives

**Problem.** Agents copy whatever the codebase holds; 218 deferrals and switched-off checks exist
here and nothing shows where they gather or grow, so nobody fixes the shape copied most. Showing
them treats the symptom; the cause is a missing check, so the press asks for the root cause plus a
check, and a removal without one does not count.

**Ranking of the owner's three.** (1) Workarounds: measured from files alone, no vault contract,
and each fix adds a check that feeds the others. (2) Verification depth: needs claims to carry
checks (direction slice 4). (3) Hand over: needs depth, a trend and correction history, none
recorded yet.

| Option | Value | Usability | Feasibility | Local-first | Verdict |
|---|---|---|---|---|---|
| Status quo: grep or an audit session | none until asked | a 349-row table | free | yes | lost: nobody sees growth |
| Lint rule only (direction slice 2) | stops new ones | invisible | small | yes | kept as what a fix adds |
| Per-capability table in Harness (mock C) | full numbers | no place on the structure | small | yes | lost; kept as the lens's ranked list |
| Hex board for workarounds | area reads proportion | amber already means "code changed" there | medium | yes | lost: one view, one meaning |
| **Lens on Flat (mock A)** | place, growth and fix in one loop | one press in, one to fix | Rust counting, worktree start | yes | **chosen** |

The mocked switch (Map / Weeds / Verification depth / Hand over) waits for a second lens: three
disabled entries would teach nothing and take space.

## First slice

1. **The count** (Rust): each TypeScript and JavaScript file classified, attributed to a
   capability, and 12 weekly totals from local Git history.
2. **The lens** on Flat: chip entry, ranked five on the map and in a list with off-map folders, the
   selected place's inspector at the right inset, the strip with replay.
3. **The fix loop**: one press, a worktree, the fixing turn, Atlas's recount, an independent check
   run, the before/after result, Discard.

**Definitions.** A *workaround* is a raw `setTimeout`, `requestAnimationFrame`, `queueMicrotask` or
`requestIdleCallback` whose callback focuses or scrolls, only sets state, reads layout, hops
between store writes, or reschedules itself with a counter; or an `eslint-disable` comment.
Animation loops, delays bound to a named constant and calls inside the shared timing folders do not
count; a helper outside those folders wrapping such a call counts at each caller. A file belongs
to the capability whose `path`, or a contained element's `path`, shares its slice folder
(`src/<layer>/<name>/`, `src/shared/<segment>/<name>/`, `src-tauri/crates/<name>/`, else the
path's folder); deepest match, then name order; none means off the map. A workaround is *fixed*
when it is gone, the change adds no raw timer or disable outside the shared folders, and a check
the change adds fails on the old commit and passes on the new, run by a fresh conversation Atlas
briefs, never the one that made the fix.

## Flow

1. When the person opens the map of a folder in a Git repository, Atlas counts in the background;
   the chip reads `chip` · `chipChange` ("218 workarounds · +23 in 8 weeks").
2. When they press the chip, `W` or View › `viewMenuRow`, the lens opens: concepts with none dim,
   counted capabilities show their count by their name, the top five (mapped and off-map ranked
   together) carry 1-5 in warning amber, the camera fits mapped ones out of view, the left inset
   lists the five, and the strip runs along the bottom.
3. When they select a place (press or `1`-`5`), the inspector shows its count and the count eight
   weeks ago, the most copied shapes with one real line and `file:line`, the files, `countsWhen`,
   and `fix` with `fixScope` beneath.
4. When they press `fix`, Atlas creates a worktree on a new branch from the checked-out commit and
   opens the agent dock there with its brief sent (the places; change what makes the wait
   necessary; a helper is not a fix; add a check that fails on the old code): `run.working`,
   `run.meanwhile`. Edits and commands there apply without a card (decision ba95a928).
5. When the turn ends, Atlas recounts the worktree; a fresh conversation runs the changed checks
   on the base and on the fix (`run.checking`).
6. When all three conditions hold: `result.fixed`, `result.beforeAfter` with the old number struck
   through, the fixed lines struck through in place, `result.checkHeld`, `result.waitingMerge`;
   the concept's count steps down once on the map; this week's cell shows `strip.fixed` outlined.
7. When the agent is wrong (wrapped the timer, added one, or its check passes on the old code
   too), nothing counts: `result.newWorkaround`, `result.checkPassesOld` or `result.noCheck`, and
   `result.sendBack` sends that sentence to the same conversation.
8. When the fixed lines leave the checked-out files (merge, squash or rebase), the count settles,
   the week's cell reads `result.merged`, and `result.removeWorktree` is offered.
9. When they press `strip.replay`, counts and ranks step through 12 weeks at about 0.8 s each; any
   press stops it; it ends on the week that grew most, selected. Reduced motion: arrow keys step.
10. When they select an off-map row, `putOnMap` sends a mapping request for that folder to the
    open folder's agent under today's Markdown rule.

## States

| State | Website | macOS app |
|---|---|---|
| No folder open | Out of scope: the website opens no folder | Out of scope: first run has no map |
| Not in a Git repository | Out of scope: no repository | no chip; `W` shows `empty.noRepository` and `back` |
| No TypeScript or JavaScript | Out of scope: no repository | no chip; `W` shows `empty.noLanguage` |
| Counting (about 2,800 files × 12 weeks) | Out of scope: no repository | `chipCounting` ("week 5 of 12"); this week's counts show once ready; the map stays usable |
| No workarounds | Out of scope: no repository | `chip` with 0; `empty.none`; strip shown |
| Some or many (largest measured: 218 in 2,823 files) | Out of scope: no repository | ranked five, list, counts, strip; `offMapShare` when any are off the map |
| Mostly off the map (107 of 157 here) | Out of scope: no repository | off-map rows rank with mapped ones: `offMapRow`, `offMapHint`, `putOnMap` |
| Some files unreadable | Out of scope: no repository | counted without them; `empty.unreadable` |
| No agent ready | Out of scope: app-only | `fixNeedsAgent`, `setUpAgent` opens Agents › Chat agents |
| A fix already runs for this concept | Out of scope: app-only | `fixAlreadyRunning`; other concepts can start |
| Agent working / checking | Out of scope: app-only | `run.working` with minutes, `run.meanwhile`, `run.stop` / `run.checking` |
| Fixed, waiting to merge | Out of scope: app-only | `result.fixed`, `result.beforeAfter`, struck lines, `result.checkHeld`, `result.waitingMerge`, `result.seeChange`, `result.discard`; chip adds `chipFixWaiting` |
| Merged | Out of scope: app-only | `result.merged`, `result.removeWorktree` |
| Not counted | Out of scope: app-only | `result.noCheck`, `result.checkPassesOld`, `result.newWorkaround` or `result.notRun`; `result.sendBack`, `result.discard` |
| Stopped / failed to start | Out of scope: app-only | `result.stopped`, worktree kept / `result.startFailed`, `result.openAgents` |
| Worktree moved or deleted | Out of scope: app-only | `result.worktreeGone`; nothing else deleted |
| Replay | Out of scope: no repository | `strip.stop`; `strip.shortHistory` under 12 weeks |
| `?lens=workarounds` on the website | the app-only page (`appOnly.title`, `appOnly.body`, `appOnly.download`) | n/a |

## Copy

Keys go under `topology.workarounds.` in `messages/{en,ko,ja,zh}/topology.json` with the build
slice (the catalogue test requires the same keys in every locale; the drafted catalogue lands with
the code that uses it).

| Key | Where | English |
|---|---|---|
| `chip`, `chipChange` | map top row | "{count} workarounds" · "+{amount} in 8 weeks" / "−{amount} in 8 weeks" / "same as 8 weeks ago" |
| `chipFixWaiting`, `chipCounting`, `chipLabel` | chip | "{count} fixes waiting to merge"; "Counting workarounds · week {week} of 12"; "Workarounds in the code: {count}. Press to see where they are on the map." |
| `viewMenuRow`, `viewMenuHint`, `shortcut` | View menu, shortcut sheet | "Show workarounds"; "Code that puts a problem off, on the concepts that own it"; "Show or hide workarounds" |
| `title`, `oneLine`, `back`, `offMapShare` | lens header | "Workarounds"; "Code that puts a problem off instead of fixing its cause, placed on the concepts that own it."; "Back to the map"; "{offMap} of {total} are in folders no concept covers." |
| `howTitle`, `howBody` | header fold | "How workarounds are counted"; "Counted: focus or state set a frame or a tick later, a wait for layout, a wait for another store, a retry over frames, and a lint rule turned off. Not counted: animation loops, delays with a name, and the shared timing helpers. A file belongs to the concept whose code sits in the same folder. Atlas reads the files and Git history on this computer and sends nothing." |
| `listTitle`, `rowGrowth`, `offMapRow`, `offMapHint` | list, inspector | "Most workarounds"; "+{count} in 8 weeks"; "Not on the map: {folder}"; "No concept covers this folder, so nothing says what its code should not do." |
| `putOnMap`, `putOnMapScope` | off-map inspector | "Put this folder on the map"; "Asks {agent} to write concepts for {folder}. They appear on the map as they are written, and you can undo them." |
| `mostCopied`, `shapeCount`, `files` | inspector | "Most copied"; "{count} places"; "Files" |
| `shape.*` | inspector rows | "Focus moved a frame later", "State set a tick later", "Waits for layout", "Waits for another store", "Retries over frames", "Lint rule turned off: {rule}" |
| `countsWhen` | inspector | "A fix counts when the cause changes and a new check fails on the old code and passes on the new. Moving the timer into a helper still counts as a workaround." |
| `fix`, `fixScope` | inspector | "Have the root cause fixed"; "{agent} works in a new worktree, {branch}. Your checkout stays as it is and nothing merges by itself. What {agent} reads goes to {provider}." |
| `fixNeedsAgent`, `setUpAgent`, `fixAlreadyRunning` | inspector | "Fixing needs Claude Code or Codex in this app."; "Set up an agent"; "A fix for this concept is already running." |
| `run.working`, `run.meanwhile`, `run.checking`, `run.stop` | inspector | "{agent} is fixing “{shape}” in {branch} · {minutes} min"; "You can keep using the map. The result comes back here."; "Checking the fix: running {check} on the old code, then on the new."; "Stop" |
| `result.fixed`, `result.beforeAfter`, `result.checkHeld` | result | "{count} workarounds gone"; "{before} → {after}"; "{check} failed on the old code and passed on the new." |
| `result.waitingMerge`, `result.merged` | result, strip | "In {branch}, not merged yet. The map's count changes when it is merged."; "Merged: {count} fewer this week" |
| `result.seeChange`, `result.discard`, `result.discardConfirm`, `result.discardYes` | result, confirmation | "See the change"; "Discard the fix"; "Delete the worktree {path} and the branch {branch}? What the agent changed there is lost. Your checkout is not touched."; "Delete worktree and branch" |
| `result.removeWorktree`, `result.removeConfirm` | after merge | "Remove the worktree"; "Delete the worktree {path}? Its branch is already merged." |
| `result.noCheck`, `result.checkPassesOld`, `result.newWorkaround`, `result.notRun`, `result.sendBack` | not counted | "Not counted: the change adds no check, so the workaround can come back."; "Not counted: {check} passes on the old code too, so it would not catch the workaround."; "Not counted: the change adds {count} workarounds, first “{shape}” in {file}."; "Not counted yet: the check did not run on both versions. {reason}"; "Send this back to {agent}" |
| `result.stopped`, `result.startFailed`, `result.openAgents`, `result.worktreeGone` | failures | "The agent stopped before finishing. {branch} keeps what it changed."; "{agent} did not start: {reason}. The new worktree held no change and was removed."; "Open Agents"; "The worktree {path} is no longer there, so this fix cannot be checked. The branch {branch} is kept if it still exists." |
| `empty.none`, `empty.noRepository`, `empty.noLanguage`, `empty.unreadable` | lens body | "No workarounds in {files} files. Animation loops and named delays are not counted."; "This folder is not inside a Git repository, so there is no code or history to count."; "Workarounds are counted in TypeScript and JavaScript for now, and this repository has neither."; "Left out of the count: {count} files that could not be read." |
| `strip.*` | strip | "Workarounds per week"; "Replay 12 weeks"; "Stop the replay"; "Week of {date}: {count} workarounds"; "−{count} fixed"; "The history starts {date}, so fewer than 12 weeks are shown."; "Past weeks are counted with today's concepts." |

The agent briefs are Atlas's own text, shown as the conversation's first message. *Workaround* is
the developer's own word for `setTimeout(0)`; *weeds* would need explaining. Reverse by changing
the catalogue values only.

## Edge cases

- **Zero** `empty.none`; **one** rank 1 alone; **largest measured** 218 in 2,823 files, 1,334
  first-parent commits in 12 weeks, of which 12 snapshots are read. **First run**: counting state.
- **Hangul** names show as written; no text field. **Moved** repository: recount on the folder
  watch. **Two at once**: one fix per concept. **Offline**: counting works; an unreachable
  provider is `result.startFailed`. **New concepts** count in past weeks (`strip.countedWith`).

## Out of scope

- Verification depth and Hand over lenses (mocks B, C): need the vault contract and history first.
- Languages beyond TypeScript and JavaScript: one classifier proven first.
- Merging the fix for the person: reaching `main` stays their act.
- Dismissing a counted line by hand: naming the delay is the better fix, and a dismissal list would
  be a second store.
- Storing lens visits: measured in walks until a decision allows a local counter.
- Streaks, scores, celebration marks, Moru per fix (the design review's cuts).

## Acceptance criteria

1. Given the installed app on this repository, when the owner walks chip, lens, fix and result,
   then captures show each step, and a first-time reader shown a five-second still of the lens
   names the worst mapped place; fails if they name one outside the five. (Installed-app walk.)
2. Given the audit's 349 labelled calls as a fixture, when Rust classifies them, then workaround
   versus not agrees with precision ≥ 0.90 and recall ≥ 0.80, disagreements listed. (Rust test.)
3. Given `requestAnimationFrame(() => el.focus())` moved into a local `focusLater()` helper, the
   count is unchanged; given a removal with no new check, the result is `result.noCheck`. (Rust test.)
4. Given this repository at a pinned commit, `src/views/change-briefing` ranks as an off-map row
   with 37 and `library-workspace` holds the workarounds of `src/views/library/`. (Rust test.)
5. Given the lens is entered, the five ranks show on the canvas and in the list in one order,
   uncounted concepts dim, every mapped top-five mark is in view, and no file in the folder
   changes. (`tests/e2e/map-workarounds-lens.spec.ts`.)
6. Given an agent is ready, one press on `fix` leaves a worktree and branch, the dock running
   Atlas's brief there, and the checkout's `git status` unchanged; `result.discard` after
   confirmation removes both. (Installed-app walk.)
7. Given a fix whose check fails on the old commit and passes on the new, the inspector shows
   before → after, struck lines and `result.checkHeld`, the map count steps down once (reduced
   motion swaps) and the strip shows `strip.fixed`; given a check that passes on both, no count
   changes and `result.checkPassesOld` shows. The recovery proof. (e2e with a fixture result, one
   installed-app run.)
8. Given 12 weeks of history, each strip total equals the classifier on that week's last
   first-parent commit, the first count ends within 20 s on the owner's Mac with progress shown,
   and replay stops on any press. (Rust test, timed walk.)

## Risks

1. **Counts people do not trust**: a necessary delay called a workaround, and the lens dismissed.
   In this slice: criterion 2 against the audit, `howBody` on screen, a named constant exempts.
2. **The map looks empty**: about two thirds sit outside every concept here. In this slice:
   off-map rows rank with mapped ones, `offMapShare` says the share, `putOnMap` makes them places.
3. **The fix loop costs too much**: cards per command, minutes and spend stop a second press. In
   this slice: the brief targets the most copied shape at its root, so one run removes many; the
   commands inside the fix worktree need no card (decision ba95a928). Probe: cards and minutes
   per fix.

## Experiment plan

Every measure comes from Git or the conversation already on this computer; nothing is sent.
Each two-week window changes one thing and its result goes into Revisions.

- **Measures**: workarounds per week and regrowth of a fixed shape (weekly counts); presses (fix
  branches Atlas made); counted, not counted by reason, discarded (recounts); kept, meaning fixed
  lines still absent four weeks after merge; minutes and cards per fix (the conversation); return
  visits (the owner's walk notes in the pull request until a counter is decided).
- **E1** numbered five against counts only: share of presses on ranks 1-5. **E2** the brief naming
  the root-cause primitive against not: counted ÷ pressed. **E3** the chip's weekly change against
  the eight-week change: presses the following week. Stop any experiment that lowers kept fixes.

## Later

1. Verification depth lens, once claims carry checks (direction slice 4).
2. Hand over lens (mock B), once depth, trend and correction history exist.
3. More languages, when a second repository asks.
4. A local visit counter, when walks show return visits matter and a decision allows it.

## Owner answer

Inside the worktree Atlas makes for one fix, edits and commands (tests, lint) apply without a card;
commands run sandboxed with the network denied and writes confined to the worktree. Push, merge,
anything outside the worktree and any change in the checked-out folder still ask. Deleting the
worktree is the undo. The owner answered yes on 2026-12-19 (decision ba95a928).

## Revisions

- 2026-12-19: first draft from the owner's choice of direction A, the design review's mockups and
  verdict, the lead's two corrections (worst places stand out; what disappeared is visible) and
  the 2026-12-19 timer audit.
- 2026-12-19: the owner answered yes; commands in the fix worktree run without a card, sandboxed
  (decision ba95a928).
