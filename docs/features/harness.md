---
title: Harness
doc_type: feature
status: current
area: harness
routes: [/architecture]
---

# Harness

### `/architecture` — Harness: Start here, Context, Guardrails, Hooks & CI, Improve, Conflicts, Experiments, Rule versions

**The tab is Harness (`harness.title`) and it answers "what does an agent meet in this repository"**
(2026-09-13, `docs/records/decisions/2026-09-13-architecture-tab-becomes-harness-3a63ada4-031c-41af-8b9d-6d6f7f2a5138.md`).
Since 2026-12-11 it is four tabs on `?view=` (`docs/specs/2026-12-11-harness-four-tabs.md`):
**Improve** (`improve`, app only, with a connected repository), **Context** (`context`),
**Guardrails** (`guardrails`) and **Checks** (`checks`), one step of the agent's loop each: what it
reads, what stops it before it acts, what checks its work afterwards. Since 2026-12-12 a fifth tab,
**Conflicts** (`conflicts`), comes last while the repository has two or more worktrees: whose work
an agent's branch runs into. Since 2026-12-20 **Experiments** (`experiments`, app only) comes after
it while one file in `docs/experiments/` declares itself a record
(`docs/specs/2026-12-20-harness-experiment-records.md`, format in
`docs/contracts/experiment-records.md`): what earlier tests of the repository's agents and checks
found, read before a brief changes. The list is newest first, with date, verdict, Followed up and
what was tested; a Tested filter writes `?subject=`. The inspector shows the numbers as the file
writes them, each tested name's file in Context (exact name, NFC, one link per file), the record's
links (http(s) through the app's external opener), each Follow-up line quoted, which records it
cites and which cite it, and the file. The way back: Context's inspector gives a file whose name a
record tests (the same exact name, NFC) an Experiments row, one link per spelling, such as "2
experiments tested code-reviewer", that opens Experiments filtered to it; it only counts records,
and a file no record names has no row. A file that declares itself but cannot be read is named on
the skipped line with its reason; a failed read keeps the earlier list under a line naming the
failure. Atlas only reads these files; the agent writes them. With no declared record the tab is
not drawn and `?view=experiments` shows an empty state; in a browser the address is the app-only
page and no command is sent.

**Rule versions** (`versions`, app only) comes last once the project has a saved version
(2026-12-29, `docs/specs/2026-12-25-harness-versions.md`). It is saved at Context's title and at the title of its own tab: **Save rules as v1**
keeps what Claude Code reads there by itself (`CLAUDE.md`, `.claude/rules/` and the files they
bring in with `@`), and gives way to "Same as rules v1" until one of them changes. Permissions, hooks and settings
are in no version. Rules that lead out of the project, name a secret file or cannot be read are not saved, and the
line under the button names the file and its line. The tab lists the four models of Claude Code, each with the rules
its next tasks read when that model is picked, and **Back to v2**, one readable version back, or back to the folder's
rules from the oldest. Then come the versions, each with who uses it. One that a model or a listed task uses cannot be deleted; a damaged one says so and can be. The
versions stand in the app's own data, one folder for each repository, and nothing in the repository changes. A list of
versions that cannot be read stays as it is: Context says why in the place of the save, and tasks start on the
folder's rules. With no version `?view=versions` shows Start here. Where a task cannot start on one (Windows) the models are not listed.
What a task does with its version: [Work](work-status.md).

**The Architecture view was removed on 2026-12-11** (owner,
`docs/records/decisions/2026-12-11-harness-drops-architecture-view-f28c5ff9-d23e-4926-b334-d8e71487ee84.md`).
Architecture profiles (`architecture-profile/v1`, a non-kind Markdown document that
never becomes a map node) and `inspect_architecture` remain for agents through MCP.
**The loop replaced At a glance and Guides on
2026-11-15** (owner, `docs/records/decisions/2026-11-15-harness-follows-the-agent-loop-c52ae218-e053-4eb6-8d45-84efad283ff1.md`): a harness is what an agent
reads, what stops it before it acts and what checks its work afterwards, and nobody files it by
product domain. The retired `overview` lands on Start here; every other retired view (`architecture`, `structure`,
`coverage`, `sensors`, `guides`) and an address with `?role=` or `?stage=` lands on Context, so an
old link and the tab a person presses agree.

**Agent setup is not a Harness tab** (decision "Agent setup returns to Agents", 2026-12-21):
Harness is what an agent meets in the Git repository, while agent setup connects this computer's
agent tools to Atlas. From 2026-12-20 to 2026-12-21 setup was a **Setup** tab here
(`?view=setup`); a shipped `/architecture?view=setup` address now opens Agent setup (`/agents`) on
the section its `?tab=`, `?mcp=`, `?install=` and `?returnTo=` named
(`src/app/routes/-redirects/retired-setup-view.ts`). The order is Start here · Context · Guardrails ·
Hooks & CI · Improve, then Conflicts and Experiments. Checks shows as **Hooks & CI** and keeps
`?view=checks`. Before a reading (no repository, ungranted, refused binding, a browser) the page
draws no tab row, only the stage below (decision `8e69bcb5`).

**The arrival is Start here** (`start`, `HarnessStartView`, 2027-01-02), which says which problem to
look at first. A return within the app's run lands on the tab the person left, with the row they had
chosen in it, and an address naming a tab this folder cannot draw lands on Start here. It holds two
things:

- **One thing drawn large** (`chooseStartHero`, `src/views/architecture/model/start-hero.ts`), the
  first that is true: a map with no code folder asks for one; a hook script a settings file names and
  the disk does not have, as the action running past the hole where it should stop, over what still
  stops it; an `AGENTS.md` Codex reads only to its limit; two branches that conflict; the first check,
  not run yet or running; the work pattern that used the most in the last 7 days. Its press does the
  next step: Ask the agent writes the request in the chat's box for the person to send, naming the
  repository's folder first where the map stands in another one, and See the setting opens that row
  in its tab. With none of these nothing is drawn large, and nothing says all
  is well.
- **Six problems Harness is for**, one row each: rules that are not followed, harm an agent may do,
  results nobody can judge, tokens and time, two agents on the same lines, and rules one is afraid to
  change. Beside each stands this repository's own answer in the words its tab opens with
  (`useSectionAnswers`), and a press that opens the tab, checks now or saves the rules. The row whose
  answer is drawn large says so. Back from a tab opened here returns here. Where the map stands outside the repository, the
  rows name the repository that was read and hold the way to choose another. A map with no code folder
  says in each row what the tab would show;
  a code folder opened as it is does so for Improve and Conflicts alone, over Build the map.

Each section tab's title is that same answer, such as how many rules and hooks stop an action first.
A hook whose script is missing or empty is not counted. Claude Code goes on without a missing one, except
where the command then ends with 2, as `python3` does: that refuses all the hook checks, and Start here
says so. The files are read again when the talk's turn ends, when the window comes back
and once a minute, so a repaired hook stops reading as broken by itself and keeps its row selected.
Almost the whole harness lives in dot directories, which only the installed app's read-only harness
commands can read. A pressed tab writes `?view=`, and an address that names a view always wins.

Without a reading, the page is one centred stage (`HarnessUnreadStage` over the shared `PreviewStage`,
`specimen="harness"`): a plate labelled Sample lists a sample folder's harness files as a directory
walk returns them, then sorts them into the three sections (Context, Guardrails, Checks), then
the reason in one sentence and the one way forward. A map with a project and no
connection record, whose own folder holds a file an agent reads (every code folder Atlas makes does),
is read for those files alone (`HarnessOwnFiles`): a list of two-line rows, each with what the file
does, the chosen file as a document to the window's foot, and beside it (under it while the sheet is
narrower than 960px) which agents read it and, for an `AGENTS.md` whose folder connects this map, the
count of concepts `list_concepts` answers. Start here connects a code folder by the offer below.
Only the tabs that hold a file are drawn beside it. Any other folder with no connected
repository gets the stage, which connects it in place (`HarnessConnectSource`): it
shows the shared offer (`useCodeFolderOffer` in `src/features/project-source-binding`, also on Review's
Merged and Running), which names the Git repository that holds the opened folder and connects it with
"Use this folder", with "Choose another folder" beside it; with no such repository the one button,
"Connect code folder", opens the folder picker. In a map of several projects the button names the
one it connects, which is the only project whose documents name code (`projectsOfCode`); when
several do, or none does, the stage asks whose code the folder is, with a button for each project. The
binding is written to `.ontology-atlas/project-sources.json` and the tabs fill in without leaving
the page. A failed measurement or write says so on the stage and keeps both buttons. A connected
folder that is not on the disk any more gets this stage too, its note naming the old path
([the rule](map/node-datasheet.md)); one that is there and does not open
(`harness-source-unavailable`) is said as that. A map that
holds no project concept and no connection record, and stands in a project Atlas may read
(`<project>/atlas`, where the person opened the project or it is the Git repository that holds the
map) or is a code folder opened as it is, needs neither: the page reads that project's agent files and draws Context,
Guardrails and Hooks & CI, and writes nothing. Improve, Conflicts, Experiments and the settings of
the home folder wait for a connection. Any other folder that
records no project links to Domains, where one is made; a binding this stage cannot make links to
the project's panel on the map, which holds it. A recorded code
folder the app may not read yet (`source-root-not-granted`, as after copying or moving the
ontology folder) gets the same stage (`HarnessGrantSource`, `data-harness-unread="not-granted"`):
it names the folder and its path above the title and offers choosing that folder, whose picker
grants the read, then reads again;
a pick of another folder names the one this ontology folder reads and offers to connect the picked
one instead, and "Choose another folder" connects any other in place. The failed stage, for a folder
whose files could not be read, offers that beside Read again, and so does Improve when its own read
fails. A
connection record the app refuses before reading a file (`harness-binding-invalid`, `-changed`,
`-ambiguous`: one Atlas did not write, such as one without its receipt, or one whose folder is no
longer the folder recorded) gets the same stage (`HarnessRebindSource`,
`data-harness-unread="binding-refused"`): it names the folder, says no file was read, and links to
the project's panel on the map, whose Check code measures and writes the record again; neither Improve nor Conflicts reads that
folder meanwhile. A connection record that cannot be read at all (`harness-binding-unreadable`:
damaged, written by a newer Atlas, or refused by the disk) is said as that, never as no code folder
connected: the failed stage counts nothing, offers Read it again, and links to the project on the
map, whose panel says which of the three it is. The shell-wide
`?focus=main` skip anchor every left-rail link carries is deliberately not a deep link.

**The title bar** holds the tabs, on a row under it where they do not fit, and, on the three section tabs, the tool chip, Where settings
live and Read files again; on Improve it holds Auto check (an interval or Off) and Check now,
which hides before the first check and while one runs. Improve's status is the first line of its
list, so the tabs keep one place whichever is open. A tab count is something to act on and zero
is hidden: Improve counts proposals waiting, Conflicts its pairs, Context and Guardrails their
problems with a warning dot, and Start here and Checks nothing; inventory totals sit on group headings.
The chip (All · Claude Code · Codex · …, hidden when one tool or none is
found) narrows every section to the files that tool reads; scripts, Git hooks and CI workflows stay
under every filter because they run whichever agent worked, and their groups say so
(`harness.checks.everyTool`). A tool with nothing on a tab says so and offers every tool.

**Each tab is two panes** (`HarnessPanes`): the list on the page gutter and
beside it the inspector's own box, an area of the page (`docs/DESIGN-SYSTEM.md`, "Areas of a
screen"), each as tall as the page and scrolling on its own. On Context and Guardrails, where a
file is opened from the list, the list stops at 52.5rem and the inspector takes the rest, at least two fifths, its
prose at most 40rem wide; on the other tabs the inspector is `--harness-inspector-w` (360 to 560px). The list stands where it was
left when the person comes back to Harness. The inspector's head (what is
selected) and foot (its decisions: Keep and Dismiss, Undo, Copy path, Ask an agent) stay in view
while its body scrolls; a file preview fills the body and counts the lines it shows. Conflicts and
Hooks & CI have one pane and no inspector. Nothing animates but a line of its map, after a new comparison. On a page under
840px (the agent panel beside it) Context and Guardrails show the inspector alone, and the
title bar's **Files** button brings the list in its place. Improve and Experiments start
with their list; a press on a row opens it, and the **Proposals** or **Experiments** button goes back
and forth. Conflicts never folds: there its two sides stand one over the other.

**A section tab** (`HarnessSectionView`) is its title with an (i) listing its groups
(`harness.loop.groupLine.*`), its lead, its problems, a summary (Context: what each tool reads at
session start, on Codex's 32 KiB scale; Guardrails: each tool's permission rules as one bar of
deny, ask and allow, left out when one rule file serves one tool), and one list grouped by kind.
A group's heading is the list's strongest line: its name and count in the larger body size over
the list's one strong rule; Checks names "every tool" at its right. Every row ends on a soft
divider and every name starts on one edge. A row is the name (long names lose their folder first
and keep their end), the mark of a state it carries when it carries one (`lib/file-marks.ts`: a
hollow ring for an empty file, a half-filled dot for a skill or subagent whose Claude and Codex
copies differ, where a link each copy spells from its own folder to one file is no difference,
an amber diamond for a problem; a plain file draws none), its neutral statuses,
one 14px mark per tool that reads it (each mark carries the tool's name, and where the host shows
no logos two letters stand in), and the size or the warning. Only Context names its columns
(`harness.table.*`), and there a group whose rows all have the same readers draws their marks
once on its heading line. A lone permission-rule file's row names deny, ask and allow, zeros
too.
Context with no agent file says so and offers the next step: a draft that asks an agent to write the
first one, or Set up an agent when none can take it.
Context lists in each group what Claude Code reads at the start of every session first
(`harness.loadingAlways`), then the largest file. On arrival a section tab selects its first problem,
else the top row of its first group, without moving the page. A page too narrow for both shows the
list with the tab's answer over it, and the detail only once a row was asked for. Context's per-tool load sits under the visible caption `harness.sessionRead`; Claude Code
counts its always-loaded rules even with no `CLAUDE.md`, and Codex's 32 KiB note
(`harness.context.limitInfo`) is in the title's (i), so each title carries one (i). The right column is the selected row's evidence;
arrow keys, Home and End move the selection, and the right column follows.

**Problems are decided only by the model** (`buildHarnessSetup`). Two kinds count: a hook script a
config names and the disk does not have (`harness.problemHookMissing`), one per config file and
script however many events name it; and the root plus largest nested `AGENTS.md` Codex reads over
its default 32 KiB `project_doc_max_bytes` (`harness.problemCodexCap`). A tab holding one lists it
in its problems block (`harness.problems.title`) with `harness.problems.show`, which selects its
row, and carries the warning dot. With none, nothing is drawn: no "all good" banner. Hooks in this
computer's own settings (User, Managed, System) are normal, not a problem: Guardrails names them in
one quiet line under its lead (`harness.scopes.outsideHooks`) whose `harness.scopes.outsideShow`
selects the first.

| Section | Groups |
|---|---|
| Context — files the agent reads | Instruction files (`CLAUDE.md`, `AGENTS.md`, `GEMINI.md`, nested `AGENTS.md`, `copilot-instructions.md`); Rules, each tagged Always or By path from its `paths:`, list or inline; Skills; Subagents; MCP config; Config files (`.codex/*`, a settings file with no permission rules); Ignore files; Hooks on `SessionStart` or `UserPromptSubmit` |
| Guardrails — what stops, asks, or skips asking before an action runs | In the app, Settings that skip asking first (below); Permission rules (each settings file with its deny, ask and allow counts, only the lists that hold a rule); Blocking hooks on `PreToolUse`, `PermissionRequest` or `PreCompact` |
| Checks — what checks the work afterwards | The path a change takes (below): hooks on `PostToolUse`, `Stop` or `SubagentStop` in Edit; Git hooks in Commit and Push; CI jobs and workflows in Pull request and After merge |

**Settings that skip asking** (`harness.groups.skipAsking`, `harnessSkipAsking.*`;
`docs/specs/2026-12-20-harness-guardrail-rows.md`, decision `4923bef1`) opens Guardrails in the app,
for Claude Code only. Its heading counts the rows that skip asking ("2 of 4 skip asking"), and its
lead says Atlas reads these settings and changes none of them. Four rows, always all four: the
starting permission mode (`permissions.defaultMode`, with `disableAutoMode` in either spelling and
the bypass-permissions warning `skipDangerousModePermissionPrompt` beside it), sandboxed commands
(`sandbox.autoAllowBashIfSandboxed` with `sandbox.enabled`), this repository's MCP servers
(`enableAllProjectMcpServers`) and messages from other sessions (`crossSessionInbound`). Each row is
the setting's name, its value and its source: a scope word, "Built-in default", the scope and how
many settings folders agree, or "Differs between settings folders". Rust (`harness_scopes/skip_asking/`)
reads the named keys only, applies each documented rule and built-in default per settings folder
(`~/.claude`, the app's `CLAUDE_CONFIG_DIR`, on macOS each terminal-profile home up to 16, a picked
file's folder outside any Git work tree) with the same managed and repository files, and counts a row when any folder lets a session
skip asking by it; with nothing set, two rows count (Auto, and delivered messages). A counted row's
value reads in body ink, an uncounted one stays muted. Folders agree only when the value, its kind
of source, the bypass warning and the untrusted reading all match. A value of the wrong JSON type
keeps only its type's name and gets the rule's unknown meaning; a key a file repeats keeps its last
value. When a file Atlas needed could not be read, one line under the lead names it and the reason
from the file's status (`harnessSkipAsking.unresolved`) and each row says only "May be incomplete".
The inspector shows the keys, what decides the value with each deciding file's changed date, each
folder when they differ, the effect, every file read with its value or why it is ignored there,
the order the rule takes with a link to the documentation, and what Atlas cannot see (flags, a mode switched in a session, environment variables, a
policy sent without a file). No row carries a problem mark and nothing in the group writes. When no
rule or hook stands below, the lower groups' empty line (`harness.guardrails.empty.*`) follows the
group. On macOS the terminal-profile homes are also User files for the hook lists and Where settings
live, listed after User as "Settings folder"; their folder names are shown without bidirectional or
format characters.

**Checks is drawn as the path one change takes** (`docs/specs/2026-12-14-harness-checks-path.md`):
five stages on one band, Edit, Commit and Push on this computer, a dashed boundary, then Pull
request and After merge in CI (`harness.checks.path.*`). Each stage shows its name and one count;
Pull request adds its Only in CI count. On arrival it is selected while it has any, as the title
counts them, else Push, else the first stage with something; arrow keys, Home and End move along the band. Under the band
the page has one shape on every stage: the stage's name with a line that says in plain words what
happens there, then sections in two columns (one column where the page is under 1100px), each a
heading with its count, one fact beside it, and rows that open in place.

| Stage | Left | Right |
|---|---|---|
| Edit | the hooks agents run after an edit or a reply, the whole width | |
| Commit | the Git hooks with their file and when each runs, those after a pull or a branch switch last, the whole width | |
| Push | how long the last push took (below) | the commands that run: name, command, where |
| Pull request | Only in CI, then Can't tell and workflows Atlas could not read | Before a push too |
| After merge | workflows on main, among them those a push to any branch starts | Release or by hand; under both, Missed (below) |

A command's row says **Only here**, **Also in CI** (a pull-request job's verdict names the same check)
or **Unknown** (a script Atlas does not read), in that order; a path inside a pattern is no call.
A section with no rows is not drawn and the other takes the width; one past twelve rows folds behind
`harness.checks.showAll`. Push's line says that a push from Atlas skips the hook, and the hook's file
stands at the right of the heading as a button that opens its facts, Copy file path and Ask an agent.

No row is open on arrival and one is open at a time. The open row takes a surface and shows its
command whole, whether it runs here and why, when, and the commands as written, with Copy command and
Copy file path. The arrow keys, Home and End move between rows and open nothing; Enter opens or
closes; Escape closes the open row with the focus on it. Ask an agent drafts a question in the map
conversation on `pre-push` and on any job CI runs that push does not, and sends nothing. The path is built only while Checks is drawn,
from texts the scan already read: Git hooks, workflows, check scripts and
`.github/check-programs.yml`, a declarative file that says what each script a hook or workflow
calls checks. Atlas reads it and runs nothing.

**Missed** (`docs/specs/2026-12-19-fixed-later.md`, `harness.checks.missed.*`) sits under After
merge's workflows, the whole width, in the app with a connected repository. One button asks an agent
to look through the Git history for problems fixed only after they had been merged, to group them, and
to write them as pages in `repeated-fixes/` in the ontology folder
(`docs/contracts/repeated-fixes.md`). The first look starts two months back, a later one from the last
date in the overview, and the button then reads Look again. Beside it stand what the agent reads, where
it writes and that it is told not to change code, the agent named; Show the request unfolds the text
itself. A press opens the map's conversation with that agent and sends the request as the person's
turn. Nothing is sent before it, and a named agent that is gone at the press changes the button instead
of sending the request to another. With no agent ready, a link to Agents stands in the button's place.
Atlas reads no commit and writes no page.

Once there are pages, their kinds stand there instead, in the overview's order, five until Show all, each with the
number of fixes its page names; the screen says that Atlas has checked neither. The path names their count on After merge, and Find more
the checks missed folds the request above under the list. An opened kind shows how its document begins and one press, **Look for this
in today's code** (`harness.checks.missed.today.*`). It sends the named agent a request to search today's
code for the same fault, to have a fresh agent that has not seen the search check each place, to answer in
the conversation and to change no file. An agent that cannot start another is told to say that nothing
was checked. Atlas checks none of this itself and keeps no result.

**Push times** (`docs/specs/2026-12-15-checks-push-lane-times.md`, `harness.checks.push.*`) is
the left section of Push: its title, how long ago that push was, and a Recent pushes button. Whole
push stands first, then one row per lane named in the last 20 pushes that has a time, on one axis from
0 to the larger of the goal the hook recorded and the longest time. A light bar is this time, the grey
bar behind it the lowest to the highest of the last 20 passing runs, shown from two; the dashed line
is the goal. A push past the goal says by how much in warning ink. The value at the right is a time,
Failed, Passed before, or Not run; the range in words is the row's tooltip and accessible name. Lanes
that were skipped and never passed are named in one line under the key and draw no row. There is
no median, a skip never counts as a pass, and lane times are never summed into the push. Recent
pushes lists the last 10, newest first: when, branches, time, and the lanes skipped with why. With
no record and a `pre-push` read, one line and an Ask an agent button draft a request to set
recording up, sending nothing; bound to a folder with no `.git` of its own (a repository's
subfolder), one line says push times are read at the repository's top folder, with no Ask and no
read above the folder; a record Atlas cannot read is named with its path. The figures come
from one file the app reads with the agent settings (`read_harness_scopes`):
`atlas-push-times.tsv` in the repository's common Git folder, found as Improve finds it, by fixed
name, regular, no link followed, its last 256 KiB; nothing else in a Git folder is read
(`.claude/rules/surface-exceptions.md`, the second exception; record
`docs/records/decisions/2026-12-15-harness-reads-push-times-d0d0a522-bd49-4702-809f-b24ccfb407e1.md`).

**Format 1** is open to any repository's hook. One UTF-8 file, one record per line, fields
separated by one tab, each line ending in a newline:

| Line | Fields |
|---|---|
| `lane` | name (1 to 64 characters, no tab), `pass`, `fail` or `skip`, seconds (0 to 86,400; 0 for a skip), and on a skip only an optional cause: `proven` (an earlier run passed on this same content) or `missing` (its tool is not installed here); any other word reads as no cause |
| `push` | end time in Unix seconds, `pass` or `fail`, the whole hook's seconds, the remote branch names the push updates without `refs/heads/` (each at most 255 characters), separated by spaces, at most 5, or `-` for none, and an optional budget in seconds |

A hook appends one push's lane lines and then its push line in one write when it finishes; a push
that ran no lane writes only its push line, an interrupted one writes nothing. Past 1,200 lines the
file keeps its last 1,000 through a temporary file and a rename, and recording never fails or slows
a push. Readers skip blank and `#` lines, unknown kinds, malformed lines, lane lines with no push
line after them (a malformed push line takes the lane lines before it along), a last line with no
newline, and fields past the known ones; a breaking change takes a new file name. No commit, command, path or log is recorded.

One table in `entities/agent-files` (`hookEventStep`) sorts hook events, for this screen and for the
coverage the Analysis brief counts. An event it does not name is listed under Checks as Other
events, and a hook script on disk no config names as Unwired hooks with `harness.hookUnwired`; neither
counts toward Checks' total.

A hook row shows its event as the config writes it (`PreToolUse`), the tools that read its config,
and its status: `harness.hookWired` means only that the script exists on disk, never that it runs;
`harness.hookMissing` is amber; a command that runs no script file (`pnpm lint`) is shown as written
with no status; a `.codex` hook also carries `harness.hookApprovalGate`, because Codex runs a new or
changed hook only after a person trusts it in `/hooks`, which no file records. Claude Code's
session-start read is `CLAUDE.md`, every rule with no `paths:`, and root `AGENTS.md` when
`CLAUDE.md` imports it (that file is then listed under the Claude Code filter, tagged
`harness.importedByClaudeMd`) or when the repository has no `CLAUDE.md`, as Claude Code 2.1.277 and
later read it (every `AGENTS.md` is then listed there, tagged `harness.loadingAlways` at the
root and `harness.loadingFolder` in a folder); Codex's is the root plus largest nested `AGENTS.md`.

**In the app, hook categories list every settings file, not only the repository's** (2026-11-22).
The bridge (`read_harness_scopes`, `.claude/rules/surfaces.md`, "Reading agent settings from every
scope") reads the User, Project, Local and Managed files of Claude Code and the User, Project and
System files of Codex, plus any file picked with `harness.scopes.another.action`. The list then groups
a category's hooks under one heading line per file, which stays in view while its rows scroll: the
reach in words ("this repository, shared with the team", "this computer, every repository"), the
tool's mark and name, the scope's name, which opens the popup on that scope (where the tool's own
scope name, such as Project or User, appears in the page's language, `harness.scopes.name.*`), and the path at the right. On Context and
Guardrails the repository's files (shared and local) are one heading and each file outside it
keeps its own. A row there is one script on one event across tools (`parityPlaces`), with a mark
per tool that runs it and a dashed mark, titled `harness.scopes.parity.absent`, for a tool of that
heading that does not. Its detail lists each tool's event and matchers as written and its settings
file (`harness.scopes.label.tools`), or `harness.scopes.parity.notCalled`. Checks keeps one heading
per file. The repository's files come
first, then User, then Managed and System. Entries of one file that run the same command on the
same event are one row (`mergeHookRows`): Codex lists a shell guard under `Bash`, `exec_command`
and `functions.exec_command`, so this repository's 13 Codex entries are five rows, and every
count follows the rows. A row is one line: the script's name, when it runs in a few plain words
(`harness.scopes.whenShort.*`), a missing script or a tag (a hook two files define carries
`harness.scopes.tag.twoFilesClaude` or `harness.scopes.tag.twoFilesCodex`), and its folder only
when it differs from the file's other rows. The event and every matcher as written are the row's
title and wait in the detail. A file that is not valid JSON or cannot be opened keeps its heading
with the reason. On Guardrails under the lead, and on Checks atop
the Edit stage's list, one quiet line counts the hooks listed under this computer's own settings
(`harness.scopes.outsideHooks`) and says which group holds them, with
`harness.scopes.outsideShow`, which selects the first.
The detail for a hook opens with one plain sentence of when it runs and what it may stop, built
from its event and matcher (`lib/hook-sentence.ts`), then who it applies to, and whether the script
it calls is on disk; the event, the settings file, how files combine and the config excerpt sit in
a disclosure closed by default.
Until the first read answers, the repository's rows stay and the list ends in `harness.scopes.reading`.

**Where settings live** (`harness.scopes.open`) is a header action. It opens one centred dialog: a Claude Code / Codex switch; tabs for hooks,
permission rules (Claude Code only), skills, subagents and instruction files; the tool's scopes as
one stack from the widest reach to the narrowest (`harness.scopes.order`); and the selected scope's
file, who it affects, whether Git commits it, what it holds now and how it differs from its
neighbours. Under the stack, hooks add up per scope, and one sentence says how the scopes combine
for that kind. The app counts what each file holds; permission rules are counted, never shown. From
User, the app's own `CLAUDE_CONFIG_DIR` and, on macOS, each terminal-profile home follow as
"Settings folder" rows, read without a pick. **Show another settings file** opens the native picker for any other
settings folder moved with `CLAUDE_CONFIG_DIR` or `CODEX_HOME`; a file inside another Git repository is refused with
`harness.scopes.pick.inRepository`. Escape closes the dialog.

**The detail answers why, for a hook as a cause chain.** Its title is the path with its status
badges; a problem adds one amber line of consequence (`harness.withoutScript.*`) in place of
its warning badge, so the detail states it once. A hook
then reads as three nodes in run order, When, Called by and File it calls (`HarnessCauseChain`,
`harness.loop.chain.*`), unboxed tints joined by links, stacked in a narrow detail and side by side
from 48rem, each path wrapped rather than cut so its file name is always read; a missing script makes the last link and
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
own, centred on that line. Any other item reads as its facts: the file name, over its path only when no preview below names
it (a skill reads as its folder name, its frontmatter `description` as a quote with
`harness.skillReadOnUse` and its SKILL.md size, which is also the row's size, the folder's total
as `harness.skillFolderSize`, and its file behind `harness.fileRaw`), one
sentence of when it is read where its group decides that for every tool (`lib/read-when.ts`;
left out otherwise), the size, the tools that read it (each claim cited where a tool's
documentation was checked), the status with its explanation as text and the declaring text for a
script or workflow, then the content. A skill or subagent whose copy for the other tool differs
says so once in a neutral callout, shows only the lines one side alone has, and opens both side by
side on shared rows (`HarnessDriftDiff`) on request.

One action row ends the evidence. For an item holding a problem, while an agent the app can run is
found, `harness.loop.askAgent` puts a fix request naming the script, its config, its event and the
calling line (or the file and the size Codex reads) into the map conversation's input box and opens
the map: a `draft` chat intent (`queueAgentChatIntent(…, 'draft')`) only fills the box, and nothing
leaves until the person presses send. The row also copies the path a fix starts from
(`harness.loop.copyConfigPath` for a hook, `harness.loop.copyPath` otherwise) and names the tools
that read a hook. Harness writes nothing: the harness source stays read-only. In the list an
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
(`src-tauri/crates/connected-code/src/harness_source/`), classified by `entities/agent-files`, the classifier the docs
sidebar uses — one store, not a second. Where a
read is refused or a file is out of reach, these views name what they cannot reach instead of
drawing a shorter list and calling it the inventory.

**A refused read is never an empty harness** (2026-10-17). Only a path that is not there reads as
absent. A refusal that leaves nothing readable fails the whole reading, and the screen says why
instead of drawing an empty table: the bridge refusing the source root or its connection record,
an unsupported platform, or the root itself being gone or unlistable. A refusal of one path inside
a readable root skips only that path (a link to a file outside the allowlist or to a secret-named
one, a file too large or not text, one that changed or could not be opened while read): the scan
carries on, the report lists each skipped path with its reason, and the result opens with one
quiet line naming them (`harness.skipped`), three at most, then how many more. The harness commands take the opened folder and a project, never a path: they read
that project's one recorded code folder (the file scan, with no project named and no connection
record, the opened project around the map or the code folder opened as it is), and only when the app already holds its read grant (the
repository containing the opened folder, or a folder picked in the app since it last opened). Inside it they return the
allowlisted harness files' text, configuration reduced to names, hooks and scripts, and every
other file's name only (`.claude/rules/surface-exceptions.md`). On Windows each name on the way is opened as itself, so a link and a file that is only in the cloud are named among the files not read. A folder that gives no answer for 20 seconds, such as one on a dead network drive, is named with **Read it again** (`HarnessNoAnswerYet.tsx`).

**Improve checks Claude Code's memory and sessions on its own and proposes at most three changes**
(2026-12-11, `docs/specs/2026-11-27-harness-self-improvement.md` slice 1, records `a5248290` and
`d73dd377`). It is app only; the website shows the app-only page. From connecting a repository
until its first check ends, Improve is its title with Check now beside it and what a check reads,
keeps, sends and changes, with no board; Start here says the same in one line, and no file under a config home is opened
before that notice has rendered once. The app then checks
in the background, at most about once a day, after a session ends, while the Mac is not busy (a
day overdue, even when it is), at background priority, and never while the app is closed. A check
reads the repository's session files by the Tokens inspector's folder and file rules and keeps
numbers only: counts, sizes, times, short session ids, and tool and hook names, never what the
person or the agent wrote. A Claude Code agent-teams teammate writes its own file beside its
lead's; its first lines name the team, which is named after the lead's session, so the check
counts it, and any subagent it starts, as runs of the lead's session, the way it counts a
subagent run, under the type its first line names. A teammate works through several rounds, so
its calls never count toward briefing subagents narrowly; one in a team given its own name has no
lead to join and stays a run under its own short session id. It sends nothing, and its end raises no toast, card or notification.

- **One board of seven habits.** The left column is one board on one scale: each habit's share
  of the last 7 days' context tokens or turn time is a bar against a 2% tick (`measured` in the
  check's state, every kind in order). Groups read Proposals, Kept and the rest; before the first
  check there is no board, since an empty bar reads as a measured zero. The rest keeps every kind not proposed, kept or
  skipped, whatever its share: it reads Below the bar while all sit under the tick, and Not
  proposed, with why, once one is measured past it (most often seen in fewer than 2 sessions, or
  waiting behind the three shown). The 2% label sits on the first group drawn on the scale. Tab
  reaches the selected row, or the first while none is; arrow keys, Home and End move the
  selection; the inspector holds the selected row's detail, the first-check
  panel, or what the last check read, whose closest kind is the nearest under the tick.
- **Proposals.** Up to three, ranked by that share: start a new session for a new task, read only the part of a large output, reuse a
  command's output, brief subagents narrowly, run long commands in the background, wait for one
  notice instead of checking again, and take turns on heavy commands that overlap another
  session's (with an (i) on how sessions share one Mac). Each detail draws its kind's largest
  figure as a field of dots, white up to the limit and blue past it, under a sentence with the same
  figure and limit; the limit comes with the proposal from Rust (`problem.limit`). One dot is one
  call or turn, 1,000 tokens, 100 characters or 10 seconds, and more once a field would pass 3,000
  dots, as its key says. Repeated and overlapping commands, and a session long only by its
  messages, have no such figure, so the sessions stand there instead (short id, time, figure);
  elsewhere those open on a press. Below it are the week's count and share (as a multiple once the
  part passes the whole Atlas measured) and the note the agent
  would read; a press on its file name shows the note and its one index line as they will be
  written. How a kept change is judged is told after Keep, not before. The proposals
  are rows between hairlines, never cards that hold other frames. A kind needs the pattern in
  two sessions; a kind whose starting point has fewer sessions is still keepable and says how many
  more it needs.
- **Nothing is written until Keep.** Keep writes one new note in Claude Code's memory folder and
  appends one line to its index, the text built in Rust from the app's language, never sent by the
  page; a file changed since the check refuses the Keep. **Undo** puts both files back byte for
  byte, and a note the person edited stays, with only its index line removed. **Dismiss** offers
  Not now (shown again only once the figure grows by half) and Never for this; What this read
  restores either. Managed settings replace Keep with Copy.
  Where the last check found no memory folder, the press itself looks again. A folder it finds is shown with its path and nothing is
  written yet; the next press writes there. A folder the person chose is never replaced by another: where it is not found, or where only one
  folder was found and a place that may hold another could not be read, the page asks, and nothing is written until the person presses one.
- **A kept change shows whether it helped.** Its row draws the usual range before it, the average
  before as a tick and the average after as a dot coloured by its verdict, with the figure as
  before → after; its detail adds the bytes the Keep added and Undo. Weekly figures stand open
  under the board, under their own heading: the week before the first check against this week, each row named
  in plain words with its unit, lower being better. A kept
  change is judged once, against the up to 20 sessions before it: Helped, No change or Worse
  against a usual range, or Not enough history to judge; until then it reads Watching with how
  many of 15 sessions followed. Nothing else is summed: no score, points or streak.
- **Around the view.** The rail's Harness item draws no number: the Improve tab carries the count,
  and Needs you, when nothing waits there, says in one line how many proposals are here
  ([for-you.md](for-you.md)). Settings › Privacy · data › Stored on this computer holds Harness
  history: its size across repositories (kB under a megabyte) and Delete, the background switch, how long numbers stay
  (30 days, 120 days by default, 1 year, or Off, which keeps no number once Claude Code deletes
  its session file), and Claude Code's own `cleanupPeriodDays`, read only. Delete empties the
  history; proposals still come from the session files Claude Code keeps.
- **Where the numbers live.** The app's data folder, `harness-improve/<SHA-256 of the
  repository's real path>/`, folders mode 0700, deleted when the repository leaves the app's
  list. `pnpm harness:seed-ledger` seeds a synthetic four-week history there to show a verdict,
  and `pnpm harness:improve-fixture` writes the largest measured session-folder shape for the
  performance figures (`docs/DEVELOPMENT-CHECKS.md`). On Windows Improve does not check, because
  it reads the Mac's load to stay out of the way.

**Conflicts names the branches that will collide before either is merged**
(2026-12-12, `docs/specs/2026-12-12-harness-conflicts.md` slice 1, record `ded93434`). App only.
The app tries the merge of every two branches checked out in the repository's worktrees, and
of each with the base branch, at most 200 in one read, and the tab lists only the pairs Git stops on.

- **The tab.** Drawn only once the first answer says there are two or more worktrees, so the tab
  set changes at most once. Its number is the pairs that collide, with the warning dot above zero;
  a pair with a branch nobody works on (no agent, no commit for seven days) is drawn last, quieter and
  with "No commit for 7 days", and not counted, though the page's heading counts it.
  `?view=conflicts` with one worktree says there is nothing to compare (`harnessConflicts.one.*`).
  Start here draws the first pair that collides when nothing else is broken.
- **The map** (2026-12-30, `MergeMap`; order in `branch-rows.ts`, geometry in `merge-lines.ts`). Each
  branch is a line in its own hue on its way to the base branch. One whose every pair was compared and
  merges arrives there. Two that conflict run into each other, with the file named where they meet;
  one that conflicts with the base branch meets its mark on the base branch's own line. One with a
  pair nobody compared is a dotted line that stops, with the reason beside it. A branch stands beside
  its partner, a pair further apart meets in a later column, and no line runs over a file's name.
  More than five clean branches, or five not compared, fold behind one row. The mark beside a name is
  the agent at work there. A long name gives way in its middle and is whole in its tooltip. The map is
  a list of buttons for the keyboard: arrows walk the conflicts, Enter opens one, the first is open.
- **Under the map**, a tab for each file of the chosen conflict (none where the one conflict has one
  file), a line that says whose agent takes the request, then both versions of the same lines
  face to face, one place on one row, each with its branch, the newest commit that changed the file
  and **Copy request**. Words a side changed against the text before both stand on its hue; that text
  folds under its place. An excerpt is eight lines, with Show all for the rest of the 40 the read
  sends of one text, named with how many there are. A file too large to show, or one a Git setting
  names a merge program for, has a sentence instead of lines and counts as conflicting where both
  sides changed it. No such program runs for the comparison, not the person's own either: it may
  write files in the folder.
- **With no conflict** every line arrives, and two branches that changed the same files are joined by a
  dotted line with their number; the files are listed below. "No branches conflict right now" is said
  only when every pair got a verdict. With some left out the title is "No conflict found so far" and
  the sentence counts the compared pairs of all; with none compared the page says the branches could
  not be compared and that a conflict is unknown (`harnessConflicts.notCompared.*`). **Compare again**
  in the title bar goes on with the pairs past the limit; its tooltip has the time of the comparison,
  and the (i) beside it says how a comparison works.
- **Copy request** puts a note for one branch's session on the clipboard, only on the press
  (`conflictNote`, `src/views/architecture/ui/conflicts/conflict-note.ts`): the other branch and its
  folder, the lines, the reasons and what to do, at most 200 lines. Its first line says that quoted
  text is data: names and paths stand between backticks and lines inside fences, both longer than any
  run of backticks quoted, and characters nobody sees are left out. Places past that are named by file
  and line. What the request says shows it before the press, with the reminder that the agent sends it
  to its provider. Atlas settles nothing: there is no merge editor and no button that takes a side.
- **After a commit** the lines of a changed pair move from their old end to the new one, at once with
  reduced motion. A pair that no longer conflicts leaves with one line until the person leaves the
  tab, said only when the new answer compared both branches (`compared`) and did not leave the pair
  untried: a removed worktree, a switched branch or a stopped rebase takes a row away without a
  word. When one side was merged and the other now collides with the base branch, that pair takes its
  place and no such line is said.
- **Reading** (`useHarnessConflicts`, `src/entities/harness-conflicts/`): while any Harness tab or
  Workshop is shown, at first and when Workshop's fingerprint changes, at most once in ten seconds,
  and never while the window is hidden. A press inside the ten seconds waits for them. A read that
  ends after a newer one is dropped. A failed read keeps the last map under it with its time.
  Nothing is stored.
