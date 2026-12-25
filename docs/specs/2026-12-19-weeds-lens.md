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
Direction A, chosen by the owner on 2026-12-19. On this repository the cleanups of 2026-12-19/20
leave few: here the lens mostly shows the fall over 12 weeks, so the calm state and the replay
carry the first impression.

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

- At the audit's commit: 349 raw timer calls in 210 non-test files of `src/`; 157 defer a root
  cause (P1 36 state a tick later, P2 14 wait for layout, P3 89 focus or scroll later, P4 9 wait
  for another store, P5 9 other), 3 unsure (timer audit, 2026-12-19, session scratchpad; its
  labels become criterion 2's fixture). `docs/specs/2026-12-19-agents-verify-facts.md:189`.
- On `main` 03996fa6cf (grep, 2026-12-20, non-test `src/`, 2,871 files): 246 raw timer calls in
  166 files; 62 `eslint-disable` (26 `exhaustive-deps`, 23 `no-restricted-syntax` for hand-built
  tabs, 6 `set-state-in-effect`, which `eslint.config.mjs:710` keeps at warn); 65 one-line
  `.catch(() => null|undefined|{})`; no empty `catch {}` (3 grep hits are text inside a string,
  `src/i18n/boot-script.ts:39`). No lint rule forbids raw timers or swallowed catches.
- In flight (2026-12-20): `refactor/failures-3-a` leaves 0 swallowed catches and adds a
  `no-restricted-syntax` rule for them whose escape is a disable with a reason (its
  `eslint.config.mjs` diff); `refactor/timers-3` leaves 61 raw calls outside
  `src/shared/lib/scheduling/` and moves the rest into its helpers, some still setting state or
  scrolling a frame later (`nextFrame(() => setDrawn(true))`,
  `src/views/organization/ui/chart/ChartLineOverlay.tsx:46` on that branch).
- The mockups count raw calls (346), not shapes: `src/views/change-briefing` holds 37 P3 of 38
  calls, `src/views/work-status` 1 P2 of 10 (its mocked "20" is not a workaround count).
- Every concept with code names one `path` file, never a folder (32 of 33 capabilities, 48 of 48
  elements; `docs/ontology/capabilities/library-workspace.md:10`). By the folder rule below about
  50 of the 157 fall under a concept and 107 outside (estimate from the audit and the paths).
- The map's top row has one analysis chip (`docs/features/map/README.md:21-43`). The View menu
  offers Flat, Hex and Neural (`src/widgets/search-hint/ui/View3dMenu.tsx:28`; Hex returned on
  2026-12-17 with five numbered "check first" tiles, decision 0b5c2103), the Recent lens (`:61`)
  and a growth Replay only Flat draws (`:232`). `src/shared/lib/render-timing/use-count-up.ts`
  counts to a target.
- An agent write applies without a card only for in-folder Markdown with undo ready; code edits
  and commands wait on cards (`docs/features/map/agent-panel.md:155`). Nothing in `src/` or
  `src-tauri/` creates a worktree ("a new worktree on a press" is Later 10 of
  `docs/specs/2026-12-01-workshop-terminals.md:1255`).
- The direction put weeds last (`docs/specs/2026-12-19-agents-verify-facts.md:223`), after this
  repository's foundation (`:236`), and names the lens beside depth (`:240`).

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

**Problem.** Agents copy whatever the codebase holds; deferrals, swallowed failures and
switched-off checks gather and grow where nobody looks, so nobody fixes the shape copied most.
Here two cleanup rounds removed most by hand (Today); the lens makes the next regrowth visible
without another audit. Showing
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

**Definitions.** A *workaround* is one of eight shapes: a `setTimeout`, `requestAnimationFrame`,
`queueMicrotask` or `requestIdleCallback` whose callback focuses or scrolls (`focusLater`), only
sets state (`stateLater`), reads layout (`waitLayout`), hops between store writes (`waitStore`) or
reschedules itself with a counter (`retryFrames`); a `.catch(() => null|undefined|{})`
(`swallowed`); an empty `catch {}` with no comment (`emptyCatch`); an `eslint-disable` comment
(`lintOff`). One source line counts once: a disable naming the rule that forbids the shape on its
next line counts as that shape, not also as `lintOff`. Animation loops, tweens, delays bound to a
named constant and the bodies of the shared timing helpers (`src/shared/lib/scheduling/`,
`src/shared/lib/render-timing/`) do not count; a call to such a helper (`nextFrame`, `afterPaint`)
is classified by its callback like a raw call, and a helper outside them counts at each caller.
Test files (a file name with a `test` or `spec` part, or a file under `tests/` or `__tests__/`) are
not counted; the same rule names a fix's added checks.
A file a program generated (by its name or banner) is not counted either.
A file belongs to the capability whose `path`, or the `path` of an element it alone contains, shares
its slice folder (`src/<layer>/<name>/`, `src/shared/<segment>/<name>/`, also inside a monorepo's
package, `src-tauri/crates/<name>/`, else the path's folder). A `path` straight in `src/`, a layer
or a shared segment speaks for that file alone. The file's own name wins, then the closest folder,
then name order; none means off the map. A shared element counts for itself. A workaround
is *fixed* when it is gone, the change adds no workaround, and a check the change adds (a test
file, or a lint rule with its config) fails on the old commit and passes on the new, run by a
fresh conversation Atlas briefs, never the one that made the fix.

## Flow

1. When the person opens the map of a folder in a Git repository, Atlas counts in the background;
   the chip reads `chip` · `chipChange` ("218 workarounds · +23 in 8 weeks" at the audit's
   commit).
2. When they press the chip, `W` or View › `viewMenuRow`, the lens opens, switching Hex or Neural
   to Flat, the only view that draws it (`?lens=workarounds` beside `view=flat`): concepts with
   none dim, counted capabilities show their count by their name, the top five (mapped and
   off-map ranked together) carry 1-5 in warning amber, the camera fits mapped ones out of view,
   the left inset lists the five, and the strip runs along the bottom.
3. When they select a place (press or `1`-`5`), the inspector shows its count and the count eight
   weeks ago, the most copied shapes with one real line and `file:line`, the files, `countsWhen`,
   and `fix` with `fixScope` beneath, always shown: the branch name is derived
   (`atlas/fix-<shape>-<place>`), and the sentence saying what goes to the provider never drops.
4. When they press `fix`, Atlas creates a worktree in its own data folder
   (`fix-worktrees/<repo>-<hash>/`, so the checkout's folder and its parent are untouched) on a new
   branch `atlas/fix-<shape>-<place>` from the checked-out commit, and opens the agent dock there
   with its brief sent (the places; change what makes the wait necessary; a helper is not a fix;
   add a check that fails on the old code): `run.working`, `run.meanwhile`. Edits inside it apply
   without a card (decision ba95a928); commands run in the agent's own sandbox without one where
   Atlas can start the adapter that way, and otherwise ask (decision 4b41d75f).
5. When the turn ends, Atlas recounts the worktree; a fresh conversation, briefed by Atlas, runs the
   fix's added checks on a copy of the base and on the fix and reports one result line
   (`run.checking`). No line, or a malformed one, is `result.notRun` with `notRunReason.noReport`.
6. When all three conditions hold: `result.fixed`, `result.beforeAfter` with the old number struck
   through, the fixed lines struck through in place in "Most copied", `result.checkHeld`,
   `result.waitingMerge`; the map, list and inspector header keep the checked-out count until
   merge; this week's cell shows `strip.fixed` outlined.
7. When the agent is wrong (wrapped the timer, added one, removed none, added no check, or its
   check passes on the old code too or fails on the new), nothing counts: `result.newWorkaround`,
   `result.nothingRemoved`, `result.noCheck`, `result.checkPassesOld` or `result.checkFailsNew`, and
   `result.sendBack` sends that sentence to the same conversation.
8. When the fixed lines leave the checked-out files (merge, squash or rebase), the map's count, the
   list, the inspector header and this week's cell step down once (reduced motion swaps), the cell
   reads `result.merged`, and `result.removeWorktree` is offered.
9. When they press `strip.replay`, counts and ranks step through 12 weeks at about 0.8 s each; any
   press stops it; it ends on the week that changed most (here the largest fall), selected.
   Reduced motion: arrow keys step. The strip always sits at the bottom centre with the first
   week's total and date at its left and this week's (`strip.thisWeek`) at its right. With two
   ranked places or fewer it is the lens's content: about half the window wide, past weeks quieter
   than this week, `calmHeadline` above it and `calmWatch` beneath; the cells keep a scale from the
   12 weeks' largest, so a fall to zero reads as a fall. No streak, score or celebration mark.
10. When they select an off-map row, `putOnMap` sends a mapping request for that folder to the
    open folder's agent under today's Markdown rule.
11. When Atlas restarts with a fix worktree on an `atlas/fix-` branch, the fix is listed again from
    Git, recounted, and shows `result.notRun` with `notRunReason.restarted` and `result.checkAgain`
    (results live only while Atlas runs).

## States

| State | Website | macOS app |
|---|---|---|
| No folder open | Out of scope: the website opens no folder | Out of scope: first run has no map |
| Not in a Git repository | Out of scope: no repository | no chip; `W` shows `empty.noRepository` and `back` |
| No TypeScript or JavaScript | Out of scope: no repository | no chip; `W` shows `empty.noLanguage` |
| Counting (about 2,800 files × 12 weeks) | Out of scope: no repository | `chipCounting` ("week 5 of 12"); this week's counts show once ready; the map stays usable |
| No workarounds | Out of scope: no repository | `chip` with 0 and `chipChange` while the 8 weeks changed, else no chip (View menu and `W` still open it); `empty.none`, nothing dims; the large centred strip with `calmHeadline` (none left) and `calmWatch`, `strip.replay` |
| Few, after a fall (here) | Out of scope: no repository | only places with a count rank (one to five); `chipChange` shows the fall; two or fewer ranked: the large centred strip with `calmHeadline` and `calmWatch`, its scale the 12 weeks' largest |
| Some or many (largest measured: 218 at the audit's commit) | Out of scope: no repository | ranked five, list, counts, strip; `offMapShare` when any are off the map |
| Mostly off the map (107 of 157 at the audit's commit) | Out of scope: no repository | off-map rows rank with mapped ones: `offMapRow`, `offMapHint`, `putOnMap` |
| Some files unreadable | Out of scope: no repository | counted without them; `empty.unreadable` |
| No agent ready | Out of scope: app-only | `fixNeedsAgent`, `setUpAgent` opens Agents › Chat agents |
| A fix already runs for this concept | Out of scope: app-only | `fixAlreadyRunning`; other concepts can start |
| Agent working / checking | Out of scope: app-only | `run.working` with minutes, `run.meanwhile`, `run.stop` (an agent running its own shell shows its usual cards) / `run.checking` |
| Fixed, waiting to merge | Out of scope: app-only | `result.fixed`, `result.beforeAfter`, lines struck in "Most copied", `result.checkHeld`, `result.waitingMerge`, `result.seeChange`, `result.discard`; counts unchanged until merge; chip adds `chipFixWaiting` |
| Merged | Out of scope: app-only | the lowered count on map, list, header and cell; `result.merged`, `result.removeWorktree` |
| Not counted | Out of scope: app-only | `result.newWorkaround`, `result.nothingRemoved`, `result.noCheck`, `result.checkPassesOld` or `result.checkFailsNew`, with `result.sendBack`, `result.discard` |
| Check not run (no report, failed to start, Atlas restarted) | Out of scope: app-only | `result.notRun` with `notRunReason.noReport`, `.failedToRun` or `.restarted`; `result.checkAgain`, `result.discard` |
| Stopped / failed to start | Out of scope: app-only | `result.stopped`, worktree kept / `result.startFailed`, `result.openAgents` |
| Worktree moved or deleted | Out of scope: app-only | `result.worktreeGone`; nothing else deleted |
| Replay | Out of scope: no repository | `strip.stop`; `strip.shortHistory` under 12 weeks |
| `?lens=workarounds` on the website | the map's existing app-only face (`src/app/providers/AppAddressFaces.tsx:36`); no new copy | n/a |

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
| `howTitle`, `howBody` | header fold | "How workarounds are counted"; "Counted: focus or state set a frame or a tick later, a wait for layout, a wait for another store, a retry over frames, an error swallowed into null or an empty value, an empty catch with no comment, and a lint rule turned off. A line counts once, even when a lint rule is turned off for it. Not counted: animation loops, delays with a name, and the inside of the shared timing helpers; a call to one counts by what it does later. A file belongs to the concept whose code sits in the same folder. Atlas reads the files and Git history on this computer and sends nothing." |
| `listTitle`, `rowGrowth`, `offMapRow`, `offMapHint` | list, inspector | "Most workarounds"; "+{count} in 8 weeks"; "Not on the map: {folder}"; "No concept covers this folder, so nothing says what its code should not do." |
| `rowFix.*`, `morePlaces` | list | "Being fixed", "Checking the fix", "Fixed, not merged yet", "Fix merged", "Fix not counted" and the like under a place's name; "{count} more places" |
| `putOnMap`, `putOnMapScope` | off-map inspector | "Put this folder on the map"; "Asks {agent} to write concepts for {folder}. They appear on the map as they are written, and you can undo them." |
| `mostCopied`, `shapeCount`, `files` | inspector | "Most copied"; "{count} places"; "Files" |
| `shape.*` | inspector rows | "Focus moved a frame later", "State set a tick later", "Waits for layout", "Waits for another store", "Retries over frames", "Error swallowed", "Empty catch", "Lint rule turned off: {rule}" |
| `countsWhen` | inspector | "A fix counts when the cause changes and a new check fails on the old code and passes on the new. Moving the timer into a helper still counts as a workaround." |
| `fix`, `fixScope` | inspector | "Have the root cause fixed"; "{agent} works in a new worktree, {branch}. Your checkout stays as it is and nothing merges by itself. What {agent} reads goes to {provider}." (always shown; `{branch}` is derived) |
| `calmHeadline`, `calmWatch` | strip, two or fewer ranked | "{count} left, down from {peak} on {date}" / "None left, down from {peak} on {date}"; "A new one shows here the week it is added." |
| `fixNeedsAgent`, `setUpAgent`, `fixAlreadyRunning` | inspector | "Fixing needs Claude Code or Codex in this app."; "Set up an agent"; "A fix for this concept is already running." |
| `run.working`, `run.meanwhile`, `run.checking`, `run.stop` | inspector | "{agent} is fixing “{shape}” in {branch} · {minutes} min"; "You can keep using the map. The result comes back here."; "Checking the fix: running {check} on the old code, then on the new."; "Stop" |
| `result.fixed`, `result.beforeAfter`, `result.checkHeld` | result | "{count} workarounds gone"; "{before} → {after}"; "{check} failed on the old code and passed on the new." |
| `result.waitingMerge`, `result.merged` | result, strip | "In {branch}, not merged yet. The map's count changes when it is merged."; "Merged: {count} fewer this week" |
| `result.seeChange`, `result.discard`, `result.discardConfirm`, `result.discardYes` | result, confirmation | "See the change"; "Discard the fix"; "Delete the worktree {path} and the branch {branch}? What the agent changed there is lost. Your checkout is not touched."; "Delete worktree and branch" |
| `result.removeWorktree`, `result.removeConfirm` | after merge | "Remove the worktree"; "Delete the worktree {path}? Its branch is already merged." |
| `result.noCheck`, `result.checkPassesOld`, `result.newWorkaround`, `result.sendBack` | not counted | "Not counted: the change adds no check, so the workaround can come back."; "Not counted: {check} passes on the old code too, so it would not catch the workaround."; "Not counted: the change adds {count} workarounds, first “{shape}” in {file}."; "Send this back to {agent}" |
| `result.nothingRemoved`, `result.checkFailsNew` | not counted (the judge slice adds them to the catalogues) | "Not counted: the change removes none of the workarounds it was asked to fix."; "Not counted: {check} fails on the new code too, so the fix is not finished." |
| `result.notRun`, `result.notRunReason.{restarted,noReport,failedToRun}`, `result.checkAgain` | check not run | "Not counted yet. {reason}"; "Atlas was closed after this fix ran, and it keeps a check's result only while it is open."; "The checking conversation ended without saying whether the check failed on the old code and passed on the new."; "The checking conversation did not start, so the check ran on neither version."; "Check again" |
| `result.stopped`, `result.startFailed`, `result.openAgents`, `result.worktreeGone` | failures | "The agent stopped before finishing. {branch} keeps what it changed."; "{agent} did not start: {reason}. The new worktree held no change and was removed."; "Open Agents"; "The worktree {path} is no longer there, so this fix cannot be checked. The branch {branch} is kept if it still exists." |
| `empty.none`, `empty.noRepository`, `empty.noLanguage`, `empty.unreadable` | lens body | "No workarounds in {files} files. Animation loops and named delays are not counted."; "This folder is not inside a Git repository, so there is no code or history to count."; "Workarounds are counted in TypeScript and JavaScript for now, and this repository has neither."; "Left out of the count: {count} files that could not be read." |
| `strip.*` | strip | "Workarounds per week"; "This week"; "Replay 12 weeks"; "Stop the replay"; "Week of {date}: {count} workarounds"; "−{count} fixed"; "The history starts {date}, so fewer than 12 weeks are shown."; "Past weeks are counted with today's concepts." |

The agent briefs are Atlas's own text, shown as the conversation's first message. *Workaround* is
the developer's own word for `setTimeout(0)`; *weeds* would need explaining. Reverse by changing
the catalogue values only.

## Edge cases

- **Zero** `empty.none`, the strip still showing the weeks before; **one** rank 1 alone;
  **largest measured** 218 at the audit's commit, 2,871 files now, 1,334 first-parent commits in
  12 weeks, of which 12 snapshots are read. **First run**: counting state.
- **Hangul** names show as written; no text field. **Moved** repository: recount on the folder
  watch. **Two at once**: one fix per place; a second press shows `fixAlreadyRunning`.
  **Offline**: counting works; an unreachable provider is `result.startFailed`. **New concepts**
  count in past weeks (`strip.countedWith`).

## Out of scope

- Verification depth and Hand over lenses (mocks B, C): need the vault contract and history first.
- Languages beyond TypeScript and JavaScript: one classifier proven first.
- Merging the fix for the person: reaching `main` stays their act.
- Dismissing a counted line by hand: naming the delay is the better fix, and a dismissal list would
  be a second store.
- Storing lens visits: measured in walks until a decision allows a local counter.
- Streaks, scores, celebration marks, Moru per fix (the design review's cuts).

## Acceptance criteria

1. Given the installed app, when the owner walks chip, lens, fix and result on a checkout of the
   audit's commit, captures show each step and a first-time reader shown a five-second still names
   the worst mapped place; on today's `main`, a reader shown the lens says the count fell over 12
   weeks. Fails on a place outside the five or on "rose". (Installed-app walk.)
2. Given the audit's 349 labelled calls as a fixture, when Rust classifies them, then workaround
   versus not agrees with precision ≥ 0.90 and recall ≥ 0.80, disagreements listed. (Rust test.)
3. Given `requestAnimationFrame(() => el.focus())` moved into a local `focusLater()` helper or a
   `nextFrame` call, the count is unchanged; a `no-restricted-syntax` disable over a
   `.catch(() => null)` counts once, as `swallowed`; a removal with no new check is
   `result.noCheck`. (Rust test.)
4. Given a repository whose pinned commit has `library-workspace` covering `src/views/library/`
   and `src/views/change-briefing` on no concept, the count at that commit, not a later one, ranks
   `src/views/change-briefing` as an off-map row with its timer workarounds and `library-workspace`
   holds those of `src/views/library/`; the audit's 37 there are the classifier's, from its
   fixture. (Rust tests.)
5. Given the lens is entered, the five ranks show on the canvas and in the list in one order,
   uncounted concepts dim, every mapped top-five mark is in view, and no file in the folder
   changes. (`tests/e2e/map-workarounds-lens.spec.ts`.)
6. Given an agent is ready, one press on `fix` leaves a worktree and branch, the dock running
   Atlas's brief there, and the checkout's `git status` unchanged; `result.discard` after
   confirmation removes both. (Installed-app walk.)
7. Given a fix whose check fails on the old commit and passes on the new, the inspector shows
   before → after, struck lines and `result.checkHeld` while the map count stays until merge, the
   strip shows `strip.fixed`, and after merge the count steps down once (reduced motion swaps);
   given a check that passes on both, no count changes and `result.checkPassesOld` shows. The
   recovery proof. (e2e with a fixture result, one installed-app run.)
8. Given 12 weeks of history, each strip total equals the classifier on that week's last
   first-parent commit, the first count ends within 20 s on the owner's Mac with progress shown,
   and replay stops on any press. (Rust test, timed walk.)

## Risks

1. **Counts people do not trust**: a necessary delay or a deliberate catch called a workaround, or
   one line counted twice, and the lens dismissed. In this slice: criterion 2 against the audit,
   criterion 3's one-count fold, `howBody` on screen, a named constant or a comment exempts.
   `swallowed` and `emptyCatch` have no labelled fixture; probe: the 65 catches on 03996fa6cf
   that `refactor/failures-3-a` removed or kept with a reason, read as labels.
2. **The map looks empty**: about two thirds sit outside every concept here. In this slice:
   off-map rows rank with mapped ones, `offMapShare` says the share, `putOnMap` makes them places.
3. **The fix loop costs too much**: cards per command, minutes and spend stop a second press. In
   this slice: the brief targets the most copied shape at its root, so one run removes many;
   commands in the agent's own sandbox need no card (decision 4b41d75f); another adapter keeps
   cards. Probe: cards and minutes per fix, per adapter.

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
since decision 4b41d75f commands run in the agent's own sandbox, with the network denied and writes
confined to the fix's folders, where the adapter supports it, and otherwise ask. Push, merge, anything
outside the worktree and any change in the checked-out folder still ask. Deleting the worktree is
the undo. The owner answered yes on 2026-12-19 (decision ba95a928). The worktree folder in
Atlas's data folder is a new store for `.claude/rules/local-first.md` promise 3, which the docs
slice adds with a decision record.

## Revisions

- 2026-12-19: first draft from the owner's choice of direction A, the design review's mockups and
  verdict, the lead's two corrections (worst places stand out; what disappeared is visible) and
  the 2026-12-19 timer audit.
- 2026-12-19: the owner answered yes; commands in the fix worktree run without a card, sandboxed
  (decision ba95a928).
- 2026-12-20: build plan decisions applied. Shapes `swallowed` and `emptyCatch`, one count per
  line, callers of the shared timing helpers classified by callback (the cleanups moved timers
  into them); Today recounted after two cleanup rounds, so the calm state and the replay of a fall
  are specified; worktree in Atlas's data folder on an `atlas/fix-` branch; fixes listed from Git,
  results kept only while Atlas runs (`notRunReason.*`, `checkAgain`); the check run in a separate
  conversation against a copy of the base; cardless commands only through Atlas's terminal;
  entering the lens switches to Flat; the replay ends on the week that changed most.
- 2026-12-20: L2 design review folded in. The map's count changes at merge, not when a fix is
  counted (flow 6 contradicted `result.waitingMerge`); fixed lines are struck in "Most copied";
  the strip always sits at the bottom centre and, with two or fewer ranked places, becomes the
  lens's content with `calmHeadline` and `calmWatch`; `fixScope` is always shown with the derived
  branch; verdicts `nothingRemoved` and `checkFailsNew` join the not-counted state; test files are
  not counted.
- 2026-12-20: Atlas's own fix sandbox, its MCP tool and terminal removed after seven review rounds
  found ways out; commands run in the agent's own sandbox where the adapter supports it, otherwise
  they ask; when the check is prepared Atlas ends the fix's conversations, commits the fix, and
  reads it only from that commit (decision 4b41d75f).
- 2026-12-20: a job a conversation leaves running outlives it, so each fix has a folder only Atlas
  writes in, every worktree there is a name never used before (a new check worktree each time),
  Atlas stages the fix itself without following a link, and deletes without following one.
- 2026-12-20: criterion 4 runs on a repository the test makes, with its own pinned commit, instead
  of this one's: a depth-1 CI clone lacked the audit's commit. The audit's 37 stay pinned by the
  classifier's fixture.
- 2026-12-25: on a repository that is not this one (usememos/memos, 41 counted) 36 lines stood on a
  concept they had nothing to do with, 28 of them on one: a client file at the source root,
  contained by many concepts, claimed all of `web/src`, and the first name took it. Eighteen of the
  41 were generated files. Who owns a file and what is counted changed as Definitions says; on this
  repository no place changed. A shape names a lint rule only when all its lines turn that one off.
- 2026-12-25: a walk of the built app found the list silent on two things it knew: which places had a
  fix, and that five of ten places were shown. Each row now says its fix in the inspector's words,
  shortened, and a press under the five names and lists the rest. The chosen place moved to the
  address (`docs/specs/2026-12-21-reopen-where-you-left.md`).
