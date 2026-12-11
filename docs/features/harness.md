---
title: Harness
doc_type: feature
status: current
area: harness
routes: [/architecture]
---

# Harness

### `/architecture` — Harness: Setup, Improve, architecture

**The tab is Harness (`harness.title`) and it answers "what does an agent meet in this repository"**
(2026-09-13, `docs/records/decisions/2026-09-13-architecture-tab-becomes-harness-3a63ada4-031c-41af-8b9d-6d6f7f2a5138.md`). A tab set picks one of three views on
`?view=`: **Setup** (`overview`, the arrival), **Improve** (`improve`, app only) and
**Architecture** (`architecture`).

**The layer ladder became its own tab on 2026-09-19** (owner). It is the product's
**architecture** — one of the things a harness regulates rather than a part of the harness — so
`?view=architecture` holds it under its own name. **Setup replaced At a glance and Guides on
2026-11-15** (owner, `docs/records/decisions/2026-11-15-harness-follows-the-agent-loop-c52ae218-e053-4eb6-8d45-84efad283ff1.md`): a harness is what an agent
reads, what stops it before it acts and what checks its work afterwards, and nobody files it by
product domain. `?view=structure`, `?view=coverage`, `?view=sensors` and `?view=guides` are
rewritten in place to `?view=overview`, so an old link and the tab a person presses agree.

**The arrival is Setup.** Almost the whole harness lives in dot directories, which only the
installed app's read-only harness commands can read, so the app arrives on Setup. An address that names a view always wins; `?role=` or `?stage=` with no
`?view=` opens Architecture, the only view with either.

Without a reading, Setup is one centred stage (`HarnessUnreadStage` over the shared `PreviewStage`,
`specimen="harness"`): a plate labelled Sample lists a sample folder's harness files as a directory
walk returns them, then sorts them into the three sections (Context, Guardrails, Verification), then
the reason in one sentence and the one way forward. A folder with no connected
repository still arrives on Setup, and the stage connects it in place (`HarnessConnectSource`): it
names the Git repository that holds the opened folder and connects it in one press, with "Choose
another folder" beside it; with no such repository the one button opens the folder picker. The
binding is written to `.ontology-atlas/project-sources.json` and Setup fills in without leaving the
tab. A failed measurement or write says so on the stage and keeps both buttons. Only a folder that
records no project, or a binding this stage cannot make, links to Projects. A recorded code
folder the app may not read yet (`source-root-not-granted`, as after copying or moving the
ontology folder) gets the same stage (`HarnessGrantSource`, `data-harness-unread="not-granted"`):
it names the folder and its path above the title and offers choosing that folder, whose picker
grants the read, then reads again;
a pick of another folder names the one this ontology folder reads, with Projects beside it. The shell-wide
`?focus=main` skip anchor every left-rail link carries is deliberately not a deep link.

**Setup** (`harness.views.overview`) draws the harness as the loop an agent walks (2026-12-09):
read, stopped before it acts, checked afterwards. It opens with one sentence, `harness.loop.lede`,
the path the files were read from in quiet mono beside it, and a filter of the agent tools the scan
found (All · Claude Code · Codex · …), hidden when one tool or none is found. Below about 72rem of
content the tools past the first two fold under one menu (`harness.loop.filterMore`), the page's one
transient surface. The filter narrows every list to the files that tool reads; scripts, Git hooks
and CI workflows stay under every filter because they run whichever agent worked, while an ignore
file no listed tool reads (`.codeiumignore`, `.aiexclude`, `.aiignore`) shows only under All. Every
count follows the filter; a category the filter empties keeps its place, dashed and not selectable,
with 0, so the strip never reflows, and a selection the filter hides moves to the arrival choice
below.

**The loop strip** (`HarnessLoopStrip`, `data-testid="harness-loop"`) is three stage panels joined
by two order arrows, sized by how many categories each holds; the arrows alone carry the order. A
stage has its name and caption (`harness.sections.*`, wrapped, never cut), its total as the stage's
numeral, and its categories as cells in
`SECTION_GROUPS` order: Context's eight in two rows of four, Guardrails' two stacked, Verification's
four in two columns. A kind of file the repository has none of under any filter is not drawn as
a cell: the stage names those once, in one quiet line in its cells' free slots ("None: MCP config · Hooks",
2026-12-09, a row of zero cells read as clutter), so a missing kind still reads as a fact; a
category only the filter empties stays a dashed cell in its place. A cell carries one 8px mark per item
(`lib/file-marks.ts`): filled for a file with content, a hollow ring for an empty file, a half-filled
dot for a skill or subagent whose Claude and Codex copies differ (`e47518a9`: information, not a
problem), and an amber diamond ring for a problem; past twelve marks it writes `+n`, problems first
so the cap never hides one. Permission rules draw their allow, ask and deny counts as one bar of
three parts with a legend. Directly under the Context heading, as the stage's figure, one meter per
tool shows what it reads at session start on Codex's 32 KiB scale, the cap tick ending Codex's
track; a tool the filter leaves out keeps its row, dimmed.

**Problems are decided only by the model** (`buildHarnessSetup`). Two kinds count: a hook script a
config names and the disk does not have (`harness.problemHookMissing`), one per config file and
script however many events name it; and the root plus largest nested `AGENTS.md` Codex reads over
its default 32 KiB `project_doc_max_bytes` (`harness.problemCodexCap`). A stage holding one settles
its border to amber once on arrival and carries a badge, `◇ n`, that selects its first problem
(`harness.loop.showProblem`). With none, nothing is drawn: no "all good" banner.

**Below the strip, the selected category and the selected item, nothing folded and nothing over the
page.** The list pane (`harness-items`) is headed by the category, its count and one line of what it
does (`harness.loop.groupLine.*`), and lists its items: a mark, the name (long names lose their
beginning and keep their end), the warning or the size, and under it the event, the tools that read
it as 14px plates and the other statuses. It ends at its content and scrolls inside itself. The detail pane
(`harness-detail-pane`) beside it is the selected item's evidence. On arrival the first category
holding a problem is selected, otherwise the first non-empty one; in the list the first problem
item, otherwise the first. The strip's cells are one keyboard pane and the list another: arrow keys,
Home and End move the selection, and Tab moves between panes. A skill counts once per directory, and
its files are listed under it, each selectable on its own. List and detail swap with both frames
for one exit window, the leaving one inert and stripped of its ids; entering rows stagger; under
reduced motion every change is an immediate swap.

**The composition follows the Setup slot's width** (`lib/loop-layout.ts`, in rem so zoomed text
drops a step). Under 45rem the stages stack with downward arrows and the list and detail follow in
one scrolling column. From 45rem (the 1040px window) the strip stands above a 300px list and the
detail, both inline, and the document does not scroll; stage captions and numbers give way to the
names. From 72rem the list is 300 to 400px wide. From 115rem (a 2000px window) the Setup tab drops
the 1600px column cap, every item stands under its own stage (Context's categories in two columns),
no list pane is drawn, and the detail is a 740px column right of the loop that ends at its content.

| Section | Groups |
|---|---|
| Context — files the agent reads | Instruction files (`CLAUDE.md`, `AGENTS.md`, `GEMINI.md`, nested `AGENTS.md`, `copilot-instructions.md`); Rules, each tagged Always or By path from its `paths:`, list or inline; Skills; Subagents; MCP config; Config files (`.codex/*`, a settings file with no permission rules); Ignore files; Hooks on `SessionStart` or `UserPromptSubmit` |
| Guardrails — what stops an action before it runs | Permission rules (each settings file with its deny, ask and allow counts, only the lists that hold a rule); Blocking hooks on `PreToolUse`, `PermissionRequest` or `PreCompact` |
| Verification — what checks the work afterwards | Hooks on `PostToolUse`, `Stop` or `SubagentStop`; Scripts (`package.json` lint, typecheck and test scripts); Git hooks (`.githooks/` files with a name Git runs, not their helper modules); CI workflows (`.github/workflows/`) |

One table in `entities/agent-files` (`hookEventStep`) sorts hook events, for this screen and for the
coverage the Analysis brief counts. An event it does not name is listed under Verification as Other
events, and a hook script on disk no config names as Unwired hooks with `harness.hookUnwired`; neither
counts toward Verification's total.

A hook row shows its event as the config writes it (`PreToolUse`), the tools that read its config,
and its status: `harness.hookWired` means only that the script exists on disk, never that it runs;
`harness.hookMissing` is amber; a command that runs no script file (`pnpm lint`) is shown as written
with no status; a `.codex` hook also carries `harness.hookApprovalGate`, because Codex runs a new or
changed hook only after a person trusts it in `/hooks`, which no file records. Claude Code's
session-start read is `CLAUDE.md`, every rule with no `paths:`, and root `AGENTS.md` when
`CLAUDE.md` imports it (that file is then listed under the Claude Code filter, tagged
`harness.importedByClaudeMd`); Codex's is the root plus largest nested `AGENTS.md`.

**In the app, hook categories list every settings file, not only the repository's** (2026-11-22).
The bridge (`read_harness_scopes`, `.claude/rules/surfaces.md`, "Reading agent settings from every
scope") reads the User, Project, Local and Managed files of Claude Code and the User, Project and
System files of Codex, plus any file picked with `harness.scopes.another.action`. The list then groups
a category's hooks under one heading per file: the reach mark (a 2x2 of you and others against this
repository and other projects), the scope name, the tool, a help mark that opens the popup on that
scope, the reach in words and the path. The repository's files come first, then User, then
Managed and System. A row names the script the command runs, with its event and matcher; Codex rows
carry `harness.scopes.tag.needsReview`, and a hook two files define carries
`harness.scopes.tag.twoFilesClaude` or `harness.scopes.tag.twoFilesCodex`. A file that is not valid
JSON or cannot be opened keeps its heading with the reason. Under the lede, one line counts the
hooks set outside the repository (`harness.scopes.finding.outside`) with a chip that selects the
first. The detail for such a hook says where it lives, who it reaches (with the same grid as the popup),
whether Git commits its file, its event, its command, and that every file's hooks run together.
Until the first read answers, the repository's rows stay and the list ends in `harness.scopes.reading`.

**Where settings live** (`harness.scopes.open`) is a header action. It opens one centred dialog: a Claude Code / Codex switch; tabs for hooks,
permission rules (Claude Code only), skills, subagents and instruction files; the tool's scopes as
one stack from the widest reach to the narrowest (`harness.scopes.order`); and the selected scope's
file, who it affects, whether Git commits it, what it holds now and how it differs from its
neighbours. Under the stack, hooks add up per scope, and one sentence says how the scopes combine
for that kind. The app counts what each file holds; permission rules are counted, never shown. From
User, **Show another settings file** opens the native picker for a settings folder moved with
`CLAUDE_CONFIG_DIR` or `CODEX_HOME`; a file inside another Git repository is refused with
`harness.scopes.pick.inRepository`. Escape closes the dialog.

**The detail answers why, for a hook as a cause chain.** Its title is the path with its status
badges; a problem adds one amber line of consequence (`harness.loop.consequenceMissing`) in place of
its warning badge, so the detail states it once. A hook
then reads as three nodes in run order, When, Called by and File it calls (`HarnessCauseChain`,
`harness.loop.chain.*`), unboxed tints joined by links; a missing script makes the last link and
node dashed amber, the one node drawn with a border, and a command
that runs no script inside the repository (a plain command, an absolute path, a path through `..`),
which the scan never reads, makes the last link dotted and neutral with one line saying Atlas cannot
check it (`harness.loop.chainUnchecked`). Below it, the config that calls the hook
(`HarnessConfigPreview`, `lib/config-preview.ts`). A file of several lines is shown as written, so
its line numbers and the caption's line (`harness.loop.configHitMissing`) are the file's own; a
one-line JSON file is split at its brackets and commas with every token kept as written, carries no
line numbers and says so (`harness.loop.configReformatted`). The marked line is the `"command"`
entry under the hook's own event whose command runs that script as the scan resolves it, never a
permission rule or another event naming the same file. Invisible and bidirectional control
characters are drawn as their code points, a line is cut past 2,000 characters, and at most 400
lines around the marked one are drawn, the rest counted above and below. The code scrolls on its
own, centred on that line. Any other item reads as its facts: the path, the tools that read it
(each claim cited where a tool's documentation was checked), the size, the status with its
explanation as text and the declaring text for a script or workflow, then the content. A skill or
subagent whose copies differ shows both side by side on shared rows (`HarnessDriftDiff`).

One action row ends the evidence. For an item holding a problem, while an agent the app can run is
found, `harness.loop.askAgent` puts a fix request naming the script, its config, its event and the
calling line (or the file and the size Codex reads) into the map conversation's input box and opens
the map: a `draft` chat intent (`queueAgentChatIntent(…, 'draft')`) only fills the box, and nothing
leaves until the person presses send. The row also copies the path a fix starts from
(`harness.loop.copyConfigPath` for a hook, `harness.loop.copyPath` otherwise) and names the tools
that read a hook. Setup writes nothing: the harness source stays read-only. In the list an
`AGENTS.md` over Codex's cap carries `harness.capOver` as its warning, and a cell says in words what
its marks show (problems, copies that differ, empty files).

**The wait screen is held back, never the read.** The scan reports each of its four passes (root
guides, nested `AGENTS.md`, agent directories, hook configs) and fills a bar only where the
denominator was known before the pass started — but it appears only once a read has taken longer
than the app's 400ms delay, so a fast read shows no wait screen at all and a slow bridge still gets
its stages. The scan opens only harness files and lists only the repository root and the harness
folders; it does not walk the repository's other Markdown. The read was never slowed to display it. What
happens on every visit regardless of speed is the **arrival**: the result rises into place.

The whole reading goes through the installed app's read-only harness commands
(`src-tauri/src/harness_source/`), classified by `entities/agent-files`, the classifier the docs
sidebar uses — one store, not a second. Where a
read is refused or a file is out of reach, these views name what they cannot reach instead of
drawing a shorter list and calling it the inventory.

**A refused read is never an empty harness** (2026-10-17). Only a path that is not there reads as
absent. Any other refusal fails the whole reading, and the screen says why instead of drawing
an empty table. That includes the bridge refusing the source root, or the root itself
being gone. The harness commands take the opened folder and a project, never a path: they read
that project's one recorded code folder, and only when the app already holds its read grant (the
repository containing the opened folder, or a folder picked in the app since it last opened). Inside it they return the
allowlisted harness files' text, configuration reduced to names, hooks and scripts, and every
other file's name only (`.claude/rules/surface-exceptions.md`). The binding they read is macOS-only today, so on Windows the reading fails and says so.

**Improve checks Claude Code's memory and sessions on its own and proposes at most three changes**
(2026-12-11, `docs/specs/2026-11-27-harness-self-improvement.md` slice 1, records `a5248290` and
`d73dd377`). It is app only; the website shows the app-only page. From connecting a repository
until its first check ends, Harness shows `harnessImprove.notice.firstCheck` above both views, and
no file under a config home is opened before that notice has rendered once. The app then checks
in the background, at most about once a day, after a session ends, while the Mac is not busy (a
day overdue, even when it is), at background priority, and never while the app is closed. A check
reads the repository's session files by the Tokens inspector's folder and file rules and keeps
numbers only: counts, sizes, times, short session ids, and tool and hook names, never what the
person or the agent wrote. It sends nothing, and its end raises no toast, card or notification.

- **Proposals.** Up to three, ranked by their share of the last 7 days' context tokens or turn
  time: start a new session for a new task, read only the part of a large output, reuse a
  command's output, brief subagents narrowly, and run long commands in the background. Each shows
  the problem, where it happened (session short id, time, figure), the diff of the new note and
  its one index line, and the bytes it adds at every session start. A kind needs the pattern in
  two sessions; a kind whose starting point has fewer sessions is still keepable and says how many
  more it needs.
- **Nothing is written until Keep.** Keep writes one new note in Claude Code's memory folder and
  appends one line to its index, the text built in Rust from the app's language, never sent by the
  page; a file changed since the check refuses the Keep. **Undo** puts both files back byte for
  byte, and a note the person edited stays, with only its index line removed. **Dismiss** offers
  Not now (shown again only once the figure grows by half) and Never for this; What this read
  restores either. Managed settings replace Keep with Copy.
- **Since you started.** The person's figures week by week from the first check, with a tick
  where a change was kept, then the kept changes with their figure before and after. A kept
  change is judged once, against the up to 20 sessions before it: Helped, No change or Worse
  against a usual range, or Not enough history to judge; until then it reads Watching with how
  many of 15 sessions followed. Nothing else is summed: no score, points or streak.
- **Around the view.** The rail's Harness item shows the number of proposals waiting, a number
  only, and opens Improve while it is above zero, Setup otherwise. Setup shows one line,
  `harnessImprove.setupLine.text` ("2 kept · 1 watching · checked 2 hours ago") with Open Improve,
  once something is kept. Settings › Privacy · data › Stored on this computer holds Harness
  history: its size across repositories and Delete, the background switch, how long numbers stay
  (30 days, 120 days by default, 1 year, or Off, which keeps no number once Claude Code deletes
  its session file), and Claude Code's own `cleanupPeriodDays`, read only. Delete empties the
  history; proposals still come from the session files Claude Code keeps.
- **Where the numbers live.** The app's data folder, `harness-improve/<SHA-256 of the
  repository's real path>/`, folders mode 0700, deleted when the repository leaves the app's
  list. `pnpm harness:seed-ledger` seeds a synthetic four-week history there to show a verdict,
  and `pnpm harness:improve-fixture` writes the largest measured session-folder shape for the
  performance figures (`docs/DEVELOPMENT-CHECKS.md`). On Windows Improve does not check, because
  it reads the Mac's load to stay out of the way.

- Architecture is separate from the Ontology Map and from the public five-kind
  ontology schema. A non-kind `architecture-profile/v1` Markdown document keeps
  reviewed pattern axes, scopes, roles, paths, evidence, and allowed dependency
  direction plus governed import usages in the same Git-backed folder without
  becoming a map node.
- The stable role blueprint is one reviewed contract. Pattern names are declared
  summaries; Atlas does not infer Clean, Hexagonal, MVP, or Feature-Sliced Design
  from folder names. The visible Understand → Plan → Verify stages were removed
  on 2026-09-03; the table compares reviewed intent with observation directly.
- **The verdict leads** (2026-11-15, owner). Above everything else, the number of imports the
  last record counted against the rules is the screen's one large numeral, in the danger tone
  when it is above zero, with the label "imports against the rules" and a success dot when it
  is zero. Beside it stand three quiet figures: imports observed between layers, layers, and
  modules. One line under them says when the record was taken and from what (commit, dirty
  flag or folder fingerprint) and the dependency rule in one sentence. An `unknown` record
  says why in plain words: imports no rule covers, imports from files in no layer, layers with
  no file, or files in a language the check cannot read. Before a record exists the verdict
  says the source has not been checked and that a check fills the table; the agent action in
  the header runs or copies that check. The header line is the profile title with its pattern,
  the profile switcher when several profiles exist, a live agent turn's state, "Findings &
  history" (the profile's issues and records), and the agent action.
- **The picture is one import table** (2026-11-15). Rows and columns are the profile's roles
  in profile order; the cell at row A, column B counts the imports the last record observed
  from A into B. A row header carries the role's number, name, path pattern in mono and module
  count; a column header its name, or its number when cells are narrow. Cells are one size
  on one grid with a 1px gap. An allowed pair with imports shows its count in tabular
  mono on a neutral fill that steps up with the square root of its share of the busiest pair;
  an allowed pair with none shows a faint dot, so the rule itself is on the picture; a
  forbidden pair with none is empty; a pair the record counted against the rules is the only
  coloured mark, a danger-toned outline and count. The diagonal is a dash: imports inside one
  layer are not counted. A forbidden pair whose imports the check does not govern (such as
  type-only) shows its count in quaternary ink. Under an `explicit` rule the allowed cells
  follow each role's declared reach wherever they fall. Before a record the table shows the
  rule alone. One caption line says how to read a cell and keys the dot and the red cell.
  Pointing at or focusing a cell brightens its row and column headers and names the pair in a
  fixed line above the table (`Views → Shared foundation · 61 imports · allowed by the
  rules`), which is also each cell's accessible name; at rest that line names the violation,
  else the busiest pair. Cells are buttons with one tab stop and arrow keys between them.
- **One role is always in the pane.** On arrival it is the source role of the first violation,
  else the first role that imports another, else the first role; `?role=` overrides it and a
  role the profile lacks is declined in words. Choosing a row header or a cell selects that row's
  role and writes `?role=`; a cell also marks its column's role in the pane. The pane shows the
  role's number and name, its sentence, its path patterns, the layers it may import, the layers
  it imports and the layers that import it (name, neutral bar and count; a violation in the
  danger tone with the record's file paths under it), all of its modules with each one's
  recorded-concept count, then its recorded concepts. Modules are the connected repository's
  folder and file names under the role's paths, listed through the read-only harness commands
  with no file opened; without a listing they are the modules the role's recorded concepts sit
  in, and the pane says why. Nothing in the pane or table unfolds in place.
- **At workbench width the screen does not scroll** (2026-08-30). From `xl` the pane is a 380px
  column with a hairline on its left and scrolls inside itself; the table's cells widen to
  fill the room left, from 34 to 176px, and are as tall as they are wide until the window or
  96px stops them, so the table spans the column, seven roles stand whole at 1280×800 and
  1512×945 and twelve roles fit at 1280×800. Below 52px of width a count of four digits
  abbreviates (`1.2k`). Below `xl` the pane stacks under the table and choosing a role scrolls
  it into view. Under 480px of table room a row header keeps only its number and name, so seven
  roles fit a 390px phone; more roles may scroll sideways inside the table's own area, never
  the page.
- **A role's sentence can be written in the reader's language** (2026-09-03). Beside
  `summary_<role>`, a profile may carry `summary_<role>_<locale>`, such as
  `summary_views_ko`. The screen shows the locale line to a reader in that locale
  and the canonical `summary_<role>` to everyone else, so a profile translated one
  role at a time never leaves a blank where a sentence was. `summary_<role>` stays
  the reviewed fact: it is the only sentence the agent handoff and
  `inspect_architecture` print, and a locale line without it is refused, as is a
  locale line for a role the profile does not declare. A document whose profile this
  screen cannot read is now named in a notice above the table instead of replacing
  every profile in the folder with an error.
- **The agent task is the person's to choose** (2026-09-03). The button keeps its
  derived default — inspect source, review delta, or plan change — and a chooser
  beside it lists three tasks with one line each: inspect or re-inspect source,
  plan change, and find improvements. The chosen task stays on the button and the
  copy confirmation names it. Find improvements names where the reviewed
  profile and the observed imports disagree, plus unmapped, unruled and empty
  roles, with literal paths, and asks the person what the rule should be; it
  proposes no rule, role name or pattern and writes nothing. A verified agent takes
  the chosen task as its opening turn.
- `inspect_architecture` scans supported source imports and
  return `architectureBrief:v1` with `conforms`, `violated`, or `unknown`.
  Observed role edges retain value/type-only/unknown usage counts and exact
  receipts. Unsupported languages, unknown import usage, unmapped edges,
  unruled edges, and empty roles fail closed; absence of evidence is never a
  green result.
- The short agent action sends a state-bound inspection or change request. Without
  MCP the packet tells the agent to read the vault's Markdown, write nothing, and
  say the Atlas connection is missing, instead of inventing a command.
- At narrow widths the verdict and the table come first in document order; the role pane
  follows and scrolls into view without covering the persistent bottom tabs, whose reserve
  stays part of the workbench.

**Before a profile exists, the tab shows what one gives** (2026-10-02, owner). The empty state is a
hero on the Harness start line, top-aligned under the tabs: the sentence and its two actions, and
beside them from 1216px of content (under them below that) an illustration of the draft path the
2026-08-26 record sets. It plays three loops of 7.92s and then rests on its finished frame: the
folders appear and one light reads them and carries the read to the foundation; an agent's proposed
path groups rise as dashed faces under "Groups an agent proposed"; a person names and approves them;
`architecture/web.md` settles with a check; only then do the person's dependency rules run down,
marked as theirs; and the check catches one import that climbs from Shared foundation to Features in
the receipt's own danger tone and sentence. When the installed app has one connected source folder,
the folder column is that folder's real top-level folders, kept from the root listing the harness
scan already reads (dot, build, ignored and in-checkout ontology folders left out; no new read), and
the frame says only the folder names are real; otherwise every part is labelled an example. It
pauses while hidden, off-screen or on request, holds its finished frame under reduced motion and
while the agent dock is open, keeps running through a window resize, uses the house ease where the
engine has no `linear()` easing, and shows the finished frame if an engine refuses an easing. It
spends no script per frame: measured on the static export at 1512, one loop cost 0.27ms of style
and 0.07ms of paint per frame and 0 frames after the third loop.
