---
title: "Harness guardrail rows: what an agent may do here without asking, and which file says so"
doc_type: spec
status: draft
area: harness
date: 2026-12-20
decisions: [4923bef1-637d-4cd8-babb-76d253515366, 3b55c4d4-d187-47cd-bf3e-082e8d4edd40, d73dd377-6669-4ae0-8797-7cf76edd9fce, ffd59b03-10b3-498c-90e8-3fb0977e633d, aa764ca0-b7c5-4997-9d6c-ee0377fa4bb6, 3a63ada4-031c-41af-8b9d-6d6f7f2a5138]
---

# Harness guardrail rows: what an agent may do here without asking, and which file says so

Choice: a read-only group at the top of Harness › Guardrails, **Settings that
skip asking**. Slice 1 covers Claude Code only. It shows four named settings,
and a fifth explains the first. Each row shows what a new terminal session
starts with, the file or built-in default that decides it, and what happens
without the prompt. The settings are read from every Claude settings folder:
`~/.claude`, the app's `CLAUDE_CONFIG_DIR` and the terminal-profile homes. An
unset key counts by its documented default. Rust resolves every value. Atlas
writes no setting.

The rows return values the fourth exception forbids today, read new paths and
list one fixed folder. This is a one-way change and needs the decision record
drafted below. Codex comes later (Later 1).

## Prior

From the repo-inspector's policy brief (`policy-brief.md`, origin/main
d33e185e32). No record is overturned. Two are narrowed, and both narrowings
are named here.

- **Extends `3b55c4d4` and narrows its "never a folder listing".** That record
  reads "hook entries, two switches and permission-rule counts", never `env`
  or rule text, and "never writes `config.toml`" (brief §1). This slice adds
  named values, keeps "never writes", and adds no write of any kind.
  Finding the terminal-profile homes lists one folder
  (`src-tauri/src/terminal_profiles.rs:20`). The listing covers one fixed root
  and at most 16 entries, sorted, with no link followed
  (`terminal_profiles.rs:8-12`). That narrows "never a folder listing"
  (`.claude/rules/surface-exceptions.md:67`).
- **Widens the fourth exception.** `surface-exceptions.md:66` forbids "any
  other key", and `:72-74` say "A new path, or any value, needs a new decision
  record". The record below amends its Files, Returned, Never returned and How
  rows.
- **Extends `d73dd377` to `settings.json`.** That record finds the memory
  folder "by real path from `~/.claude`, `CLAUDE_CONFIG_DIR`, profile homes"
  (its Decision line). "No link followed" is the behaviour of
  `terminal_profiles.rs`, not a promise of that record.
- **Keeps `3a63ada4`.** Harness "says only what files can prove". The group
  names its count and never calls the setup safe.
- **Keeps the 2026-09-05 record.** `auto` and `auto_review` are
  "gate-removing" (`docs/DECISIONS.md:945`), and "does it let things through
  without asking" is the criterion (`:944`). So a built-in Auto counts.
- **Keeps `ffd59b03`, `aa764ca0`, `forbidden.md` and `local-first.md:48`.**
  There is no write and no credential file. Nothing is stored beyond the read.
- **Under `eea49c8a` / `19fa36a9`.** The rows show autonomy settings and move
  none.
- **`AGENTS.md:24`.** Resolution, home merging and counting live in Rust.

## Person and moment

**Who.** A solo developer who runs Claude Code sessions in parallel across Git
worktrees. Some run in terminal profiles, each with a settings folder named by
`CLAUDE_CONFIG_DIR`, beside `~/.claude`. This is the core person of
`1c8b10e1`, a developer who hands changes to Claude Code, on a later visit.
The only person observed is the owner.

**Moment.** On 2026-12-20, `crossSessionInbound` is `"accept"` at line 276 of
`~/.claude/settings.json`, and at line 276 of a terminal profile's
`settings.json`. The two files are byte-identical, 59,550 bytes each.
`skipDangerousModePermissionPrompt` is `true` at line 240 of both. Weeks later
a session acts on a message nobody typed into it, and the person asks why.

Even with that line removed, the default delivers such a message whenever the
receiving session prompts for permissions (Rules, C6). Today they ask an
agent, or grep two 59 KB files whose names they must already know.

**Remembered for.** One place answers "what may run without asking me, and
which file or default says so".

## Today

- Harness reads 9 fixed files (`src-tauri/src/harness_scopes/paths.rs:104`).
  The Claude User file is only `~/.claude/settings.json` (`paths.rs:142`).
  Terminal-profile homes are not read there.
- From a Claude settings file, Harness keeps hooks, `disableAllHooks`,
  `allowManagedHooksOnly` and allow/deny/ask counts
  (`src-tauri/src/harness_scopes/parse.rs:104-111`).
- Guardrails holds Permission rules, which already shows allow counts, and
  Blocking hooks (`src/widgets/harness-setup/model/harness-setup.ts:133`).
  Its title is "What stops or asks before an action runs"
  (`messages/en/harness.json`, `guardrails.title`). Nothing shows a mode, a
  sandbox switch or a cross-session setting.
- `scopes.notRead.claude` says a `CLAUDE_CONFIG_DIR` folder "is read only after
  you choose its file with Show another settings file". A picked file is held
  until the app closes (`src-tauri/src/harness_scopes/picked.rs:1`).
- The memory reader already reads `~/.claude`, the app's `CLAUDE_CONFIG_DIR`
  and each terminal-profile home (`src-tauri/src/harness_improve/memory/folders.rs:48-66`).
  This Mac has 2 such homes.
- A file's failure is one of `FileStatus` (`harness_scopes/mod.rs:29-35`) or
  `OpenFailure` (`harness_scopes/open.rs:14-22`). Each has words in
  `scopes.reason.*`, plus `invalid`.
- Every `/architecture` address in a browser is the app-only page
  (`tests/e2e/gateway/app-address-in-a-browser.spec.ts:18-30`).

## Patterns that already worked

1. **`git config --show-origin` / `--show-scope`** (git-scm.com/docs/git-config,
   read 2026-12-20). They show each value with "the actual origin" and "the
   scope of that value". *Fails*: every key is shown, and the reader resolves
   the winner. *Borrow*: origin and scope beside the value. *New*: Atlas
   resolves the winner, counts defaults, and covers named keys only.
2. **Claude Code's `/status` "Setting sources"** (code.claude.com/docs/en/settings).
   It names the loaded sources. *Fails*: it covers one session and one
   settings folder. *Borrow*: naming the sources. *New*: every folder at once.
3. **`chrome://policy`** (from memory). It lists only the known policies, with
   value, source and level. *Fails*: an empty page reads as "no policy".
   *Avoid*: the emptiness. Defaults are rows too, and the lead names the count.
4. **Alarm fatigue** (from memory). A chosen setting is not a fault, so no row
   carries the amber problem mark.

## Problem and alternatives

**Problem.** The settings that let a session act unasked sit in up to 4 files
per settings folder, and each key has its own rule. Two built-in defaults
already skip asking: Auto, and delivered messages. Nothing shows the result,
so the reason for an unasked action becomes a mystery.

| Option | Value | Cost / why it lost |
|---|---|---|
| Status quo: ask an agent, or grep | Works | The agent must know every rule, folder and default; the owner's moment is this failing |
| Owner's idea: edit every agent setting in Atlas | One place to change | Overturns `3b55c4d4`'s "never writes `config.toml`" (brief §4). A write can set a value the host ignores (a project `bypassPermissions`), and `/config` already edits |
| Every key of every file | Complete | Returns `env` and rule text (`surface-exceptions.md:66`); unreadable |
| **Chosen: named Claude Code settings, read-only, defaults counted, resolved in Rust** | Answers the moment, including the default that caused it | A curated list goes stale as hosts add keys (Risk 1) |

**Departure from the owner's idea.** The owner proposed customizing every agent
setting in Atlas. I recommend read-only rows for named settings and no write
of a permission key. The moment is a "why" question that a read answers.
Writes need `3b55c4d4` overturned, and host rules make an Atlas write
misleading. *Falsifier*: within 30 days of shipping, the owner opens a row and
then hand-edits that file three or more times. That moves propose-and-copy
(Later 3) to next.

## Rules

A setting is on the list when a value in a file, or its built-in default, lets
a session act or take input with no prompt the person would otherwise see. It
must also have a documented scope rule. All of this was read on 2026-12-20 at
code.claude.com/docs/en/:
- `settings`;
- `settings-reference`, by each key's anchor;
- `permission-modes`, "Which mode a session starts in";
- `cross-session-messaging`, "Control inbound messages".

"Folder" below means one settings folder. Each folder is resolved with the
same managed file and the same repository files. `--settings`, flags and
server-managed settings are unseen, and the inspector says so.

| # | Key | Rule Rust applies | Counts when |
|---|---|---|---|
| C1 | `permissions.defaultMode`, with `disableAutoMode` | managed > local > project > User. `auto` and `bypassPermissions` take effect only from User or managed (v2.1.257+), and a project-only `bypassPermissions` gives Manual. `manual` is `default`. Unset: Auto, the built-in in a terminal since v2.1.283 (Manual for `-p`, the SDK, or when auto mode is off or unavailable). `disableAutoMode` is valid at the top level and as `permissions.disableAutoMode`, its one value is `"disable"`, and it can sit in any file: a file that sets it makes the start mode `default`, overriding an `auto` | `acceptEdits`, `auto`, `bypassPermissions`, or unset |
| C2 | `skipDangerousModePermissionPrompt` (explains C1, not counted) | OR: skipped when User, local or managed is `true`; `false` equals unset. Ignored in the project file; background sessions count User and managed only | — |
| C4 | `sandbox.autoAllowBashIfSandboxed`, read with `sandbox.enabled` | managed > local > project > User for each key. Unset: `false` since v2.1.324 (`true` before). It has effect only when `sandbox.enabled` resolves `true`. The docs' example sets both together; "has effect only" is the planner's inference | both resolve `true` |
| C5 | `enableAllProjectMcpServers` | Trusted folder: managed > local > project > User, so a higher `false` wins. Untrusted: a `true` in User, managed or an untracked local file is enough, and project is ignored. Atlas cannot see trust, so it shows the trusted reading and the untrusted one when they differ | the trusted reading is `true` |
| C6 | `crossSessionInbound` | Trusted sources in order, managed then User (`--settings` sits between, unseen); the first value found applies. A project or local value applies only when stricter (`accept` < `hold` < `refuse`). With no trusted value, a project or local `hold` or `refuse` applies. An unknown value in User, project or local means `hold`, even over an `accept` above it; a `refuse` elsewhere still wins. An unknown value in managed means `refuse` | `accept`, or unset (the receiving session delivers each message while it prompts for permissions) |

**Across folders.** A row shows one value when every folder resolves alike.
Alike means the same value from the same source (scope or built-in default),
with the same bypass warning (C2) and untrusted reading (C5); anything else
shows `homes.differ`, and it counts when any folder widens it. Atlas cannot tell which folder a running session used.

**Incomplete.** Some files cannot be read: a link that Claude Code follows and
Atlas refuses (a dotfiles-managed `~/.claude/settings.json`), unreadable files,
or broken files. Each row that needed one is marked incomplete and names the
file. The heading counts those rows. The reason words come only from
`FileStatus` or `OpenFailure`, never from parser text. An unknown value is cut
to 64 characters, with control, bidirectional and format characters stripped.

**Values of another type.** A value whose JSON type the key does not take is
unknown, keeps only its type's name (`boolean`, `number`, …, never its
content), and gets that rule's unknown meaning: C6 holds for User, Project or
Local and refuses for managed; C1, C2, C4 and C5 decide nothing from it. A key
a file repeats keeps its last value, as `JSON.parse` does, so the rest of the
file is still read.

**Settings folders: read automatically.** There are three kinds: `~/.claude`,
the app's own `CLAUDE_CONFIG_DIR`, and each terminal-profile home. Any other
folder is read only when picked, as today. Claude Code stores "your settings,
session history, and plugins" in `CLAUDE_CONFIG_DIR` "instead"
(`/settings`), so a profile session never reads `~/.claude/settings.json`. A
pick costs a pick on every visit and hides the folder in question.

Profile homes also become User files for the existing hook and count reads, so
Guardrails and Where settings live agree. *Reversal*: if the record's review
refuses automatic reads, rows read `~/.claude` only (`homes.onlyDefault`).

## Flow

1. When the person opens Guardrails on a connected repository, Rust reads the
   named keys from every settings folder plus the managed and repository files.
   **Settings that skip asking** is drawn first.
2. The heading counts the rows that skip asking, and any that are incomplete.
   The lead says Atlas reads these settings and changes none.
3. Each row shows the setting's name, its value, and its source. The source is
   a scope word, "Built-in default", or `homes.agree` / `homes.differ`.
4. When the person selects a row, the inspector shows:
   - the key;
   - the value and what decides it, with the file's changed date;
   - every file read, with its value, `notSet` or an `ignoredHere.*` reason;
   - the rule and the effect;
   - what Atlas does not see;
   - Copy path.

   C1 adds the bypass-warning line from C2, and C5 adds `assumesTrusted`.
5. When folders disagree, the inspector lists each folder with its value and
   `homes.which`.
6. When a file cannot be read, the affected rows carry `leftOut` and the
   heading carries `unresolved`.
7. When a value is unknown to the host, the row shows it capped and says what
   the host does with it.
8. When the person edits a file and presses **Read files again**, the rows
   change.

## States

| State | Web | macOS app |
|---|---|---|
| Not connected / not read | App-only page (`app-address-in-a-browser.spec.ts:18-30`) | Today's unread stage |
| Reading | App-only page | `reading` in the group; other groups usable |
| Every key unset | App-only page | `heading` 2 of 4 (C1 Auto, C6 delivered), source "Built-in default"; no banner |
| Some set | App-only page | Values with scope words |
| Folders agree / differ | App-only page | `homes.agree` / `homes.differ`, inspector `homes.list` + `homes.which` |
| Ignored in a file | App-only page | Inspector file line `ignoredHere.*` |
| Unknown value | App-only page | `unknownValue.held` / `.refused` |
| Incomplete | App-only page | Row `leftOut`; `unresolved` under the heading |
| Over 16 profile homes | App-only page | `homes.capped` |
| No rule or hook below | App-only page | Lower groups' `guardrails.empty.*`; this group unchanged |
| Windows | App-only page | Today's binding failure line (`docs/features/harness.md:319`) |

## Copy

These come from the content-designer's brief and the five-second tests run
during review (their notes stayed with that review, not in the repository).
The recommended title passed; the Korean control title,
"what runs without asking", made people misread the count. No tester could tell that the rows
are read-only, so the lead says it.

The keys go in a new `harnessSkipAsking` namespace, with existing keys changed
where named. The builder adds en, ko, ja and zh with the code, because
`unread-message-keys` refuses unread keys. The Korean drafts are with the lead,
because `docs:language` keeps `docs/` English. Inspector labels are 11
characters at most, for the 6.5rem column
(`src/widgets/harness-setup/ui/harness-setup-item.tsx:37`).

| Key | Where | English |
|---|---|---|
| `harness.groups.skipAsking` | Group | Settings that skip asking |
| `harness.guardrails.title` (changed) | Tab title | What stops, asks, or skips asking before an action runs |
| `harness.guardrails.empty.title` (changed) | Lower groups | No rule or hook stops or asks first |
| `harness.guardrails.empty.body` (changed) | Lower groups | Atlas found no permission rules and no hooks that run before a tool. The settings above still decide what skips asking. |
| `harness.scopes.notRead.claude` (changed) | Dialog | A policy your organisation sends without a file, whether you trusted this folder in Claude Code, and the skills, subagents and instruction files in your home folder. A settings folder outside ~/.claude and terminal profiles is read only after you choose its file with Show another settings file. |
| `heading` | Heading | {on} of {count} skip asking |
| `unresolved` | Under heading | {count, plural, one {# could not be read in full} other {# could not be read in full}} |
| `lead` | Under heading | Atlas reads these {count} settings from your files and changes none of them. A flag, a mode you switch in a session, or a policy your organisation sends can change them. |
| `reading` | Group | Reading settings |
| `builtIn` | Row source | Built-in default |
| `notSet` | File line | Not set |
| `name.mode` | C1 | Starting permission mode |
| `value.mode.manual` | C1 (`default`, `manual`) | Manual |
| `value.mode.acceptEdits` / `.plan` / `.auto` / `.dontAsk` / `.bypassPermissions` | C1 | Accept edits / Plan / Auto / Don't ask / Bypass permissions |
| `unset.mode` | C1 | Auto, the built-in mode in a terminal since v2.1.283 |
| `bypassWarning.skipped` | C1 inspector | Bypass permissions warning: skipped by {scope} |
| `bypassWarning.shown` | C1 inspector | Bypass permissions warning: shown before it starts |
| `name.sandbox` | C4 | Sandboxed commands |
| `value.sandbox.on` | C4 | Run without asking in the sandbox |
| `value.sandbox.noEffect` | C4 | No effect: the sandbox is off |
| `value.sandbox.off` | C4 | Ask as usual |
| `unset.sandbox` | C4 | Ask as usual since v2.1.324 |
| `name.projectMcp` | C5 | This repository's MCP servers |
| `value.projectMcp.on` / `.off` | C5 | Connect without asking / Ask before each new server |
| `unset.projectMcp` | C5 | Ask before each new server |
| `assumesTrusted` | C5 inspector | Read as if you trusted this folder in Claude Code. If you have not: {value}. |
| `name.inbound` | C6 | Messages from your other sessions |
| `value.inbound.accept` / `.hold` / `.refuse` | C6 | Delivered without asking / Held: you see a notice / Refused |
| `unset.inbound` | C6 | Delivered without asking when this session asks for permissions; held for you when it bypasses them |
| `unknownValue.held` | C6 | "{value}" is not a value Claude Code knows, so it holds messages |
| `unknownValue.refused` | C6 | "{value}" in organisation settings is not a value Claude Code knows, so it refuses messages |
| `unknownValue.other` | C1, C4, C5 | "{value}" is not a value Claude Code documents |
| `ignoredHere.projectMode` | File line | Ignored here: Claude Code v2.1.257 and later take Auto and Bypass permissions only from your user or organisation settings |
| `ignoredHere.notStricter` | File line | Ignored here: this repository's value applies only when it is stricter |
| `ignoredHere.projectFile` | File line | Ignored here: Claude Code does not read this setting from this repository's settings |
| `leftOut` | Row | Atlas could not read {file} ({reason}), so this value may be incomplete. Fix it and press Read files again. |
| `homes.agree` | Row source | {scope} · {count} settings folders |
| `homes.differ` | Row source | Differs between settings folders |
| `homes.list` | Inspector | {count, plural, one {# settings folder} other {# settings folders}} |
| `homes.which` | Inspector | A session uses the settings folder its terminal named in CLAUDE_CONFIG_DIR, or else ~/.claude. Atlas cannot tell which one a running session used. |
| `homes.capped` | Inspector | {count, plural, one {# more terminal profile not read} other {# more terminal profiles not read}}; Atlas reads 16. |
| `homes.onlyDefault` | Inspector | Atlas read ~/.claude only. To add another settings folder, use Show another settings file. |
| `label.setting` / `.decidedBy` / `.files` / `.rule` / `.effect` / `.unseen` / `.changed` | Inspector | Setting / Decided by / Files read / How chosen / Effect / Not seen / Changed |
| `unseen` | Inspector | This is what a new terminal session starts with. Atlas reads files only: not flags, a mode switched in a running session, environment variables or a policy your organisation sends without a file. VS Code, the desktop app and background sessions read some of these files differently. Rules as documented on {date}. |
| `effect.mode.auto` | C1 | Without the prompt, a classifier approves shell commands and network requests in place of your answer. |
| `effect.mode.acceptEdits` | C1 | Without the prompt, file edits and common file commands in your working folders run at once. |
| `effect.mode.bypassPermissions` | C1 | Without the prompt, almost every tool call runs at once, including writes to .git and .claude. |
| `effect.mode.manual` | C1 | Most edits, commands and network requests wait for your answer. |
| `effect.mode.plan` | C1 | Claude reads and explores; edits wait until you approve the plan. |
| `effect.mode.dontAsk` | C1 | A call that would ask is refused; tools you allowed still run. |
| `effect.bypassWarning` | C1 | When skipped, a session told to bypass permissions starts with no warning dialog. |
| `effect.sandbox.on` | C4 | Without the prompt, most sandboxed Bash commands run and can change files in folders the sandbox lets them write. |
| `effect.sandbox.off` | C4 | Sandboxed commands wait for your answer as your rules and mode say. |
| `effect.projectMcp.on` | C5 | Without the prompt, every server in this repository's .mcp.json connects, including servers a later commit adds. |
| `effect.projectMcp.off` | C5 | Each new server in .mcp.json waits for your approval. |
| `effect.inbound.delivered` | C6 | Without the prompt, a message from another of your sessions starts a turn here; that turn follows this session's permission settings. |
| `effect.inbound.held` | C6 | A message waits as a notice and does nothing until you approve it. |
| `effect.inbound.refused` | C6 | A message from another of your sessions is dropped. |

## Edge cases

- **Zero:** no key in any file. The group reads 2 of 4 from built-in defaults
  and names them "Built-in default".
- **One folder:** there is no `homes.*` line.
- **Largest measured:** a 59,550-byte file and 3 folders. Fixtures use 17
  homes and a 1 MiB file.
- **Hangul:** paths show as written. A Hangul value is unknown, so it is capped
  and gets `unknownValue.*`.
- **Moved, renamed or unreadable file:** `leftOut`. A vanished home drops out
  on the next read.
- **Two edits at once:** each read is a snapshot, and **Read files again**
  shows the latest.
- **Linked worktree:** the Local file is the main checkout's, as today
  (`paths.rs:213`).
- **Offline:** nothing leaves the computer.

## Out of scope

- **Codex.** It needs a worktree-trust proof and a TOML parser decision first
  (Later 1).
- **Writing or proposing any value:** see the departure, and Later 3.
- **Allow counts:** Permission rules already shows them.
- **Keys outside the list:**
  - `isolatePeerMachines`, whose default was not read;
  - `additionalDirectories`, `autoMode` and `remoteControlAtStartup`.
- **Sources Atlas does not read:** `--settings`, flags, env vars,
  server-managed and MDM sources, and Claude workspace trust (the first
  exception returns MCP data only).

## Acceptance criteria

1. **A walker who does not know the answer.** Before the walk, a scratch
   profile home is planted under the terminal-profile root, with
   `crossSessionInbound: "accept"`. `~/.claude` says `hold`. A fresh agent, or a
   person not told the setup, is asked in the installed app: "why did a session
   take another session's message without asking?" Within 30 seconds, from
   Guardrails, they name the key, `homes.differ`, every folder that says
   `accept` (the scratch folder, and any real one that does) and its changed
   date. The walk runs against a scratch HOME and scratch profile folders only;
   the owner's real `~/.claude/settings.json` and real profile homes are never
   modified. The scratch home is removed afterwards. Recording attached to the
   PR.
2. **Rules as documented.** Rust table tests over
   `tests/fixtures/harness-skip-asking.json` cover at least one case per key.
   Each case names the doc sentence it encodes, and the expected value comes
   from that sentence:
   - C1: project `bypassPermissions` alone gives Manual; `manual` gives Manual;
     unset gives Auto, counted;
   - C2: managed `false` plus User `true` gives skipped; a project `true` alone
     gives shown;
   - C4: `autoAllowBashIfSandboxed` with the sandbox unset gives `noEffect`;
   - C5: local `true` plus a higher `false` gives off when trusted and on when
     untrusted, so `assumesTrusted` is shown;
   - C6:
     - User `accept` plus project `hold` gives held;
     - project `hold` alone gives held;
     - managed `accept` plus User `"reject"` gives held;
     - managed `"reject"` gives refused;
     - unset gives delivered, counted;
   - across folders: one folder `accept` and one `hold` gives `homes.differ`,
     counted.
3. **Host parity, live.** In a scratch repository on this Mac, set local
   `hold` while User says `accept`. Start a new receiving session, and Atlas and
   Claude Code both hold the message. Remove the line, start another new
   receiving session, and both deliver. Installed-app walk with a recording.
4. **Nothing beyond the named values.** Extend
   `no_planted_value_leaves_any_reader_result` (`harness_scopes/tests.rs:261`).
   Plant tokens in `env` and `apiKeyHelper`, in allow-rule text, and in an
   unnamed key. Plant a token on a line that breaks the JSON, and `env` in a
   profile home's `settings.json`. Plant a 1 MiB unknown value carrying
   control and bidirectional characters. No token appears in the result. The
   broken file's reason is `invalid`, and the unknown value comes back as at
   most 64 stripped characters.
5. **Folders.** With `~/.claude` and two profile homes, alike and then
   different, the row shows `homes.agree` (3) and then `homes.differ`, listing 3
   folders. A home that is a link is not followed. With 17 homes the inspector
   reads "1 more terminal profile not read". A linked `~/.claude/settings.json`
   marks the rows that needed it, and the heading reads `unresolved`. A hook in
   a profile home's `settings.json` is listed in Where settings live after
   User, with that folder's path. Rust test and component test.
6. **Never safety words.** With every key unset, the group reads 2 of 4 and
   lists 4 rows. It contains none of these:
   - en: "safe", "all clear", "nothing risky", "no risk";
   - ko: `\uC548\uC804` (safe), `\uC704\uD5D8 \uC5C6\uC74C` (no risk),
     `\uBB38\uC81C \uC5C6\uC74C` (no problem);
   - ja: `\u5B89\u5168` (safe), `\u554F\u984C\u306A\u3057` (no problem);
   - zh: `\u5B89\u5168` (safe), `\u65E0\u98CE\u9669` (no risk).

   They are written as escapes because `docs:language` keeps `docs/` English;
   the test holds the same strings.

   Component test.
7. **Read-only.** `harness_scopes` holds no write call (in the style of
   `discovery_never_writes_anything`), and the group renders no input, toggle
   or edit button. Rust test and component test.
8. **Recovery.** Break the User `settings.json` with a trailing comma, then
   press Read files again: the affected rows show `leftOut` naming it. Fix the
   file and press Read files again, and the values return. Installed-app walk
   and component test.

## Risks

1. **A shown value disagrees with the host.** Rules change by version: this
   slice cites cut-offs at v2.1.257, v2.1.283 and v2.1.324, and Atlas does not
   read the installed version.
   - *Now*: each rule carries its doc anchor, `unseen` states the date, and
     criterion 3 tests against the live host.
   - *Probe*: rerun criterion 3 when the changelog touches a listed key.
2. **The list is read as complete, or as editable.**
   - *Now*: the lead says "reads … changes none", every row stays, defaults
     count, and there are no safety words (criterion 6).
   - *Probe*: in criterion 1, ask "can you change these here?"
3. **The owner still asks an agent "what did I set?"**
   - *Now*: the group comes first, and its count is visible on arrival.
   - *Probe*: count such questions for 30 days; three or more brings Later 4.

## Later

1. Codex: `approval_policy`, `sandbox_mode`,
   `sandbox_workspace_write.network_access`, `approvals_reviewer` and this
   repository's `trust_level`. Next after two things:
   - a proof from `codex` `/status` in a linked worktree when only the main
     checkout is trusted;
   - a TOML parser decision: allow-listed serde structs and a named crate, with
     `default_permissions` covered.
2. Removed: `disableAutoMode` is read in slice 1 (Rules, C1); both spellings
   are documented and valid.
3. Propose-and-copy a fragment, with its own record and a code-reviewer
   (`AGENTS.md:73`). Next when the departure's falsifier fires.
4. The same answer through MCP for agents. Next on Risk 3's probe.
5. Done 2026-12-20: `disableAllHooks` precedence moved from TypeScript into
   this resolver (`skip_asking/rules.rs`, `hooks_off`), resolved per settings
   folder.

## Draft for the decision record

- **Decision:** In the app, Harness reads these named fields:
  - `permissions.defaultMode`;
  - `disableAutoMode`, top level or under `permissions`;
  - `skipDangerousModePermissionPrompt`;
  - `sandbox.autoAllowBashIfSandboxed` and `sandbox.enabled`;
  - `enableAllProjectMcpServers`;
  - `crossSessionInbound`.

  It reads them from the fourth exception's Claude files and from
  `settings.json` in the app's `CLAUDE_CONFIG_DIR` and each terminal-profile
  home. Those homes also serve as User files for the existing hook and count
  reads. Rust returns each field per file, resolves the documented rule and
  the built-in default, and counts what skips asking, defaults included.
- **Amends** the fourth exception's rows:
  - Files: the homes;
  - Returned: the named fields, resolved values and counts;
  - Never returned: parser text, any other key, an unknown value over 64
    characters or with control characters;
  - How: one listing of the fixed terminal-profile root, at most 16 entries,
    sorted, with no link followed.
- **Narrows** `3b55c4d4`'s "never a folder listing" to that one root.
- **Extends** `d73dd377`'s settings folders to `settings.json`.
- **Keeps** "never writes `config.toml`", `ffd59b03`, `aa764ca0` and the
  2026-09-05 record. Nothing is written.
- **Gate:** criteria 2, 4, 5 and 7, and the fixture file
  `tests/fixtures/harness-skip-asking.json`.
- **Dissent:**
  - the rules depend on a host version that Atlas does not read;
  - a curated list goes stale;
  - reading profile homes on arrival is wider than a pick.
- **Falsifier:**
  - a row reads unset or uncounted while the host delivers or auto-approves by
    default;
  - parser text or a planted value appears in the payload;
  - criterion 3 finds a mismatch;
  - after 30 days the owner still asks an agent what they set.

## Owner question

None. Read-only follows the evidence, and the owner asked that evidence
outweigh the first idea. To reverse it, Later 3 under its own record.

## Revisions

- 2026-12-20: first draft.
- 2026-12-20: review round (code-reviewer, citation-checker, content-designer,
  five-second tests).
  - Slice 1 is Claude Code only, and Codex moves to Later 1.
  - Built-in defaults resolve and count, so with every key unset the group
    reads 2 of 4.
  - C3 is cut, C2 explains C1, and the preferences store is cut.
  - The rules are fixed: C2 is an OR, C6 includes `--settings` and holds on
    an unknown value, and C5 shows its untrusted reading.
  - The narrowing of the listing rule is named, and the `d73dd377` citation is
    corrected.
  - Reasons come only from statuses, and unknown values are capped and
    stripped.
  - Folder-agree and incomplete states are added.
  - Criteria 1, 2, 3 and 6 are rewritten, and every effect sentence is
    written.
  - The title is "Settings that skip asking", after the five-second test.
- 2026-12-20: build of slice 1 (decision `4923bef1`), folding in the second
  review round's pass notes.
  - `disableAutoMode` joins C1 in both spellings; Later 2 is removed;
    `isolatePeerMachines` stays out.
  - Criterion 1 expects every folder that says `accept`, on scratch folders
    only; criterion 5 adds the profile-home hook in Where settings live.
  - `homes.agree` needs the same value and the same source.
  - Departures named by the builder:
    - an ignored C1 value (a Local or Project `auto` or `bypassPermissions`)
      leaves the lower files to decide, and Manual when none does; an unknown
      mode word decides nothing;
    - a row counts as needing every file it consults, so one unreadable file
      marks all four rows;
    - a picked Claude Code `settings.json` is a settings folder too;
    - the group is hidden under the Codex tool filter;
    - `homes.onlyDefault` shows in the inspector when `~/.claude` is the only
      folder read;
    - "How chosen" names the order of scopes and links the rule's
      documentation page;
    - three keys the Copy section did not list: `harness.scopes.settingsFolder`
      and `harness.scopes.differs.home` for the profile homes in Where settings
      live, and `harness.scopes.reason.invalid` for `leftOut`'s reason.
- 2026-12-20: fix round after the code review and the result review.
  - Agreement also compares the bypass warning's source and the untrusted
    reading; the same value from another kind of file differs (tests).
  - A picked `settings.json` inside a Git work tree is that repository's
    Project file, so it is listed for hooks but is not a settings folder.
  - Values of another type and repeated keys, above (Rules, Incomplete).
  - Terminal-profile homes are read on macOS only; folder names and unknown
    values lose format characters too (U+200B to U+200F, U+2028, U+FEFF).
  - The profile root is listed whole and each entry's `home` checked without
    a link; at most 16 are kept. The exception says so instead of "16
    entries".
  - Incomplete: one line under the lead names the files; each row says
    "May be incomplete" in its source column, so rows keep one height.
  - A counted row's value reads in body ink, an uncounted one stays muted;
    the C6 default's row value is its first half
    (`harnessSkipAsking.unsetRow.inbound`), the inspector keeps the sentence.
  - Inspector order: Setting, Decided by (with each deciding file's changed
    date), Effect, Files read with the picking help, How chosen, Not seen.
  - New keys: `unsetRow.inbound`, `incomplete`, `fileReason`,
    `wrongType.*`; `unresolved` now carries the files; the tab lead
    (`harness.guardrails.lead`) names settings.
- 2026-12-20: follow-ups from the code review.
  - `disableAllHooks` resolves per settings folder in Rust
    (`skipAsking.hooksOff`), so Later 5 is done. Managed, Local and Project
    decide for every folder; a User file, a profile home's included, decides
    only for the sessions that read it. With more than one folder, its line
    names the folder (`harness.scopes.finding.allOffFolder`); with one, the
    words are unchanged.
  - Two User files are two settings folders, and a session reads one of them,
    so the same hook in both is no longer tagged "In two files". A shared file
    holding it still is.
  - A file's `path` stays the shown text, without bidirectional or format
    characters; the new `realPath` keeps the path on disk, and Copy path copies
    it. Where settings live only shows paths, so it keeps `path`.
- 2026-12-20: fix round after the security review.
  - `realPath` is `null` when the path on disk holds a control character, and
    Copy path is not offered then: a folder name with a line break or an
    escape could run a command when pasted. Bidirectional and format
    characters stay, since the path needs them to open.
  - The fourth exception's Returned row names each file's shown path, the
    on-disk path for Copy path, and `disableAllHooks` resolved per settings
    folder. Both paths are the same file's path the reader already returned,
    so no new decision record.
  - "In two files" is left out only between two settings folders' User files,
    by membership in `skipAsking.folders`; a picked file inside another
    repository is not a folder, so a hook it shares with `~/.claude` is
    tagged.
  - When the managed file turns every hook off, its line says the
    organisation's hooks are off too (`harness.scopes.finding.allOffManaged`);
    only managed settings can turn managed hooks off.
