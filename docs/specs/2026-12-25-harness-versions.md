---
title: "Harness versions: save the rules, choose them per model, go back"
doc_type: spec
status: draft
area: harness
date: 2026-12-25
decisions: [eac1fff5-c2bc-406d-aa34-c9059bd74848]
---

# Harness versions: save the rules, choose them per model, go back

## Decision

**Build smaller, after a short trial.** The owner settled this plan on 2026-12-25 (*What the owner decided*); building waits for
their word. A person saves what their agent reads in a project as v1, v2 and so on, picks one beside the model when a task starts,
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

Read at `38d50b5f`. No policy brief was read. Nothing in code saves a set of harness files or switches between sets.
[Agent settings](2026-11-22-harness-agent-settings.md) plans a history of *hooks* per settings file (record `3b55c4d4`); it is not
in code. Work's start box shows the tool, no model. Its line is fixed in `src-tauri/crates/terminal-host/src/claude_line.rs`.
**What people do instead:** `git log`, a branch, or a copy beside the file. Git keeps history. It does not run two sets of rules at
once, choose one per model, or record which task read which.

## Problem and alternatives

How a version reaches a task was tried with Claude Code 2.1.358 in print mode, against a scripted stand-in for the model:

| Way | Result | Verdict |
|---|---|---|
| Replace the files in the worktree | read correctly; a merge from main that touched one of them stopped | loses |
| Start flags alone (`--add-dir`, `claudeMdExcludes`) | old skills and agents came along; rules with `paths:` were not read | loses |
| **Lay the files beside the originals, exclude the originals** | only the picked text was read, also for a scoped rule; a denied file stayed denied and a hook ran; `git status` was empty, `git add -A` took nothing; the same merge went through; the main folder was untouched | **chosen** |

Comparing was drawn three ways. **The map with only the difference lit** is chosen. A path that grows from v1 to v3 feels strongest,
but says that newer is better. Everything in the start box is lightest, but has no room to compare. A map of all rules says
nothing: here one of them alone covers all 90 concepts that name a path.

**The belief that would sink it:** people make a second version. **Trial before slice 1**, one day on the owner's Mac: one real
task in the interactive terminal with a real model and the files laid beside by hand. Pass: `/memory` lists the picked files and
none of the originals, a denied file stays denied, and the task is finished, continued once and merged without a rule file in it.

## What a version is

A full copy, taken on a press, of what Claude Code reads in one project: `CLAUDE.md`, `AGENTS.md` where `CLAUDE.md` brings it in,
and `.claude/rules/**`, with their paths. It has a number that is never used again, a date, an automatic line on
what changed, and the project's key. It is never edited. It lives in Atlas's app data on this computer (`0600`), as the hook
history of `3b55c4d4` will.

| In it | Later | Never in it |
|---|---|---|
| instruction files, rules | skills, subagents | permissions, hooks, settings: always the folder's own; accounts, secrets, `~/.claude`, `CLAUDE.local.md`, memory |

**Why safety stays outside.** Choosing older rules must never switch off a guard. Permissions and hooks are enforced; an
instruction file is only read. The limit, said in the box: a prohibition that stands only as a sentence can be missing from an
older version. What must hold belongs in a permission or a hook.

**Scope.** Rules name folders of one repository, so a version belongs to one project. With several projects open, each task reads
its own project's version, and a task that names two reads each folder's own. Using one elsewhere is a copy that becomes that
project's next version (Later). Counts are kept per project and never added up across projects.

## Flow

1. When the person opens Harness, Context, one button reads `save`. Pressing it makes v1 at once: no name, no form. The pane says
   that the folder equals v1. The tab `tab` and the choice in Work appear only then.
2. When a rule file changes later, by hand, by an agent or by a merge, the button reads `save` with v2. Atlas saves nothing by itself.
3. When the person opens the chip in Work's start box (`chip`), they pick a model and a version. Without a pick it is the model's
   usual version, else the folder. A pick counts for this task.
4. When they press Start, Atlas makes the worktree as today, lays the files under `.claude/rules/atlas-version/` with a
   `.gitignore` of `*`, and starts `claude` with that model and with settings that exclude the originals. Continue repeats both.
5. When the first task on a version that is not the model's usual one ends, its card asks once `keepAsk`, with `keepYes` and
   `keepNo`. Nothing changes without an answer.
6. When the person opens the tab (slice 2), versions stand on the left with the models that use them, and the map shows only the
   places where the difference to the version before is read. A changed file that is read everywhere has no place, so words say it.
7. When they press `goBack`, the model's next tasks start on the older version. Running tasks stay, and v2 stays in the list.
8. When they press `intoFolder`, Atlas makes a normal change on a new branch, and Review shows it. This is how teammates and
   terminals outside Atlas get the rules.
9. When a correction repeats (slice 3), [Learn from corrections](2026-12-25-learn-from-corrections.md) finds the line. For the whole
   repository, `tryNext` makes it the next version and uses it for one task only. The drawing shows a line about one place (refunds),
   which that spec keeps on the map instead. Its test decides before slice 3, so that one line never has two homes.

**A running task keeps the version it started with**, after a new default, a deleted version, a changed model or Continue. Its
subagents read the same one. A task whose model was changed counts for no version.

**One loop.** The map's concept panel lists the rules read there. Work starts with them. Review shows model and version on each
change. Harness compares and proposes. Needs you holds a proposal. All five read one record: task, model, version.

## What it says about better

Never that a version is better. A study of 288 runs found no measurable effect of how context files are given, and needs 120 to 200 tasks
to see a 10-point difference ([arXiv 2607.27250](https://arxiv.org/abs/2607.27250)). Another found no general gain and over 20%
more cost ([arXiv 2602.11988](https://arxiv.org/abs/2602.11988)). So the pane shows, in this order: what changed, where it is read,
and folded below, one dot per task for how often the person spoke again and how long it took, with `caveat`. A version that
removes rules is as good a proposal as one that adds.

## States

Website: none. macOS only, as Start is. Words only: no picture of the error states yet.

| State | What the person sees | What they can do next |
|---|---|---|
| Empty, or still loading | today's screens, and the button `save` | save, or nothing |
| One version | `onlyOne` | change a rule, save v2 |
| Error | files not laid down: `layFailed`, and no agent starts on other rules. A version that cannot be read: its row says so | start on the folder's rules, try again, or delete that version |
| Partial: a rule names a folder that is gone | the rule with `noPlace`, unlit | save a new version |
| Largest real case | 30 versions; the newest 10 and those in use, the rest behind one press | delete |

## Copy

New keys under `harness.versions`. Korean drafts stand beside this file, outside `docs/`.

| Key | Where it appears | English |
|---|---|---|
| `save` / `same` / `tab` / `chip` | Context / Harness / Work | Save as {version} / Same as {version} / Rule versions / {model}, rules {version} |
| `folder` / `usual` / `usedBy` | both lists | My folder / The usual one / In use by {models} |
| `guards` | under the choice | Permissions and hooks, such as blocking secret files, stay the same in any version. |
| `keepAsk` / `keepYes` / `keepNo` | the task's card, once | Use {version} for {model} from now on? / Use {version} from now on / Just this once |
| `goBack` / `others` / `intoFolder` | Rule versions | Put {model} back on {version} / Change other models / Put into my folder |
| `onlyHere` / `onlyOne` | Rule versions | Only in Atlas so far. Teammates and other terminals do not read it. / Only {version} so far. Change a rule, save again, and the map shows where it is read. |
| `caveat` / `tryNext` | the dots / a proposal | One dot is one task. Tasks differ in size, so this does not say which version is better. / Try it on the next task |
| `layFailed` / `noPlace` | Work / the list | Rules {version} could not be used: {reason}. Nothing was started. / No place on the map |

## Mistakes and edge cases

- **The wrong version was picked.** The task's card names it. Stop and start again; nothing in the folder changed.
- **A rule is edited inside a task.** The original is an ordinary file and goes to Review as today. Atlas's copy stays out of Git.
- **A secret in an instruction file.** The copy stays on this computer. Atlas masks nothing.

## Out of scope

Codex; versions for a team; automatic saving; names; merging two versions; a score; sessions started outside Atlas.

## Acceptance criteria

1. (new) Given v1 and a folder whose rules differ, when a task starts on v1, then a stand-in for the model receives every v1 text,
   scoped rules included, and none of the folder's.
2. (new) Given a denied file and a hook in the folder's settings, both hold in a task on any version.
3. (new) After that task commits with `git add -A` and merges a main that changed the same rule, its change holds no file of Atlas
   and the main folder's bytes are the same as before Start.
4. (new) Given v2 as Opus's usual one, `goBack` starts the next Opus task on v1, while a running task and its Continue stay on v2.
5. (new) With no version saved, Work's start box and its start line are the same as before this feature, byte for byte.

## Risks

- **It rests on Claude Code's own behavior** (`claudeMdExcludes`, rules in a folder). Criterion 1 runs against each new release
  before Atlas offers versions on it; when it fails, the choice is off and says why.
- **Copies go stale**, since rules change daily here. So a version is saved on a press and the folder stays the default.
- **It overlaps** [Agent accounts](2026-12-25-agent-accounts.md): one line of the box shows account, model and rules.

**Rules that change, each with its record, before slice 1:** `aa764ca0`, by which Atlas creates no instruction file (new: only its
own ignored copy in a task's worktree); the thirteenth exception (`--model`, `--settings`); `local-first.md`, promise 3, for the
store. `ffd59b03` (no write tool for agents touches a version) and `e47518a9` (Codex apart) stand.

## Forecast

45% that, four weeks after release, the owner has saved a third version and changed a model's version at least once. The lead reads
the store. If hardly anybody saves a second version in that time, slices 2 and 3 are not built.

## Later

1. **Slice 2:** comparing on the map, and `intoFolder`, once a second version is in use. **Slice 3:** a proposal as the next version,
   and the dots per task, once the corrections spec's test passes.
2. **Skills and subagents** (supplying other skills was not tried); **Codex**, with its own trial; **a copy to another project**;
   **the same task on two versions**, which costs twice.

## Guesses

Interactive sessions read the files as print mode did; `@import` paths and nested `AGENTS.md` can be carried over (neither tried).
The words were read twice by stand-ins for a new developer, not by people; the last corrections were not read again.

## What the owner decided

Asked and answered on 2026-12-25, all four as recommended (record `eac1fff5`). It settles the plan, not the start of building.

1. **Permissions, hooks and settings stay out of a version.** Otherwise a pick could switch off a guard.
2. **On screen it is "Rules v2"; the menu stays Harness.** Readers did not know what a harness was.
3. **Two versions are compared on the map, with only the difference lit.**
4. **After 2.18.0 and the plan for several projects**, the trial first, then slice 1 only.

## Revisions

- 2026-12-25: first draft; the owner then decided its four open questions as recommended.
