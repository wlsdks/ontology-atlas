---
title: "Failure sentences on every screen: the raw page sites, and the gate that keeps them closed"
doc_type: spec
status: current
area: desktop
date: 2026-12-22
decisions: []
---

# Failure sentences on every screen: the raw page sites, and the gate that keeps them closed

**In one minute.** This is Later 1 of [the failure-sentence spec](2026-12-21-failure-sentences.md).
Thirty-nine places still print a thrown message, a machine code or another program's English in the
page. After this change each shows one sentence of its own in the reader's language, and the machine
text sits under a closed Details fold, or in the app log where a toast has no fold. Slice 1 repairs
scheduled runs, agent setup and the document reader; slice 2 the other files nobody else is editing;
slice 3 the files other work is changing now, and it closes the gate that let these places pass.

## Person and moment

- **Who.** The core person (decision `1c8b10e1`): a developer who hands changes to Claude Code or
  Codex, in the installed app; judged also for a non-developer, who has never seen `os error 2`.
- **Moment.** They open Automations after a night of scheduled runs, or install an agent for the
  first time, and something stopped. First worry: did it touch my files. Second: what do I press.
- **Remembered for.** When Atlas stops, it says in your language what happened and what to do next.
- **Two people.** A first-time person reads the sentence. A daily developer opens Details for the
  code, npm's line or Git's own words, still whole.
- **Observed.** Nothing. The inventory is static reading; no failure was triggered and no frequency
  is known, so "what people meet most" below is reasoned from reach. Criterion 1 captures it.

## Today

No policy brief was read, and the ontology tools did not start. `pnpm decisions:find` found no
record for "raw error copy", "failure sentence" or "details fold". Binding: `docs/DECISIONS.md:2876`
(one human sentence plus a next step; the rest folded) and the parent spec's settled reader, fold,
own-sentence criterion and "not confirmed" wording.

**Method.** A TypeScript-parser script read 2,935 non-test files in `src/` at `f0f1c60cf6`: 681 catch
clauses and rejection handlers, 105 statements that turn a caught failure into text. Each was then
followed by hand to a screen. A *site* is a source line that hands raw text to a person outside
Details. Fifty-three handlers match a code literally; only the fix start, the experiments read and
agent setup let that text through to the page. The older count of 61 lost its working files, so the
gap cannot be reconciled row by row; repairs merged since and this narrower definition both cut it.

| Screen | Sites (39) | What a person reads |
|---|---|---|
| Automations | 7: `src/widgets/round-ledger/ui/RoundsLedger.tsx:290`; in `src/views/automations/ui/`: `AutomationRunHistory.tsx:52`, `RecheckRunDetails.tsx:39`, `:45`, `:50`, `:133`, `map-check/use-map-check-sentences.ts:58` | the thrown message or Git's stderr; `:50` prints it with no sentence at all |
| Agent setup card | 2: `src/features/agent-setup/ui/AgentSetupCard.tsx:96`, `:205` | npm's line or a code |
| Documents | 4: `src/widgets/docs-vault/ui/DocsVaultViewer.tsx:239`; in `src/views/docs-vault/`: `model/use-doc-write-actions.ts:164`, `ui/doc-actions/NewDocKindDialog.tsx:39`, `ui/DocsVaultPage.tsx:359` | the operating system's or Rust's English |
| Library | 5: in `src/views/library/`: `ui/compile/LocalCompileCard.tsx:135`, `model/reader/use-wiki-template-problems.ts:73`, `model/sources/use-compile-sender.ts:42`, `model/turns/use-library-turns.ts:523`, `:546` | the model runner's words; a thrown message |
| Organization | 11: `src/views/organization-today/model/use-keep-note.ts:44`, `:68`; `src/views/organization/ui/OrganizationPage.tsx:650`, `ui/deliverables/DeliverableList.tsx:160`; `src/views/organization-flow/ui/FlowPage.tsx:132`; `src/views/organization-measures/`: `ui/MeasuresPage.tsx:185`, `ui/AddValueDialog.tsx:118`, `ui/SetTargetDialog.tsx:114`, `model/use-add-value.ts:82`; `src/views/organization-map/`: `ui/HandRefusalText.tsx:45`, `model/use-hand-writes.ts:66` | a thrown message, or "Code: …" with the whole refusal |
| Harness experiments | 2: `src/views/architecture/ui/experiments/HarnessExperimentsView.tsx:370`, `:400` | a code or thrown message in brackets |
| Merged | 2: `src/views/change-briefing/ui/recheck/NoticeLine.tsx:13`, `:14` | Git's stderr, or `gone` |
| Agents, Settings | 5: `src/views/agents/ui/mcp/FolderServer.tsx:87`; in `src/widgets/app-settings-menu/ui/`: `agent-setup/VaultAgentSetupPanel.tsx:109`, `:185`, `model-connections/KeyRow.tsx:129`, `model-connections/LocalCaption.tsx:35` | "Rebuild with `pnpm mcp:build-binary`" (`src-tauri/src/agent_setup.rs:99`); a bare provider code |
| Map, Workarounds | 1: `src/widgets/workarounds-lens/ui/FixArea.tsx:105` | `worktree-failed`, `no-repository`, `agent-exited` |

**Which a person really meets**, by reach, not measured:

- *Likely.* A failed scheduled run: it happens unattended and its raw text is stored in the ledger
  (`src/views/library/lib/rounds/round-pass-entry.ts:76`), so it is read again on each visit. An
  agent install, since it needs the network and runs npm. A document an agent moved while it was
  open. A commit a hook refuses.
- *Occasional.* A folder with no write permission; a runner that is off.
- *Practically unreachable.* The four "could not start the agent" lines: the start they wrap does
  not throw, only building its brief could. `NewDocKindDialog.tsx:39`: its caller already catches
  the failed write.

**Found on the way.**

- `LocalCompileCard.tsx:131` calls its message without the `{reason}` it needs
  (`messages/en/library.json:809`). Formatted with the repository's use-intl, it prints the literal
  text `{reason}`.
- `use-keep-note.ts:44`: a failed Undo says "The note was not kept", though the note is still there.
- `TopologyInspectorSurfaces.tsx:269-277` holds an "Error" banner whose value is always null
  (`use-projects.ts`). It is dead and not counted.
- Four sentences claim more than the code proves; see the table under Decisions.
- `failures.permission-denied` says "refused the write, so nothing changed", which is false on a
  screen that was only reading.
- The reader also matches operating-system wording in any text
  (`src/shared/lib/failures/failure-code.ts:31-53`). Git's `Unable to create '.git/index.lock': File
  exists` therefore reads as `already-exists`: "A file of that name is already there".

**How they pass the gate.** `tests/contract/copy/no-raw-error-copy.contract.test.ts` permits a raw
value inside any translator call (`inDeveloperPosition`), also through one `const`. It does not see
`String(error)`, the shared formatters, or a value carried through state, and its own messages
recommend `t('key', { detail })`.

## Patterns that already worked

1. **Atlas's own repaired screens.** `AnalysisWorkbench.tsx:140-146` shows the sentence, then a
   closed fold with the raw text. It works because one screen serves both readers. Borrow it whole.
2. **The parent spec's list of codes read elsewhere**
   (`tests/contract/messages/coded-failures-read-elsewhere.json`): an exemption names its reader and
   fails when stale. Its limit is that a list grows by being easy; so rows carry a reason and count.
3. **Taint tracking in security linters** (general knowledge, not checked against a source): mark a
   value where it is born, not where it is printed, so renaming it hides nothing. It fails by false
   alarms when every flow is followed; Atlas follows only the conversion and the `t()` argument.

## Problem and alternatives

Each screen converts an error to text by itself, and the gate accepts the result once it is wrapped
in a sentence. So a new screen repeats the pattern and passes. Ranked by hurt times reach: runs,
agent setup, the document reader, Organization writes, then the rest.

| Option | Value | Cost | Verdict |
|---|---|---|---|
| A. Status quo | none; each new screen can add one | none | lost |
| B. Translate the messages in Rust first | right only for texts we own; npm, Git and runners stay English | 351 texts (parent, Later 4) | lost |
| C. Delete `{reason}` from the strings only | removes the English in a day | the daily developer loses the cause; false claims stay | lost |
| D. **Sentence per site, raw text under Details, gate at the origin** | no raw text whatever Rust returns; cause kept | 39 sites, 3 slices | **chosen** |

**Decisions.** Criteria, in order: true; tells the person what to press; keeps the cause one press
away; adds the fewest words.

- **Two kinds of failure.** Where Atlas itself touched a file, the reader works as settled: a known
  code, then operating-system wording, then the screen's sentence. Where the text is another
  program's (Git, npm, an agent, a model runner) or a stored run line, a known code still wins but
  operating-system wording is not matched; the screen's sentence shows. The reader needs this as an
  explicit choice at the call.
- **Old run lines** are read when shown, not only when written, so last week's failure is repaired.
- **`permission-denied` changes**, by the parent's rule that a sentence is true on every screen.
- **"Code: …" moves under Details.** It was put there so a report carries it; it still does.
- **A toast shows the sentence only**; its raw text goes to the app log.
- **The dead banner is deleted**, not translated.
- **An undo that did nothing gets its own sentence.** `gone` and `nothing` reach `undoRefused` today
  (`recheck-settle.ts:109`). After `nothing` the document was changed later, so advice to restore the
  earlier version would discard those edits. Slice 3 gives each a sentence taken from what the code
  proves, and the advice to restore stays only where the mark may still stand.

| Claim today | What the code shows | Sentence becomes |
|---|---|---|
| "No document was changed" (recheck undo) | a later path can fail after earlier documents were written (`src-tauri/src/git/recheck.rs:930-1012`), and any rejection is shown as this | not confirmed |
| "Nothing in the folder changed" (agent files) | files are written one after another (`vault-sidecars.ts:311-351`) | may be partly written; existing files are kept, which create-only writing proves |
| "Atlas removed what it had added" (install) | removal failures are ignored (`src-tauri/src/acp/install/setup/run.rs:323-356`) | claim dropped |
| "The new worktree … was removed" (fix) | clean-up is best effort (`src-tauri/src/workarounds/fix_worktree.rs:146-196`) | claim dropped |
| "nothing was written" (hand form) | proven: writes are taken back, and a failed take-back has its own code (`src-tauri/src/organization/hand.rs:156-171`) | kept |

## Flow

1. When a failed run is shown, Atlas shows its sentence and, if the ledger kept a text, a closed
   Details under it; Run now stays where it is.
2. When a recheck's commit is refused, Atlas says the change was not committed, how many documents it
   put back and where the new text is; with nothing put back it asks the person to check in Git.
3. When undoing a run fails, Atlas says the undo is not confirmed, then the skipped documents as today.
4. When an install or a removal of an agent stops, the card shows its sentence, Try again and Details.
5. When a document cannot be read, the reader shows "Failed to load document", the catalogue's
   sentence if the failure is a known one, and Details.
6. When a note, a new document or a hand edit is refused, Atlas shows the sentence and keeps what the
   person typed.
7. When a page of the organization folder or the experiments cannot be read, Atlas shows its
   sentence and Details; an older list stays, with the time it was read.
8. When a failure arrives with no text at all, Atlas shows the sentence and no Details fold.
9. When an unknown code or English text arrives, Atlas shows the screen's sentence, never the input.

## States

Every web cell is `Out of scope — the website opens no folder and runs no app command`.

| State | Web | macOS app |
|---|---|---|
| Run failed | Out of scope — as above | `automations.failedError` or `library.rounds.ledger.failedError`; Details; Run now |
| Map check: Git gave no result | Out of scope — as above | `automations.mapCheck.failed.git`; Details; Open Git, Run now |
| Commit refused, documents put back | Out of scope — as above | `automations.recheck.commitRefused`; Details; run again |
| Commit refused, nothing put back or no copy kept | Out of scope — as above | `automations.recheck.commitRefusedUnrestored`; Details; check in Git |
| Schedule held after a refusal | Out of scope — as above | `automations.recheck.heldRefused`; Details; Run now |
| **May or may not be written**: run undo | Out of scope — as above | `automations.recheck.undo.failed`; Details; check in Git, Undo again |
| **May or may not be written**: Still true, its Undo | Out of scope — as above | `changeBriefing.recheck.refused`, `.undoRefused`; Details; check in Git |
| **May be partly written**: agent files | Out of scope — as above | `docsVault.agentSetup.writeFailed`; Details; press again |
| **May still be there**: note undo | Out of scope — as above | Toast `organization.today.field.undoFailed`; look in the sources folder |
| Install or removal stopped | Out of scope — as above | `agentSetup.error.installFailed`, `agentSetup.remove.failed`; Details; Try again |
| Document not readable | Out of scope — as above | `vaultWidgets.viewer.loadFailed` and a `failures` sentence if known; Details |
| Folder or list not readable | Out of scope — as above | `organization.readFailed`, `organization.deliverables.listFailed`, `docsVault.vaultStatus.errorBanner`, `harnessExperiments.error.none`; Details; read or choose again |
| Partial: older experiments list kept | Out of scope — as above | `harnessExperiments.error.kept` with the time; Details |
| Loading, empty, long task | Out of scope — as above | Out of scope — unchanged; this change starts after a failure |

## Copy

Rule: the parent's. Details reuses `acpChat.trouble.details`, so no new label. **Korean:**
`.claude/rules/documentation.md` keeps Hangul out of specs, so the exact ko strings go straight into
`messages/ko/` with the slice that uses them; they were handed over with this spec. ja and zh ship in
the same change; the content-designer reads all four. `*` marks a new key.

| Key | English |
|---|---|
| `failures.permission-denied` | Access to this file or folder was refused. Check that your account can open and change it, and on a Mac also allow Ontology Atlas in System Settings, under Privacy & Security. Then try again. |
| `automations.failedError`, `library.rounds.ledger.failedError` | This run stopped on an error. Run it again; if it stops again, open Details to see the error. |
| `automations.mapCheck.failed.git` | The comparison with Git did not finish, so this check does not count. Open Git to see its state, then press Run now. |
| `automations.recheck.commitRefused` | This run's change was not committed. Atlas put {count, plural, one {# document} other {# documents}} back as before this run and kept the new text in {copy}. Fix what stopped the commit, then run it again. |
| `automations.recheck.commitRefusedUnrestored` * | This run's change was not committed. Check the documents in Git and fix what stopped the commit, then run it again. |
| `automations.recheck.heldRefused` | Not run: this schedule's last change could not be committed. Fix what stopped the commit, then press Run now. The schedule runs by the clock again once a run commits. |
| `automations.recheck.undo.failed` | The undo is not confirmed: some documents may already hold their earlier text. Check them in Git, then undo again if any still need it. |
| `agentSetup.error.installFailed` | Claude could not be set up. Press Try again. |
| `agentSetup.remove.failed` | Could not remove everything. What is left stays in the app's folder; try again. |
| `library.wiki.compileFailed` | Could not start the agent. Try again. |
| `library.localCompile.refreshFailed` | The folder could not be reloaded. Check the saved files before trying again. |
| `harnessExperiments.error.none` | docs/experiments could not be read. Press Read it again. |
| `harnessExperiments.error.kept` | docs/experiments could not be read this time. The list below is from {time}. |
| `organization.today.field.failed` | Could not save the note. Your text is still in the box; try again. |
| `organization.today.field.undoFailed` * | Could not take the note back. It may still be in the sources/notes folder; check there. |
| `docsVault.dialog.createFailed` | Could not create the document. Check the document list, then try again. |
| `docsVault.vaultStatus.errorBanner` | The folder could not be read. Choose it again, or choose another folder. |
| `docsVault.agentSetup.writeFailed` | Some of these files may not have been written: {files}. Check that you are allowed to write to this folder, then press Create the missing connection files again. Files already there are kept as they are. |
| `docsVault.agentSetup.serverMissingReason` | This app's MCP server file is missing or could not be prepared, so there is nothing to connect an agent to. Installing the app again usually fixes it. |
| `changeBriefing.recheck.refused` | The “still true” mark was not committed. Check the document in Git and fix what stopped the commit, then press Still true again. |
| `changeBriefing.recheck.undoRefused` | The undo is not confirmed. Check the document in Git; if the “still true” mark is still there, restore the version from before it in the document's history. |
| `agents.models.verifyFailed` | Could not check this connection. Try again. |
| `topology.workarounds.result.startFailed` | {agent} could not begin the fix. Open Agent setup to check it, then start the fix again. |
| `topology.workarounds.result.worktreeFailed` * | Atlas could not make a worktree for this fix, so {agent} was not started. Open Git to check this folder's repository, then start the fix again. |

Unchanged and reused: `organization.readFailed`, `organization.deliverables.listFailed`, the hand
form's sentences, `library.localCompile.runnerSaid` (now inside Details), and any `failures` sentence.
Deleted: `docsVault.agentSetup.writeFailedNoDetail`, `organization.map.hand.codeLabel`.

## Edge cases

- **Zero:** nothing failed, no screen changes. **One:** as Flow. **Many:** each failed run keeps one
  folded Details; the largest failed count in a real ledger is unknown.
- **Long raw text:** a run's Git text is already cut to three lines (`recheck.rs:661-670`); npm's is
  not known to be. Details wraps and keeps the button above it.
- **First run:** the install card is the only site before a folder is open.
- **Hangul:** a Korean file name stays inside Details, or in `{files}` and `{copy}`, never in a reason.
- **Moved folder:** `vault-path-missing` or `target-missing`, both translated.
- **Two edits at once:** a changed note or document keeps its own sentence, as today.
- **Offline:** the install has its own offline sentence; a stored run shows its line without a network.

## Out of scope

- The Git panel, `BriefingRepositoryStage.tsx:84,99`, and the Settings lines that print `sentence
  (detail)` (`KeyRow.tsx:212`, `KeyDraftForm.tsx:51`, `JevRow.tsx:135`, `JevCheck.tsx:157`): Later 6.
- The narrative dialog (`BriefingNarrative.tsx:335`): raw text appears only after a press asking for it.
- New Rust codes: this change must hold whatever Rust returns.

## Slices

Disjoint files; each lands alone. Only slice 3 waits.

1. **Runs, setup, document reader (10 sites, plus the broken Library line).** The three Automations
   files and `RoundsLedger.tsx`; `AgentSetupCard.tsx` and `src/features/agent-setup/model/`;
   `DocsVaultViewer.tsx`; `src/shared/lib/failures/` (the choice for another program's text); one
   shared fold taken from `AnalysisWorkbench.tsx`. Messages: `automations`, `agentSetup`, `library`,
   `failures`. Changing `library` here also takes the raw text out of the four "could not start" lines.
2. **Free files (12 sites).** The four Library files, `HarnessExperimentsView.tsx`,
   `HandRefusalText.tsx`, `AddValueDialog.tsx`, `SetTargetDialog.tsx`, `use-add-value.ts`,
   `DeliverableList.tsx`. Messages: `harnessExperiments`.
3. **Files other work is changing, then the gate (17 sites).** Everything left in the inventory, the
   dead banner, and the contract test. Messages: `organization`, `docsVault`, `changeBriefing`,
   `agents`, `topology`. It starts after `integration/second-use-walk-2026-12-22` lands: on
   2026-12-22 that branch and its parts changed these files or their message files, the contract test
   included. The Monitor and Git screen branches touch no counted site.

Three files slice 1 shares with live branches, on other lines: `automations.json` (the same branch),
`failures.json` (`feat/git-commit-words` adds a key) and the export list `src/shared/ui/index.ts` (the
Git screen branch), if the shared fold is exported there.

## The closed gate

Built with `/gate-probe`, in the existing contract test.

- **Refuses.** (1) A caught failure turned into text anywhere but the shared reader, unless a listed
  row gives path, exact count and reason (matching, the app log, Details). (2) A `t()` value named
  `reason`, `detail`, `message`, `error` or `cause` that is not a translator call, the reader's
  sentence, or a listed row. The translator-argument allowance is deleted, also through a `const`.
- **Planted red:** `t('x', { reason: error.message })`; the same through a `const`; `t('banner',
  { message: v.errorMessage })`; `t('x', { reason: String(error) })`; `t('x', { m:
  nativeErrorMessage(e, l) })`; `t('x', { detail: result.detail })`; a catch that stores
  `String(error)` in state; a listed row whose count is wrong or whose file is gone.
- **Planted green:** the reader's sentence with a `t()` fallback; raw text inside the shared fold;
  `data-*`; `console`; `t('heldGit', { reason: gitHold(x) })`.
- **Cannot see:** raw text that crosses the bridge as a field with another name. Later 2 covers it.

## Acceptance criteria

1. **Before, captured.** Given today's `main` in the app harness, when a run fails, an install stops
   and an open document is gone, a dark-mode capture of each is attached to slice 1's pull request.
2. **Runs.** Given ledger lines written before this change with a thrown message, a refused commit
   (with and without documents put back) and a refused undo, when Automations shows them, no visible
   line holds the raw text, Details holds it whole, and undo reads "not confirmed" (model tests beside
   `use-map-check-sentences.ts` and `RecheckRunDetails.tsx`; an after capture).
3. **Another program's text.** Given `Unable to create '.git/index.lock': File exists`, a site for
   Git's text shows its own sentence, not `already-exists`; `git-timeout: x` shows `git-timeout`; a
   file read refused by permission shows a sentence without "nothing changed" (`failure-code.test.ts`).
4. **Setup and reader.** Given `npm error code E404`, `plan-mismatch` and `remove-failed: x`, the card
   shows the two sentences, claims no removal, and folds the text; given `os error 2`, the document
   reader shows `target-missing` (`agent-setup.test.ts` and a viewer model test).
5. **Notes and forms.** Given a refused note, the typed text stays and the toast has no raw text;
   given a refused note Undo, `undoFailed` shows, not `failed` (a `use-keep-note` test).
6. **Gate.** Each planted red case fails naming file and line, each green one passes, and the repository
   passes with 0 unlisted sites (`no-raw-error-copy.contract.test.ts`, `/gate-probe` output attached).
7. **Four languages.** Every changed key exists in en, ko, ja and zh, and none keeps `{reason}`,
   `{detail}` or `{message}` for a failure (the message contracts and criterion 6's second rule).
8. **Recovery, installed app, Korean.** Out of sight, on a copy folder with a commit hook that
   refuses: run a recheck, read a Korean sentence with no English outside Details, remove the hook,
   press Run now, and the run commits (installed-app walk).

## Risks

1. **The sentence is true and useless**: "Fix what stopped it" with the cause folded. Action in slice
   1: Details sits directly under the sentence; the walk asks whether the cause was found in one press.
2. **The gate's list becomes the easy path.** Action in slice 3: exact counts and stale-row failure.
   Probe: the row count per release; growth without a new reason is the signal.
3. **Slice 3 waits too long** and the allowance breeds new sites. Probe: if the walk branch has not
   landed when slice 2 merges, close the gate at once with the 17 sites as listed rows.

## Later

Later 2 to 8 of the parent spec stay as they are and in that order: 2, kebab codes outside `coded()`
(now the way to see raw fields the gate cannot); 3, snake_case codes; 4, English sentences and
pass-throughs in Rust; 5, prose details; 6, the Git panel's and Settings' brackets, design trio first;
7, the Linux package update; 8, the reveal and tools splits. New, after 6: name a refusing Git hook in
the sentence itself; next if criterion 8's reader cannot tell what refused.

## Owner question

None. Reversible choices: the reader's explicit choice, the reworded `permission-denied`, and the
folded "Code: …" each revert in one file.

## Revisions

- 2026-12-22: first draft.
- 2026-12-22: the content-designer settled all 25 keys in four languages. `permission-denied` is true
  on every system; `failedError` points to Details instead of reopening the folder, which nothing in
  the code shows to help; a held schedule no longer says that a schedule commits; `startFailed` serves
  `agent-exited` only. The lead split the undo answers `gone` and `nothing` from `undoRefused`.
- 2026-12-22: slices 1 and 2 are built. `HarnessExperimentsView.tsx` (2 sites) and the
  `harnessExperiments` messages moved to slice 3, because another live worktree is editing that file.
  A refused commit always keeps its own sentence, also for a known code: a catalogue sentence hid
  where the new text was kept. The same holds wherever the screen's sentence says where work is.
