---
title: Harness in four tabs — Improve, Context, Guardrails, Checks, on one page scroll
doc_type: spec
status: historical
area: harness
date: 2026-12-11
decisions: []
---

# Harness in four tabs — Improve, Context, Guardrails, Checks, on one page scroll

Direction B of three, chosen by the owner on 2026-12-11 ("Go with B; redesign what goes inside each
tab and build it", translated); what each tab holds was delegated and is decided here. Improve's
contracts stay in `docs/specs/2026-11-27-harness-self-improvement.md`; hook scopes and editing stay
in `docs/specs/2026-11-22-harness-agent-settings.md`. The Architecture tab's removal is a separate
change (`refactor/harness-drop-architecture`); this spec assumes it.

## Person and moment

The owner, who runs Claude Code and Codex on several worktrees, opened Harness in the installed app
for the first time after Improve landed (2026-12-11, relayed by the lead): "Harness looks bad";
nested scrolling is wrong; there is a tool filter row but no feature tabs, so they did not know what
to do and found it hard to use. Hands-on findings: the interval popover stayed open after Check now;
the Korean status read "checked in 20 seconds" for a check that had just ended; the first-check
notice pushed Setup's lower pane title out of view; Improve before the first check was almost
empty. No capture of that session exists; criterion 1 records one. The direction B mockups are
working files, attached to the pull request and not committed. Next served: someone learning agents, who needs each tab to say what it is;
someone without agents sees the connect door, unchanged.

## Today

- Views are `overview`, `architecture`, `improve`; `sensors`, `structure`, `coverage`, `guides`
  land on `overview` (`src/shared/lib/navigation/screen-searches.ts:104-106`). Improve is drawn only
  with a connected repository (`src/views/architecture/ui/HarnessPage.tsx:117`).
- Setup fills the window and does not scroll as a page (`HarnessPage.tsx:229`); its item list and
  detail pane each scroll on their own (`src/widgets/harness-setup/ui/HarnessSetupView.tsx:465`,
  `:514`). The tool filter sits in Setup's lead row (`HarnessSetupView.tsx:323`).
- Setup's sections are Context (8 groups), Guardrails (2) and Verification (4)
  (`src/widgets/harness-setup/model/harness-setup.ts:127-131`), all on one tab.
- The first-check notice renders above Setup and Improve (`HarnessPage.tsx:123-127`, `:233-237`).
- Improve's status time is formatted against a clock refreshed once a minute
  (`src/views/architecture/ui/improve/HarnessImproveView.tsx:38-41`); the Korean string puts that
  relative time before a particle meaning "at" (`messages/ko/harnessImprove.json:45`).
- Check now is a button inside the interval popover
  (`src/views/architecture/ui/improve/ImproveInterval.tsx:102-106`), which closes only on Escape, an
  outside press or focus leaving (`ImprovePopover.tsx:27`, `:47`).
- Before the first check Improve shows neither Since you started nor What this read's notice
  (`HarnessImproveView.tsx:216`, `:223`).
- The rail count is `state.badgeCount` (`src/widgets/app-nav-rail/model/use-harness-improve-count.ts:53`);
  the rail opens `?view=improve` only while it is above zero (`AppNavRail.tsx:147-152`).
- Largest measured: this repository's Setup holds 178 items (the lead's count in the mockup
  comparison); 274 session files (the Improve spec's States).

## Patterns that already worked

1. **Tabs that carry counts** (GitHub's repository tabs; assumption, not measured): the number says
   where something is before a press; fails when every tab shouts. Borrowed: neutral counts on
   reference tabs, an accent only where a decision waits. New: that accent is the rail's count.
2. **One scroll, sticky inspector** (Apple HIG, Scroll views: avoid a scroll view inside another
   of the same orientation; Finder's preview pane): fails when the inspector outgrows the window.
   Borrowed: it sticks only while it fits, else it scrolls with the page.
3. **Fixed excerpts with Show all** (Slack's collapsed long messages; assumption): equal rhythm, no
   inner scroll; fails when the line that matters is cut. Borrowed: 8 lines, centred on a hook's
   calling line (existing `configPreview`).
4. **A lens that names its value** (analytics property pickers; assumption): a filter that shows
   its value is not forgotten; fails when a tab ignores it. New: on Improve the chip states what
   Improve reads instead.

## Problem and alternatives

The cause is structure, not styling: one Setup tab packs three jobs into a fixed-height grid, so
nested scrollers and a filter row stand where tabs should say what to do. The time bug is a stale
clock (an inference from `HarnessImproveView.tsx:39-41`: a check ending after the last minute tick
is "in the future"). Compared: **status quo** (Setup + Improve; cheapest; fails the owner's
verdict); **A** (two tabs, a work header each; keeps one long Setup of 178 items and pushes growth
below the fold); **C** (Setup as a tool-by-column table; breaks under 1280 px and shows an empty
chart for weeks); **B** (four tabs, one scroll, sticky right column; costs reopening `c52ae218`'s
single Setup tab, recorded). B won on usability (each tab is its job) at equal local-first fit:
everything still comes from files on disk and the app's ledger.

## The page, all tabs

- **Header row** (does not scroll): breadcrumb and `title`, the tab bar, then at the right the tool
  chip and, on the three section tabs, `scopes.open` and `reread`.
- **Tabs, in order:** Improve (`?view=improve`), Context (`context`), Guardrails (`guardrails`),
  Checks (`checks`). Improve is drawn only in the macOS app with a connected repository; with no
  source, an ungranted source or an unsupported platform no tab bar is drawn and the door or stage
  fills the page (keeps `8e69bcb5`).
- **Arrival** (no `?view=`): Improve when drawn, unless its last check read nothing
  (`empty.*`), then Context. Improve is where the person decides; landing there also renders the
  notice the first check waits for. A pressed tab always writes `?view=` (replace, not push).
  Retired values land on Context: `overview`, `architecture`, `sensors`, `structure`, `coverage`,
  `guides`, and an address with `?role=` or `?stage=`. `?view=improve` without Improve lands on
  Context.
- **Counts:** Improve shows `state.badgeCount` in the accent badge only above zero; each section
  tab shows its item count under the current chip, in tertiary ink, and none while loading or
  failed. A section holding a flagged problem (`c52ae218`'s two kinds, or a `scopes.finding.*`)
  adds a warning dot. Names: `tabs.improveAria`, `tabs.sectionAria`.
- **Tool chip:** `chip.label` plus the tool or `toolAll`; a menu of All and each tool found; hidden
  when fewer than two tools are found. Held in page state across tabs, reset on leaving Harness.
  Context, Guardrails and Checks list only that tool's items and recount; scripts, Git hooks and CI
  workflows belong to no tool and stay, their group headed `checks.everyTool`. On Improve the chip
  is text, `chip.improveOnly`, with an (i) (`chip.improveOnlyInfo`); the chosen tool is kept.
- **Scroll:** the body under the header is the only scroller. No element in it scrolls on its own;
  code wraps. From a 1040 px window the body is two columns (work left, a column of about 360 px
  right); the right column is `position: sticky` while it fits the window, else it scrolls with the
  page. Under 1040 px it is one column and the right column follows the left.
- **Previews:** every file or config excerpt is 8 lines, centred on a hook's calling line, with
  `preview.firstLines` and `preview.showAll`, which opens the whole text in a dialog with its own
  single scroll. Eight lines or fewer: `preview.allLines`, no button.
- **Notice:** until the first check ends, `notice.firstCheck` is one line in flow at the top of the
  three section tabs, and inside Improve's not-checked block; either render reports it once.
- **Explanations** live behind (i) buttons (`info.label`); inline text keeps facts and the next
  step. Each section tab's (i) lists its groups with the existing `loop.groupLine.*`.
- **Keyboard:** Left and Right move between tabs and select (automatic activation), Home and End
  jump; in a list, Up and Down move the selection and the right column follows; Escape closes a
  popover, menu or dialog and returns focus to its trigger.

## Each tab

| Tab | Its job | Primary action | Blocks, top to bottom (what each answers) |
|---|---|---|---|
| Improve | Decide on at most three changes to what Claude Code reads, and see what kept ones did | **Keep** on the open proposal | Left: title (`stage.proposals` or a state title) with (i); `stage.lead`; status row: `status.*`, `status.read`, `interval.trigger`, **Check now** ("is it current?"); proposals as one hairline list with no frames, first open ("what costs me most, what changes, at what cost?"), each with its sessions (`evidence.title`) behind one press so **Keep** stays in view; `noticed.title` and What this read, collapsed. Right, sticky: `since.title`, `since.from`; tallies kept, helped, watching; weekly figures (starting point and the last two weeks, `since.allWeeks` for the rest in a dialog); kept changes with before → after or Watching; `since.loaded` ("is it getting better?") |
| Context | Show what each agent reads here and what it costs | **Show all** on the selected file (the largest on arrival) | `context.title` (i), `context.lead`; problems block if any; per-tool session load (`sessionRead`, Codex against 32 KiB, its (i) `context.limitInfo`); one table, columns `table.file`, `table.readBy`, `table.size`, grouped by the 8 Context groups (`{group} · {count}`), largest first in each. Right: the selected file's path, size, readers with conditions, 8-line preview, Show all, `loop.copyPath` |
| Guardrails | Show what stops or asks before an action runs | Select a rule file or hook to see the line that does it | `guardrails.title` (i), `guardrails.lead`; problems block (`scopes.finding.*`, `hookMissing`); per-tool permission counts (`permissionDeny`, `permissionAsk`, `permissionAllow`); table grouped Permission rules, Blocking hooks, each hook with its scope. Right: the existing hook detail (cause chain, 8-line config excerpt, history, edit) or the rule file's counts and excerpt; `loop.askAgent` on a problem |
| Checks | Show what checks the work after an agent acts | Select a check to see what runs it | `checks.title` (i), `checks.lead`; problems block; table grouped Hooks, Scripts, Git hooks, CI workflows, then Other events and Unwired hooks. Right: as Guardrails |

A problems block (`problems.title`) lists each problem in its existing words with `problems.show`,
which selects its row. The Improve line on Setup (`setupLine.*`) is removed: the Improve tab and its
count replace it.

## Flow

1. When the person opens Harness with a connected repository, Atlas lands on Improve (or Context, by
   the arrival rule) and draws four tabs with counts.
2. When they press Context, Atlas lists the files by group, largest first, and shows the largest in
   the right column with 8 lines; Show all opens the whole file in a dialog.
3. When they pick Codex in the chip, the three section tabs recount and list Codex's items only;
   Improve's chip reads `chip.improveOnly`.
4. When they press a problem's `problems.show`, Atlas selects that row and the right column shows it.
5. On Improve, when they press **Check now** on the status row, a check starts and the status reads
   `status.checking`; the interval popover, if open, closes first. Picking an interval saves it and
   closes the popover; the trigger shows the new value.
6. When a check has just ended, the status reads `status.checkedJustNow`; a time is never in the
   future.
7. **Evidence missing.** When the scan fails, the section tabs show the failed stage with `retry`
   and no counts; Improve keeps working from its own ledger. When a file's text was not read, its
   preview is absent and its size and path remain.

## States

| State | Website | macOS app |
|---|---|---|
| Any | App-only page (`ce69837e`) | as below |
| No source, not granted, unsupported | App-only page | no tab bar; `noSourceBody` door, grant door, or `failedUnsupported` stage; connect or retry |
| Binding unknown | App-only page | tab bar held as last drawn; no counts |
| Scan loading | App-only page | four tabs, section counts absent; section tabs show the progress panel after 400 ms; Improve works |
| Scan failed | App-only page | `failed` with `failedBody` or `failedMissing`, `retry`; Improve unaffected |
| Section ready | App-only page | blocks as in Each tab; select, Show all, copy path |
| Section empty (one tab) | App-only page | `guardrails.empty.*` or `checks.empty.*`; Context empty is the existing `empty`, `emptyBody` |
| Chip leaves a tab empty | App-only page | `chip.noneForTool` with `chip.showAll`, which resets the chip |
| Improve: not checked | App-only page | left: `before.title`, `before.body`, `notice.firstCheck`, **Check now**, `before.looksFor` with five `kinds.*.trigger`, `before.looksForNote`; right: `since.title`, `since.beforeFirst` |
| Improve: waiting, checking, paused, off | App-only page | only the status row changes (`status.due`, `.checking`, `.paused`, `.off`); proposals and right column keep the last result |
| Improve: proposals | App-only page | as in Each tab; Keep, Dismiss; tab count and rail count equal |
| Improve: kept, watching | App-only page | `kept.line` with Undo in the proposal; right column tallies and kept list update |
| Improve: verdict | App-only page | `verdict.*` in the kept list; unchanged contracts |
| Improve: nothing to change | App-only page | `stage.nothing`, `status.checked` · `status.next`; `before.looksFor` list; notices collapsed; right column as usual |
| Improve: empty (no Claude Code data) | App-only page | `empty.title`, `empty.body`; arrival is Context |
| Improve: unsupported (Windows) | App-only page | Improve tab not drawn |
| Popovers, dialog | App-only page | interval menu (`interval.title`, six options, `interval.switch`, `interval.hint`); (i) popovers; Show all and `since.allWeeks` dialogs |
| Largest measured | App-only page | 178 items across three tabs, 274 session files: one page scroll, no inner scroller |

## Copy

Namespaces `harness` and `harnessImprove`. New unless marked changed; ICU `other` forms shown.
Markdown under `docs/` stays English, so the Korean for every key below goes to the implementers
with their briefs, and each writes it into `messages/ko/` with the English; ja and zh use the same
keys. The Korean `status.checked` changes to put the relative time first with no particle.

| Key | Where | English |
|---|---|---|
| `harness.views.context` / `.guardrails` / `.checks` | tabs | Context / Guardrails / Checks |
| `harness.tabs.sectionAria` | section tab name | {label}, {count} items{problems, plural, =0 {} other {, # to fix}} |
| `harness.tabs.improveAria` | Improve tab name | {label}, {count, plural, =0 {nothing to review} other {# proposals to review}} |
| `harness.chip.label` | chip | Tool shown |
| `harness.chip.improveOnly` | chip on Improve | Reads Claude Code only |
| `harness.chip.improveOnlyInfo` | its (i) | Improve reads Claude Code's sessions and memory for this repository on this Mac. It does not read Codex or other tools yet; the other tabs show every tool. |
| `harness.chip.noneForTool` / `.showAll` | empty under chip | Nothing here for {tool}. / Show every tool |
| `harness.context.title` / `.lead` | Context | What an agent reads in this repository / Largest first in each group. The bar shows what is read at every session start. |
| `harness.context.limitInfo` | load bar (i) | Codex reads AGENTS.md files together up to 32 KiB by default; what comes after is not read. |
| `harness.guardrails.title` / `.lead` | Guardrails | What stops or asks before an action runs / Select a rule file or hook to see the line that does it. |
| `harness.guardrails.empty.title` / `.body` | Guardrails, empty | Nothing here stops or asks first / No permission rules and no hooks that run before a tool were found. Each agent tool follows its own defaults. |
| `harness.checks.title` / `.lead` | Checks | What checks the work after an agent acts / Hooks, scripts, Git hooks and CI workflows, in the order they run after a change. |
| `harness.checks.empty.title` / `.body` | Checks, empty | Nothing checks the work here / No hook after a tool, check script, Git hook or CI workflow was found. A change is checked only when someone runs a check by hand. |
| `harness.checks.everyTool` | group header | every tool |
| `harness.info.groups` | section (i) title | What each group is |
| `harness.table.file` / `.readBy` / `.size` | table head | File / Read by / Size |
| `harness.problems.title` / `.show` | problems block | {count, plural, one {# to fix} other {# to fix}} / Show |
| `harness.preview.firstLines` / `.allLines` / `.showAll` | previews | First {shown} of {total} lines / {total} lines / Show all |
| `harnessImprove.stage.proposals` / `.nothing` / `.lead` | Improve title | {count, plural, one {# proposal to review} other {# proposals to review}} / Nothing to review / Open one, see what changes, then keep it or skip it. Nothing changes until you keep it. |
| `harnessImprove.status.checked` (changed, ko) / `.checkedJustNow` / `.read` / `.next` | status row | Checked {time} / Checked just now / read {count} sessions / The next check can start in about {hours} hours. |
| `harnessImprove.before.title` / `.body` | not checked | Not checked yet / The first check starts on its own once your Mac is idle, and becomes your starting point. |
| `harnessImprove.before.looksFor` / `.looksForNote` | not checked, nothing | What a check looks for / A pattern becomes a proposal once it shows in 2 sessions in a week and costs 2% or more of that week. |
| `harnessImprove.kinds.longSession.trigger` … `.longCall.trigger` | looks-for list | Sessions past 150K tokens of context or 15 of your messages · Tool results over 15,000 characters read whole · A command run a third time in one session · Subagents making more than 80 tool calls · Commands holding the session for more than 3 minutes |
| `harnessImprove.since.title` / `.from` / `.beforeFirst` | right column | Since you started / From {date} · {weeks} weeks / After the first check, one column a week builds up here from your own sessions. |
| `harnessImprove.since.tally.kept` / `.helped` / `.watching` | tallies | kept / helped / watching |
| `harnessImprove.since.weeklyTitle` (changed) / `.tableTitle` (changed, ko) / `.allWeeks` | right column | Your figures per session, week by week / Kept changes / Every week |
| `harnessImprove.windows.body` (changed) | Windows (any surface quoting it) | Improve checks on macOS only, because it reads this Mac's load to stay out of your way. |
| `harnessImprove.noticed.slowHook` (changed, last sentence) | notices | … Guardrails or Checks shows the settings file that runs it. |

Removed: `harness.views.overview`, `harnessImprove.status.nothing`, `interval.saved`, `setupLine.*`.

## Edge cases

- **Zero:** an empty section shows its empty state and 0; Improve with no proposals shows nothing to
  change. **One** tool: no chip. **Largest:** 178 items and 274 session files in one page scroll.
- **First run:** Improve not checked; the notice shows on whichever tab opened first.
- **Hangul:** Korean labels and counts fit the tab bar at 1040 px untruncated; Hangul paths wrap.
- **Moved or unreadable folder:** `failedMissing` or the grant door, no counts; Improve follows its
  spec (`error.folder`).
- **Two edits at once:** a re-read keeps the selected row if it still exists, else selects the
  tab's largest; a kept proposal stays pinned (existing).
- **Offline:** unaffected; nothing here uses the network.

## Out of scope

- Open in editor: needs a new app command to open a repository file; Later 1.
- The chip in the URL (`?tool=`): a lens, not a place; reversible by adding the field.
- Improve reading Codex, and the Improve spec's slice 2: separate work.

## Acceptance criteria

1. **The moment.** Installed app, the owner's repository connected: a recording at 1512×948 shows
   arrival on Improve, then each tab in turn; within ten seconds on each section tab the owner says
   what it is for and does its primary action. The pull request quotes them (installed-app walk).
2. **One scroll.** Given each of the four tabs in the ready state with the largest fixture, at
   1512×948 and 1040×948, no element under `[data-testid="harness-scroll"]` has a computed
   `overflow-y` or `overflow-x` of `auto` or `scroll` with content larger than its box, and the
   page itself scrolls to the last row (`tests/e2e/harness/harness-four-tabs.spec.ts`;
   `pnpm ui:audit` `overflow` and `scroll-end` clean on the same routes).
3. **Tabs and addresses.** Each retired value and `?role=`/`?stage=` lands on Context; no `?view=`
   lands on Improve with a repository and Improve, on Context after an empty check, and with no
   source draws no tab bar; Left and Right select tabs (`harness-four-tabs.spec.ts`,
   `src/views/architecture/lib/harness-view-state.test.ts`).
4. **Counts and chip.** The Improve tab count equals the rail count for 0 to 3 proposals; choosing
   Codex changes each section count to that tool's items and the Improve chip reads
   `chip.improveOnly`; a tool with nothing on a tab shows `chip.noneForTool` (same e2e spec).
5. **The four bugs.** (a) Pressing Check now closes the interval popover, and picking an interval
   closes it; (b) with `checkedAtMs` 20 s ahead of the component clock the status reads
   `status.checkedJustNow`, never a future phrase, in en and ko; (c) with the notice shown at
   1512×948 the Context title and the right column's heading are inside the first viewport; (d)
   before the first check Improve shows `before.*`, the five triggers, Check now and
   `since.beforeFirst` (`HarnessImproveView.test.tsx`, `harness-improve.spec.ts`).
6. **Previews.** Every code excerpt shows at most 8 lines; Show all opens a dialog with the whole
   text, Escape returns focus to the button; a hook excerpt contains its calling line
   (`src/widgets/harness-setup/ui/HarnessSetupView.test.tsx`).
7. **Recovery.** With the scan failing, section tabs show `failed` and `retry` with no counts and
   Improve still keeps and undoes a proposal; after retry succeeds, counts appear and the selected
   tab is unchanged (`harness-four-tabs.spec.ts`).

## Slices for two implementers

**A — shell and section tabs.** Owns `src/views/architecture/ui/HarnessPage.tsx`,
`src/views/architecture/ui/harness-frame.ts`, `src/views/architecture/lib/harness-view-state.ts`,
`HARNESS_VIEWS` in `screen-searches.ts`, `src/widgets/harness-setup/**` (one view per section,
preview, problems block, Show all dialog), the rail address in `AppNavRail.tsx`,
`messages/*/harness.json`; criteria 2, 3, 4, 5(c), 6, 7. **B — Improve.** Owns
`src/views/architecture/ui/improve/**`, `src/views/architecture/lib/improve-format.ts`,
`messages/*/harnessImprove.json`, `tests/e2e/harness/harness-improve.spec.ts`; criteria 5(a, b,
d). Criterion 1 runs after both merge.

**Contract.** A renders `<HarnessImproveView repoRoot improve onNoticeRendered />` inside the
tabpanel `[data-testid="harness-scroll"]`, which is the only scroller and whose top is the sticky
origin; A owns the chip, including `chip.improveOnly` on Improve. B renders no header, no scroller
and no fixed height; it lays out its two columns with the shared class `HARNESS_COLUMNS` that A adds
to `harness-frame.ts` (two columns from 1040 px, right column 360 px, sticky while it fits) and
calls `onNoticeRendered` when its not-checked block renders. The tab count is `state.badgeCount`
read by A from the same `useHarnessImprove` result it passes to B. A lands its frame first; B
stubs `HARNESS_COLUMNS` with the same value until then.

## Risks

1. **The sticky column hides growth below the fold at 1040 px** when Improve stacks. Probe: the
   recording in criterion 1 at 1040×948; if Since you started is not seen, show its tallies in the
   status row under 1040 px.
2. **Four tabs split attention; the owner stays on Improve and never sees a missing hook.** Design
   choice: the warning dot on a section tab with a problem; probe: criterion 1 asks them which tab
   has something to fix.
3. **Defaulting to Improve annoys someone who came for files.** Probe: count arrivals that switch to
   Context within 5 s in the owner's walk; reverse by making Context the arrival, one constant in
   `harness-view-state.ts`.

## Later

1. Open in editor from the right column: next once an app command for repository files is decided.
2. Improve reading Codex sessions: next when a Codex session format reader exists.
3. The chip in the URL: next if anyone shares a filtered link.

## Owner question

None — the owner delegated tab contents. Arrival on Improve is reversible by one constant (Risk 3).

## Revisions

- 2026-12-11: first draft.
- 2026-12-12: after using the installed app on a real repository. The right column taller than
  the window no longer stops being sticky: it scrolls with the page until its bottom is in view,
  then stays, with the detail's title held at the top (`useStickyAside`). Hooks in this computer's
  own settings (`scopes.finding.outside`) are no longer a problem or a warning dot: Guardrails
  names them in one quiet line (`guardrails.outside`). Checks folds a scripts group past eight
  rows (`checks.showAll`). Criterion 6's unit file, `HarnessSetupView.test.tsx`, was deleted with
  the Setup view; its proof is the "an excerpt shows at most 8 lines" test in
  `harness-four-tabs.spec.ts`.
- 2026-12-12: the owner asked for no box inside a box in Improve's left column. The status row,
  the proposals and the change preview lose their frames; proposals are rows between hairlines, as
  Guardrails and Checks draw theirs, and `evidence.title` opens the session table on a press.
- 2026-12-19: status set to historical. Built: Harness shows the four tabs; revised after installed-app use 2026-12-12; cited by docs/features/harness.md.
