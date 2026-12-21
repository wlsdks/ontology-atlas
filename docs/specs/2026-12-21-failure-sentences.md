---
title: "Failure sentences: one reader, one catalogue, and a gate over every coded failure"
doc_type: spec
status: draft
area: desktop
date: 2026-12-21
decisions: []
---

# Failure sentences: one reader, one catalogue, and a gate over every coded failure

**In one minute.** When an action fails in the installed app, the person reads one sentence in
their language: what happened, what did not change, what to do. The code and the machine's English
sit under Details. Slice 1 makes the page read every failure through one reader and one catalogue,
wires the five places where the 22 untranslated `coded()` codes reach a person, and adds a gate so
no `coded()` code ships without a sentence in four languages or a named reader.

## Person and moment

- **Who.** The core person (decision `1c8b10e1`): a developer who hands changes to Claude Code or
  Codex, in the installed app; judged also for a non-developer (the owner's standing rule), who has
  never seen `os error 2`.
- **Moment.** Right after a press fails: Apply on a held write, Show in Finder, asking the agent,
  Build from code. First worry: did I lose anything, did anything leave. Second: what do I press.
- **Remembered for.** When Atlas stops, it says in your language what did not change and what next.
- **Two people.** A first-time person sees the sentence only. A daily developer gets the code and
  detail one press away under Details, the code on `data-error-code`, and the console line.
- **Observed.** Nothing: the inventory is static and no failure was run (inventory README, Method).
  Capturing today's screens is criterion 1.

## Today

No policy brief was read; `pnpm decisions:find` ran for "native error code", "failure sentence",
"coded error kebab", "raw error copy". Binding: `docs/DECISIONS.md:2876` (2026-08-16 (14)), "one
human sentence plus a next step; unknown branches … collapsed into a details section".

- **Wire shape.** `code` or `code: detail`, detail machine fact (`src-tauri/src/coded_error.rs:1-15`;
  `src/shared/lib/desktop-shell/native-error.ts:1-12`).
- **Two readers.** `nativeErrorMessage` (`native-error.ts:41-47`) appends `(detail)` and returns
  the English detail for an unknown code (`:45`); it reads `nativeErrors`
  (`use-native-error-lookup.ts:12-15`). `useFailureSentence` (`src/shared/lib/failures/
  use-failure-sentence.ts:23-32`) returns the sentence or the screen's fallback and keeps the
  detail off the body (`:7-12`); its `failureCodeOf` (`failure-code.ts:75-85`) accepts only a bare
  code (`:77`), so every `code: detail` falls to the fallback, then OS text is matched (`:80-83`).
- **Two catalogues.** `messages/<locale>/failures.json` 22 keys, `nativeErrors.json` 90, in en, ko,
  ja, zh; no shared key; no value holds a `{placeholder}` (counted 2026-12-21).
- **Where the 22 untranslated codes reach a person** (inventory section C):
  - Agent turn: every rejection becomes `notice.failed` (`src/widgets/vault-agent-panel/model/
    use-vault-agent.ts:220-228`); the card (`AgentTranscript.tsx:281-307`) shows `error.failed`
    with an empty Details, since the notice text is the generic sentence.
  - Apply: the rejection becomes raw text with no lookup (`use-vault-agent.ts:269`), printed in the
    row (`AgentToolApprovalCard.tsx:88`). A failed apply has already removed the held write
    (`src-tauri/src/vault_agent_tools.rs:601-602`).
  - Show in Finder: three toasts put the rejection in `sources.revealFailed`'s `{reason}`
    (`messages/en/library.json:399`; `use-library-sources.ts:184-191`; `use-wiki-template-problems.ts:
    81-87`, which also omits `fileManagerName`; `OrganizationPage.tsx:614-620`), so a person reads
    `reveal-failed: the file manager call panicked`. `DeliverablesPage.tsx:396` has no handler.
  - Build from code: `LocalCompileCard.tsx:121` falls to its generic line for
    `request-too-large: 262144`, because the code carries a detail.
  - Linux package update: the toast shows its own `failedBodyLinuxPackage` (`UpdateToast.tsx:240`).
  - Inside a turn a thrown tool call goes to the model as `{"error": code}`
    (`src-tauri/src/llm/agent_turn/tool_branches.rs:194-211`, `rounds.rs:400-403`).
  - Workarounds: the lens drops the count (`src/entities/workarounds/model/use-workarounds-report.ts:73-74`).
- **Guards.** `coded_error.rs:57` (kebab shape, 15 named files) and `native-error.test.ts:89` (en
  and ko, 16 named files); all 22 codes are outside both; nothing checks ja or zh.
- **Not in this slice** (inventory summary): 156 kebab codes outside `coded()` and 143 enum-arm
  codes, 21 snake_case codes, 50 prose details, 176 English sentences, 175 pass-throughs, 61 page
  sites showing raw text. Which reach a person raw is unknown: the inventory did not check the 47
  catch blocks that match codes literally.

## Patterns that already worked

1. **The Git panel** (`src/shared/lib/git/tauri-git.ts:440-446`): Rust mints the code where it
   fails, the screen picks the sentence in the reader's locale; 90 sentences in four languages. It
   failed where its guard was a hand list. Borrow the wire shape and catalogue, not the parentheses.
2. **The agent failure card** (`src/shared/ui/agent-dock/chat-error-card.tsx:14-72`, used at
   `AgentTranscript.tsx:281-311`): what happened, the repair, raw words folded under Details, the
   code on an attribute. Borrow the fold: it serves both people at once.
3. **rustc's error-code check** (`src/tools/tidy/src/error_codes.rs`, rust-lang/rust, read
   2026-12-21): a code must be emitted, and an exemption list fails the build when a listed code no
   longer needs it. Its gap: a missing explanation only warns. Borrow the stale-exemption failure;
   make a missing sentence an error.
4. **Apple's NSError** (developer.apple.com, `NSLocalizedRecoverySuggestionErrorKey`; the split from
   general knowledge): description, reason and recovery are localized strings; the underlying error
   rides apart. Its known failure, a dialog quoting POSIX text, is Atlas's pass-through. Borrow the
   separation. New here: the reader guarantees no raw text, so the gate is about completeness.

## Problem and alternatives

The cause is structural: two readers disagree on what an unknown code shows, only one accepts a
detail, and the guards are hand lists, so each new failure site takes a path by chance. Ranked by
hurt times frequency: Show in Finder (common press, raw code), Apply (raw code beside a write that
did not happen), the agent turn (rare, generic), Build from code (rare), the Linux update (already
a sentence).

| Option | Value | Cost | Verdict |
|---|---|---|---|
| A. Status quo plus 22 `nativeErrors` keys | none: the five sites never look them up | low | lost |
| B. Gate, 22 sentences, one lookup | fixes Apply only | 88 translations, most for codes a person cannot act on | lost |
| C. **One reader and catalogue; gate on `coded()`; sentences where the person acts differently; five sites wired** | no raw code on the five sites; every new `coded()` code checked in four languages | one move, 6 sentences, one new code, 5 sites | **chosen** |
| D. Ratchet all six Rust classes now | stops new debt everywhere | a heuristic CI scanner whose false alarms teach list-widening | later, per class |

**Decisions.**

- **Wire shape:** unchanged (`native-error.ts:1-5`).
- **Catalogue:** `failures` survives and takes the 90 `nativeErrors` keys, text unchanged, in all
  four languages: its reader already refuses English, and TypeScript mints codes too
  (`app-required`), which "native" mislabels.
- **Reader:** one parse, one lookup. A known code wins over OS signatures; an unknown code tries
  the signatures, then the screen's sentence; the input never becomes the sentence. The detail is
  returned apart. `nativeErrorMessage` stays as a formatter over the same lookup for its nine
  current callers until Later 6.
- **Detail:** never in the sentence; under a closed Details fold where the screen has one
  (`DECISIONS.md:2876`), else on `data-error-code` and the console. A sentence that needs it names
  the fold.
- **No placeholder in a failure sentence**, so it carries no path, token or file text
  (`.claude/rules/local-first.md`).
- **Own-sentence criterion:** a code gets a sentence when it tells the person to do something the
  screen's own failure sentence does not, or when that screen sentence would be false for it;
  otherwise it is listed with that screen as reader.
- **True on every screen:** a catalogue sentence must be true on every screen that can show it,
  since 24 callers translate `code: detail` after this slice; it names no single screen's object
  ("nothing was written", not "this change") unless only one screen can show it.
- **After-send failures get their own code.** `request()` sends the line before it waits
  (`vault_agent_tools.rs:289-317`), so a timeout (`:300`), a closed output (`:303`) and an answer
  without a result (`:315`) leave the write unknown. `:303` and `:315` mint a new code,
  `tools-ended`; `:300` keeps `tools-timed-out`. `start()` uses the same `request()` for
  `initialize` within `START_DEADLINE` (`:264-268`), before any change is sent: there all three
  mint `tools-unavailable`, so a sentence about a sent change never reaches a start failure. A
  failed `send_line` (`:282-287`) stays `tools-unavailable`: no complete line went out.
- **The gate's reach.** `coded`'s first argument must resolve to literals: a string, a `const` of
  strings (both arms of an `if`), a same-file `fn … -> &'static str` (`EmbedError::code`), a
  `.code` field (counted by its `code: "…"` literals), or a run-time call the gate names one by one
  (`BUILT_AT_RUN_TIME`: git's deadline code, `keyring_failure`, the hand-write `format!`, read from
  `HandRefusal::code`). Any other argument fails the gate. Test code is excluded by module
  structure (`cfg(test)`, `cfg(all(test, …))`, a `cfg(test)` module's files), never by a file name;
  `cfg(any(test, …))` items ship and are read.
- **The list** is data beside the gate, outside the bundle: exact codes, plus a family key
  (`embed-*`, `organization-hand-*`: a kebab-case prefix of five or more characters, then `-*`)
  only where one reader matches the prefix; a family member with its own sentence fails, and one
  with its own entry needs `outside` naming the family. Per entry a
  reader kind (`model`: a tool result; `screen`: the named screen's sentence is true for it;
  `background`: nothing was pressed, the figure is omitted), the reading file, and why. The gate
  fails on a listed code no longer minted, one also translated, or a missing file; the
  code-reviewer checks that a `screen` entry's sentence follows the rule in Copy.
- **Reach:** slice 1 only; each later class gets its own spec (Later).

**Departure from the lead's position.** Proposed: gate over every Rust command code, 22 sentences,
one lookup, raw page sites last. Recommended: gate over `coded()` and the `code:` field (the shapes
a test derives exactly today), 6 sentences and 16 listed (as revised), five sites wired, raw page
sites second.
Evidence: a sentence reaches a person only through a wired site, and the reader's fallback, not the
Rust clean-up, removes developer English from a screen. Falsifier: a walk finds a listed code whose
screen sentence sends the person the wrong way, or Later 1 finds raw text a wired reader misses.

**Slice 1 codes** (21 untranslated today, plus `tools-ended`). Own sentence (6): `agent-turn-running` (wait,
then send again); `request-too-large` (shorten what is sent; one sentence true on the agent panel
and Build from code); `tools-unavailable` (Atlas's MCP server did not start, nothing was written,
install the app again if it keeps happening); `tools-timed-out` and `tools-ended` (not confirmed:
the change may or may not be written; check the document, ask again only if it is missing);
`reveal-failed`. Listed (16): `tool-not-allowed` `model` (held writes passed the same static
allow-list); `tool-arguments-invalid`, `tools-refused`, `held-write-unknown` `screen`, the
approval card's `callFailed` (true for them: the tool did not run, the write is no longer held;
in a turn the model reads them); `request-invalid`, `no-key` `screen`, `error.failed` and Build
from code's failed line (page defects with no person-side remedy; `no-key` is unreachable for a
local model); `package-download-busy`, `package-download-failed`, `package-download-refused`,
`package-install-not-packaged`, `package-not-a-package`, `package-save-failed`,
`package-signature-unreadable`, `package-signature-invalid` `screen`,
`failedBodyLinuxPackage` (false today for `package-download-busy`; see Later 7);
`repository-unreadable`, `vault-unreadable` `background` (the Workarounds count is not offered).

**Dissent recorded** (content brief, `copy-brief.md` §2; the lead overruled each on 2026-12-21):
- `request-too-large`: one remedy per screen (shorten the message; choose fewer files) was wanted.
  Overruled for the no-placeholder rule. Falsifier: a Build from code reader who shortens the brief
  instead of choosing fewer pages.
- `repository-unreadable`, `vault-unreadable`: a sentence while the Workarounds lens is open was
  wanted. Kept `background`. Falsifier: a walk where the lens is open and the person cannot tell
  why the count is missing.
- `reveal-failed`: the brief kept it on the screen's sentence and split the missing-folder case
  (`vault/vectors/commands.rs:326`) into `target-missing`. Kept as an own sentence; the split is
  Later 8. Falsifier: the five-second test reads the sentence as a promise the file moved.
- `tools-missing` and `package-names-taken` splits: deferred; the reinstall step lives in the
  `tools-unavailable` sentence.
- `tools-timed-out` with a `{minutes}` figure: dropped for the no-placeholder rule; a literal
  figure would drift from `CALL_DEADLINE`, so the sentence says "in time".

## Flow

1. When a press fails with a known code, Atlas shows its sentence where the screen shows failures
   and `code: detail` under Details, if the screen has the fold.
2. When the code is listed or unknown, Atlas shows the screen's own failure sentence; no code shows.
3. When the failure is OS text with no code, Atlas matches it as today.
4. When the person asks while the same conversation is still answering in the same window, the
   card shows the `agent-turn-running` sentence in the hint's place, with Ask again.
5. When the question with its context is over the limit, the agent card or Build from code's failed
   card shows `request-too-large`; the byte limit is under Details only.
6. When some held writes fail on Apply, the outcome takes the header's place at the top of the
   settled card: the counts of "not written" and "may or may not be written" apart, never calling
   an unconfirmed write "not written", and under them, once, a reason several rows share. Each
   failed row carries its state word where "Exactly what will be sent" stood, and a reason only it
   has; written rows are listed as today.
7. A held write counts as not written only when its code proves the line never reached a tool
   (`NOT_WRITTEN_CODES`: refused or unreachable before the send, or a JSON-RPC error the server
   raises before any handler runs) or the server answered with its own error reply; Atlas does not
   retry and says ask the agent again. Every other rejection, a new or uncoded one included, is
   "may or may not be written" (`tools-timed-out`, `tools-ended`, an Internal error after the
   send, a handler the server caught panicking): check the document, and ask again only if the
   change is missing. `approval-not-written.contract.test.ts` holds the list to `unanswered()`.
8. When Show in Finder fails on any site, a toast shows `reveal-failed`, no path, no code: every
   reveal command mints it, and the page reads a reveal failure by its code alone.

## States

| State | Web | macOS app |
|---|---|---|
| Second turn in a running conversation | Out of scope — the website runs no app command | `error.failed.title` + `failures.agent-turn-running`; Ask again |
| Question too large | Out of scope — as above | Agent card or Build from code card, `failures.request-too-large`; edit and ask again |
| Apply: tool server did not start | Out of scope — as above | Rows marked; `failures.tools-unavailable` once; ask again |
| Apply: write no longer held or refused | Out of scope — as above | Rows marked; `vaultAgentPanel.approval.callFailed` once; ask again |
| Apply: sent, not confirmed | Out of scope — as above | Rows marked unconfirmed; `failures.tools-timed-out` or `failures.tools-ended`; `approval.unconfirmed` count; check the document |
| Apply: some written, some failed | Out of scope — as above | `approval.failed` and `approval.unconfirmed` counts apart; written rows as today; reason once or per row |
| Show in Finder failed | Out of scope — the website shows no files | Toast `failures.reveal-failed`; press again once the file is back |
| Unknown or listed code | Unchanged (`failures.app-required`, screen sentences) | The screen's own failure sentence; code under Details where the fold exists |
| Linux package update failed | Out of scope — as above | Unchanged: `appUpdate.failedBodyLinuxPackage`; Try again or the download page |
| Long task | Out of scope — nothing here runs long | Out of scope — each failure answers one press; progress stays as each screen has it |

## Copy

The rule, from the 22 `failures` sentences (`permission-denied`, `already-exists`,
`answer-previous-changed`): (1) what happened, the situation as subject; (2) what did not change
("so nothing changed", "nothing was overwritten"); (3) the next action, usually "then try again".
No placeholder, path, code or apology; no word the screen has not shown. A sentence is true on
every screen that can show it: "nothing was written", not "this change", unless one screen alone
shows it; and "not written" only where no request went out.

| Key | Where it appears | English |
|---|---|---|
| `failures.agent-turn-running` | agent failure card, hint position | An earlier answer in this conversation is still running, so this question was not sent. Wait for it to finish, then ask again. |
| `failures.request-too-large` | agent card; Build from code failed card | This request is more than Atlas can send at once, so nothing was sent. Shorten the question or choose fewer pages, then try again. |
| `failures.tools-unavailable` | approval card; inside a turn the model reads it | Atlas could not start or reach its MCP server, so nothing was written. Ask the agent again; if this keeps happening, install the app again. |
| `failures.tools-timed-out` | approval card | Atlas's MCP server did not answer in time, so the change is not confirmed: it may or may not be written. Check the document, and ask the agent again only if the change is missing. |
| `failures.tools-ended` (new code) | approval card | Atlas's MCP server ended the call without confirming the change, so it may or may not be written. Check the document, and ask the agent again only if the change is missing. |
| `failures.reveal-failed` | Show in Finder toast, four sites | Could not show it in its folder. Nothing was changed. It may have moved or been deleted; check that it is still there, then try again. |
| `vaultAgentPanel.approval.callFailed` (new) | approval card, listed codes, once under the counts | No longer waiting to be applied. Ask the agent again. |
| `vaultAgentPanel.approval.rowNotWritten` (new) | a failed row's state word | Not written |
| `vaultAgentPanel.approval.rowUnconfirmed` (new) | an unconfirmed row's state word | Maybe written |
| `vaultAgentPanel.approval.unconfirmed` (new) | approval outcome line | {count, plural, one {# change may or may not be written.} other {# changes may or may not be written.}} |
| `vaultAgentPanel.approval.failed` (scope narrows) | approval outcome line | {count, plural, one {# change was not written.} other {# changes were not written.}}; counts only writes that were not sent or were refused |
| `library.sources.revealFailed` (drops `{reason}`) | reveal fallback | Could not show it in {fileManagerName}. |
| 90 `nativeErrors.*` | moved to `failures.*` | unchanged |

ko, ja and zh for every new or changed key ship in the same change, written by the
content-designer (the reconciled strings of 2026-12-21); the gate requires four languages.

## Edge cases

- **Zero failures:** no screen changes. **One:** as Flow.
- **Largest:** an Apply whose held writes all fail shows one sentence, not one per row
  (`docs/design/screen-judgement.md`, "Identical rows are a bug"); the largest held count is unknown.
- **First run:** these failures need an open folder; nothing new before one.
- **Hangul:** a detail with a Korean file name stays under Details, never in the sentence.
- **Moved or unreadable folder:** a moved file gives `reveal-failed`; a turn on a moved folder gives
  `vault-path-missing`, already translated, now through the same reader.
- **Two edits at once:** two turns in one conversation is `agent-turn-running`. **Offline:** none
  of the six codes depends on the network.

## Out of scope

- The other Rust classes in Today's last bullet: the gate derives only `coded()` and `code:` exactly.
- The Git panel's and settings' `sentence (detail)`: changing a working screen needs the design trio.
- The macOS updater's own failure text (`use-app-update.ts:327`, not `coded()`), and MCP error codes
  in approval rows from a tool's `isError` reply (agent-facing, decision `13cd18ec`).
- Model-facing results such as `tool_call_failed`: no person reads them.

## Acceptance criteria

1. **Before, captured.** Given today's `main` in the app harness with each rejection stubbed, when
   Apply, Show in Finder (four sites), a second turn and Build from code fail, a capture of each
   screen is attached to the pull request before any change.
2. **Gate complete.** Given `coded("planted-code", "")` in any non-test Rust file, the gate fails
   naming file and code; removed, it passes. It prints minted, translated and listed counts, and
   minted equals translated plus listed (the new contract test).
3. **List and catalogue honest.** The gate fails when a listed code is not minted, is also a
   `failures` key, or names a missing file; when a minted code lacks a key in en, ko, ja or zh; when
   a `failures` value holds `{`; when a `nativeErrors` namespace remains. The guards at
   `coded_error.rs:57` and `native-error.test.ts:89` are gone.
4. **One reader.** `request-too-large: 262144` gives that sentence and detail `262144`;
   `vault-path-missing: No such file or directory (os error 2)` gives `vault-path-missing`;
   `No such file or directory (os error 2)` gives `target-missing`; `made-up: x` and an English
   sentence give the fallback, never the input (`failure-code.test.ts`).
5. **Agent turn and Build from code.** Given `agent_turn` rejects `agent-turn-running` or
   `request-too-large: 262144`, the card's hint is that sentence, Details holds the rejection and
   `data-error-code` the code; `LocalCompileCard` shows `request-too-large`
   (`use-vault-agent.test.ts`, a compile-card model test).
6. **Apply.** Given held writes rejected `held-write-unknown`, `tools-refused: {…}`,
   `tools-timed-out: tools/call` and `tools-ended: the server ended`, no line of the card holds a
   code or detail; `callFailed` shows once for the first two; the last two show their own
   sentences and count under `approval.unconfirmed`, and the test fails if either appears under
   `callFailed` or `approval.failed`. In Rust, a start-phase timeout or closed output answers
   `tools-unavailable`, and the same after the `tools/call` line answers `tools-timed-out` or
   `tools-ended` (`vault_agent_tools.rs` tests; the card is an approval rendered test, allowed by
   `.claude/rules/testing.md`).
7. **Show in Finder.** Given each of the four sites' reveal rejects `reveal-failed: the file manager
   call panicked`, the toast holds the `reveal-failed` sentence and no part of the detail;
   `DeliverablesPage` now shows it (a unit test on the shared handler).
8. **Recovery, installed app, Korean.** Run out of sight: move a source file away after the list
   renders, press Show in Finder, read a Korean sentence with no English and no path; put the file
   back, press again, Finder shows it (installed-app walk).

## Risks

1. **A sentence written for one screen reads wrong on another**, now that 24 callers translate
   `code: detail` (`git-command-failed` on a save screen). Action in this slice: the pull request
   tables each own-sentence code against every screen that can show it (the 24 callers and the
   five wired sites), and the content-designer reads each sentence in place before merge. A
   sentence that promises "not written" for a sent request is the worst case: criterion 6.
2. **The list becomes the easy path.** Action in this slice: exact codes, three reader kinds, the
   stale/duplicate/missing-file checks, the own-sentence criterion quoted in the gate's message.
   Probe: listed count per release; growth without matching translated growth is the signal.
3. **False confidence**: a new `Err("English")` or snake_case code bypasses the gate. Probe: re-run
   the inventory scripts at the next release; a growing class moves its slice up.

## Later

1. Raw page sites (61) read the reader with a fallback; close the `t()` parameter allowance in
   `no-raw-error-copy.contract.test.ts`. Next: it ends raw English on every screen whatever Rust returns.
2. Kebab codes outside `coded()` (156, plus 143 enum arms) join the gate; next when Later 1 shows
   which reach a person.
3. snake_case codes (21, `gray_area.rs`, the source reader), renamed with their page literals.
4. English sentences (176) and pass-throughs (175), one spec per screen family, most-seen first.
5. Prose details in `coded()` (50), made machine facts; low value, they show only under Details.
6. Git panel and settings move the detail under Details; `nativeErrorMessage` is deleted. Design trio first.
7. Linux package update: first `package-download-busy`, whose toast today says the update could
   not be installed when nothing failed (a download is already running; reached only after a page
   reload during a download); it needs its own sentence and a new toast title, which is design
   work. Then `package-save-failed` (wrong step named) and the `package-names-taken` split.
8. `reveal-failed`'s missing-folder case answers `target-missing`; `tools-missing` splits from
   `tools-unavailable` if the reinstall step proves too vague.

## Owner question

None. The catalogue name, the fold and the list's place are decided above; each reverses by
renaming the namespace, restoring the parentheses, or moving the data file.

## Revisions

- 2026-12-21: first draft.
- 2026-12-21: lead's revision. The own-sentence criterion adds "the screen's sentence would be
  false"; after-send failures mint `tools-ended` (with `tools-timed-out`, own sentences saying
  "not confirmed"); start-phase failures mint `tools-unavailable`; sentences must be true on every
  screen; the approval outcome counts unconfirmed writes apart; six own sentences, 17 listed;
  content-designer dissent recorded; `package-download-busy` heads Later 7.
- 2026-12-21: lead's corrections after the content-designer's final strings. Copy carries the
  English strings; `library.sources.revealFailed` gains no remedy the source does not support;
  `agent-turn-running` is raised for the same window, not another; `update-key-unreadable` leaves
  with pull request #4853.
- 2026-12-21: the two approval count lines only count; neither says where the reason is.
- 2026-12-21: `update-key-unreadable` left the source with pull request #4853, so 16 codes are
  listed; the gate's stale-entry check caught the list entry when `main` was merged.
- 2026-12-21: review fix round. "Unconfirmed" is the default on the approval card; the gate
  resolves constants, `&'static str` functions and named run-time codes, which surfaced 76 codes
  it had not seen: 178 minted, 91 translated, 87 listed (two families, `embed-*` 34 and
  `organization-hand-*` 26). `git-timeout` and the hand form's `halfWritten` gain sentences;
  every reveal command mints `reveal-failed`.
- 2026-12-21: a settled approval card puts its outcome at the top and marks each failed row with a state word; callFailed loses its subject, shown once under a plural count.
