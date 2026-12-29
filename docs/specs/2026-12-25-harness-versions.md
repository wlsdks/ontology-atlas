---
title: "Harness versions: save the rules, choose them per model, go back"
doc_type: spec
status: draft
area: harness
date: 2026-12-25
decisions: [eac1fff5-c2bc-406d-aa34-c9059bd74848, 0024616b-1bf1-4e34-bc37-917fb7f13fb9]
---

# Harness versions: save the rules, choose them per model, go back

## Decision

**Build smaller.** The owner settled this plan on 2026-12-25 and gave the word to build slice 1 on 2026-12-29, once the trial
passed (*The trial*). A person saves what their agent reads in a project as v1, v2 and so on, picks one beside the model when a new worktree starts,
keeps a pick as that model's usual one, and goes back in one press. A picked version is laid into that task's own worktree only.

| Asked for (the owner, 2026-12-25) | Where it went |
|---|---|
| Save a harness and choose it per agent model; v1 or v2 for the same model | Slice 1 |
| Not difficult | One new word ("Rules v2"); a person who never saves meets one button |
| A map that points people and AI the way; all features working together | Slice 2: the map shows where versions differ. See *One loop* |
| A tool that learns, grows stronger and fits its user | Slice 3: a repeated correction becomes the next version, tried on one task first |
| Several projects at once | A version belongs to one project (*Scope*) |

## Person and moment

A developer who hands changes to Claude Code (decision `1c8b10e1`) wants to change an instruction file and hesitates, because
what works now might get worse. Remembered for: *I can try new rules on one task and go back.*

- *Request* (the owner, 2026-12-25): choose saved harnesses by model, and v1 or v2 for the same model.
- *Episode* (this repository, 2026-12-18 to 25): 87 of 350 first-parent merges changed `AGENTS.md`, rules, skills or agents.
- *Belief*: a result got worse and the person wants last week's rules back at once. No outside developer was asked.

## Today

Read at `284f061a37`. Nothing in code saves a set of harness files or switches between sets.

- **The start line** is made by `agent_line.rs` in `terminal-host`. `hand_over.rs` writes one settings file per run, with the status
  line and the hooks the chat panel needs, and the line passes it with `--settings=`. Claude Code takes only the last `--settings`,
  so what a version excludes goes into that file and never into a second one.
- **A start has four forms** (`TalkStart`): first, continue, go on with a message (`GoOnWith`), and continue or the spare. None names a model.
- **Where `claude` is an alias, a function or a script** that Atlas cannot read as Claude Code itself, the line passes no settings and
  starts it all the same. That is right for a status line and wrong for a version.
- **The start box is gone.** A task starts in the new worktree window (`src/views/work-status/ui/work/new-worktree/`), whose foot
  has the choice of the agent: Claude Code, or a terminal alone. Codex is not offered there.
- **The models** stand in the sheet beside Send (record `4cd84ebf`), read from `modelsTold` in `src/features/agent-talk/`.

**What people do instead:** `git log`, a branch, or a copy beside the file. Git keeps history. It does not run two sets of rules at
once, choose one per model, or record which task read which.

## Problem and alternatives

How a version reaches a task was first tried with Claude Code 2.1.358 in print mode, against a scripted stand-in for the model:

| Way | Result | Verdict |
|---|---|---|
| Replace the files in the worktree | read correctly; a merge from main that touched one of them stopped | loses |
| Start flags alone (`--add-dir`, `claudeMdExcludes`) | old skills and agents came along; rules with `paths:` were not read | loses |
| **Lay the files beside the originals, exclude the originals** | only the picked text was read, also for a scoped rule; a denied file stayed denied and a hook ran; `git status` was empty, `git add -A` took nothing; the same merge went through; the main folder was untouched | **chosen** |

Comparing was drawn three ways. **The map with only the difference lit** is chosen. A path that grows from v1 to v3 feels strongest,
but says that newer is better. Everything in the start box is lightest, but has no room to compare. A map of all rules says
nothing: here one of them alone covers all 90 concepts that name a path.

**The belief that would sink it:** people make a second version.

## The trial

Passed on 2026-12-29 with Claude Code 2.1.358 in its interactive terminal and a real model, on one real correction in this
repository ([post](../experiments/2026-12-29-only-the-picked-rules-were-read.md)).

| Asked | Seen |
|---|---|
| `/memory` lists the picked files and none of the originals | yes, also after Continue and for a rule with `paths:`. It always shows a `CLAUDE.md` at the root as a file to open, even where there is none |
| A denied file stays denied | yes |
| Finished, continued once, merged without a rule file | yes: one document in the change, though main had changed four rule files meanwhile |
| Only the picked text reaches the model | of four words planted in the folder's rules, one in a file that came with the merge, the session and its subagent knew none; without the exclusions a session knew all four |

The last line is also the limit: **`claude` started by hand in the task's folder reads both sets.**

## What a version is

A full copy, taken on a press, of what Claude Code reads at the root of one project, with the paths the files have:

- `CLAUDE.md`, at the root or in `.claude/`, and `AGENTS.md` where `CLAUDE.md` brings it in or there is no `CLAUDE.md`;
- `.claude/rules/**/*.md`;
- **every file these bring in with `@`**, and what those bring in, as deep as Claude Code follows. Without one Claude Code says
  nothing and the text is gone. An `@` that leads outside the project by a relative path would break in the copy, so nothing is
  saved and the pane names the line. One in the home folder (`@~/`) reads the same from anywhere and is not copied.

**A file the agent may not read is in no version.** Claude Code takes a file that `permissions.deny` keeps from being read for no
instruction either, but would read a copy of it. So Atlas leaves out what `Read(…)` denies in any settings of the run, by the same
patterns, both when it saves and again when it lays a version.

It has a number that is never used again, a date and the project's key, which is the repository's shared Git folder, so every
worktree of it is one project. It is never edited. It lives in Atlas's app data on this computer (`0600`) until the person deletes it.

| In it | Later | Never in it |
|---|---|---|
| instruction files, rules, what they bring in | skills, subagents, an `AGENTS.md` or `CLAUDE.md` in a subfolder, which is read from the folder as today | permissions, hooks, settings: always the folder's own; accounts, secrets, `~/.claude`, `CLAUDE.local.md`, memory |

**Why safety stays outside.** Choosing older rules must never switch off a guard. Permissions and hooks are enforced; an
instruction file is only read. The limit, said beside the choice: a prohibition that stands only as a sentence can be missing from
an older version. What must hold belongs in a permission or a hook.

**Scope.** Rules name folders of one repository, so a version belongs to one project. With several projects open, each task reads
its own project's version. Using one elsewhere is a copy that becomes that project's next version (Later).

## Flow

1. When the person opens Harness, Context, one button reads `save`. Pressing it makes v1 at once: no name, no form. The pane says
   that the folder equals v1. The tab `tab` and the choice in the window appear only then.
2. When a rule file changes later, by hand, by an agent or by a merge, the button reads `save` with v2. Atlas saves nothing by itself.
3. In the new worktree window, model and rules stand in the foot beside the agent. The models are those of the sheet beside Send.
   Without a pick the rules are the model's usual version, else the folder's. A pick counts for this task.
   **Both are hidden** for a terminal alone, where the task goes on in a worktree that is there, and where nothing was ever saved.
4. When they press Create, Atlas makes the worktree as today, lays the files under `.claude/rules/atlas-version/` with a
   `.gitignore` of `*`, puts the exclusions into the run's one settings file, with a denial to edit the copy, and starts `claude` with that model.
5. Every later start of the task, by Continue, with a message or over the spare, has the same model and version. The task's line keeps both.
6. While the agent runs, the task says `whileRuns`. When the agent ends, by itself or with its terminal, Atlas removes the copy, and the
   person's shell in the same terminal finds the folder's own rules alone. What a crash left is removed before the task is next shown.
   A copy that somebody wrote in all the same is never removed: the task says `copyChanged`, and starts again once it is gone.
7. When the agent of the first task on a version that is not the model's usual one finished an answer, its card asks once `keepAsk`, with `keepYes` and
   `keepNo`. Nothing changes without an answer.
8. The tab lists the versions, newest first, each with the models that use it. `goBack` puts a model back on an older version: its
   next tasks start on that one, running tasks stay, and the newer version stays in the list. `folder` is always one of the choices.

**A running task keeps the version it started with**, after a new default, a changed model or Continue. Its subagents read the same
one. A version that a listed task has cannot be deleted; its row says which task.

**Not in slice 1:** comparing two versions, the map with the difference, `intoFolder`, proposals (`tryNext`) and the dots per task.
The map stays the way to compare (decision (3)); slice 2 brings it.

**One loop, later.** The map's concept panel lists the rules read there. Work starts with them. Review shows model and version on each
change. Harness compares and proposes. Needs you holds a proposal. All five read one record: task, model, version.

## When it cannot be used

A version that is not certain to be the only rules read starts nothing. The task's stage says `layFailed` with one of these
reasons, and offers *Start with my folder's rules* and *Try again*:

- `claude` is an alias, a function or another program to which Atlas cannot pass settings. The line itself decides this, at the
  call, as it does for the status line today: it is the only place that knows what the person's shell opens;
- that `claude` is older than 2.1.239, which reads a rule behind a link even where it is left out;
- settings of the run cannot be read, so what the agent may not read is not known;
- the files could not be laid: a link on the way to `.claude/rules`, a full disk, or a folder `atlas-version` that Git tracks;
- the saved version is damaged or gone;
- the settings file could not be written.

**`claude` started by hand** in the task's folder, in another terminal or beside a paused agent, reads both sets while the copy lies
there. Atlas cannot stop that and says it (`whileRuns`).

**Where:** macOS and Linux. On Windows the saved versions can be looked at and the window offers no choice. A Codex task never shows it.

## What it says about better

Never that a version is better. A study of 288 runs found no measurable effect of how context files are given, and needs 120 to 200 tasks
to see a 10-point difference ([arXiv 2607.27250](https://arxiv.org/abs/2607.27250)). Another found no general gain and over 20%
more cost ([arXiv 2602.11988](https://arxiv.org/abs/2602.11988)). So the pane shows, in this order: what changed, where it is read,
and folded below, one dot per task for how often the person spoke again and how long it took, with `caveat`. A version that
removes rules is as good a proposal as one that adds.

## States

Website: none.

| State | What the person sees | What they can do next |
|---|---|---|
| Nothing saved, or still loading | today's screens, and the button `save` | save, or nothing |
| One version | `onlyOne` | change a rule, save v2 |
| Not saved: an `@` out of the project, a file that cannot be read | the pane names the file and the line | change it, press again |
| Not started | `layFailed`, and no agent starts on other rules | start on the folder's rules, or try again |
| A version that cannot be read | its row says so | delete it |
| Largest real case | 30 versions; the newest 10 and those in use, the rest behind one press | delete |

## Copy

The words stand in `messages/<locale>/ruleVersions.json`, which Work reads too. Korean drafts stand beside this file, outside `docs/`.

| Key | Where it appears | English |
|---|---|---|
| `save` / `same` / `tab` | Context / Harness | Save rules as {version} / Same as rules {version} / Rule versions |
| `rules` / `folder` / `usual` / `usedBy` | the window and the tab | Rules {version} / My folder's rules / The usual one / In use by {models} |
| `pickModel` | under the choice, no model picked | Pick a model to start on its usual rules. |
| `guards` | under the choice | Permissions and hooks, such as blocking secret files, stay the same in any version. |
| `whileRuns` | the running task | Works with rules {version}. If you start claude yourself in this folder, it reads your folder's rules as well. |
| `keepAsk` / `keepYes` / `keepNo` | the task's card, once | Use {version} for {model} from now on? / Use {version} from now on / Just this once |
| `goBack` | Rule versions | Back to {version} / Back to my folder's rules |
| `onlyHere` / `onlyOne` | Rule versions | Saved rules stay in Atlas on this computer. A change here applies from the next task; running tasks keep theirs. / Only {version} so far. Change a rule and save again. |
| `listNotRead` | Context, in the place of the save | The list of saved rule versions is damaged, so none can be used or saved. Tasks start with your folder's rules. / A newer Atlas wrote the saved rule versions. Update Atlas to use them. |
| `pickFolder` | under the choice, the list cannot be read | The saved rules cannot be read now. Pick your folder's rules to start. |
| `copyStillRead` | the task | Another agent in this worktree still reads saved rules, so nothing was started. End it, then try again. |
| `copyChanged` | the task, also as its agent ends | The agent, or someone else, changed the saved rules in .claude/rules/atlas-version of this worktree, so Atlas did not delete that folder. Move what you need into your own rule files, delete the folder, then try again. |
| `layFailed` / `onFolder` | the task | Rules {version} could not be used, so nothing was started. {reason} / Start with my folder's rules |

Slice 2 and 3 keep their words for later: `intoFolder` (Put into my folder), `others` (Change other models), `noPlace` (No place on
the map), `caveat` (One dot is one task. Tasks differ in size, so this does not say which version is better.), `tryNext` (Try it on
the next task).

## Mistakes and edge cases

- **The wrong version was picked.** The task's card names it. Stop and start again; nothing in the folder changed.
- **A rule is edited inside a task.** The original is an ordinary file and goes to Review as today. Atlas's copy stays out of Git.
- **A secret in an instruction file.** The copy stays on this computer. Atlas masks nothing.

## Out of scope

Codex; Windows; versions for a team; automatic saving; names; merging two versions; a score; sessions started outside Atlas.

## Acceptance criteria

1. (new) Given v1 and a folder whose rules differ, when a task starts on v1, then a stand-in for the model receives every v1 text,
   scoped rules and files brought in with `@` included, and none of the folder's. Where `claude` is an alias that hides what it
   opens, nothing starts and the reason shows.
2. (new) Given a denied file and a hook in the folder's settings, both hold in a task on any version.
3. (new) After that task commits with `git add -A` and merges a main that changed the same rule, its change holds no file of Atlas
   and the main folder's bytes are the same as before Start.
4. (new) Given v2 as Opus's usual one, `goBack` starts the next Opus task on v1, while a running task and its Continue stay on v2,
   as does going on with a message.
5. (new) With no version saved, the new worktree window and the start line are the same as before this feature, byte for byte.

## Risks

- **It rests on Claude Code's own behavior** (`claudeMdExcludes`, rules in a folder, `@` paths). Criterion 1 is run by hand against a
  new release, as the other tests with the real program are. When it fails, the choice is switched off and says why.
- **Copies go stale**, since rules change daily here. So a version is saved on a press and the folder stays the default.
- **The foot of the window grows** from one choice to three. Only a person who saved a version sees that.

**Rules that change**, in the record `0024616b` of 2026-12-29: `aa764ca0`, by which Atlas creates no instruction file (new: only
its own ignored copy in a task's worktree); the exception `hosted-agent-terminal` (`--model`, what the settings file may exclude, the
copy); `local-first.md`, promise 3, for the store. `ffd59b03` (no write tool for agents touches a version) and `e47518a9` (Codex
apart) stand.

## Forecast

45% that, four weeks after release, the owner has saved a third version and changed a model's version at least once. The lead reads
the store. If hardly anybody saves a second version in that time, slices 2 and 3 are not built.

## Later

1. **Slice 2:** comparing on the map, and `intoFolder`, once a second version is in use: a normal change on a new branch, which is
   how teammates and terminals outside Atlas get the rules. **Slice 3:** a proposal as the next version,
   and the dots per task, once the test of [Learn from corrections](2026-12-25-learn-from-corrections.md) passes.
2. **Skills and subagents** (supplying other skills was not tried); **Windows**; files in subfolders; **Codex**, with its own trial; **a copy to another project**;
   **the same task on two versions**, which costs twice.

## Guesses

The words were read twice by stand-ins for a new developer, not by people; the last corrections were not read again. That people
find the choice in the window's foot was not tried.

## What the owner decided

Asked and answered on 2026-12-25, all four as recommended (record `eac1fff5`). It settles the plan, not the start of building.

1. **Permissions, hooks and settings stay out of a version.** Otherwise a pick could switch off a guard.
2. **On screen it is "Rules v2"; the menu stays Harness.** Readers did not know what a harness was.
3. **Two versions are compared on the map, with only the difference lit.**
4. **After 2.18.0 and the plan for several projects**, the trial first, then slice 1 only.

## Revisions

- 2026-12-25: first draft; the owner then decided its four open questions as recommended.
- 2026-12-29: the trial passed and the owner gave the word for slice 1. Brought up to main after 2.19: the start line is made in
  `agent_line.rs`; one settings file per run; the new worktree window in place of the start box; the models of the sheet beside Send;
  no start where settings cannot be passed; the copy goes when the agent ends; files brought in with `@` belong to a version; macOS
  and Linux first. The tab comes with slice 1 as a list, without comparing, since going back needs a place.
- 2026-12-29: slice 1 built. "My folder" became "My folder's rules", since the choice stands beside a model and a folder is no
  rule; the save names the rules, since Context holds more than them. `whileRuns` stands over the task's terminals for as long as
  the agent runs, also with no terminal open there, since a person may start claude in one of their own.
- 2026-12-29: after the review and a walk in the app. The question whether a model keeps a version comes with the first finished
  answer, not with the end of the program, which most people leave open. A folder beside the copy whose name only begins like it
  was read twice, so the exclusions name it too. A start on the folder's rules first clears a copy that still lies there. A list of
  versions that cannot be read says so in Context, and a version that was picked stays picked until the person takes the folder's.
- 2026-12-29: a second review before the merge, each point tried with the installed Claude Code. A file under a `Read` denial became
  readable through its copy, so none is saved or laid. What an agent wrote in the copy went with it, so the run may not edit the
  copy and a changed one stays. In a worktree with a letter such as `(` or `[` in its path both sets were read, since the
  exclusions take no `\`: such a letter is now `?`. Claude Code 2.1.238 reads both sets behind a link, 2.1.239 does not. *Start
  with my folder's rules* gave the version up even where nothing could start.
