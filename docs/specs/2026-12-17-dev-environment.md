---
title: Harness › Checks › Tools — what this repository's checks need on this computer, set up on a press
doc_type: spec
status: draft
area: harness
date: 2026-12-17
decisions: []
---

# Harness › Checks › Tools — what this repository's checks need on this computer, set up on a press

**In one minute.** Checks gains a first stage, **Tools**, left of Edit on the path a change takes.
It lists only the tools this repository asks for in its own files (`rust-toolchain.toml`,
`package.json`, `.nvmrc`, nextest's `nextest-version`), never a scan of the computer. For each
tool it shows the version asked for, the version this computer has, and which checks use it.
Two tools that meet nine machine-checked safety conditions install on a press, the way Agents
installs an agent program: the plan shows the exact command, where it goes and how to undo it;
Atlas runs it after the press and shows progress. The rest show their command to copy, or hand
it to the agent. No logo is shown: no tool's brand policy permits it. Running check lanes from the
screen and cleaning build folders are the next slices. Sibling spec, not covered here:
`docs/specs/2026-12-17-harness-session-files.md` (session and temporary files).

## Person and moment

1. **The owner, a solo developer who connects this repository to Atlas and runs agents in 11
   worktrees** (2026-12-17, via the lead): "Building the development environment matters a great
   deal… if the test situation could be controlled from a GUI inside Atlas… select everything and
   install it, shown well and usable." Then: "guide the install, only for what is safe and allowed,
   so setup happens right away, like seeing and choosing when connecting an ACP agent." Then:
   "check each license; show icons where allowed; leave out what is not allowed." That day
   cargo-nextest was missing; it was installed by hand while the repository moved to it, and the
   owner could not see that from Atlas.
2. **Someone learning coding agents** (not observed): they clone a repository, their agent's first
   push fails or skips a lane, and they do not know which tool is missing or how to get it safely.
3. **Someone who wants an ontology without agents:** not served.

**For whom, remembered for what:** a developer who hands changes to Claude Code or Codex (decision
1c8b10e1's person). Atlas is remembered as the place where "my checks can run here" is one look
and one press, never a hunt through READMEs. No capture of the moment exists, so criterion 1
takes one first.

## Today

- The repository pins Rust `1.100.0` with `clippy` and `rustfmt` (`rust-toolchain.toml:6-7`),
  Node `>=24 <25` (`package.json:8-10`, `.nvmrc`: `24`) and `pnpm@10.34.9` (`package.json:5`).
- CI's Rust tests run `cargo nextest run --profile ci`, which "Needs `cargo-nextest`"
  (`docs/DEVELOPMENT-CHECKS.md:332`). Its version is pinned only inside a workflow, with a
  SHA-256 per platform (`.github/workflows/windows-beta-check.yml:351-368`, `0.9.152`).
  `src-tauri/.config/nextest.toml` has no `nextest-version` key.
- `pre-push` skips the `crates` lane when `cargo` is missing and records the cause
  (`.githooks/pre-push:187-189`). Push times shows it as "Skipped · tool not installed here"
  (`messages/en/harness.json:659`), with no way to act on it.
- Agents installs an agent program on a press: a fixed table of pinned packages
  (`src-tauri/src/acp/install/cli.rs:8-15`), the exact command shown before the press (`:33-40`),
  into the app's own folder (`:24-27`), under "This is the command we run" and "It goes only into
  this app's own folder" (`messages/en/acpChat.json:457-460`). Node downloads with an embedded hash
  (`src-tauri/src/acp/install/node.rs:1-3`, `:10`).
- Decisions (88) and (89) (`docs/DECISIONS.md:2201-2215`) allow an install only when the person
  presses, sees the exact command, it lands in an app-owned location and the version is pinned;
  (89) approved Node alone; `3070c939` widened agent programs within npm.
- The Checks path has five stages from Edit to After merge (`messages/en/harness.json`,
  `checks.path.stage`), defined once in
  `src/widgets/harness-setup/model/checks-path/path-definition.ts:55-70`. Its spec deferred
  running a check as a separate decision (`docs/specs/2026-12-14-harness-checks-path.md:134-138`).
- Workshop draws "This computer's load" (`messages/en/workStatus.json:275`). Build-folder sizes
  and Move to Trash are specified for hosted worktrees only, not built
  (`.claude/rules/surface-exceptions-workshop.md:126-139`).
- Measured by the lead, 2026-12-17: each slice merge ran a 4-6 minute `cargo test --workspace`;
  three Rust tests failed only under load and forced whole reruns; 11 worktrees held 236 GB of
  build folders with the disk 80 % full.

**Unknown:** how often a tool goes missing on a real person's computer; how long rustup's
install of the pinned toolchain takes here.

## Patterns that already worked

| Pattern | Mechanism, and why it worked | How it fails | Atlas borrows |
|---|---|---|---|
| [VS Code workspace recommended extensions](https://code.visualstudio.com/docs/configure/extensions/extension-marketplace) | the repository lists what it needs in one file; the editor lists them with Install per row | a pop-up on every open becomes noise and is dismissed | the repository declares, the screen lists, each row installs; no pop-up, a stage with a count |
| [rustup and `rust-toolchain.toml`](https://blog.rust-lang.org/2025/03/04/Rustup-1.28.1/) (Rust blog, 2025) | the repository pins a toolchain; rustup fetches it on first use | the silent fetch surprised people: 1.28.0 removed it, 1.28.1 restored it behind `RUSTUP_AUTO_INSTALL` | the repository's own pin decides; Atlas turns the silent fetch into a pressed one, and its version read sets `RUSTUP_AUTO_INSTALL=0` |
| [mise](https://mise.jdx.dev/getting-started.html) (assumed from its docs, not tried) | one command installs every declared version into a per-user tool folder | it works only after its activation line goes into the shell profile, the step people get wrong | per-user tool folders; anything that needs a profile edit is command only |
| Atlas's own Agents install (`cli.rs`, above) | plan, press, progress, nothing outside one folder | an app-owned copy is invisible to the person's terminal | the plan card and the press; not the app-owned folder, for the reason below |

New in Atlas's combination: the list ties each tool to the checks it lets run, on the same path
that shows where those checks run.

## Problem and alternatives

**Cause or symptom.** "I could see none of this" is the symptom. The cause: a repository's
requirements live in four files and a workflow, a missing tool shows only as a skip or a red run
in an agent's transcript, and setting it up means leaving for a README. Speed and disk are
separate causes with their own slices.

**Ranked by value against cost.** Setup comes first on the path: a missing tool stops a check
entirely, and nothing else on this screen helps until checks can run.

| Problem | Hurt × how often | Cost | Slice |
|---|---|---|---|
| A tool the checks need is missing or the wrong version | stops or silently skips a lane; at each new tool or computer (today: nextest) | new read and run exception; one decision on where an install may land | **1** |
| A check run is invisible: progress, time, flaky retries | 4-6 min at every merge; 3 flaky tests forced reruns | a run record the runner writes (like push times), then a Run press | 2 |
| Build folders fill the disk | 236 GB, 80 % full; weekly | widen the specified fourteenth exception to every listed worktree | 3 |

Disk is a safety risk, but at 80 % it is not yet failing writes; its larger cure is in the
repository (11 worktrees each build Rust from scratch), which the lead owns outside this spec.

**Where it lives.**

| Option | Gives | Costs | Verdict |
|---|---|---|---|
| **A stage on Harness › Checks** | a tool sits beside the checks that need it; the push skip links to it; no new tab or route | Checks grows a sixth stage | **chosen** |
| A new Harness tab | room of its own | a sixth tab to learn; the tool is cut off from its checks | loses |
| Workshop | already shows the computer's load | Workshop is per worktree and per agent; tools are per computer | loses; Workshop links in (below) |
| A new route | none needed | a decision record; one more place | loses |

**Who installs.**

| Option | Value | Usability | Feasibility | Local-first fit | Verdict |
|---|---|---|---|---|---|
| **Atlas runs a pinned plan after the person sees it and presses** | setup in one press; progress shown | the Agents pattern people already know | the fixed table and hash check exist for Node | the person starts it; only the download leaves | **chosen, for the safe group** |
| Atlas hands the command to the person's agent | the agent runs in the person's own shell | progress is in a transcript; the agent may change the command | exists (`onAskAgent`) | the agent's provider sees the command | **kept for command-only rows without admin** |
| Atlas shows the command to copy | nothing new to trust | the person leaves Atlas | exists | nothing leaves | **kept for every command-only row**; loses as the only path |
| Status quo | — | a README hunt | — | — | loses |

**Why not the app-owned folder.** Decision (89) put Node in Atlas's own folder because only
Atlas's agents use it. A repository's checks run in the person's terminal and their agents' shells,
which never look in Atlas's folder: an app-owned nextest would read "installed" while
`cargo nextest` still fails. So a safe install lands in the folder the tool's own manager uses in
the person's home. That extends (89) and needs a new decision record (Owner question).

**What the person gives up:** one stage's width on the path, and one more row in the Checks tab's count.

## Safe to install from the app

A row installs on a press only when **all nine** hold; a test checks each against Atlas's table,
and a row failing one is command only:

1. **Pinned:** one exact version, `^\d+\.\d+\.\d+$`, in Atlas's table or the repository's own pin;
   never `stable`, `nightly`, `latest` or a range.
2. **Official source:** HTTPS from the tool's own release location on a per-tool allow-list
   (rustup's `static.rust-lang.org`; `github.com/nextest-rs/nextest/releases/download/` and
   GitHub's release-asset host); no other redirect followed.
3. **Verified:** a SHA-256 per platform in Atlas's table, checked before unpacking, or the tool's
   own manager that verifies each download (rustup).
4. **Location:** inside the person's home, in the folder the tool's manager uses
   (`$RUSTUP_HOME/toolchains/`, `$CARGO_HOME/bin/`), creating no file that already exists.
5. **No admin:** runs as the person; no `sudo`, no authorization prompt.
6. **No profile change:** no shell startup file, `PATH`, environment, Git or editor setting.
7. **Reversible:** the row names its undo (a file to the Trash, or the manager's uninstall command).
8. **License:** on `docs/engineering/third-party-code.md`'s allowed list; no EULA, click-through or
   sign-in; no telemetry the install turns on (none documented for the tools below).
9. **No script:** never a downloaded script run by a shell.

| Tool | Asked for by | License | May Atlas install | Logo in Atlas | Shown instead |
|---|---|---|---|---|---|
| Rust toolchain `1.100.0` + clippy, rustfmt | `rust-toolchain.toml` | MIT OR Apache-2.0 ([COPYRIGHT](https://github.com/rust-lang/rust/blob/master/COPYRIGHT)) | **yes**: `rustup toolchain install`, rustup-verified, removable with `rustup toolchain uninstall` | no: the logo is CC-BY but a trademark, and the policy's no-approval uses name only the word ([Rust Trademark Policy](https://rustfoundation.org/policy/rust-trademark-policy/), Rust Foundation, read 2026-12-17) | lucide `Wrench` + "Rust" |
| cargo-nextest `0.9.152` | `nextest-version` in `.config/nextest.toml` (slice 1 adds it here) | Apache-2.0 OR MIT ([LICENSE-MIT](https://github.com/nextest-rs/nextest/blob/main/LICENSE-MIT)) | **yes**: pinned archive + SHA-256 into `$CARGO_HOME/bin/cargo-nextest`; undo: to the Trash | no: no brand policy published ([README](https://github.com/nextest-rs/nextest), read 2026-12-17); no policy is no permission | lucide `FlaskConical` + "cargo-nextest" |
| rustup | `rust-toolchain.toml` present | MIT OR Apache-2.0 ([README](https://github.com/rust-lang/rustup)) | **command only**: its installer edits the shell profile (6) and is a piped script (9) | no: Rust project marks, as above | lucide `Wrench` + "rustup" |
| Node.js `24` | `engines.node`, `.nvmrc` | MIT ([LICENSE](https://github.com/nodejs/node/blob/main/LICENSE)) | **command only**: the version manager is the person's choice; the installer package needs admin (5) | no: logos need written permission outside a link to the project, and colour must not change ([OpenJS Foundation Trademark Policy](https://trademark-policy.openjsf.org/), 2021-01-12) | lucide `Terminal` + "Node.js" |
| pnpm `10.34.9` | `packageManager` | MIT ([LICENSE](https://github.com/pnpm/pnpm/blob/main/LICENSE)) | **command only**: a global install writes where Node lives, often shared or admin-owned (4, 5) | no: no brand policy found (pnpm.io, read 2026-12-17) | lucide `Package` + "pnpm" |

No glyph imitates a mark (no hexagon for Node.js, no gear for Rust). No logo ships, so nothing is
added to `NOTICE.md`'s asset list; its Trademarks paragraph gains "Rust, Cargo, Node.js and pnpm
are trademarks of their respective owners."

## The written exception (the nineteenth, for the lead's record)

| | |
|---|---|
| Read | in the bound repository, inside the existing source grant, by fixed name, regular, no link followed, 64 KiB each: `rust-toolchain.toml` or `rust-toolchain` (`channel`, `components`, `targets`); `package.json` (`engines.node`, `packageManager`); `.nvmrc`, `.node-version` (first line); `.config/nextest.toml` at the root and in each one-level folder holding a `Cargo.toml` (`nextest-version` only) |
| Run | once per app run, the person's login shell from the account record with one constant command that prints `PATH`, `CARGO_HOME` and `RUSTUP_HOME` (the thirteenth's capture; whichever slice ships first builds it); only those three are kept, in memory. Per row, a fixed argument list (`rustup --version`, `rustup toolchain list`, `rustup component list --installed --toolchain <pin>`, `cargo-nextest nextest --version`, `node --version`, `pnpm --version`) on the first match of that fixed name in the captured `PATH`, under `sandbox-exec` with the network denied, in app data, environment only those three plus `HOME`, `RUSTUP_AUTO_INSTALL=0`, `COREPACK_ENABLE_NETWORK=0`; 5 s and 64 KiB each; at Harness's scan and on Check again. On a press after the plan: `rustup toolchain install <pin> --profile minimal --component …` with the network allowed |
| Send | on a press: the download requests of rustup or of Atlas's pinned nextest archive to the hosts in condition 2; nothing about the person or the repository |
| Write | the toolchain, by rustup, in `$RUSTUP_HOME`; `$CARGO_HOME/bin/cargo-nextest` (one new file, 0755) after its hash matched, the archive in app data deleted after; on Move to Trash, that file to the Trash if its hash is still the one Atlas wrote; a log line in app data before each install or removal (tool, version, host, hash prefix, outcome; no path; last 1,000) |
| Never | a listing of any `bin` folder or of `PATH`; a name, argument, path or version from the page (it sends a row id of Atlas's table); `sudo`; an existing file replaced; a shell profile, `PATH`, environment or config written; a downloaded script run; an install without the press; another field of those files |
| Platforms | macOS; Windows lists the rows with their commands, reads and installs nothing (`checks.tools.windows`) |
| Gate | criteria 2-6 below |
| Record | a new decision extending (88), (89) and `3070c939`: a repository's declared developer tools may install into the tool's own folder in the person's home under the nine conditions |

## Where it connects

| From or to | The press | Destination | Slice |
|---|---|---|---|
| Harness | the Checks tab | the Tools stage first; the tab's count includes missing tools | 1 |
| A red or skipped check | "Skipped · tool not installed here" in Push times, then **Set up** | Tools with that tool selected | 1 |
| Tools → the checks | "Used by 6 checks in Push and Pull request" | that stage, its rows naming the tool lit | 1 |
| Tools → agent connect | `checks.tools.agents` with **Open Agents** | `/agents?tab=agents` | 1 |
| Tools → the agent | **Ask an agent** on a command-only row without admin | the map conversation with the command drafted; nothing sent | 1 |
| Workshop's load indicator | its popover's line for a live check run, **Open in Checks** | Checks › Push with that run open | 2 |
| A flaky or red test | its row in a run, **Show on map** | the map with the concept open (`/?open=<slug>`) whose `path:` lies in the failing test's package folder; with none, `checks.run.noConcept` and **Ask an agent to map it** | 2 |
| Session files (sibling) | a run's worktree row, **Open session** | the sibling spec's session popup for that worktree | 2 |
| Workshop's load indicator | **Clean up build folders** | Workshop's Clean up for every listed worktree | 3 |

Every state in States ends in a press.

## Flow

1. When the person opens Checks, Atlas reads the declared files and the versions, and the Tools
   stage shows `checks.tools.count`.
2. When they select Tools, each row shows the tool's glyph, name, `declaredIn`, its state
   (`ready`, `missing`, `old`, `unread`) and `usedBy`; ready rows sort last.
3. When they press **Install** on a safe row, the plan opens in place: the exact command or
   download URL with its hash prefix, `plan.where`, `plan.leaves`, `plan.undo`, and
   **Install {tool} {version}** with **Cancel** (the default; Escape).
4. When they confirm, Atlas runs the plan and the row shows progress (bytes of total, then the hash
   check; or rustup's current component). Leaving the screen does not stop it; returning shows it.
5. When it ends, the row reads it again: `done` and the ready state, or a failure that names what
   failed and keeps **Install** and the command.
6. When a row is command only, it shows `commandOnly` with its reason, the command with
   **Copy command**, the official guide link, and **Ask an agent** unless the reason is admin.
7. **When the evidence is wrong:** the terminal uses another copy than the one Atlas found (a
   per-shell version manager). Every row names the path it read; after a press of **Check again**,
   a row still `missing` that the agent says is installed shows `checks.tools.otherCopy`.

## States

| State | Website | macOS app |
|---|---|---|
| Reading | Out of scope — the website opens no folder; `/architecture` shows the app-only page | stage count `checks.tools.reading`; rows with names and `declaredIn`, versions filling in |
| All ready | Out of scope — same | count `Ready`; rows with versions; **Check again** |
| Some missing or old | Out of scope — same | count `{n} missing`; those rows first with **Install** or **Copy command** |
| Plan open | Out of scope — same | `plan.*` and the two buttons |
| Installing | Out of scope — same | `progress.download` "8.2 of 11.4 MB" or `progress.rustup`; **Install** disabled; the rest usable |
| Done | Out of scope — same | `done`; the row ready; **Move to Trash** on an Atlas-installed nextest |
| Install failed | Out of scope — same | `failed.network`, `failed.hash`, `failed.exists` or `failed.rustup`; **Install** again and the command |
| Nothing declared | Out of scope — same | `checks.tools.none`; the stage count reads `none` |
| A declared file unreadable | Out of scope — same | `checks.tools.unreadFile` with its name; other rows stay; **Check again** |
| Shell not read | Out of scope — same | `checks.tools.noShell`; **Check again**; commands stay copyable |
| Windows | Out of scope — same | `checks.tools.windows`; every row command only |

## Copy

All keys sit under `checks` in `messages/{en,ko}/harness.json`.

| Key | Where | English |
|---|---|---|
| `path.stage.tools.name` / `.when` | stage / heading | Tools / What this repository's checks need on this computer. |
| `tools.count` | stage count | {missing, plural, =0 {Ready} other {# missing}} |
| `tools.reading` | stage count while reading | Checking |
| `tools.lead` | under the heading | Atlas reads which versions this repository asks for and checks what this computer has. It installs nothing until you press Install. |
| `tools.declaredIn` | row | Asked for in {file} |
| `tools.state.ready` / `.missing` / `.old` / `.unread` | row state | {version} at {path} / Not on this computer / {found} here, {needed} needed / Could not check |
| `tools.usedBy` | row, a press | Used by {count, plural, one {# check} other {# checks}} in {stages} |
| `tools.install` | row press | Install |
| `tools.plan.title` | plan | This is what Atlas runs |
| `tools.plan.where` | plan | It goes into {folder}, where {manager} keeps its tools. No password is needed, and no shell setting changes. |
| `tools.plan.leaves` | plan | Only the download request goes to {host}. Atlas sends nothing about you or this repository. |
| `tools.plan.undo` | plan | To remove it later: {undo} |
| `tools.plan.confirm` / `.cancel` | plan buttons | Install {tool} {version} / Cancel |
| `tools.progress.download` / `.verify` / `.rustup` | row | Downloading {done} of {total} / Checking the file against its hash / rustup is installing {toolchain}: {component}. You can leave this screen; it keeps going. |
| `tools.done` | row | Installed: {tool} {version}. Checks that use it run from your next push. |
| `tools.failed.network` | row | The download from {host} stopped. Nothing was installed. Check the connection, then press Install again. |
| `tools.failed.hash` | row | The downloaded file did not match its expected hash, so Atlas deleted it and installed nothing. Try again later, or install it with the command below. |
| `tools.failed.exists` | row | {folder} already has a file named {name}. Atlas does not replace a file it did not put there. Update it with the command below. |
| `tools.failed.rustup` | row | rustup stopped before {toolchain} was installed. Press Install to try again, or run the command below in your terminal. |
| `tools.commandOnly` | row | Atlas does not install this for you: {reason} Run this in your terminal, then press Check again. |
| `tools.reason.profile` / `.manager` / `.shared` / `.unpinned` / `.newer` | inside `commandOnly` | its installer changes your shell settings. / Node.js versions are kept by a tool you chose, such as nvm, fnm, Volta or Homebrew. / it installs into a folder every project on this computer shares. / this repository asks for {channel}, which is not one fixed version. / this repository needs {needed}, newer than the version Atlas can check ({pinned}). |
| `tools.guide` | row link | {tool} install guide ↗ |
| `tools.ask` | row press | Ask an agent |
| `tools.askPrompt` | drafted message | This repository needs {tool} {needed} for its checks, and this computer has {found}. Install it with: {command}. Do not use sudo. Then run {check} to confirm. |
| `tools.recheck` | heading press | Check again |
| `tools.trash` / `.trashQuestion` / `.trashKeep` | Atlas-installed row / question / default | Move to Trash / Move cargo-nextest {version} to the Trash? Checks that use it stop running until it is installed again. / Keep |
| `tools.otherCopy` | row after Check again | Your terminal may use another copy than {path}. Run {check} there to see which one it uses. |
| `tools.none` | stage | This repository does not say which tool versions it needs. Atlas reads rust-toolchain.toml, package.json, .nvmrc and .config/nextest.toml. |
| `tools.unreadFile` | stage | Atlas could not read {file}, so the tools it asks for are missing from this list. Fix the file, then press Check again. |
| `tools.noShell` | stage | Atlas could not read which programs your terminal uses, so nothing was checked. Press Check again. |
| `tools.windows` | stage | On Windows, Atlas lists what this repository asks for but does not check or install it. Each row has its command. |
| `tools.agents` | under the list | Agent programs such as Claude Code and Codex are set up in Agents. |
| `tools.openAgents` | press | Open Agents |
| `push.setUp` | beside a `missing` skip in Push times | Set up |

## Edge cases

- **Zero:** nothing declared, `checks.tools.none`. **One:** one row. **Largest measured:** this
  repository, five rows; the table caps at 12 rows by construction.
- **First run:** the shell capture runs once, then the reads; the count says Checking meanwhile.
- **Hangul:** a home folder or path with Hangul shows as is; the copy is translated, the commands are not.
- **Moved, renamed or unreadable folder:** an unbound or ungranted repository shows Harness's grant
  stage; a declared file that vanished drops its rows at Check again.
- **Two at once:** one install per tool; a second press waits on the first. A terminal install of
  nextest landing during Atlas's download ends in `failed.exists`, with nothing replaced.
- **Offline:** reads work; an install ends in `failed.network`.
- **`stable` channel or a range:** command only (`reason.unpinned`). **Repository needs a newer
  nextest than Atlas's pin:** command only (`reason.newer`).
- **rustup missing:** the toolchain row is command only, behind the rustup row.

## Out of scope

- **Running a check lane from the screen** (slice 2): it is Atlas executing repository code, a
  separate decision; this slice runs only fixed version reads and pinned installs.
- **Build folders and the Trash** (slice 3): Workshop's fourteenth exception, widened.
- **Session and temporary files:** the sibling spec.
- **Updating or removing tools Atlas did not install:** commands only.
- **Tools nobody declares** (Docker, Xcode, Playwright's browsers): Atlas invents no requirement.
- **Logos:** none is permitted without the owners' written permission (table above).

## Acceptance criteria

1. **Today, then the moment.** Given the inspect app on this repository without cargo-nextest, a
   1440×900 capture of Checks is attached before code changes. After the build, the owner names the
   missing tool and installs it within 30 seconds of opening Checks, and the next push records no
   `missing` skip (installed-app walk).
2. **Declared, never scanned.** Given fixture repositories (a pinned channel, `stable`, `engines`
   and `packageManager`, `nextest-version`, nothing declared) and a program planted first on the
   captured `PATH` under an undeclared name, the rows equal the declarations and the planted name
   never appears (`src-tauri/src/dev_tools/tests.rs`, `rows_come_only_from_declarations`).
3. **A version read cannot download.** Given a missing pinned channel and a corepack `pnpm` shim,
   reading versions opens no connection and installs nothing
   (`version_reads_cannot_open_a_connection`).
4. **Safe means all nine.** Each auto row of Atlas's table meets conditions 1-9; planted rows that
   break one (`stable`, an unlisted host, an existing target file, a profile write) come out command
   only (`install_rows_meet_every_safe_condition`).
5. **A bad download installs nothing.** Given a tampered archive from an injected fetcher, no file
   reaches `$CARGO_HOME/bin`, the archive is deleted, `failed.hash` shows and one log line records
   it (`a_hash_mismatch_installs_nothing`).
6. **Nothing before the press; the plan is the run.** Opening Tools starts only version reads; an
   install starts only after confirm; the command shown equals the one run
   (`tests/e2e/harness/harness-checks-tools.spec.ts`).
7. **Recovery.** A download cut mid-way leaves nothing in `$CARGO_HOME/bin` and shows
   `failed.network`; pressing Install again completes it (the e2e spec plus a Rust test).
8. **Connected.** In Push times, Set up beside a `missing` skip opens Tools with that tool
   selected; Used by lights that stage's rows; Open Agents lands on `/agents?tab=agents`
   (the e2e spec).

## Risks

1. **Atlas and the terminal see different copies** (nvm per shell, direnv): Atlas says ready while
   the agent's `cargo nextest` fails. *First slice:* read the login shell's `PATH`, show the path
   read in each row, and `otherCopy`. *Probe:* the walk compares an agent's `command -v`.
2. **Pins rot:** Atlas's nextest pin falls behind the repository, so the row stays command only.
   *First slice:* a contract test holds Atlas's pin, this repository's `nextest-version` and the
   workflows' `NEXTEST_VERSION` equal, so a bump fails until all three move.
3. **Nobody opens Tools:** a missing tool stays a quiet skip. *First slice:* the Checks tab count
   and the Set up press on the skip. *Probe:* the owner's walk; a third unseen skip in Push times
   means the signal moves to the rail.

## Later

1. **Check runs you can see, then start** (slice 2): `checks:changed` and `pre-push` append a run
   record in the common Git folder (step, start, end, outcome, nextest's flaky retries), read like
   push times; Workshop links to a live run; a failing test links to its concepts. Run itself goes
   through Workshop's hosted terminal, the checks-path spec's boundary, when that ships. Next when
   slice 1 is walked.
2. **Build folders per worktree, to the Trash** (slice 3): the fourteenth for every listed
   worktree, entered from Workshop's load indicator; its copy says space returns only when the
   Trash is emptied. Next when disk passes 85 % or the owner asks.
3. **More safe rows:** a rustup target (`x86_64-pc-windows-msvc` for `pnpm rust:lint:windows`), and
   pnpm where `npm`'s global folder is inside the home. Next when a second repository declares them.
4. **A tool's logo:** only after its owner grants permission in writing. Next on that grant.

## Owner question

May Atlas install a repository's declared developer tools into the tool's own folder in your home
(`~/.cargo/bin`, rustup's toolchains), not only into Atlas's own folder, under the nine conditions?
Recommended: **yes**. Atlas's own folder is invisible to your terminal and agents, so an install
there would read "ready" while the check still fails. Reverse it by narrowing the safe group to
none; every row then shows its command.

## Revisions

- 2026-12-17: first draft, with the owner's three directions of the day (install like Agents for
  what is safe; licences and icons; one connected whole).
