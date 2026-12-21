---
title: Atlas core slice plan
doc_type: spec
status: superseded
superseded_by: [docs/architecture/migration.md]
area: architecture
date: 2026-12-01
decisions: [b6aa98bb-dbd1-4ab4-9d92-86d7fcd5e2e5, f15d36a5-c5a4-4a8a-806f-2a94877fb06d]
---

# Atlas core slice plan

> Superseded on 2026-12-22 by the order of work in [the architecture package](../architecture/migration.md).

**In one minute.** This is the order of work for the
[architecture](./2026-12-01-atlas-core-architecture.md), cut into slices small enough for one
implementer brief each (`pnpm brief:new`). One track at a time. Every slice names the files it owns
and criteria that can fail. It answers the [problem definition](./2026-12-01-atlas-core-problem.md).

- **Next: the paper slices.** P0 writes the Workshop terminals spec, decision record 1, the written
  exception `hosted-agent-terminal` and the amendment to local-first promise 3. D1 shows the panel
  to the owner as rendered pictures in every state. No code slice of step 1 starts before P0 is
  merged, and the panel is not built before D1 is approved. P4, P1, P2 and P3 can start beside
  them.
- **Step 1, a terminal in Workshop**: something the owner can see and use in `pnpm desktop:dev`,
  behind its switch, with a key to the next agent that needs the owner; then W4, two to four panes.
- **Step 2, rows that say why**: the fold of hook words into one headline a row, and one
  notification per real wait.
- **Step 3, onto a beta**: a walk on a signed build settles what is still assumed.
- **Review**: Changes on one worktree, then the change in the map's own terms. This is what only
  Atlas does, so it comes before survival (architecture, section 14).
- **Step 4, agents survive quit.** Then track B (conversations in Rust, standing work, bots) and the
  riders that finish the structure, in the order section 3 gives.
- Section 11 lists each memory and CPU budget with the slice that must first meet it; section 12
  lists the fixtures a brief carries as text, because the experiments are kept outside the
  repository.

Section numbers such as 7.4 or 18.2 point into the
[architecture](./2026-12-01-atlas-core-architecture.md); "problem 1.10" points into the
[problem definition](./2026-12-01-atlas-core-problem.md).

## 1. Rules

- **One track at a time** (owner, 2026-12-01). Inside a track, slices with disjoint files may run
  side by side and merge through one integration branch (`/delegate`, `/integrate`).
- **Work starts from `main`.** The earlier Workshop redesign is parked on a local branch (fourteen
  files, not for `main`). Four slices here edit files that branch also changed (section 2); if it is
  taken up again it is rebased over them.
- **The first thing built is something the owner can see and use**: a terminal in Workshop, in `pnpm
  desktop:dev`, behind its switch. **Before a screen is built, it is shown to the owner as rendered
  pictures in every state, and approved** (D1).
- **Every one-way change has its spec and decision record merged first** (`AGENTS.md`, `git.md`):
  the records of the architecture's section 14, each before the first slice it governs. A written
  exception's text lands with its spec, before any code that acts under it.
- **Five files belong to the integration's lead, not to a slice**: the handler list in
  `src-tauri/src/lib.rs`, the workspace list in `src-tauri/Cargo.toml`, `Cargo.lock`,
  `package.json`, and `src-tauri/crates/confined-files/tests/family_boundary.rs`, which fails for
  any crate it does not know and so must be edited for every new crate. A slice hands its one-line
  additions to the lead.
- **No slice adds more than one crate.** The slice that creates a crate also creates the module
  files later slices fill and names every dependency they will need, so nobody edits another slice's
  `lib.rs` or manifest.
- **A check arrives with the slice that first needs it**, proved with a planted failing case
  (`/gate-probe`). No criterion uses milliseconds; timed behaviour is tested with a clock the test
  owns. The memory and CPU budgets are counts and sizes (section 18) and are listed with their
  slices in section 11 below.
- **Builders.** Opus builds Rust on a security surface and anything that parses outside input, each
  with an independent `code-reviewer` pass. Sonnet builds page code, wiring, packaging and
  documents. Design notes, design pictures and reviews stay with the reviewing model, by the owner's
  yes per task.
- **A brief is complete by itself.** These three documents are in the repository; the experiments,
  the probes and the pictures are not. So each brief carries, as text, the fixtures its criteria
  cite (section 12 below), and this plan's slice tables are copied into the product specs' slice
  sections when P0 and the later specs are written.
- **Study material stays outside the repository.** The owner keeps it. It never enters the
  repository, a brief, a pull request or a commit message (architecture, section 15).

## 2. What must be settled before a slice starts

| Before | Settle | Who |
|---|---|---|
| P0, P4, P1, P2 | nothing; they can start now, from `main` | |
| D1 | P0's draft of the states and the copy | product-planner |
| T2 | P3's choice of screen model, written down | reviewing model |
| C0 | the design note P1, read by the in-flight spec's lead; record 2 merged (P4) | reviewing model, that lead |
| T1 and every other code slice of step 1 | P0 merged, with record 1 and the exception's section | owner |
| W2 | the typing probe P2, typed by the owner | owner |
| W3 | D1 approved by the owner | owner |
| the whole of step 1 | decided: the in-flight spec's slice 6 waits (slices 3 and 4 wait for C0 in any case; slice 5 is folded into B0e) | |
| T4b | decided: one line per live session is kept on disk; local-first promise 3 is amended in P0's pull request | |
| W4, step 4, the review step | decided by the lead (architecture, section 14): W4 after W3; after the beta, C1 and the review step, then step 4, then track B | |
| step 4 before the review step, or the word table before both | which comes first after the first screen has been used, decided with two numbers from the walk: how often agents were lost, and how often a row's headline was wrong. If the second is the larger annoyance, the word table comes before either | owner, after R2 |

**The parked files this plan also edits on `main`.** `WorkStatusPage.tsx` (W3: the panel is mounted,
one block); `SessionBoard.tsx` and `session-board.ts` (T4c: the mark on a process that is a hosted
session, one selector line each); `tests/e2e/work-status-bridge.ts` (T4c: the fake gains one field);
`docs/features/work-status.md` (R1). Not edited: the four `workStatus.json` files (the panel's copy
has message files of its own), the sessions-view spec of 2026-11-25 (P0 cites it), the preferences
file, the board's test and style files, the sessions spec file.

## 3. Order

```
 paper     P0 spec, record 1, exception text ─┬─ D1 the panel as rendered pictures (owner approves)
           P4 record 2, structure documents, the dependency check
           P1 design note for the contract seed ── P2 typing probe (the owner types)
           P3 the screen model, measured (vt100 or alacritty)

 step 1    C0 contract seed ───────────────────────────┬─ W1 page link ─┬─ W2 terminal widget ─┐
 a terminal A0 stand-in agent ─┬─ T1 start ─ T2 screen ─ T3 ending ─┐   │                      │
 in Workshop N0 status types   ┴─ T4a session service ──────────────┴─ T4b shell and holder ─ T4c mark ─ W3 panel
                                                                                          ▲ the owner can use it
 step 1b   W4 two to four panes side by side
 step 2    N1 the fold ─ N2 helper, notice socket, hooks ─ N3 rows that say why
 step 3    R1 packaging ─ R2 the walk on a beta ─ the switch's default may turn on
 review    C1 Changes on one worktree ─ [review spec and record] ─ the review step
 step 4    S1 protocol on a socket ─ S2 the keeper ─ S3 the app's side ─ S4 the walk on two betas
 later     a new worktree · Codex · force end ·
           answer from the row · an agent asks for a session · a diff pane

 track B   B0a goldens ─ B0b engine ─ B0c mandate and judge ─ B0d the page draws ─ B0e API-key runner
           B1 standing work ─ [bot spec and record] ─ B2 bot file ─ B3 drafts, Needs you, one key

 riders    C2 screen requests ·
           C3 the vault joins signals · families typed where they are
```

**What waits for the contract seed, and what does not.** C0 is needed by T4b and W1 only. A0, N0,
T1, T2, T3, T4a and N1 speak to terminals and to each other, not to the page; they can start as soon
as P0 and P4 are merged.

## 4. Paper

| Slice | Owns | Done when (each can fail) | Builder |
|---|---|---|---|
| **P0** the Workshop terminals spec, record 1, the exception | one file under `docs/specs/`; one decision record; the new section and marker `hosted-agent-terminal` in `.claude/rules/surface-exceptions.md` with the amended row of the third exception; a roster row in `.claude/rules/surfaces.md` | the spec opens with the problem definition's "What only Atlas does" and names which of the four the first version carries, then goal 1's problem table and the first version's "solved" list, and states 7.1's two columns; it carries exact en and ko copy (ja and zh drafted) for: the start dialog's three sentences and the development-build sentence, the switch's line and its confirm, the seventeen headline strings, the sentence after End with both counts, the quit question (asked at Quit and at the last window's close), the update line, the "Ended when Atlas stopped" row and its detail, the next-waiting key's label and its empty case, and the notification for each reason; it names every state of section 12's list and points at D1's approved pictures; it states the history length (1,000 lines), the memory ceiling (10 MiB a session), the session limit (40) and what "Open in Changes" opens; **every word, code and string in it has been counted in both studied checkouts by the count-only check and is at zero or on the list of ordinary words (architecture, section 15), and the pull request says so**; the exception's table is the one of 7.8 and `pnpm decisions:check` passes with its marker; the record cites by id every decision it reverses or goes beyond (`ed30a160`, the Work status spec's non-goals), states the learned-from sentence (section 15) and the one sentence on where "Needs you" comes from (Atlas's own since `5823523986`, 2026-09-12), the quit question, and the one line per live session with the four ways a line leaves; **the same pull request amends local-first promise 3** in `.claude/rules/local-first.md`; this plan's step 1 to 3 tables are its slice section | product-planner; one review |
| **D1** the panel as rendered pictures | nothing in the repository: pictures kept outside it, attached to P0's pull request, never committed | one picture for each state of section 12's list, in dark mode, in en and ko, at a wide and a narrow window, with forty rows in at least one; each names the existing primitives and tokens it is built from and needs no new token; it shows where the panel sits in today's Workshop on `main`, where the start press is, how a terminal opens beside the rows, how the keyboard enters and leaves a terminal, and the quit question; **the owner has seen them on his screen and approved the set**, recorded in the pull request | design-reviewer; the owner |
| **P4** the structure's record and documents | record 2; sections in `docs/ARCHITECTURE.md` and `AGENTS.md`; `[package.metadata.atlas]` (kind, domain) in the 24 crate manifests; with the lead, the extension of `family_boundary.rs`; a row in `docs/DEVELOPMENT-CHECKS.md` | every crate states a kind and a domain; the test fails for a planted crate with no kind, a planted edge from a service crate to a service crate, and a planted rule-to-rule edge that is not on the committed list of eleven; the register of crates and routes in `docs/ARCHITECTURE.md` is generated, and a hand edit of it fails the check; the record states the three kinds, the domain map, "typed where it is, no dispatcher" (5.11), and the resource rules of section 18 | Sonnet for the documents; the lead for the test |
| **P1** design note for the contract seed | a scratch workspace and one page; nothing in the repository | the scratch workspace's `cargo test` passes and contains: a topic with a text field that fails to compile; **a handler built by the `command!` macro from the wrong entry that fails to compile, against the real `tauri` attribute** (already shown possible by a reviewer's probe: `tauri` 2.11.6, error `E0080`); the generated names file states the shape the page sends, `{ input: … }`, because the macro names the handler's one parameter `input`; a type derived behind the `bindings` feature in one crate and used by a second crate's test; `cargo tree -e normal` without `ts-rs`; `Failed` going over the wire byte-equal to today's `coded()` for the same code and detail; a generated names file for the two open-folder commands and one stream; a fact-sheet entry without a ceiling fixture that fails the table's test. The reviewers' three probe crates, kept outside the repository, are the starting point | reviewing model |
| **P2** the typing probe | a probe page on a scratch branch, run in `pnpm desktop:dev`; nothing shipped | recorded pass or fail, in the real WebView with the real content policy, **typed by the owner**, for: Korean two-set typing commits each syllable once; Enter while composing does not send early; Shift+Enter makes a new line; a multi-line paste arrives as one paste; the wheel scrolls inside a program that asked for mouse reports; text can be selected and copied; the click that gives focus sends no mouse report; emoji, Hangul and a wide table end in the model's column with the width add-on; VoiceOver reads the terminal's screen-reader mode. **And one reading no headless browser can give: the page process's memory after forty show-and-leave cycles of 2 MiB sessions, once with one terminal reused and reset, once with the terminal disposed and recreated, and once with four panes shown at a time** (W4's budget) (a reviewer's probe page, kept outside the repository and quoted in the brief). A failed line changes W2's shape before T1 starts (18.3 names the alternative); the memory reading confirms or reverses "the pane reuses one terminal" | Sonnet builds; the owner types Done 2026-12-02: results, how they were typed, and the rules W2 takes, in decision `f15d36a5`. Memory, the same day, WebContent footprint after forty 2 MiB sessions each way: 101 MB before; one terminal reused 133 MB (a 631 MB peak while writing, back down within 25 s); disposed and recreated 133 MB; four at a time 135 MB. No growth between ways; W2 writes through flow control so the writing peak stays bounded. VoiceOver waits for W2's widget. |
| **P3** the screen model, measured | a scratch workspace and one page; nothing in the repository | `vt100` 0.18.1 (MIT) and `alacritty_terminal` 0.26.0 (Apache-2.0, with a snapshot writer sketched) run the same fixtures: attach at every byte offset of the hand-written start-up stream ends in the same screen; the alternate screen, the four mouse modes, focus reporting and bracketed paste survive a snapshot; budget 3's memory fixtures under a counting allocator; parse CPU per MiB; the nine start-up queries; the cell widths of T2's everyday strings against `@xterm/xterm` with the width add-on. The page names the cheaper library that passes every fixture, and what T2 then owns (a writer, or none) | reviewing model |

The paid probe turn is done: E18 ran once on 2026-12-01, and its order of words is a fixture of N1
(section 12).

## 5. Step 1: a terminal in Workshop

What the owner gets at the end: with the switch on, a press on a worktree starts his agent tool in a
terminal inside Workshop; he sees it, types to it, reads its branch on the row, opens Changes for
that repository, ends it; Quit asks before ending agents; after a crash or a rebuild the rows say
what happened. Rows say only "Look at its terminal. No word yet", "Ended", "Stopped with an
error" or "Ended when Atlas stopped".

| Slice | Owns | Needs | Done when (each can fail) | Builder |
|---|---|---|---|---|
| **C0** contract seed | `src-tauri/crates/atlas-contract/**`; `src-tauri/src/core/**` (the table of names, the fan-out, the legacy list, the generator test); `src-tauri/src/commands/` with `mod.rs`, `signals.rs` and the empty `sessions.rs` that T4b fills; `src/shared/contract/**`; one commit, handed to the in-flight lead, that renames `src/shared/lib/open-vault/open-vault-protocol.ts` into `src/shared/contract/vault.ts`, changes its seven importers and the export path in `open_vault/bindings_tests.rs`, and adds entries for the two merged commands | P1, P4 | an entry or a contract type changed without regenerating fails the Rust test; a normal build's dependency tree holds no `ts-rs`; a topic with a text field does not compile; a handler built from the wrong entry does not compile; every name in `generate_handler!` is an entry or on the legacy list, and deleting a line from the list without adding an entry fails; the renamed vault file is byte-identical to before (`git diff -M` shows a pure rename); a late subscriber to the fan-out receives the present; **after two reloads of a window the fan-out holds one sink for it**, and the slice's report says whether a Tauri channel reports that its page is gone; one signal is at most 100 bytes; `core/` names no `tauri`; **from P1's design note (quoted in the brief): each entry declares how its argument travels (`Input`, `Nothing`, `Named("request")` for `open_vault_search`, `Raw` for `open_vault_snapshot`); the `command!` macro takes `|input, services…|` with the input first and refuses `rename` and a private handler; `topics!`, `command!` and `stream!` live in `atlas-contract`, which still has no `tauri` dependency; `Built` is a list of signals; the must-not-compile cases run under `trybuild` (a new dev-dependency the pull request explains), because a `compile_fail` doctest passes for the wrong reason; IPC tests use `tauri://localhost`** | Opus |
| **A0** the stand-in agent | `src-tauri/crates/stand-in-agent/**` (tests only; not in `externalBin`) | P0 | driven by a script file, it prints; asks the start-up queries; switches to the alternate screen, the four mouse modes, focus reporting and bracketed paste; opens a "dialog" that waits for a key, one that needs three keys, and two at once; starts a helper that does the same; stops working on Escape without a closing word; sits at a prompt after start; leaves the six programs of section 12 behind; exits by itself on a scripted step; ignores `SIGTERM` when its script says so; and, given a program path, runs it with a word (for step 2). **Its script states at every step what is truly open**, and the crate exposes that to tests. Each step is seen by the crate's own test over a plain PTY | Sonnet, with one independent review: every later criterion trusts this program |
| **N0** the status types | `src-tauri/crates/session-progress/**`: `lib.rs`, the manifest with every dependency N1 will need, the types of 3.7 (`HostedSessionStatus`, `Waiting`, the enum `WaitReason` and the set of them `WaitReasons`, `Headline`), the word-table types, the headline table as a function, and empty modules `fold` and `keys` for N1 | P0 | the seven rows of 3.7's table, each a test, including a named reason open together with `key_unheard`, and row 6 in both its forms (no turn yet; a turn replied); the types generate TypeScript behind the `bindings` feature; a headline is a closed enum and the function takes no clock; the crate carries the family's lint file | Sonnet |
| **T1** terminals: start and environment | `src-tauri/crates/session-terminals/**`: `lib.rs`, the manifest with every dependency T2, T3 and N2 will need, `start/`, `environment/`, and empty modules `screen`, `ending`, `notices` | P0 | zsh and bash each give an environment with the fixture tool on its `PATH`; the shell runs in the home folder and the printing command is called by its absolute path (an alias for it in the profile changes nothing); a profile that prints noise is handled by the markers; a profile that hangs falls back to login-only and then the seed, with a clock the test owns, and the result says which; a variable planted in the parent's environment is absent from the child; a folder named with a space, a quote and `$(…)` is the child's working folder and nothing else runs; a program that is not an absolute path is refused; the child is the leader of its own terminal session; **the start returns the root's pid with its start time, and a root that has already exited is reported as that**; the capture is a function the caller may call once and reuse (budget 21 is T4a's); the crate has no async runtime in its closure | Opus, reviewed |
| **T2** terminals: the screen | `session-terminals/src/screen/`; committed fixtures (bytes and the cells they must produce) | T1, A0 | one answer per query, attached or not; **a table in the module lists every event the model can raise with its one allowed reaction, and a test walks it: a clipboard read is never answered, a clipboard write is ignored, a title report is not answered, a title is not kept**; a synchronized update whose end mark never comes is applied after 150 ms of the test's clock (through the library's timeout hook), and with no update open the reader has no deadline; no reply holds text a program supplied; the snapshot writer (this slice writes it; the model has none) restores the screen, history, the alternate screen, mouse modes, focus reporting and bracketed paste; attach at every byte offset of the hand-written start-up stream ends in the same screen, no byte twice and none missing; a reader that stops acknowledging gets a fresh snapshot later and the PTY was never left unread; **4 MiB of a device-attributes query fed to a model whose program never reads leaves at most 64 KiB of answers waiting, the rest dropped and counted, and a write of typed input is at most 64 KiB**; **budget 3, the hard ceiling**: under a counting allocator, one session's model and parser hold at most 10 MiB at every step (10.5 during a rebuild) on each of these fixtures, 4 MiB fed: agent-like output at 120x40, 200x40 and 250x100; a pane asked for at 300x100 (clamped to 250x100); every cell with one combining mark, with five, and decomposed Hangul; a new 900-byte link on every cell; half a million marks on one cell; a 4 MiB string sequence that never ends; 6,000 titles set and pushed; a 1.9 MiB synchronized update, plain and full of marks; resizes 120 to 200, 200 to 80, 200 to 250 and 80 to 300. Forty sessions of the ordinary fixture hold at most 220 MiB and forty of the worst at most 410 MiB. History never passes 1,000 lines; when it is cut the result says how many lines were kept, and a model that had to be emptied says so. The crate pins the model library and its parser to exact versions and one test asserts the cell's size (the program of experiment E24, kept outside the repository, is the starting point and its result file the expected numbers); **budget 5**: bytes held for an attachment never pass 256 KiB, and a model with no attachment holds no outgoing buffer; fixtures hold no recorded output of a real agent; **a panic planted in one session's reader or writer ends that session as `Failed` with its reason, releases its descriptors, and leaves the other sessions' screens and input working** (architecture section 14, decision 5); the model is `alacritty_terminal` 0.26.0, as P3 chose; **from P3: no cut falls inside a grapheme cluster; a snapshot larger than budget 5 is sent in pieces; the scroll region is kept per screen and a program that leaves the alternate screen with a region set draws the same in the model and the page; the second device-attributes reply carries Atlas's version; tab stops, palette changes, shift-out and the keyboard-flag stack are each restored by the snapshot or named in the slice as not restored** (P3's scratch program, kept outside the repository, is the starting point) | Opus, reviewed |
| **T3** terminals: ending | `session-terminals/src/ending/` | T1, A0 | on the six-program script, five are ended and the sixth is still running; the result carries how many ended and how many of the listed are still running, and has no value that means "none left"; a program that ignores `SIGTERM` is counted as still running; an exited root stays uncollected until End or dismiss, and its exit is noticed by a wait that does not collect it (the PTY library's own wait is never called); End answers as soon as no listed program is left, and no later than two seconds of the test's clock after its signal; ending forty sessions at once shares one such wait; **with the root exited and collected and its number given to a planted stranger that leads a group of that number (the listing is injected), nothing of the stranger's is signalled**; with the root exited and not collected, the listing is by group and terminal; each line of the exception's "Never" row is a test (pid 1 or less; Atlas; an ancestor of Atlas; another user's process; a changed start time, owner or parent); the crate names no `SIGKILL` | Opus, reviewed |
| **T4a** the session service | `src-tauri/crates/hosted-sessions/**`: the list, session ids, the topic's counter, the `KeeperLink` port and its message types, the `Grants`, `ProgramLookup` and settings ports, the Claude Code adapter with arguments only, the limit, the fact sheet's builder | N0, T1's types | all with fake ports and no window: with the switch off every session command answers `terminals-off` and nothing starts; a repository path never granted is refused; a worktree id Git does not list for that repository is refused; no session command's input holds a folder, and only `session_begin` holds the repository path; a start raises `HostedSessions` by one and the sheet built from that revision lists the session with its final row type; a process exit shows as `Ended` or `Failed` with no clock advanced; a start that fails at any step leaves the list as it was; the 41st start is refused with a named code (**budget 4**); the sheet names each repository's path once, cuts a branch at 120 bytes and a worktree's id at 64, and for 40 rows on the longest-names fixture is at most 32 KiB (**budget 11**); building it and every session command run no `git` process, by a counting runner (**budget 19**); two starts capture the shell's environment once, and a third after "read again" captures once more (**budget 21**); **the program lookup takes the captured shell's `PATH` as its inherited `PATH`: a fixture tool found only on that `PATH` is found, and with two candidates the first on that `PATH` wins**; a change that alters nothing a row draws raises no signal; the crate carries the family's lint file and a planted `std::process::Command` fails it; it does not depend on `session-terminals` | Opus, reviewed |
| **T4b** the shell and the terminal holder | `src-tauri/src/terminal_holder/**` (the in-process `KeeperLink`); `src-tauri/src/commands/sessions.rs`; `src-tauri/src/consent/**` (the settings file with one switch and a format number); the application menu with Atlas's own Quit item and the tray's Quit, in `app_shell/`; the quit question's topic and two commands; the shutdown path; the one-line-per-live-session file; the `verify` channel's lookup | C0, T1 to T3, T4a | the app's menu has every item of the default menu and Quit is Atlas's own with the same shortcut; with a session alive Quit raises the question and ends nothing until answered, a second Quit quits, and with none alive it quits at once; **closing the last window (its button or Cmd+W) with a session alive raises the same question and closes nothing until Quit, and with none alive closes as today; no hosted session is ended on the exit request, only after the question's Quit or on the final exit step**; Quit, the exit path and the update's restart each end every session by the rule, with one shared wait, and remove those sessions' lines; a `Lost` line from an earlier crash survives a clean quit until its row is dismissed, and a line whose repository is no longer granted is deleted at start without being shown; **the app started with a planted line file shows a `Lost` row for each line that names a granted repository and a listed worktree, and nothing for the others**; a truncated settings or line file starts the app with the switch off and no rows, and a file with a higher format number is not rewritten; with the switch off, or before the first start, the count of sockets and threads equals today's; the `verify` channel starts only the stand-in agent, found beside the executable in the build tree, and no path from the environment or an argument is used; a deep link or a second launch's arguments alone start, type into, end or approve nothing; **a planted session file for a hosted stand-in (its `.jsonl` and `agent-*.meta.json`, under a config home, naming the stand-in's worktree) is never opened by the fifth exception's reader, which skips every session whose root is a hosted session's root**; a marker printed by the stand-in, and one planted in the captured environment, are found in no signal, fact sheet, log or file under app data; the slug check passes, and fails when the marker is removed or when no entry names it; the app holds no listening port (the test lists the process's sockets and fails on a planted listener); for a session with no attachment 0 bytes are sent to the page; **budget 18**: a 4 MiB burst fed in 1 KiB reads, acknowledged after every sixteenth, crosses in at most 260 frames, none over 64 KiB, and one read with nothing unacknowledged crosses at once; **budget 1**: 40 silent sessions wake no thread of the holder in a minute of the test's clock; **budget 22**: 3 descriptors and 3 threads a session, none before the first start; **budget 23**: one window and one WebView with the question open; after two reloads each terminal holds one sink per window; only the app crate depends on `session-terminals`; one try in the real app records whether Dock Quit can be held | Opus, reviewed |
| **T4c** the mark on process rows | the process row's new field in `src-tauri/src/work_status/`; `tests/e2e/work-status-bridge.ts`; one selector line in `session-board.ts` and `SessionBoard.tsx` | T4b | a process that is, or sits under, a hosted session carries that session's id; an agent that is both a hosted session and a listed process is drawn once; every existing Workshop spec passes with the fake's new field absent and present | Sonnet |
| **W1** the page link | `src/shared/lib/core-link/**` (`call`, `open`, the fan-out, the fact-sheet store, the typed fake helper); `src/entities/hosted-session/**`; one new typed helper for browser specs, `tests/e2e/support/fake-commands.ts`, used by the new specs only (50 spec files install their own stand-in today and are not touched) | C0 | **budget 13**: one changed row among forty re-renders one row; one signal causes one refetch; a signal during a fetch causes exactly one more; a reply built from older numbers is dropped; **budget 1**: with 40 silent sessions and one minute on the test's clock, 0 calls, 0 signals and 0 timers; a planted `setInterval` in a new folder fails the timer count; a file of wrong calls and a file of wrong fakes fail `tsc` when any line compiles; 10,000 one-byte ordered writes reach the fake in order; `replyIsCurrent` lives here and the open-folder module imports it (that one import line is handed to the in-flight lead) | Sonnet, with one independent review: the store is the page's core primitive |
| **W2** the terminal widget | `src/widgets/hosted-session-terminal/**`; `src/features/session-typing/**`; two lines of `package.json`, handed to the lead | P2, W1, T2's fixtures | P2's checklist as tests wherever a test can hold it; the widget writes nothing back for any of the nine queries; T2's fixtures replayed through the headless page terminal with the width add-on match cell for cell, cursor column included; the click that gives focus sends no mouse report, opening sends nothing, and a file dropped on the terminal types nothing; the widget holds no `call` or `open` and imports no other widget; **budget 6**: the pane keeps one terminal object and reuses it, resetting it and writing the snapshot when another session is shown; after forty show-and-leave cycles the counts of terminal objects, DOM nodes under the pane and listeners equal those after the first; one open stream for the session on screen, 0 for any other, 0 streams and 0 frames drawn with the page hidden; frames are written as they arrive and acknowledged from the terminal's write callback; **budget 7**: its history is 1,000 lines; the terminal's 16-colour palette is chosen here from existing tokens, and any new token arrives with its `docs/DESIGN-SYSTEM.md` entry; **budgets 8 and 9**: the WebGL add-on is not in the lock file and the terminal library is absent from the initial chunk; one stated shortcut leaves the terminal from the keyboard; **the terminal's link handler accepts `http` and `https` only and opens them through the app's existing external opener (`isExternalHttpUrl`) on a press; planted OSC 8 links with a `file:`, a custom-scheme and a `javascript:` address open nothing, on a press or not**; the page's memory with one terminal open is written down from the real WebView, beside P2's reading | Sonnet |
| **W3** the Workshop panel | new files: `src/widgets/hosted-sessions-panel/**`, `src/features/hosted-session-start/**`, `src/features/hosted-session-end/**`, edits to `messages/<locale>/hostedSessions.json` in four locales (created by P0), the shell's quit question (`src/app/providers/QuitQuestion.tsx`), a small shared function that sets the Changes screen's remembered repository. One block each in existing files: `WorkStatusPage.tsx` (mount the panel, put the terminal in it outside `WorkBuilding`, and fill the start-press slot), one slot in `src/widgets/work-tracks/` that the page fills with the start press, so the two widgets import neither each other, `AppShell.tsx` (mount the question), `src/i18n/workbench-namespaces.ts` (the new namespace), `ChangeBriefingPage.tsx` (use the shared key) | T4c, W2, D1 approved | the screens match D1's approved pictures state by state (a browser spec per state on the typed fake; `pnpm ui:look` captures attached to the pull request); the start dialog shows its sentences in four locales, with the fourth sentence only in a development build; the switch's line turns hosted terminals on after its confirm and off again, and off refuses a start; a started stand-in shows a row with its branch and, opened, its live screen; "Open in Changes" opens Changes with that row's repository chosen; after End the row shows the detached-programs sentence, always, and the two counts; the quit question shows the number of agents and its two answers work; a `Lost` row shows its sentence and can be dismissed; a row's detail has a press that copies it as text, and for a session whose terminal printed a planted marker, with one in its environment, the copied text holds neither; the panel shows the Mac's free memory from the Machine domain's existing reading; **a keyboard-only spec starts, opens, leaves and ends a session without a pointer**; **the next-waiting key opens the session with the longest wait whose headline is "Needs you", then the next, and says so when none waits** (problem, goal 1 criterion 15); **⌘J has its own listener, registered ahead of the page's other key handlers, and acts on ⌘ alone: Ctrl+J reaches the terminal as the agent's newline, and ⌘J works with focus in a text input and in the terminal; it is not routed through `useTypingShortcut`, which treats Ctrl as ⌘ and skips text inputs; the terminal is not mounted inside `WorkBuilding`, whose Escape handler ignores modifiers, so ⌘Esc and a lone Escape reach their own owners**; while a terminal is open the board leaves the view and hiding the pane brings it back; rows keep their start order and never move under the pointer; the header's waiting count includes hosted rows on "Needs you"; the quit question's default answer is Stay, taken by Return, and Quit is the danger button; with agents alive the update offer's body is `update.agentsThatEnd` in place of its usual body; a change to "Needs you" is announced once; the activity mark does not move under reduced motion; with the switch off every existing Workshop spec passes unchanged against `main`; no headline's message takes a parameter other than a count (a check over the four message files); the locale parity check passes for the new files; `pnpm ui:audit` passes; the panel uses no new token | Sonnet |
| **W4** two to four panes | the pane layout in `src/widgets/hosted-sessions-panel/`; the terminal widget's pane count | W3, P2's four-pane reading | two to four sessions are shown side by side, each typed into in place, with D1's approved layout; each pane keeps one terminal object and reuses it (budget 6, per pane); open streams equal the panes on screen; the page's memory with four panes over forty sessions shown in turn stays within P2's reading; the next-waiting key opens into the focused pane; keyboard-only use moves between panes | Sonnet |

## 6. Step 2: rows that say why

| Slice | Owns | Needs | Done when (each can fail) | Builder |
|---|---|---|---|---|
| **N1** the fold | `session-progress/src/fold/`, `session-progress/src/keys/` | N0 | traces, each a test: **a session that has only started says "Ready. Waiting for your first prompt"**; **Escape while working with no dialog open says "Key pressed. No word since", and a tool finishing after it says "Working"**; **a question of three keys says "Waiting for your answer" after the first and the second key and "Working" on its closing word; dismissed with Escape, it leaves at once and the row says a key was pressed**; **a helper whose finish word never comes holds "Working" until the idle notice, which sets the count to zero and applies the remembered reply**; **the tool's own denial and its request give "Working" in either order, and a denial that arrives after the reply's finish gives "Replied"**; an approval then any tool finishing still says "Waiting for your approval"; **an approval raised by a word, then a finished reply, still says "Waiting for your approval"** (the real turn's case); an approval then a key says "Key pressed. No word since", and a tool finishing after it says "Working"; pointer movement, a focus report, an arrow and a paste containing "1" release nothing; two approvals and one key remove both and set `key_unheard`; a closing word after the reply's finish does not say "Working"; a reply that finishes while a helper lives, and that helper's finish, give "Replied" in either order; a permission notice while a question is open raises nothing; **a permission notice that arrives after the answer raises `Approval` from a notice, and the next finished reply or prompt releases it**; a finished reply with no helper alive says "Replied. Waiting for your next prompt", and with a helper alive says "Working"; a helper's finish that was never started leaves the count at zero; a failed reply of the sign-in kind outranks an open approval; `/clear` never shows "Ended"; a word with no row is ignored; **in every script each adjacent pair of words is swapped and the headline after the pair compared; the pairs allowed to differ are a committed list, each with its reason, that starts with three kinds: a session start and a turn beginning; a request and its own closing word; the permission notice and a closing word**; the reserve word table (7.6) is a second fixture and passes the same scripts with its own expected headlines; a word table generated at random folds without a panic and obeys its own rows; **the order of words of the real turn (section 12) gives the headline written beside each step**; against every script of the stand-in agent, the headline equals the script's truth except in the three committed differences; random bytes into the key parser never panic | Opus, reviewed (parsing code) |
| **N2** the helper, the notice socket, the hooks, and the glue | `src-tauri/crates/notice-helper/**`; `session-terminals/src/notices/`; the adapter's hook entries and word table in `hosted-sessions`; in `terminal_holder/`, the path from a word or a key to the fold and from a changed status to the sheet; a script that builds the helper beside the development app, the way `mcp:build-binary` does for the tool server, with its row in `docs/DEVELOPMENT-CHECKS.md` | T4b, N1, A0 | a helper path with a space and a quote works; a wrong token moves nothing; a connection that says nothing is closed (the test's clock); random input causes no panic; an over-long or misspelt word is dropped; a 1 MiB hook input does not block the stand-in (the helper drains it unread); the helper's dependency closure is the standard library; the socket file has a new name for each run and files left by an earlier run are removed at start; the adapter's hook entries are a golden file that names the tool version it was last checked on, in which the approval entry excludes the question tool and the plan tool and the helper-finished entry needs a non-empty helper type; **a test in the page's test runner applies the reference's matcher rule, with JavaScript's own regular expressions, to that file and a list of tool names (the question tool, the plan tool, a shell tool, a tool-server tool, an empty name) and fails unless exactly one approval entry fires for each and the helper-finished entry does not fire for the empty one**; the reserve table's entries are a second golden file with no matcher on the approval, tool-finished and helper-finished entries; a word the table has no row for changes nothing; the word table reaches the fold as data: a test table that maps an invented word to a reason is obeyed with no code change; **in Rust, with no window: a word sent to the socket changes the sheet's headline with no clock advanced**; **budget 14**: one word causes at most one signal, and none when the headline, the helper count and the life are unchanged; with a long home path the socket is in the per-user temporary folder or the rows say Atlas hears nothing | Opus, reviewed |
| **N3** the rows | the panel's row and detail; the reason strings in the four `hostedSessions.json` files; the notification settings beside the switch in the settings file Consent owns; `tauri-plugin-notification` (2.8.1, Apache-2.0 OR MIT), handed to the lead | N2 | 40 stand-in agents, each on a different script: every row's headline equals its script's expected headline at every step; a stand-in that asks a question shows "Waiting for your answer"; no clock is advanced in any of these tests; one changed row redraws one row; the detail shows evidence, helpers, words ignored and the environment source, and the headline shows none of them; **notifications are off until the person turns them on in the Terminal section of Settings, and the system's permission is asked only then; with them on, a system notification is raised once when a row enters "Needs you", naming the reason, and never for a finished turn, a helper or a request the tool approved by itself unless finished turns, a second setting, are also on; over the 40 scripts no wait raises two** (goal 1 criterion 16); a body holds only the branch and the reason's fixed sentence, never vault text or agent output (a planted marker in both is absent); a click focuses Atlas and opens that session's terminal and sends nothing to it; permission not yet asked and permission denied each show their line in the panel | Sonnet |

## 7. Step 3: onto a beta

| Slice | Owns | Done when (each can fail) | Builder |
|---|---|---|---|
| **R1** packaging | `tauri.conf.json` (the helper as a bundled program), packaging scripts, `Info.plist`, the notice builder's sentence, the update offer's line; `docs/DEVELOPMENT-CHECKS.md`, `docs/features/work-status.md` | the bundled helper shows the hardened-runtime flag and no entitlements; `pnpm licenses:check` and `pnpm notice:build` pass, and the notice no longer says its Rust list covers two programs only; with a live hosted session the update offer names how many agents will end, and installing ends them by the rule first; the updater's configuration names its public key and an unsigned manifest installs nothing (the updater's door gets its test); a Linux and a Windows build compile without the terminal crates and Workshop shows the one line; the pull request states the app's size before and after | Sonnet; Opus for the release workflow |
| **R2** the walk on a beta | a checklist in the pull request | on one release-signed beta: **first, which word table ships: one approval of a shell command must raise `approval-asked` and one question only `question-asked`, or the reserve table is switched in**; the agent tool's version, written into the adapter's golden file; a start in a trusted worktree; a start in a new worktree (is trust asked again? the row says "no word yet"); Korean typing; an approval, a denial, a question, a plan, each with its row; an approval answered within two seconds (does the notice still come?); an approval and a denial inside a helper; an interrupt while a helper runs (does its finish word come?) and whether the idle notice is ever seen; a failed reply and the idle notice if they occur; "Open in Changes"; End, with the two counts; Quit with agents alive (the question), Cmd+Q twice, the last window's close button, Dock Quit; a forced quit, then the rows at the next start; an update with a live session; an agent's first touch of Documents shows a prompt that names Atlas with honest text; forty stand-in agents printing while the map is used; one VoiceOver pass over the list and a terminal; how many times agents were lost, and how; **how many times a row's headline was wrong, and which**; how often the owner scanned the list instead of using the next-waiting key; how many notifications were raised, and how many were not wanted. Then the switch's default may turn on | owner and the lead |

## 7b. After the beta: review in the product's own terms

What only Atlas does (problem definition, section 1). Decided order: this comes before step 4
(architecture, section 14, decision 2).

| Slice | Owns | Done when (each can fail) | Builder |
|---|---|---|---|
| **C1** | as in section 10 | as in section 10 | as in section 10 |
| **review spec and record** | `docs/specs/`, one record; the review view as rendered pictures the owner approves | it states, for one worktree's change against its base, how changed files map to concepts, decisions and wiki pages, what shows when the vault maps none of them, and what person B reads without a path; each state is drawn | product-planner, design-reviewer, owner |
| **the review step** | per that spec | from a session's row, one press shows its worktree's change with the concepts, decisions and wiki pages it touches (goal 1, criterion 19); it opens on that worktree and no other; files the vault does not map are listed as such, never hidden | per that spec |

## 8. Step 4: agents survive quit

Its own spec and record 3 first. Built only after the first version has been used.

| Slice | Owns | Done when (each can fail) | Builder |
|---|---|---|---|
| **S1** the protocol on a socket | `src-tauri/crates/keeper-protocol/**`: the message types moved out of `hosted-sessions`, the framing of 5.11, the proof, locked frames; committed frames of protocol 1 for both sockets | every message round-trips; control messages are JSON; **a field added to a message is read by the older reader, and a message without it is read by the newer one (every added field has a default); an event kind, a life, a headline or a reason the reader does not know is read as its declared "unknown" member and counted; a request the keeper does not know is answered with `request-not-known`; a start plan that needs a newer fold than the keeper has is refused with a code; every message kind of the released number has a committed frame**; terminal bytes are joined into frames of up to 16 KiB before locking and the cipher is the one that measures cheaper on the build machine, the choice written down; terminal bytes travel as raw frames; the recorded attack is granted nothing; a replayed proof is refused; a truncated, oversized, altered or reordered frame is refused; random bytes cause no panic; the candidate reads every committed frame; a suite written against the `KeeperLink` port passes on the in-process holder | Opus, reviewed |
| **S2** the keeper | `src-tauri/crates/terminal-keeper/**`, whose body is the holder's code | the lock rules: held the common way, nothing is signalled; held by a program that is not the keeper, nothing is signalled; after every other keeper operation the kernel still names the keeper; the keeper's closure holds no `tauri`, no `turn-engine`, no `standing-work` and no async runtime; the `verify` channel starts only the stand-in agent and sees nothing of another channel; its "alive" answer stops when a session's input queue is stuck; it exits when idle, with the test's clock | Opus, reviewed |
| **S3** the app's side | the socket implementation of `KeeperLink`; the keychain secret; the quit question's new wording and choices; the "ran while closed" line; update rules; "End all agents"; the line file and the `Lost` rows deleted | the port's suite passes on the socket implementation; quit and start again: the session is listed, the agent is alive, the screen matches cell for cell; the same after the app is killed; a lost keeper shows its sessions as lost and revisions still only rise; a keeper built from the previous commit starts a session with the new app's start plan and folds a word it has never seen; with the switch off or the secret deleted, "End all agents" still works; **after three updates in a row at most two keepers are alive, every session of the older one has a row, and the older keeper exits when its last session ends** (problem 1.18) | Opus; Sonnet for the page |
| **S4** the walk on two betas | a checklist | on two ordinary release-signed builds: quit, kill, update, re-attach; a first touch of a protected folder during an update; the second build reads the first's keychain item without a prompt. Then the survival default may turn on. A failure goes back to the owner with the other way of starting the keeper | owner and the lead |

## 9. Track B: conversations, standing work, bots

After the first Workshop screen has been used (the owner's decision); after the review step and step 4 (architecture, section 14).
Records 4 and 5 first; the in-flight spec gets a Revisions entry that its slice 5 is B0e.

| Slice | Owns | Done when (each can fail) | Builder |
|---|---|---|---|
| **B0a** goldens | hand-written protocol lines of at least three conversations (a card allowed, a card refused, auto-approve) and the list of events today's page client makes of each | the page client, run headless, produces the committed lists; the fixtures hold no recorded conversation of a person | Sonnet |
| **B0b** the engine and the protocol runner | `src-tauri/crates/turn-engine/**`; the conversation's stream and commands; the `AgentLauncher` port | the engine turns B0a's lines into B0a's lists; a page reload in the middle of a card finds the card open; the stream's first item is the present; the crate is in the lint family and starts a program only through its port | Opus, reviewed |
| **B0c** the mandate and the judge | the mandate, the judge (grown from `acp/session/permission_verdict.rs`), the `ToolServerLauncher` (grown from `vault_agent_tools.rs`) | with no page, a write outside the mandate is refused and recorded; the refusal test still passes with `src/features/acp-session/model/permissions/` deleted; an answer for another request, or for content that changed, runs nothing; the engine never picks a lasting allow; **while a card is open the engine accepts no second request from the turn, and a lasting yes covers exactly one act on one target** (problem 2.11); the tool server's environment is cleared and built in Rust for every conversation | Opus, with a security review |
| **B0d** the page draws | `src/entities/conversation/**`; the chat panel reads the stream; `acp_send` and the page's tool-server composition deleted; the map conversation's mailbox moves to screen requests | the existing chat specs pass on typed fakes; the page can send no protocol line and names no `OATLAS_*` variable (a check); the permission files in `src/` are gone; four counts of 9.3 fall; a switch keeps the page client for one release | Sonnet |
| **B0e** the API-key runner | the in-flight spec's slice 5, as a runner in `turn-engine` | that spec's criterion 7 as written; the runner passes the same mandate suite as the protocol runner | Opus |
| **B1** standing work in Rust | `src-tauri/crates/standing-work/**`; allowances and their counters into `src-tauri/src/consent/`, under a keyed hash and a generation number with a keychain-held key; the ledger writer; the page-write judge into `wiki-pages`; `src/entities/standing-job/**`; Automations rewired; the *Long work* composition in place of the shell's adapter | the existing schedule tests pass with a clock the test owns (catch up once, a sleep is a gap, one at a time); two ticks for one due time make one run; the clock is one timer set for the next due time, and the runner's `setInterval` is gone; a page reload in the middle of a run leaves it alive and its closing line written; existing ledger lines are byte-identical; `use-rounds-runner.ts` is deleted and the two relays of 9.3 are gone; an allowance from the page's storage is taken over once; an allowance entry edited by another program is "not allowed"; **an older valid allowance file put back is refused as a whole and buys no run**; deleting ledger lines does not buy a run; with the window closed and the app alive the clock does what record 5 says today's does, measured once in the harness | Opus for the crate; Sonnet for the page |
| **bot spec and record 7** | `docs/specs/`, one record; the bot page as rendered pictures the owner approves | the file's fields are final, including where "when it starts" lives; each question of the bot notes' section 5 has a written answer in the spec; it states the token ceilings a run and a day, what a run's closing line records as used, and how many runs may be alive at once with its reason (problems 2.12, 2.13); the pictures are built only from existing primitives and tokens | product-planner, design-reviewer, owner |
| **B2** the bot file | the schema in `vault-document`; the bots-folder reservation in `mcp-server`; the mandate built from a file; the bot page and its rows | a valid file runs; an unknown field is kept and shown; a higher format number is inert and says "made by a newer Atlas"; a malformed file names its problem; a file with `kind:` is refused; a definition whose hash differs from its allowance does not run and the ledger says why; a copy of an allowed file under another name is not allowed; a bot file and an allowance entry written by another program run nothing and show as "new on this computer"; with "may read: vault" the tool server is started read-only **and** a write request is refused by the engine, each recorded; a second run on a day with a ceiling of one is refused; a page written outside the bot's drafts folder, or not as a draft, is undone and the run says so; the tool server refuses a write under the bots folder; on a fixture bot the page shows what it does, when, what it may touch, what it did last and what waits, and no path or tool name before the detail is opened | Opus for the mandate; Sonnet for the page |
| **B3** drafts, *Needs you*, one key | approving and rejecting a draft; the composition; the optional run key in three logs | approving a draft whose file changed since it was shown writes nothing and shows it again; rejecting removes the page through the person's writer, can be undone, and leaves the graph's hash unchanged; the *Needs you* count equals the sum of its sources on a fixture; the three logs carry one key for one run and a reader from before the key still reads every line; no command reads a file dropped from Finder before the confirm press (the dropped-file door gets its test); for the local runner the bot page may say nothing leaves the computer, and a test proves it opens no connection | Opus for the writes; Sonnet for the page |

## 10. Riders: the rest of goal 3

Each rides a screen that changes anyway. None has a deadline; the counts of 9.3 give direction.

| Slice | Owns | Done when (each can fail) | Builder |
|---|---|---|---|
| **C3** the vault joins signals | the `Vault` topic; the open folder's revision takes the shared newtype (a declared one-line change of the generated file); one listener | with the in-flight spec's slice 3, whose stream is an entry in the table: the three `vault-changed` listeners are gone and their screens redraw from the one fan-out; `listen(` sites fall by three | that slice's builder |
| **C1** repository, the lease, ids, and Changes on one worktree | `src-tauri/crates/repository-state/**`; repository ids minted by Consent and kept beside the grant; `Grants` resolving a repository and a worktree to a folder; the lease; the *Workshop board* composition; Workshop's five timers; typed search parameters on the Changes route; record 6 and the "When" rows of the third, fifth and sixth exceptions | a commit changes the board with no clock advanced; one repository choice serves Workshop and Changes, and the function that copied it in step 1 is deleted; "Open in Changes" opens Changes on that worktree with the ids in the address and no second choice; `session_begin` takes ids and the count of path parameters falls; **budget 2**: with nothing changing, 0 calls a minute beyond one lease renewal per period, and with the page gone and the test's clock past the lease, no watcher and no session-list reader alive; a hidden window does not stop a run; **budget 12**: the board is at most 64 KiB at 50 worktrees and 40 sessions on the longest-names fixture; **budget 19**: by a counting runner, a full build runs at most 51 `git` processes at 50 worktrees and a batch touching one worktree at most 2; **budget 20**: one event stream for a repository whose 50 worktrees sit under its root; the three exceptions' sections say what the code now does; files that run `git status` or `git worktree list` outside the crate fall | Opus for the crate and the grants; Sonnet for the page |
| **C2** screen requests | `core-link/screen-requests.ts`; five mailboxes and the retry loop deleted (the sixth, the map conversation's, with B0d) | a request sent while its destination is not mounted is delivered once at mount and not again at the next; a refusal is drawn; no member of the union names an act | Sonnet |
| **Families typed where they are** | one family each | its hand-declared bridge types are deleted; its commands leave the legacy list; its specs' fakes move to the typed helper; its raw-text error sites fall | Sonnet |

**The 176 commands, by family** (MEASURED, definitions per folder; a few are compiled per platform,
so the sum is slightly above 176).

| Family | Commands | What happens | When |
|---|---|---|---|
| `open_vault` | 2, growing | entries | C0; then the in-flight spec |
| `acp` | 14 | the session part moves into `turn-engine`; detection, install and registry are typed where they are | B0 |
| `llm`, `vault_agent_tools` | 8, 3 | the API-key runner; model connections typed where they are | B0e |
| `work_status` | 13 | the repository part moves into `repository-state`; processes and load are typed where they are | C1 |
| `git` | 41 | the read side with C1; the rest typed where it is | when Git or Changes next changes |
| `vault` | 33 | most are replaced by the in-flight spec's slices 3 and 4; the rest typed where they are | after C3 |
| `library`, `planning` | 9, 6 | typed where they are; drafts with B3 | B1, B3, or the in-flight spec's slice 4 |
| `connectors`, `secrets`, `agent_setup`, `jev` | 5, 3, 1, 4 | typed where they are | B2 (a mandate names connectors), or when Agents next changes |
| `audit_read`, `agent_undo`, `meaning_transition_archive`, `analysis_archive` | 6, 6, 5, 2 | typed where they are | B3, or when touched |
| `project_source`, `code_reader`, `gray_area` | 3, 2, 3 | typed where they are (Connected source) | when Projects or the code reader next changes |
| `harness_source`, `harness_scopes` | 3, 2 | typed where they are | when Harness next changes |
| `app_shell`, `update_offer` | 3, 1 | the shell's own | last |

## 11. Budgets and quality checks, by the slice that first meets them

The numbers and their evidence are in the architecture's sections 18 and 19.

| Slice | Must meet |
|---|---|
| C0 | a signal is at most 100 B and carries ids and a number only (budget 10); every fact sheet has a ceiling fixture (16); one sink per window after reloads |
| T2 | the hard ceiling: 10 MiB a session on every fixture, 410 MiB for forty, by a counting allocator (3); at most 256 KiB waiting for the page and nothing for an unattached session (5) |
| T4a | at most 40 sessions (4); the session list at most 32 KiB at 40 rows with the longest names (11); no `git` process (19); one shell capture per app run (21) |
| T4b | start-up adds no socket and no thread before the first session; damaged and future-format files are safe; no listening port; markers stay on their road; frames of a burst (18); no wake-up in a silent minute (1); 3 descriptors and 3 threads a session (22); one window (23) |
| W1 | 0 calls, signals and timers in an idle minute (1); one row redraws (13); no new timer that asks for facts (15) |
| W2 | one terminal per pane, reused, the same counts after forty cycles, no stream when hidden (6); 1,000 lines in the page (7); no WebGL add-on (8); the library loads on demand (9) |
| W3 | keyboard-only use; one announcement per change; reduced motion; four locales in parity; no new token |
| N2 | one signal per word at most, none when nothing drawn changed (14); the helper depends on the standard library only |
| R1 | the app's size before and after, stated; other systems compile and show their line |
| R2 | once, by hand: forty printing agents with the map open; VoiceOver; how often agents were lost |
| C1 | 0 calls in an idle minute for all of Workshop, nothing alive past the lease (2); the board at most 64 KiB with the longest names (12); `git` processes per build and per batch (19); watchers during the lease (20); Workshop's five timers gone (15) |
| P2 | once, by hand: the page process's memory in the app's own WebView after forty cycles, both ways |
| the bot spec | its own budgets: a run's memory, runs at once, the tool server per conversation. Section 18 has none for bots |
| B1 | the runner's page timer gone (15); one timer for the next due time |

## 12. What a brief carries as text

These are kept outside the repository. The brief that needs one quotes it in full.

- **The states of the panel** (P0, D1, W3): the switch off; on with no session; a session starting;
  "no word yet"; "Ready. Waiting for your first prompt"; "Needs you" for each of seven reasons, and
  for two at once; "Key pressed"; "Working" with helpers; "Replied"; "Ended"
  with both counts; "Stopped with an error"; "Ended when Atlas stopped"; the tool not
  found; the limit reached; the environment fell back; "Atlas hears nothing from this session"; a
  terminal open beside forty rows; a row's detail with its copy press; the Mac's free memory; a
  session whose history was cut at its memory ceiling; the start dialog in a release and in a
  development build; the switch's confirm; the quit question; a narrow window; another system's one
  line.
- **The six programs an ending must be tried on** (A0, T3): the agent itself in the terminal's
  foreground; a program left by a shell in the agent's own group, the shell gone; one left by a
  shell that made its own group, the shell gone; one left by a shell that made its own session, the
  shell gone; a tool shell in its own session that is still running; and that shell's child. The
  rule ends all but the one left by the own-session shell that is gone.
- **The nine start-up queries and the model's answer to each** (T2, W2): from experiments E9 and
  E10, copied into the brief as bytes.
- **The seed of the environment** (T1): home, user, log name, shell, temporary folder, terminal
  type, a UTF-8 locale from the system's language and region, the login session's `SSH_AUTH_SOCK`;
  then `TERM`, `COLORTERM`, `TERM_PROGRAM`, the notice socket's path and the session's token.
- **The word table** (N1, N2): the table of 7.6, row for row.
- **The order of words of the real turn, with the headline after each** (N1). Hand-written from E18;
  it holds no text of the conversation:

  | # | Word | Headline after it |
  |---|---|---|
  | 1 | `session-start startup` | Ready. Waiting for your first prompt |
  | 2 | `turn-began` | Working |
  | 3 | `helper-started` | Working |
  | 4 | `tool-finished` | Working |
  | 5 | `approval-asked` | Waiting for your approval |
  | 6 | `reply-finished` | Waiting for your approval |
  | 7 | a helper finish with an empty type: filtered by its hook entry, so no word arrives | Waiting for your approval |
  | 8 | `notice permission` | Waiting for your approval |
  | 9 | a key in the terminal | Key pressed. No word since |
  | 10 | `tool-finished` | Working |
  | 11 | `helper-finished` (the last helper; the reply that finished at step 6 is applied now) | Replied. Waiting for your next prompt |
  | 12 | `turn-began` (nobody typed: the helper's result) | Working |
  | 13 | `question-asked` | Waiting for your answer |
  | 14 | `notice permission` | Waiting for your answer |
  | 15 | the key "1" in the terminal (the question stays open, marked touched) | Waiting for your answer |
  | 16 | `question-closed` | Working |
  | 17 | `reply-finished` | Replied. Waiting for your next prompt |
  | 18 | the process ends | Ended |

  The rules of 3.7, written out as a small program, give exactly these headlines; a fresh session,
  an interrupted agent and a question of several keys come out right; and over fifteen scripts
  adjacent swaps leave three kinds of pair, each listed with its reason (experiment E25, quoted in
  N1's brief).

- **The measurements behind the budgets** (T2, W2): the tables of the architecture's 18.1, and for
  T2 the scratch program of E24 with its result file.

## 13. How this was checked

Six independent reviews read this plan with the architecture and the problem definition against the
repository, looking for slices that share a file, criteria that cannot fail and steps that cannot be
built in the order given. Measured experiments stand behind every budget of section 11, and one paid
probe turn with a real agent tool (E18) gave the order of words in section 12. The experiments, the
probes and the review reports are kept outside the repository.

---

## Revisions

- 2026-12-01: first version. The next slice is P0.
- 2026-12-01: added what users of comparable tools report: P0 opens with what only Atlas does; the
  next-waiting key (W3), the notification rule (N3), "no keeper is ever unseen" (S3), the card that
  holds a turn (B0c), token ceilings and runs at once in the bot spec, and three decisions for the
  owner before the code slices they move (section 2).
- 2026-12-01: decisions taken (architecture, section 14): P3 chooses the screen model by
  measurement; W4 adds two to four panes after W3; after the beta, C1 and the review step come
  before step 4; a panic ends one session, not the app (T2).
- 2026-12-01: the paper slices returned. P3 kept `alacritty_terminal` and added its findings to T2;
  P1's design note set the shape of C0; P0 created the message files W3 now edits; names that a
  studied checkout uses as a name were replaced (`hosted-session-start`, `hosted-session-end`,
  `hosted-session-terminal`, "longest wait first"); seventeen headline strings, not sixteen.
- 2026-12-22: superseded by `docs/architecture/migration.md`, the one order of work.
