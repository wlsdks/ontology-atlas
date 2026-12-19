---
title: "Harness guardrail rows: what an agent may do here without asking, and which file says so"
doc_type: spec
status: draft
area: harness
date: 2026-12-20
decisions: []
---

# Harness guardrail rows: what an agent may do here without asking, and which file says so

Choice: a read-only group at the top of Harness › Guardrails, **Runs without
asking**. It lists a fixed set of 11 named settings, 6 for Claude Code and 5
for Codex. Each row shows what the person's files set for a new session, the
file that sets it, and the risk in one sentence. Rust reads the files and
computes each value by the host's documented rule. Atlas writes no setting.
The rows return values the fourth exception forbids today and read new paths,
so this is a one-way change and needs the decision record drafted below.

## Prior

From the repo-inspector's policy brief (`policy-brief.md`, origin/main
d33e185e32, 2026-12-20). It names no record that must be overturned.

- **Extends `3b55c4d4`.** Harness reads "hook entries, two switches and
  permission-rule counts", never `env` or rule text, and "never writes
  `config.toml`" (brief §1). This slice reads 12 more keys (the rows' keys
  beyond allow counts, plus `sandbox.enabled` and
  `allowManagedPermissionRulesOnly`) and keeps "never writes". The record's
  "Later slices change one hook entry" stays about hooks only; no slice here
  writes a permission key.
- **Widens the fourth exception.** `.claude/rules/surface-exceptions.md:66`
  forbids "any other key", and `:72-74` say "A new path, or any value, needs a
  new decision record" (brief §2, §4). Hence the record below.
- **Follows `d73dd377`.** That record reads `CLAUDE_CONFIG_DIR` and the
  terminal-profile homes automatically, for the memory folder (brief §1). This
  slice reads `settings.json` in the same homes.
- **Keeps `3a63ada4`.** Harness "says only what files can prove". The group
  names its 11 settings and never says "nothing risky" (brief §1).
- **Keeps `ffd59b03`, `aa764ca0` and `forbidden.md`.** There is no write and no
  credential file (`local-first.md:48`, `forbidden.md:53`).
- **Under `eea49c8a` / `19fa36a9`.** The rows move no permission or autonomy
  setting; they show them.
- **Keeps the 2026-09-05 criterion.** "Does it let things through without
  asking" decides which settings count (`docs/DECISIONS.md:944`).
- **Brief §2, `AGENTS.md:24`.** The effective-value logic lives in Rust. The
  existing TypeScript precedence for `disableAllHooks`
  (`src/entities/agent-scopes/model/scope-findings.ts:38`) moves later.

## Person and moment

**Who.** A solo developer who runs Claude Code sessions in parallel across Git
worktrees. Some sessions run in terminal profiles, each with its own Claude
config home named by `CLAUDE_CONFIG_DIR`, beside `~/.claude`. They also use
Codex. This is the core person of `1c8b10e1`, a developer who hands changes to
Claude Code or Codex, on a later visit. The only person observed is the owner.

**Moment.** On 2026-12-20, `crossSessionInbound` is `"accept"` in two files:
`~/.claude/settings.json:276`, and line 276 of the same-named file in a
terminal profile's home. Both files are 59,550 bytes and byte-identical (`cmp`).
`skipDangerousModePermissionPrompt` is `true` at line 240 of both. Weeks after
turning the prompt off, a session acts on something nobody typed into it, and
the person asks why. Today they ask an agent, or they grep two 59 KB files
whose names they must already know.

**What Atlas is remembered for here.** One place answers "what may run without
asking me, and which file says so", for both tools, with the file to open.

## Today

- Harness reads 9 fixed files (`src-tauri/src/harness_scopes/paths.rs:104`).
  The User file of Claude Code is only `~/.claude/settings.json`
  (`paths.rs:142`). Terminal-profile homes are not read here.
- From a Claude settings file it keeps only hooks, `disableAllHooks`,
  `allowManagedHooksOnly` and allow/deny/ask counts
  (`src-tauri/src/harness_scopes/parse.rs:104-111`). From `config.toml` it
  keeps only `[hooks.<Event>]` headers (`surface-exceptions.md:64`).
- Guardrails holds two groups, Permission rules and Blocking hooks
  (`src/widgets/harness-setup/model/harness-setup.ts:133`;
  `docs/features/harness.md:128`). Where settings live (`harness.scopes.open`)
  shows counts per scope. Nothing shows a mode, a sandbox switch or a
  cross-session setting.
- The app already finds terminal-profile homes, up to 16, without following a
  link (`src-tauri/src/terminal_profiles.rs:8-12`). The memory reader reads
  `~/.claude`, the app's `CLAUDE_CONFIG_DIR` and each such home
  (`src-tauri/src/harness_improve/memory/folders.rs:48-66`). On this Mac there
  are 2 such homes.
- The first exception reads `~/.codex/config.toml`, and from `~/.claude.json`
  only the open folder's `projects[<path>]` block
  (`surface-exceptions.md:30`).
- In a browser, every `/architecture` address is the app-only page
  (`tests/e2e/gateway/app-address-in-a-browser.spec.ts:18-30`).
- There is no capability node for Harness settings reading in the vault
  (`list_concepts`, 87 nodes).

## Patterns that already worked

1. **`git config --show-origin` / `--show-scope`.** Each value comes with "the
   actual origin (config file path…)" and "the scope of that value"
   (git-scm.com/docs/git-config, read 2026-12-20). *Fails*: it lists every key,
   and the reader must resolve the winner. *Borrow*: the origin file and scope
   beside the value. *New*: Atlas resolves the winner, and only for named keys.
2. **Claude Code's `/status` "Setting sources" line.** It names the sources a
   session loaded (code.claude.com/docs/en/settings, "Confirm what loaded").
   *Fails*: it is one session at a time, and one config home at a time.
   *Borrow*: naming the sources. *New*: every home at once, outside a session.
3. **Chrome's `chrome://policy`** (from memory, not re-read). It shows only the
   known policies that are set, each with its value, source and level. *Fails*:
   people read an empty page as "no policy". *Borrow*: a fixed known list.
   *Avoid*: emptiness that reads as safety. Every row stays, and the lead
   states the count.
4. **Alarm fatigue** (from memory). A setting the person chose is not a fault,
   so no row carries the amber problem mark.

## Problem and alternatives

**Problem.** The settings that let an agent act unasked are spread over up to
5 Claude files per config home and 3 Codex files. Each key follows its own
rule. `crossSessionInbound` takes managed, then User, and a project value only
when it is stricter. `auto` and `bypassPermissions` count only from User or
managed. Nothing shows the result, so a setting chosen weeks ago becomes a
mystery.

| Option | Value | Cost / why it lost |
|---|---|---|
| Status quo: ask an agent, or grep | Works | The agent must know every rule and home; the owner's moment is this failing |
| Owner's idea: edit every agent setting in Atlas | One place to change | Overturns `3b55c4d4`'s "never writes `config.toml`" (brief §4). A write can set a value the host ignores (a project `bypassPermissions`), so the person believes a change happened. `/config` and the file already edit |
| Show every key of every file | Complete | Shows `env` and rule text (`surface-exceptions.md:66`); unreadable; staleness becomes invisible |
| **Chosen: 11 named rows, read-only, values computed in Rust** | Answers the moment; honest about what it covers | A curated list goes stale as the hosts add keys (Risk 1) |

**Departure from the owner's idea.** The owner proposed customizing every agent
setting in Atlas. I recommend read-only rows for 11 named settings, and no
write of a permission key. The evidence is threefold. The moment is a "why"
question, answered by reading. Writes need `3b55c4d4` overturned. Host rules
make an Atlas write misleading. *Falsifier*: within 30 days of shipping, the
owner opens a row and then hand-edits that file three or more times. That
moves propose-and-copy (Later 1) to next.

**Which settings count.** A setting is on the list when a value in a file lets
an agent act, or take input, with no prompt the person would otherwise see
(the `docs/DECISIONS.md:944` criterion). It must also be documented with its
scope rule, so that Rust can resolve it. Every key and rule below was read on
2026-12-20 from code.claude.com/docs/en/settings, `/settings-reference`
(anchor per key), `/permission-modes`, and
learn.chatgpt.com/docs/config-file/config-reference and `/config-basic`.

| # | Key | Files read | Rule Rust applies (highest first) | Widening value |
|---|---|---|---|---|
| C1 | `permissions.defaultMode` | managed, local, project, each User home | managed > local > project > User. `auto` and `bypassPermissions` count only from User or managed (≥ v2.1.257). A project-only `bypassPermissions` gives Manual. Unset gives the built-in default, `auto` in a terminal since v2.1.283 | `acceptEdits`, `auto`, `bypassPermissions` |
| C2 | `skipDangerousModePermissionPrompt` | managed, local, User | managed > local > User. Ignored in the project file | `true` |
| C3 | `permissions.allow` (count only) | all four | Lists add up. Project rules wait for folder trust. With managed `allowManagedPermissionRulesOnly: true`, only managed rules count | count > 0 |
| C4 | `sandbox.autoAllowBashIfSandboxed` (+ `sandbox.enabled`) | all four | managed > local > project > User for each key. Applies only when `sandbox.enabled` is also `true`. Default `false` since v2.1.324 | both `true` |
| C5 | `enableAllProjectMcpServers` | all four | In a trusted folder, managed > local > project > User. Atlas assumes trusted and says so | `true` |
| C6 | `crossSessionInbound` | all four | First of managed, then User (`--settings` is unseen). A project or local value applies only if stricter: `accept` < `hold` < `refuse`. An unknown value means `hold`, or `refuse` in managed. Unset: decided per message | `accept` |
| X1 | `approval_policy` | repo `.codex/config.toml` (trusted only), `~/.codex/config.toml`, `/etc/codex/config.toml` | project > User > system. Flags, `-c`, `--profile` and cloud-managed values are unseen | `never` |
| X2 | `sandbox_mode` | same | same | `danger-full-access` |
| X3 | `sandbox_workspace_write.network_access` | same | same; counts only under `workspace-write` | `true` |
| X4 | `approvals_reviewer` | same | same. Unset: `user` in the CLI, `auto_review` in the Codex desktop app | `auto_review` |
| X5 | `projects.<this repository>.trust_level` | `~/.codex/config.toml`, only the table whose path is the connected root | as written | `trusted` (the repository's `.codex` config, hooks and rules apply) |

Codex's built-in defaults for X1 to X3 are not stated in its docs, so an unset
row says "Codex's built-in default" and names no value.

**Config homes: read automatically, not only when picked.** Claude Code reads
`$CLAUDE_CONFIG_DIR/settings.json` instead of `~/.claude/settings.json`
(code.claude.com/docs/en/settings, the note under "Find or create your
settings files"). Rust reads three kinds of home. The first is
`~/.claude`. The second is the app's own `CLAUDE_CONFIG_DIR`. The third is each
terminal-profile home, from the fixed root, up to 16, with no link followed,
as `d73dd377` does. Any other home is read only when the person picks its
`settings.json`. The existing pick (`src-tauri/src/harness_scopes/picked.rs:1`)
holds it until the app closes.

The person's sessions run in those homes, and their question is which home
said yes. A pick-only design hides exactly that, and it costs a pick on every
visit. *Reversal*: if the record's review refuses automatic home reads, rows
read `~/.claude` only and say so (`homes.onlyDefault`).

## Flow

1. When the person opens Guardrails on a connected repository, Rust reads the
   named keys with the files it already reads, plus the new homes and
   `/etc/codex/config.toml`. Runs without asking is drawn first, above
   Permission rules.
2. The heading says how many of the 11 settings have a widening value.
   The lead says Atlas checks these 11 and nothing else. All 11 rows are always
   listed, in the fixed order of the table above, under a tool filter.
3. Each row shows the setting's plain name, its value for a new session, and
   where that value comes from: the scope and the short path, or "not set".
4. When the person selects a row, the inspector shows:
   - the key as written in the file;
   - the value and the winning file, with its last-modified date;
   - every file read for the key, with its value or `not set`, and `ignored
     here` with the reason when the host ignores that file;
   - the rule in one sentence, the risk in one sentence, and what Atlas cannot
     see;
   - Copy path. There is no edit control.
5. When several Claude config homes are read and they disagree on a key, the
   row reads `homes.differ`. The inspector lists each home and its value, and
   says Atlas cannot tell which home a running session used.
6. When a file is unreadable or not valid JSON or TOML, the rows still show a
   value from the other files. One line names the left-out file and the reason.
7. When a value is not one the host documents (a typo such as `"reject"`), the
   row shows it as written. It also shows what the docs say the host does with
   it (`unknownValue.*`).
8. When the person edits a file and presses **Read files again**, the rows
   change.

## States

| State | Web | macOS app |
|---|---|---|
| Not connected / not read | App-only page (`app-address-in-a-browser.spec.ts:18-30`) | Today's unread stage |
| Reading | App-only page | Group heading with `reading`; other groups usable |
| All 11 at their defaults | App-only page | `heading` (0 of 11); 11 rows with the `unset.*` values; no banner |
| Some widening | App-only page | `heading` (n of 11); rows show values and sources |
| Homes differ | App-only page | Row `homes.differ`; inspector `homes.list` + `homes.which` |
| Value ignored in a file | App-only page | Inspector file line `ignoredHere.*` |
| Unknown value | App-only page | Row value `unknownValue.*` |
| File unreadable or broken | App-only page | `leftOut` line under the value; other rows unchanged |
| More than 16 profile homes | App-only page | `homes.capped` in the inspector |
| Codex repository not trusted / not marked | App-only page | X5 row `trust.untrusted` / `unset.trust`; X1 to X4 inspectors `trust.projectSkipped` |
| Windows | App-only page | Today's binding failure line (`docs/features/harness.md:319`) |

## Copy

There was no content-designer brief: this brief named no agent ID. The words
are the planner's, using the hosts' own names (Manual, Auto, sandbox,
trusted). The keys go in a new `harnessWithoutAsking` namespace, plus
`harness.groups.withoutAsking`. The builder adds en, ko, ja and zh in the
commit whose code reads them, because `unread-message-keys` refuses unread
keys (the precedent is the experiment-records spec, Revisions). The Korean
drafts for every key below are with the lead, because `docs:language` keeps
`docs/` prose English.

| Key | Where | English |
|---|---|---|
| `harness.groups.withoutAsking` | Group | Runs without asking |
| `heading` | Group heading | {on} of {count} let an agent act without asking |
| `lead` | Under heading | Atlas checks these {count} settings in your files, and no others. A flag, a mode you switch in a session, or your organization's server can change them for one session. |
| `reading` | Heading | Reading settings |
| `source` | Row | {scope} · {path} |
| `notSet` | Row | Not set |
| `name.defaultMode` | C1 | Starting permission mode |
| `value.mode.default` | C1 | Manual: asks before edits and commands |
| `value.mode.acceptEdits` | C1 | Edits files without asking |
| `value.mode.plan` | C1 | Plan: reads and plans |
| `value.mode.auto` | C1 | Auto: a classifier decides instead of you |
| `value.mode.dontAsk` | C1 | Refuses what would ask |
| `value.mode.bypassPermissions` | C1 | Runs almost everything without asking |
| `unset.mode` | C1 | Not set: Claude Code's built-in mode, Auto in a terminal since v2.1.283 |
| `name.skipBypassWarning` | C2 | Bypass mode warning |
| `value.skipBypassWarning.on` | C2 | Skipped: bypass mode starts without the warning |
| `value.skipBypassWarning.off` | C2 | Shown before bypass mode starts |
| `name.allow` | C3 | Allow rules |
| `value.allow` | C3 | {count, plural, =0 {None} one {# rule runs without asking} other {# rules run without asking}} |
| `value.allow.managedOnly` | C3 | Only your organization's rules count |
| `name.sandboxAuto` | C4 | Sandboxed commands |
| `value.sandboxAuto.on` | C4 | Run without asking inside the sandbox |
| `value.sandboxAuto.sandboxOff` | C4 | Set, but the sandbox is off |
| `value.sandboxAuto.off` | C4 | Ask as usual |
| `name.projectMcp` | C5 | This repository's MCP servers |
| `value.projectMcp.on` | C5 | Connect without asking |
| `value.projectMcp.off` | C5 | Ask before each new server |
| `name.inbound` | C6 | Messages from your other sessions |
| `value.inbound.accept` | C6 | Delivered without asking |
| `value.inbound.hold` | C6 | Held: you see a notice |
| `value.inbound.refuse` | C6 | Dropped |
| `unset.inbound` | C6 | Not set: Claude Code decides per message |
| `name.approval` | X1 | When Codex asks |
| `value.approval.never` | X1 | Never asks |
| `value.approval.onRequest` | X1 | Asks when it needs to |
| `value.approval.granular` | X1 | Set per kind of prompt |
| `name.sandboxMode` | X2 | What Codex commands can reach |
| `value.sandboxMode.readOnly` | X2 | Read only |
| `value.sandboxMode.workspaceWrite` | X2 | Write in this workspace |
| `value.sandboxMode.full` | X2 | Full access to your computer |
| `name.network` | X3 | Network in the workspace sandbox |
| `value.network.on` / `.off` | X3 | Allowed / Off |
| `value.network.notApplied` | X3 | Not used: the sandbox mode is not workspace-write |
| `name.reviewer` | X4 | Who reviews Codex requests |
| `value.reviewer.user` / `.auto` | X4 | You / Automatic review, not you |
| `unset.reviewer` | X4 | Not set: you in the CLI, automatic in the Codex desktop app |
| `unset.codex` | X1–X3 | Not set: Codex's built-in default |
| `name.trust` | X5 | This repository in Codex |
| `trust.trusted` / `.untrusted` | X5 | Trusted: its .codex settings, hooks and rules apply / Not trusted: its .codex files are skipped |
| `unset.trust` | X5 | Not marked in ~/.codex/config.toml |
| `trust.projectSkipped` | X1–X4 | This repository's .codex/config.toml is left out, because Codex skips it unless the folder is trusted. |
| `detail.key` / `.winner` / `.files` / `.rule` / `.risk` | Inspector | Setting / Set by / Every file Atlas read / How the value is chosen / What it lets happen |
| `detail.modified` | Inspector | File changed {date} |
| `detail.unseen` | Inspector | Atlas reads files only. It cannot see flags, a mode switched in a running session, environment variables or your organization's server. Rules as documented on {date}. |
| `ignoredHere.projectMode` | File line | Ignored here: Claude Code takes Auto and bypass only from User or managed settings |
| `ignoredHere.notStricter` | File line | Ignored here: a repository value counts only when it is stricter |
| `ignoredHere.projectFile` | File line | Ignored here: Claude Code does not read this key from the shared project file |
| `unknownValue.held` | Row | "{value}" is not a value Claude Code knows, so it holds messages |
| `unknownValue.other` | Row | "{value}" as written; the host may ignore it |
| `leftOut` | Under value | {path} was left out: {reason}. Read files again after fixing it. |
| `homes.differ` | Row | Differs by Claude home |
| `homes.list` | Inspector | {count, plural, one {# Claude home} other {# Claude homes}} |
| `homes.which` | Inspector | A session uses the home its terminal named in CLAUDE_CONFIG_DIR, else ~/.claude. Atlas cannot tell which one a running session used. |
| `homes.capped` | Inspector | {count, plural, one {# more terminal profile not read} other {# more terminal profiles not read}}; Atlas reads 16. |
| `homes.onlyDefault` | Inspector | Atlas read ~/.claude only. Pick another settings.json in Where settings live to add it. |

Each risk sentence (`risk.<key>`) is one line, written as fact, and none
ranks a setting as "risky". Examples: C6 says "A delivered message starts a
turn in that session; it still follows that session's permission rules". X2
`danger-full-access` says "Commands can read and change any file you can". The
builder drafts the other nine from the cited docs. The design partner checks
them before merge.

## Edge cases

- **Zero:** no setting is in any file, and all 11 rows show their `unset`
  values. The heading reads 0 of 11 and states no safety.
- **One home:** no `homes.*` line.
- **Largest measured:** a 59,550-byte settings file (under the 1 MiB cap), 3
  homes. Fixtures use 17 homes and a 1 MiB file.
- **Hangul:** paths and values show as written. A value in Hangul is unknown
  to the host and gets `unknownValue.*`.
- **Moved, renamed or unreadable folder or file:** `leftOut` for a file. A
  vanished profile home drops out on the next read.
- **Two edits at once:** each read is a snapshot. **Read files again** shows
  the latest.
- **Linked worktree:** the Local file is the main checkout's, as today
  (`paths.rs:213`). X5 reads the table for the connected root's own path,
  because Codex trusts a worktree by its own path.
- **Offline:** nothing leaves the computer.

## Out of scope

- **Writing or proposing any value:** see the departure above, and Later 1.
- **Keys outside the 11:** `isolatePeerMachines`, `permissions.additionalDirectories`,
  `autoMode`, `useAutoModeDuringPlan`, `remoteControlAtStartup`,
  `disableBypassPermissionsMode`, Codex `features.*`, `default_permissions` and
  per-server `default_tools_approval_mode`. Each needs its default or rule read
  first (Later 2).
- **Flags, `--settings`, `--profile`, env vars, server-managed or MDM sources,
  Codex `requirements.toml` and cloud-managed config:** these are not files
  Atlas reads. The lead says so.
- **Claude workspace trust from `~/.claude.json`:** the first exception returns
  MCP data only. C3 and C5 say "after you trust the folder".
- **Nested `.codex/config.toml` between root and working directory:** only the
  root's file is read.
- **An MCP tool for agents:** this slice is for the person.

## Acceptance criteria

1. **Owner walk (capture first).** In the installed app on this repository,
   the owner is asked: "why did a session act on another session's message
   without asking?" Within 30 seconds, from Guardrails and without opening a
   file, they name `crossSessionInbound` = `accept`, User scope, both homes'
   paths, and the file's changed date. Recording attached to the PR.
2. **Rules as documented.** Rust table tests over
   `tests/fixtures/harness-without-asking.json` cover each of the 11 keys. Each
   case names the doc sentence it encodes, and the expected value comes from
   that sentence, never from the code. The cases are:
   - project `bypassPermissions` alone gives Manual;
   - User `accept` with project `hold` gives held;
   - project `accept` with User `hold` gives held;
   - User `"reject"` gives held, and managed `"reject"` gives refused;
   - `autoAllowBashIfSandboxed` with the sandbox unset gives `sandboxOff`;
   - an untrusted Codex repository's `never` is left out;
   - `network_access` under `read-only` gives `notApplied`.
3. **Host parity, live.** Two sessions run in a scratch repository on this Mac.
   The repository's `.claude/settings.local.json` sets `hold` while User sets
   `accept`. Atlas reads held, and a cross-session message is held. After
   removing the line and pressing Read files again, Atlas reads delivered, and
   the next message is delivered. This is an installed-app walk with a
   recording.
4. **Nothing beyond the named values.** Extend
   `no_planted_value_leaves_any_reader_result` (`harness_scopes/tests.rs:261`)
   with tokens planted in places no row may return:
   - `env` and `apiKeyHelper`;
   - allow-rule text and `additionalDirectories`;
   - an unnamed key;
   - a `[projects."/other/path"]` table.

   No token and no other path appears in the result.
5. **Homes.** Given `~/.claude` and two profile homes that differ on
   `crossSessionInbound`, the row reads `homes.differ` and the inspector lists
   3 homes. A home that is a link is not followed. With 17 homes the inspector
   reads "1 more terminal profile not read". Rust test and component test.
6. **Never "nothing risky".** With all keys unset, the group lists 11 rows and
   reads 0 of 11. The rendered group contains no "safe", "all clear" or
   "nothing risky" in any locale. Component test.
7. **Read-only.** `harness_scopes` holds no write call (in the style of
   `discovery_never_writes_anything`), and the group renders no input, toggle
   or edit button. Rust test and component test.
8. **Recovery.** Break the User `settings.json` (a trailing comma) while the
   tab is open, then press Read files again. Each Claude row shows `leftOut`
   naming that file, and Codex rows do not change. Fix the file and press Read
   files again, and the values return. Installed-app walk and component test.

## Risks

1. **A shown value disagrees with what the host applies.** Hosts change rules
   by version; this slice cites three version cut-offs.
   - *Now*: each rule in Rust carries its doc anchor. The inspector states the
     documentation date (`detail.unseen`) and what Atlas cannot see.
     Criterion 3 tests against the live host.
   - *Probe*: rerun criterion 3 when Claude Code's changelog touches one of the
     11 keys.
2. **The list is read as complete coverage.**
   - *Now*: the count sits in the heading and the lead. Every row stays even
     when unset. There is no reassurance banner (criterion 6).
   - *Probe*: in the walk, ask "does Atlas say anything else is safe?"
3. **The owner still asks an agent "what did I set?"** That is the 30-day
   falsifier.
   - *Now*: the group is first in Guardrails, and its heading count is visible
     on arrival.
   - *Probe*: count such questions in session files for 30 days. Three or more
     means the answer must also reach agents (Later 3).

## Later

1. Propose-and-copy: from a row, copy a JSON or TOML fragment for a chosen
   value, with the file path. Atlas writes nothing. Next when the falsifier
   above fires. It needs its own record and a code-reviewer, because it decides
   what an agent may do (`AGENTS.md:73`, brief §4).
2. Grow the list one key at a time (`isolatePeerMachines` first), each after
   its default is read in the host's docs. Next when the walk or a session shows
   a key missing.
3. The same answer through MCP for agents. Next on Risk 3's probe.
4. Move `disableAllHooks` precedence from TypeScript into the same Rust
   resolver. Next with any change to that switch.
5. Show what changed since the last visit (per-key values kept in app
   preferences). Next if the owner returns to the group weekly.

## Draft for the decision record

- **Decision:** In the app, Harness reads 11 named settings: Claude Code
  C1–C6, and Codex X1–X5 (this spec's table). It reads them from the fourth
  exception's files, plus `settings.json` in `CLAUDE_CONFIG_DIR` and the
  terminal-profile homes (as `d73dd377`, at most 16), `/etc/codex/config.toml`,
  and, from `~/.codex/config.toml`, only the `projects` table whose path is the
  connected root. Rust returns each key's value per file and the value it
  resolves by the host's documented rule.
- **Never:** another key's value, `env`, helpers, rule text, another
  project's path, or a write to any settings file. Never words that call the
  setup safe.
- **Prior:** as in Prior above. It amends `surface-exceptions.md:58-74` (the
  fourth exception's Files, Returned and Gate rows).
- **Gate:** criteria 2, 4, 5 and 7, and the fixture file
  `tests/fixtures/harness-without-asking.json`.
- **Dissent:** a curated list goes stale as the hosts add keys. Reading
  profile homes on arrival is wider than a pick. A resolved value can still be
  overridden by a flag that Atlas cannot see.
- **Falsifier:**
  - criterion 3 finds a shown value the host does not apply;
  - a planted value leaves the reader;
  - after 30 days the owner still asks an agent what they set;
  - the owner takes the group as complete coverage.

## Owner question

None. Read-only follows the evidence above, and the owner asked that evidence
outweigh the first idea. To reverse it, Later 1 under its own record.

## Revisions

- 2026-12-20: first draft.
