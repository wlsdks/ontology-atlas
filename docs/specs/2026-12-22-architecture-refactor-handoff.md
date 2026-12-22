---
title: "Architecture refactor: where wave 1 left it, and how to run wave 2 and after"
doc_type: spec
status: current
area: architecture
date: 2026-12-22
decisions: [b6aa98bb-dbd1-4ab4-9d92-86d7fcd5e2e5]
---

# Architecture refactor: where wave 1 left it, and how to run wave 2 and after

**In one minute.** The codebase is being moved to the accepted architecture in
[`docs/architecture/`](../architecture/README.md), slice by slice, in the order of
[`docs/architecture/migration.md`](../architecture/migration.md). Wave 1 holds six slices: S01, S02,
S03, S25, S26 and S27. These are the small fixes the new structure stands on. They land on `main`
through one integration branch, `integration/refactor-wave-1-2026-12-22`.

Wave 2 starts the structural work, with S04 (the catalogue and the dispatcher) and then S28. This
file is for the session that picks the work up. It says:
- what is done;
- how a slice was run, the loop that worked;
- the commands that are not obvious;
- the two wave-2 briefs, ready to hand to an implementer;
- what is still open.

Read it with the slice's entry in `migration.md` section 3 and nothing more.

## 1. Where it stands

| Slice | What now holds | State |
|---|---|---|
| S01 | A Git read has a 10 s deadline and kills its process group. One stuck read cannot silence the rest. `LocalReadFailure` is typed. A FIFO in the tree cannot hang a read (`O_NOFOLLOW`, `O_NONBLOCK`). Cleanup fails closed when the origin cannot be read. | wave 1 |
| S03 | `ProcessKey` (pid plus start time) in `child_process/process_key.rs`. A process is never signalled by bare number: Linux uses a pidfd, Windows a process handle, macOS a start-time check. A worktree row carries `acp_pids` (several agents). | wave 1 |
| S26 | On Windows, Running says "Atlas does not read running programs on Windows" (`workStatus.noProcessSource`, and `tower.noLoadSource` for load). Before, it fell silent. The status is in `work_status/known.rs`. | wave 1 |
| S02 | A reload or a closed window ends the agents whose questions no screen can answer: waiting and idle sessions end, a mid-prompt one ends when its prompt is answered. A start that races a reload is orphaned (`page-gone`). `acp/session.rs` is split into `acp/session/{registry,ending,requests,send,stream}.rs`. | wave 1 |
| S25 | A file a newer Atlas wrote is kept as it is, in six owners (Improve settings, recheck journal, undo record, last places, project sources, project meaning), and the person is told "written by a newer Atlas". Derived files (the index, last places) live in a folder per format number; another format's folder goes after 30 days unopened. | wave 1 |
| S27 | On Windows, a Git run and an agent start suspended inside a `KILL_ON_JOB_CLOSE` job, so a timeout or End takes the whole tree; `taskkill` is gone. A vault write goes through confined-files `HeldFolder`, which checks the final path on the folder handle and creates and renames relative to it. | wave 1 |
| S04 | The catalogue, the dispatcher, the first typed queries | parts 1 and 3a are built (the crates, the composed handler, `app-files.toml`, `pnpm architecture:check`); parts 2 and 3b remain, section 7 |
| S28 | The page's own vault files move behind Rust | after S04 and S25, brief in section 5 |
| S05–S24 | Facts, the act door, the turn engine, runs, bots | in `migration.md` order. S20 and S21 wait for their measured trigger. |

The settled cross-slice points (where the Windows job lives, `app-files.toml`, crate kinds, T22
before the inventory, the audit line moving to S28, R-CFG-3 with decision a5248290) are in
`migration.md` "Revisions".

The package's line numbers are pinned at `06a843d95d` by `migration.md` section 0. Wave 1 moved
some of them, for example `acp/session.rs` after the S02 split. Read a citation at that commit
(`git show 06a843d95d:<path>`) and do not repin piecemeal.

## 2. How a slice was run

At most two implementer worktrees run at once; this Mac is shared.

1. **Open or reuse the wave's integration branch:** `pnpm integration:start`. Each slice branches
   from it, `git worktree add ../ontology-atlas-refactor-<slug> -b refactor/<slug> <integration>`,
   so it sees the slices before it.
2. **Write the brief:**
   - the base comes from `pnpm brief:new` (port, owned files, scratch, slice-only checks, no push);
   - the slice entry comes from `migration.md`;
   - the lead additions follow below;
   - then a note that says what the base already holds and that line numbers may have moved, and
     gives the cargo filter syntax (section 3).
3. **Choose the model.** Opus for type design, security, data-loss and concurrency slices: every
   slice so far. Sonnet only for a mechanical port with goldens. The `implementer` agent builds.
4. **Failing first.** Every "Fails today" test is written first, seen red, then fixed. The report
   names each test red then green.
5. **Review every slice independently.** One `code-reviewer`, with the security lens or the
   data-loss lens, reads the diff against `integration...HEAD`. It is told the intent, not the
   writer's conclusions. All six wave-1 slices came back FIX on the first read, with real defects:
   - S27: an agent install that Stop could not end, and UNC paths refused;
   - S03: a pid reused between the check and the signal;
   - S01: cleanup failing open when origin could not be read.

   Do not skip it. One fix round, then merge.
6. **Lint on three systems:**
   - macOS Clippy is the implementer's.
   - Windows: `CARGO_BUILD_RUSTC_WRAPPER= CARGO_BUILD_JOBS=4 RUST_CRATES="<crates>" nice -n 15 pnpm rust:lint:windows`.
   - Linux: the container in section 3.

   Platform-only items take the cfg of their callers, imports included.
7. **Merge into the integration branch:** `pnpm integration:add -- <branch>`, from the integration
   worktree. It merges `--no-ff` and runs the slice-only checks.
8. **Land the wave once:** `pnpm integration:pr`, then `pnpm pr:land <n>`. Repo-wide lanes and the
   Windows and Linux runners run there once. Then `pnpm integration:prune`.

Lead additions, given to every implementer verbatim:

> Intent: the owner asked for the whole codebase to be refactored to the accepted architecture in
> `docs/architecture/`, for extensibility and future development, seamless and never patchwork.
> This slice is one step of `docs/architecture/migration.md`. Follow its section 1 rules:
> - it ships alone and keeps every feature;
> - it deletes what it replaces;
> - a test that fails today is written first;
> - it works on every OS;
> - `docs/ARCHITECTURE.md` is updated where it describes what changed.
>
> Read your slice entry and only the package lines it cites.
>
> Rust quality bar: expert, maintainable Rust. Use typed error enums, enums over bools, newtypes,
> and borrow over clone. Write no comments unless essential (SAFETY, license, gate markers, a
> reason no name can carry). Workspace Clippy pedantic stays clean; use `#[expect(lint, reason)]`
> only when justified.
>
> CPU: prefix cargo with `CARGO_BUILD_JOBS=4 nice -n 15`. Never run the whole Rust or TS suite,
> and never a release build.
>
> Report in under 15 lines: what now holds, the failing-first evidence, the files changed, the
> choices the brief did not name, and what you did not check. Commit in coherent steps, so a
> stopped session loses nothing.

## 3. Commands that are not obvious

**Cargo filters.** `cargo test` takes one filter before `--`. Give several after it:
`cargo test --manifest-path src-tauri/Cargo.toml -p ontology-atlas --lib -- git::runner vault::write`.
In `checks:changed`: `--also="cargo test … --lib -- a b c"`. Two filters before `--` fail only at
the end of a long run.

**Linux Clippy in a container** (OrbStack, about 4 minutes warm). Run it from the slice worktree.
The main `.git` is mounted read-only, because a worktree's `.git` file points into it.

```sh
docker run --rm --cpus=4 --memory=12g -v "$PWD":/work \
  -v /Users/stark/dev/ontology-atlas/.git:/Users/stark/dev/ontology-atlas/.git:ro \
  -v atlas-linux-lint-target:/target -v atlas-linux-lint-cargo:/root/.cargo \
  -v atlas-linux-lint-rustup:/root/.rustup -v /path/to/linux-lint.sh:/run.sh:ro \
  ubuntu:22.04 bash /run.sh
```

`linux-lint.sh`:

```sh
set -e
export DEBIAN_FRONTEND=noninteractive
apt-get -qq update >/dev/null
apt-get -qq install -y --no-install-recommends ca-certificates curl git build-essential file \
  pkg-config libwebkit2gtk-4.1-dev libgtk-3-dev libayatana-appindicator3-dev librsvg2-dev \
  libssl-dev libxdo-dev libdbus-1-dev >/dev/null
[ -x /root/.cargo/bin/rustup ] || curl -sSf https://sh.rustup.rs | sh -s -- -y --profile minimal --default-toolchain none >/dev/null
. /root/.cargo/env
cd /work
rustup toolchain install 1.100.1 --profile minimal -c clippy >/dev/null 2>&1
export CARGO_TARGET_DIR=/target CARGO_BUILD_JOBS=4
install -D -m 0755 /dev/null src-tauri/binaries/ontology-atlas-mcp-$(rustc -vV | sed -n 's/host: //p') 2>/dev/null || true
cargo clippy --manifest-path src-tauri/Cargo.toml --locked --workspace --all-targets --keep-going -- -D warnings 2>&1 \
  | grep -E "^(error|warning: unused)|^\s+--> |^\s*[0-9]+ \|" | grep -v "could not compile" || true
echo LINT-DONE
```

**Without a container**, a Mac lints the whole workspace for Linux, the app included. Clippy never
links, so three stand-ins are enough: a `cc` that writes an empty object to the path after `-o`
(`clang --target=x86_64-unknown-linux-gnu -x c -c -` on empty input), an `ar` that creates the `.a`
it is given, and a `pkg-config` that answers `99.0.0` to `--modversion` and an empty line otherwise.
Run `rustup target add x86_64-unknown-linux-gnu` once, then:

```sh
CC_x86_64_unknown_linux_gnu=<cc> CXX_x86_64_unknown_linux_gnu=<cc> AR_x86_64_unknown_linux_gnu=<ar> \
  PKG_CONFIG=<pkg-config> PKG_CONFIG_ALLOW_CROSS=1 cargo clippy --manifest-path src-tauri/Cargo.toml \
  --locked --workspace --all-targets --keep-going --target x86_64-unknown-linux-gnu \
  --target-dir <scratch> -- -D warnings
```

On 2026-12-22 it found a cast in the app crate that the Linux runner had not reached. No `pnpm`
command runs it yet; one beside `rust:lint:windows` would stop the next red landing run.

Tests in the same container:
- set `RUSTFLAGS="-C target-feature=+fp16"` and `CARGO_TARGET_DIR=/target/fp16`, because
  `gemm-f16` needs it on aarch64;
- run `git config --global --add safe.directory "*"`.

The container's Git 2.34 fails the worktree tests and `fix_scope` on `main` too; that is not the
slice. The three volumes are this work's own; remove them with `docker volume rm` when Linux checks
end.

**Windows tests do not run on a Mac.** Windows-only tests are written, compiled and linted for
Windows here. Their first run is the integration pull request's Windows runner. Read that job's log
by name before trusting S27.

## 4. Brief: S04, the catalogue and the dispatcher in front of the handler list

- **Model:** Opus. It is the type design of the contract and the dispatcher, Tauri handler
  composition, and generators.
- **Budget:** two days of agent time, in three commits on one branch:
  1. the crates, the composed handler and the probe. If the probe fails, stop and switch to plan B
     of `acts.md` section 2;
  2. Running's reads as fetches, with generated types;
  3. the scripts, `app-files.toml` and the architecture tests.
- **Owns:**
  - created: `src-tauri/crates/atlas-contract/` and `src-tauri/crates/act-door/`. Both have
    manifests with `kind = "foundation"`, `domain = "shared"`;
  - created: `src-tauri/src/transports/page.rs`, with `transports.rs` and its `mod` line in
    `lib.rs`;
  - `src-tauri/src/lib.rs` (the `invoke_handler` only);
  - `src-tauri/Cargo.toml` and `Cargo.lock` (workspace members, path dependencies);
  - created and generated: `src/shared/contract/`;
  - `src/shared/lib/work-status/tauri-work-status.ts`;
  - deleted: `src-tauri/src/work_status/known.rs`, its status moving into the contract;
  - created: `src-tauri/app-files.toml`;
  - created: `scripts/catalogue/` (`operation-new.mjs`, `catalogue-find.mjs`, `catalogue-check.mjs`);
  - created: `scripts/docs/architecture-check.mjs`;
  - `package.json` (four scripts);
  - `scripts/harness/weakened-checks.mjs` and its test: it sees `#[expect]` (R-CHECK-4);
  - new T-tests in `tests/contract/architecture/`;
  - `tests/contract/ci-gates/rust-doc-tests.contract.test.ts` and the CI job it names;
  - `docs/DEVELOPMENT-CHECKS.md`, `docs/ARCHITECTURE.md`.
- **Fails today:**
  - (0) `act-door/tests/app_files_inventory.rs`
    `every_file_the_app_writes_has_a_line_in_app_files_toml`. Every record, derived file and log
    line must have a `a_newer_<file>_is_kept_as_it_is` case from S25 (T22); a line without one is
    a day-one failure, listed.
  - (1) `transports/page/tests.rs`
    `fall_through_commands_answer_byte_for_byte_through_the_composed_handler`. It uses the Tauri
    `test` mock runtime and three commands: a `Channel` command, a `tauri::ipc::Response` command
    from `vault/read.rs` (not `audit_read_*`, which S28 owns), and a non-async command.
  - (2) `atlas-contract/tests/generated_types.rs`
    `the_committed_typescript_matches_the_rust_types`.
  - (3) `scripts/catalogue/operation-new.test.mjs`, `dry run lists what Q24 allows`.
- **Acceptance:**

  ```sh
  pnpm checks:changed -- --run --slice \
    --also="cargo test --manifest-path src-tauri/Cargo.toml -p atlas-contract -p act-door" \
    --also="cargo test --manifest-path src-tauri/Cargo.toml -p ontology-atlas --lib -- transports" \
    --also="pnpm catalogue:check" --also="pnpm architecture:check"
  ```
- **Compile-fail tests** (`topics!`) are rustdoc `compile_fail` blocks in `atlas-contract`, added
  to `DOC_TESTED` with `cargo test --doc -p atlas-contract` in the jobs that contract names. Do
  not add `trybuild`. Types come from the existing `ts-rs`.
- **Operations inside the app crate:** `<module>/operations.rs` and
  `<module>/operations/<name>.rs` (T1, T3).
- **Deletes:** Running's hand-written bridge types in `tauri-work-status.ts`. The handler list
  loses nothing yet.
- **Today's code differs from the entry:**
  - `transports/` and `src/shared/contract/` do not exist yet;
  - the invoke handler is at `lib.rs` around line 388;
  - `tauri-work-status.ts` exports 35 types and names eight Running commands. Count them at start,
    and name which are hand-written bridge types;
  - doc tests are off workspace-wide by contract.
- **Windows and Linux:** the same build. The probe runs on the Windows runner. The mock runtime
  does not exercise the Windows webview's IPC, so the pull request says so, and the walk invokes
  one fall-through command in the Windows beta build.
- **`docs/ARCHITECTURE.md`:**
  - in "Crates: three kinds, and the register", the sentence "no dispatcher stands in front of
    them" changes, and the register is regenerated with
    `ATLAS_WRITE_REGISTER=1 cargo test --manifest-path src-tauri/Cargo.toml -p confined-files --test family_boundary`,
    never by hand;
  - "Runtime module ownership" and "Core architecture (planned)" also change.
- **The reviewer checks:**
  - catalogue-first dispatch cannot shadow a command whose JSON differs: check every Running
    command's reply, not only the three probed;
  - generated names do not break i18n or the test fakes;
  - the register is regenerated, not edited.
- **Known gap:** the rulebook marks about 90 rule ids "planned, S04" beyond this entry's T-list:
  R-NAME, R-SER, R-VAL, R-LIFE, R-OBS and R-PAGE, the R1, R2, R11 and R15 baselines, and others.
  S04 holds to its entry, because its size is M. Before S05, either move each such rule to the
  first slice that needs it, or add an S04b.

## 5. Brief: S28, the page's own vault files move behind Rust

- **Model:** Opus. It is a behaviour-preserving port of eight parsers and their version rules.
- **Budget:** a day and a half of agent time, after S04 and S25 are on its base.
- **Owns:**
  - `src/shared/lib/connectors/`;
  - `src/entities/library-round/model/`;
  - `src/entities/vault-session/model/agent-activity-status.ts`;
  - `src/shared/lib/llm-connection/llm-audit-log.ts`;
  - `src/shared/lib/agent-activity/agent-activity-log.ts`;
  - `src-tauri/src/vault/save_over.rs`;
  - `src-tauri/src/vault/mod.rs` (its `mod` line);
  - created: `src-tauri/src/vault/operations.rs` and `src-tauri/src/vault/operations/`;
  - `src-tauri/src/llm_audit.rs`;
  - `src-tauri/src/audit_read.rs`, the byte reader the page parses. The migration entry misses it;
  - `src-tauri/app-files.toml` (their lines);
  - the generated vault domain files of `src/shared/contract/`;
  - created: `tests/contract/architecture/page-parses-no-vault-file.contract.test.ts`.
- **Fails today:**
  - `the page parses no vault file`, which the eight parsers fail;
  - `llm_audit/tests.rs` `a_newer_llm_audit_line_is_kept_and_counted` (T22's log case);
  - `a_chat_request_is_closed_by_an_appended_line_and_shown_once`. This is the closing line moved
    here from S25: the page's reader pairs only download start and close lines, so the reader and
    the writer change together.
- **Acceptance:**

  ```sh
  pnpm checks:changed -- --run --slice \
    --also="cargo test --manifest-path src-tauri/Cargo.toml -p ontology-atlas --lib -- vault::operations llm_audit audit_read" \
    --also="pnpm catalogue:check"
  ```

  It also shows the family table of `migration.md` section 3, "What a slice that moves a family
  must show".
- **Goldens first:** record each TypeScript parser's output on committed inputs, then port.
- **Deletes:** the eight page parsers and their version rules.
- **The reviewer checks:**
  - each port keeps its parser's malformed and blocked behaviour. Today a malformed
    `connectors.json` blocks every write (`connector-store.ts` lines 2-5);
  - no file content is logged.
- **`docs/ARCHITECTURE.md`:** "Surface contract" (the vault log lines) and "The library" (the
  rounds stores); also the `docs/features/library/` pages that name these files.

## 6. Still open

- **S27's Windows tests** have run only once, on the integration pull request's runner. They
  were written and linted here: the timed-out Git, End on an exited agent's grandchild, the junction
  swapped after the check, Stop on an install, and the `HeldFolder` cases.
- **The installed app** has not been checked for wave 1. Cases:
  - Ask before every write taking effect mid-turn (#4883);
  - Running's Allow showing on a waiting row (#4887);
  - a reload ending a waiting agent (S02);
  - a newer settings file saying so in Improve (S25).
- **No release** has been cut since #4879. Follow `docs/DESKTOP-MACOS.md` once the work on `main`
  is complete.
- **Not changed:** MCP's read view still gives a newer project-sources file the
  `receipt_malformed` gap. A new gap word is a public vocabulary change, so it needs a decision.
- **Left from the wave-1 reviews, low:** on Windows, `library/source_copy.rs` finds its folder
  through a probe file literally named `name`; a link of that name would send copies elsewhere
  inside the vault. Resolve the folder as `analysis_archive.rs` does. The MCP server's `StagedFile`
  write (`confined-files/src/atomic_write.rs`) still writes by path on every OS. `vault-index/src/lib.rs`
  is 1125 lines, over the 800-line split the owner asks for.
- **Linux lint cache:** the container's target volume is shared by every worktree mounted at
  `/work`, so cargo can take a file older than the last build as unchanged and answer from another
  branch's build. Touch the branch's changed `.rs` and `.toml` files first, or give each branch
  its own target volume.
- **Narrowing on a full disk:** D7 of the package extends "stopping only" to "narrowing and ending
  only, never deletion", and a narrowing on a full disk applies in memory, saying so. This was
  reported to the owner.

## 7. The remaining list, in order

Written when wave 2's session stopped. Wave 2 (`integration/refactor-wave-2-2026-12-22`) holds S04
parts 1 and 3a, the five Clippy lints that were still allowed, the first two slices of the failure
sentences, the slow tests, the local build of the helper programs and the refusal of long whole
numbers.

1. **S04 part 2: Running's reads as fetches, with generated types** (section 4, commit 2). It replaces
   the hand-written types of `src/shared/lib/work-status/tauri-work-status.ts`. `feat/port-rows`,
   which changed that file and `src-tauri/src/work_status/load/`, is on `main` (#4901), so it can
   start.
2. **S04 part 3b:** `pnpm operation:new`, `catalogue:find`, `catalogue:check`; tests T1 to T6, T15 to
   T18 and T20; the ratchets R1, R2 and R11; `scripts/harness/weakened-checks.mjs` sees `#[expect]`.
3. **S28** (section 5), then **S29**, which keeps the files a newer Atlas wrote for the owners S25
   left: the consent files and the undo store first. Then S05 onward, in `migration.md` order.
4. **Failure sentences, slice 3**
   ([spec](2026-12-22-failure-sentences-raw-sites.md)): the last 19 places that show raw text, and the
   gate that closes the list, in `tests/contract/` `no-raw-error-copy.contract.test.ts`. It waits for
   `integration/second-use-walk-2026-12-22` and `fix/walk-seams`. It also:
   - separates the undo answers `gone` and `nothing` from `undoRefused` (`recheck-settle.ts`);
   - deletes the banner nothing shows in `TopologyInspectorSurfaces.tsx`;
   - replaces `organization.map.hand.codeLabel`, which `use-hand-writes.ts` reads.
5. **Processor use while the app is idle.** The cause is found and the measuring tool is repaired on
   the local branch `fix/idle-cpu-window` (`705fddf993`, not pushed). On a quiet computer run
   `pnpm perf:app-open -- --files=2000 --shape=key --check` in its worktree
   `ontology-atlas-idle-window`, record the figures in `docs/improvements/`, then land it.
6. **Tests of an odd shape that are left:**
   - three Rust tests wait ten real seconds: the hook deadline in `git/snapshot`, and two in
     `work_status/agent_sessions`;
   - one case of the graph selection zoom test takes 6.3 s;
   - about ten tests leave temporary folders behind;
   - a `sonner` timer sometimes fires after `LibraryPage.conversation-answer.test.tsx` has ended.
   - the `pre-push` hook builds a stale MCP program but not a stale `site-data`, so the vault script
     tests refuse a push after a Rust edit until `node scripts/packaging/build-site-data.mjs` has run.
7. **`main`'s whole browser suite** was red on 2026-12-22 (run 50948552884). Another session repairs it
   on `fix/red-browser-specs`. A stable release waits for it.
8. **Worth doubting next:** the same checks run for a slice, again for the integration branch and again
   in CI; and whether fat link-time optimisation earns its minutes in a release, now that a build
   without it answered as fast (`docs/improvements/checks/helper-programs-skip-the-shipping-link.md`).

No release was cut. Ask the owner before cutting one.

## Revisions

- 2026-12-22: section 7 added when wave 2's session stopped: what it built and what remains.

- 2026-12-22: written at the end of wave 1, for the session that takes wave 2.
