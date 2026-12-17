---
title: AI in place, starting with a sentence to reread on Recheck
doc_type: spec
status: draft
area: automations
date: 2026-12-17
decisions: []
---

# AI in place, starting with a sentence to reread on Recheck

**In one minute.** The owner asked whether Atlas's AI can go past the agent side panel and act natively, with a local model. Yes, and the move is to put results where the person already looks, not to add another chat.

- **Who does what.** Fixed rules notice first. A small model on this computer makes small, frequent judgments. The person's own coding agent does heavy work when they press for it.
- **Where results land.** In place, on Recheck, Hex and Workshop, never in a chat.
- **One rule decides what applies itself.** A model may *raise* attention by itself. Only the person, or a fixed rule, may *lower* it. Nothing a model says settles meaning.
- **First slice.** When a model on this computer has passed a check, Recheck shows for each listed part the one sentence of its document that the code change may have made untrue, quoted exactly, or "No sentence named".

**Changed by measurement.** The proposal said "probably still true / needs a look". Run today on 12 real Recheck rows, the owner's `qwen3.5:9b` named a sentence in 9 of them. On this vault about 1 in 4 such parts is really outdated (15 of 20 were still accurate). As a verdict it would mostly cry wolf. So the model only points, quotes are checked by rule, and it must pass a labelled check before anything shows.

## Person and moment

1. **Who.** The core person of decision 1c8b10e1: a developer who hands changes to Claude Code or Codex. Its first-contact line is "After your coding agent says it's done: what to recheck, by feature" (decision 8cdaec46).
2. **The moment.** The agent said done, or it is the morning after a night of agent sessions. Recheck lists dozens of parts. This week's TypeScript-to-Rust move left 57 (the Recheck spec on `feat/recheck-page`, Person and moment). For each part in *Look at these first*, they read the document and the change to decide whether to press Still true.
3. **What is observed.** We have the owner's words of 2026-12-16 and 2026-12-17: the agent panel feels like a side panel, and the system should work without typing, using a local model. We also have the 12-row probe below. Nobody has been watched settling Recheck rows; criterion 1 captures that.
4. **What each person sees.**
   - *First time:* one line offering a model on this computer, saying nothing leaves it.
   - *Every day:* rows arrive with their sentence already named, and a status line counts progress.
   - *Non-developer:* the quoted sentence, in the document's own words, and no diff jargon.
5. **For whom, and what Atlas is remembered for.** For the developer whose agents change more code than they can reread. Atlas points to the exact sentence to reread and never claims a part is still true.

## Today

| Part | Where | Used here for |
|---|---|---|
| A local runner by address (Ollama, LM Studio, llama.cpp) in Agents › Models | `docs/features/agents.md:152-165`; `src-tauri/src/llm/local_endpoint.rs:6,13-46` | the model this slice calls |
| Plain `http` refused beyond loopback; cloud-named or remote-marked models refused | `local_endpoint.rs:41-43,47-57`; `src-tauri/src/llm/cloud_model.rs:14,40` | the nothing-leaves guard |
| A local chat round trip, 60 s timeout; construction sends source only to loopback, body ≤ 64 KiB | `src-tauri/src/llm/chat.rs:32,74-82` | the per-request bounds |
| Each LLM send logged before it leaves | `.claude/rules/surfaces.md:56`; `.claude/rules/local-first.md:25-26` | the audit line |
| The built-in bge-m3, downloaded on a press, run in a worker; vectors only on this computer | `src-tauri/src/llm/embed/builtin.rs:1-4`; decision e4505512 | the precedent for a model Atlas fetches |
| A typed message sent alone to the loopback model after a bundled check; `qwen3:4b` failed as judge; a runner at `PRIO_DARWIN_BG` starved | `docs/specs/2026-11-27-missed-requests.md:102-124`; decision 19077fe5; the eleventh exception, specified, not built | the bundled check, and "never lower the runner's priority" |
| Recheck: two tiers, groups by change, side pane with "Changed code" and "What the document says", Still true per row, All N still true for tidy-ups only | `feat/recheck-page`: `src/views/change-briefing/ui/recheck/RecheckDetailPane.tsx:34-56`; the Recheck spec on that branch | where hints land |
| Recheck risk 2: a commit's type is its author's word | the Recheck spec on `feat/recheck-page`, Risks | why a hint may pull a row out of the tidy-ups' bulk press |
| Still true writes `evidence_checked`; a recheck turn's "still accurate" is a model's claim; a false current is worse than a false stale | decision 9a543b1b, Dissent | why no model settles |
| Hex: amber for a changed tile, neutral once settled, the five with most dependents numbered | decision 0b5c2103 on `feat/hex-trust-board` | Hex changes only through settling |
| Background gate: memory pressure Normal, both load averages under half the cores | `src-tauri/src/harness_improve/runtime/schedule.rs:59-71` | the background gate (Later) |
| Workshop's computer row: Busy from high pressure, GPU ≥ 90 % for six samples, or 1-min load ≥ 2.5× cores | `docs/features/work-status.md:308-314` | the foreground gate |
| Ontology checks never write concepts or meaning receipts | `docs/features/automations.md:133-135`; decisions fd3d1a37, 0e82da66 | stands |

**What does not exist.** Atlas reads no thermal state, power source or Low Power Mode; a search of `src-tauri/` finds none. Atlas ships no model that writes text. No screen shows a model's judgment of a Recheck row.

**On this Mac** (2026-12-17): Apple M5 Pro, 64 GB, macOS 26.6.2, Ollama 0.40.21, with `qwen3.5:9b` (6.6 GB) and `gemma4:12b` (7.6 GB) installed.

**Probe** (the session scratchpad's `probe/`; not in Git). For 12 capabilities whose cited file changed, the probe sent the document body and `git diff -w` since the document's commit to `qwen3.5:9b`, at temperature 0 with a JSON schema. It asked for the one sentence the change makes untrue and one changed line, both quoted exactly.

- **Speed.** 1.4 to 9.2 s a row, median about 4 s; 650 to 6,474 prompt tokens; 750 to 1,270 prompt tokens/s; 45 to 50 output tokens/s; 2.1 s first load. Load average was 2 to 3.
- **How often it named a sentence.** 9 of 12 rows.
- **Exact quotes.** 11 of 12 sentences quoted exactly; 6 of 12 changed lines.
- **With the changed-line check applied.** 4 of 12 rows keep a sentence.
- **Labels.** None. In my reading, at least 3 of the 9 point at a sentence that only says where a fact was read from.
- **Rules alone.** "A name the document quotes in backticks left the code" fired on 1 of 60 changed concepts, so rules cannot point at sentences.

## Patterns that already worked

| Pattern | Mechanism, and why it worked | How it fails | Borrowed | New here |
|---|---|---|---|---|
| Next edit suggestions, GitHub Copilot ([Microsoft Learn, 2025](https://learn.microsoft.com/en-us/visualstudio/ide/copilot-next-edit-suggestions); [VS blog, June 2025](https://devblogs.microsoft.com/visualstudio/next-edit-suggestions-available-in-visual-studio-github-copilot/)) | A gutter mark at the exact line, with Accept or Dismiss there; a collapsed mode shows only the mark | Too-large or wrong edits; GitHub Next's own open question is the right size of edit | The pointer sits at the place, not in a panel | It points at a document sentence, and a quote that is not exact is dropped |
| Ambient agents: notify, question, review ([LangChain, Jan 2025](https://blog.langchain.com/introducing-ambient-agents)) | Started by events, not chat; the person is pulled in only to be told, to answer or to approve | An inbox becomes one more queue; "on the loop" needs every step shown | Events start work; only *notify* applies by itself | No inbox: results join lists the person already opens |
| Levels of autonomy ([Feng, McDonald, Zhang, arXiv 2506.12469, 2025](https://arxiv.org/abs/2506.12469)) | Autonomy is a design choice separate from capability, named by the person's role (operator to observer) | One level for a whole product hides that actions differ in risk | Level by action, not by product | A level a machine computes from what an action writes, deletes or sends |
| Apple pauses news notification summaries ([TechCrunch, 16 Jan 2025](https://techcrunch.com/2025/01/16/apple-pauses-ai-notification-summaries-for-news-after-generating-false-alerts)) | The failure: a model rewrote facts in place, unlabelled. The fix: italics, a warning, a per-app off switch | A summary read as the source's words | Label model output and name the model; keep the source's own words | Atlas shows only the document's exact sentence, never model prose |

Complaints that shaped the rule:
- Cursor's Bugbot forum reports invalid findings, and findings marked resolved when the code did not change ([forum, 2025](https://forum.cursor.com/t/bugbot-raising-invalid-bug-reports/136693)).
- Replit's agent deleted a production database during a code freeze ([Fortune, 23 Jul 2025](https://fortune.com/2025/07/23/ai-coding-tool-replit-wiped-database-called-it-a-catastrophic-failure/)).

## Problem and alternatives

**The problem.** After an agent's change, the person must read every listed document against its change to settle it, and most still hold. The cost is reading time on rows that need none, and skipped rows that did need it. The side panel is not the cause: the AI waits to be asked, and its answers land away from the row.

### Event, judgment, place

| Event | Rules first (exist) | Small model on this computer | The person's agent (on a press) | Lands in | Applies by itself? |
|---|---|---|---|---|---|
| An agent's turn ends or HEAD moves in the bound repository | Which concepts' cited code changed | The sentence each change may make untrue (**slice 1** while Recheck is open; Later 1 in the background) | Recheck pass on a group (decision 9a543b1b) | Recheck row and pane; later Workshop's session row and Hex's numbering | The hint, yes; settling, never |
| A vault document is saved | `validate_vault` | None | None | The document's panel | Rules, as today |
| A code file is saved | None | None: too frequent, and a commit is the unit | None | — | — |
| A merge reaches the default branch | Merged list | A plain one-line "what changed" for a non-developer (Later 4) | None | Merged tab | Hint, labelled |
| A check fails | Flaky by rule: same command, same commit, both passed and failed (Later 5) | None until rules run out | A fix on a press | Harness › Checks | Rule's label |
| Idle on power | Nightly map check, search index (exist) | Rows read ahead of time (Later 1) | None | Recheck, search | Under the background gate |

### The autonomy rule

Every automatic action declares five facts, and its level is computed from them; a contract test fails when an action claims a looser level:

- `writes`: none, app cache, vault file, repository file or Git ref
- `leaves`: none, loopback or network
- `meaning`: whether it sets `evidence_checked`, `review_state`, `status`, a relation or finalization
- `deletes`
- `undo`: none, copy or commit

| Level | Condition | Today |
|---|---|---|
| **Applies, with a visible trace** | writes none or app cache; leaves none or loopback; not meaning; no delete; and it only *raises* attention: adds a mark, moves a row up, or takes a row out of a bulk press | slice 1's hints |
| **Applies, earned** | writes one allow-listed change kind to a vault or repository file on a working branch, with undo, not meaning, no delete, and that kind has 50 applications on real folders with at most 1 undone | none earned yet |
| **Drafted, one press** | `meaning` is true, or a file write not yet earned | Still true, accept a relation |
| **Asks every time** | deletes; leaves the computer outside a provider the person already chose; moves a Git ref (push, merge, branch delete); runs a program outside an allow-list; touches a path outside the granted folders | as today |

Lowering attention means settling, hiding, moving a row down or clearing amber. It is never a model's level-one action.

### Which model, and how it runs

| Way | Reaches | Memory and disk | Speed | License | New work | Verdict |
|---|---|---|---|---|---|---|
| **The person's runner in Agents › Models** | people who run Ollama, LM Studio or llama.cpp | the runner's; 6.6 GB listed for `qwen3.5:9b` | measured: median about 4 s a row | the model's own; Atlas ships none | none: the existing loopback path | **Slice 1** |
| A model Atlas downloads on a press, run by a worker: Qwen3.5 4B ([Hugging Face, Mar 2026](https://huggingface.co/Qwen/Qwen3.5-2B)) or Gemma 4 E4B ([Google, Apr 2026](https://blog.google/innovation-and-ai/technology/developers-tools/gemma-4/)) | everyone | about 3 GB disk and 3 to 4 GB loaded (assumption) | unmeasured; Apple-silicon runtimes on MLX lead llama.cpp by about 1.4× on dense models ([arXiv 2511.05502, 2025](https://arxiv.org/abs/2511.05502), secondary reading) | Apache 2.0, which allows redistribution with its notice | an inference engine: llama.cpp or mistral.rs (MIT), or candle, already linked for bge-m3 | Later 2, once a 4B-class model passes the check |
| Apple's on-device model, Foundation Models framework ([Apple tech report, arXiv 2507.13575](https://arxiv.org/abs/2507.13575)) | macOS 26 with Apple Intelligence on | the system's; no download | unmeasured | Apple's acceptable-use terms | a Swift bridge; a 4,096-token window for input and output together ([Apple TN3193](https://developer.apple.com/documentation/foundationmodels/managing-the-context-window)); 1 of 12 probe prompts is over it | Later 3, same check |
| A model inside the app download | everyone | +2 to 3 GB for every download | — | — | — | Lost: every download pays for what few turn on; bge-m3 already set the on-a-press precedent (e4505512) |
| A 4B model through the runner | — | 4.9 GB | 0.69 s a message | Apache 2.0 | — | Not chosen: it failed as a judge before (19077fe5); the check, not the size, decides |

### What a pass may cost (slice 1)

| Resource | Budget | Measured or estimated |
|---|---|---|
| When it may start | Recheck visible; memory pressure Normal; Workshop's verdict not Busy or Overloaded; thermal state nominal or fair; Low Power Mode off unless the person presses Continue | gates read before each request |
| Requests | 1 at a time; 60 s each; prompt cut to 8,192 tokens, with the cut stated; at most 200 rows a pass | 1.4 to 9.2 s, median about 4 s, on the M5 Pro |
| Atlas's memory | at most 20 MB above its own | to measure (criterion 7) |
| The runner | its own memory and residency; Atlas never lowers its priority (`PRIO_DARWIN_BG` starved it, 19077fe5) | 6.6 GB listed for `qwen3.5:9b` |
| Energy | asked once per document, change, model and prompt version; reopening sends nothing | estimate: 57 rows × 4 s ≈ 4 min of GPU, about 2 to 3 Wh. Wall-power energy per token is power over throughput ([Towards Data Science, 2025](https://towardsdatascience.com/how-much-does-a-local-llm-actually-cost-to-run-i-measured-every-watt-on-apple-silicon/)); to measure in criterion 7 |
| Thermal | at serious or critical, pause after the row in flight, as Apple advises for discretionary work ([Energy Efficiency Guide for Mac Apps](https://developer.apple.com/library/archive/documentation/Performance/Conceptual/power_efficiency_guidelines_osx/RespondToThermalStateChanges.html)) | new read |

### What leaves the computer

Nothing. Requests go only to a loopback runner: the address is pinned, there is no proxy, and cloud-named or remote-marked models are refused before the first send.

- **What a request carries.** The document's body, the cited files' diff since the document's commit, and the fixed instruction.
- **What is logged.** Each request writes an `.ontology-atlas/llm-audit.jsonl` line before it is sent: purpose `recheck-hint`, concept slug, host, model, and the characters of vault and code. The bundled check logs one line at its start and one at its end.
- **What is cached.** App data per repository keeps each verdict, keyed by hashes. It stores the sentence's place and hash, never its text, and is deleted with the folder's state.

### How each screen links in

- **Recheck.** Slice 1.
- **Hex.** Unchanged in slice 1. Settling still turns a tile neutral (0b5c2103). Later 6 lets a named sentence move a tile into "check first".
- **Workshop.** Later 1 adds "3 parts of the map to recheck" on a session row whose commits moved cited code; it opens Recheck on that change's group.
- **The agent panel.** Later 1 adds the same line under a turn that committed.
- **Agents › Models.** The runner row says "Used by Recheck" and shows the check's result.
- **Settings › Privacy.** Lists the recheck-hint send to this computer's runner.

### Alternatives

| Way | Value | Cost | Why it lost or won |
|---|---|---|---|
| Status quo: read each row; ask the agent's recheck pass | Works; the agent judges well | Reading time; provider tokens; code goes to the provider | Stays for heavy work |
| A wider chat panel | Familiar | The person must ask; answers land away from the row | Lost: the cause is placement |
| The model writes `evidence_checked` | Amber shrinks with no press | 9 of 12 flagged with no labels; a false current is worse (9a543b1b) | Lost |
| A verdict, "probably still true / needs a look" | Short | Unverifiable; invites rubber stamps | Lost to an exact quote |
| **An exact sentence to reread, attention only up (chosen)** | Each row becomes one sentence to judge | A labelled check before use; reaches runner owners first | Chosen |

## Flow

Build order: the labelled set, the prompt and the check come first. The screen is built only once one of the owner's installed models passes (criterion 2).

1. When the person opens Recheck in a code folder with no runner saved, the side pane ends with `reread.offer` and **Set up in Models**. Nothing else changes.
2. When a runner is saved but its model has not passed, a line under `recheck.ledeWhy` shows `reread.checkTitle` and `checkBody`, with **Check {model}**.
3. When they press it, Atlas sends the bundled cases one at a time (`reread.checking`). The result is kept per runner address, model id, model digest and prompt version. A pass shows `checkPassed`; a fail shows `checkFailed`, and Recheck stays as it is.
4. When a passed model is saved and Recheck is visible, Atlas reads the listed rows one at a time, first tier first, in screen order. The status line reads `reread.reading` with **Pause**.
5. When an answer returns, Rust keeps a named sentence only if two things hold: the sentence is in the document body exactly, and the changed line is exactly a `+` or `-` line of that diff.
   - A kept sentence adds `reread.row` under the row and moves it to the top of its group. In Tidy-ups it also leaves All N still true, and the row reads `reread.leftOut`.
   - An answer of "none" marks the row `reread.none`.
   - Anything else is counted in `reread.unusable`.
6. When they select a row, the pane highlights the sentence inside "What the document says". It quotes the line under `reread.changedLine` and names the model with `reread.source`. Still true is unchanged and never disabled.
7. **The model is wrong, or the evidence is missing.**
   - A wrong sentence costs one read; the person presses Still true anyway.
   - A "none" on an outdated row is why `reread.noneNote` says hint, not check.
   - A runner that stops answering ends the pass at that row (`reread.stopped`, **Try again**). Rows already read keep their hints.
   - A diff past the cut shows `reread.cut`.
8. When a gate fails, the row in flight finishes and the pass pauses with its reason. It resumes once the gate has held for 60 s.
9. Leaving Recheck stops the pass after the row in flight. Coming back reads only rows not yet asked.

## States

| State | Web | macOS app |
|---|---|---|
| No runner | Out of scope — the website opens no folder (`.claude/rules/surfaces.md`) | `reread.offer`, **Set up in Models** |
| Runner off this computer, or a cloud model | Out of scope — same | `reread.notLocal` or `reread.remote`, **Set up in Models** |
| Not checked | Out of scope — same | `checkTitle`, `checkBody`, **Check {model}** |
| Checking | Out of scope — same | `reread.checking` with counts; **Pause** |
| Check failed | Out of scope — same | `reread.checkFailed`, **Set up in Models**; rows unchanged |
| Reading | Out of scope — same | `reread.reading`: done of total, minutes left, "You can keep working"; **Pause** |
| Paused | Out of scope — same | `pausedBusy`, `pausedHot` or `pausedPower`; **Continue** |
| Done | Out of scope — same | `reread.done`; plus `reread.unusable` when above 0 |
| Runner stopped | Out of scope — same | `reread.stopped`, **Try again**, **Set up in Models** |
| Row with a sentence / none | Out of scope — same | `reread.row` / `reread.none`; pane per Flow 6 |
| Largest measured | Out of scope — same | 200 rows a pass; the rest wait for the next pass; 57 rows ≈ 4 min measured rate |

## Copy

Each key is under `changeBriefing.recheck.reread`. The English is below. The exact Korean is in the pull request: `docs:language` allows no Hangul in `docs/`, and the message files are written when the screen is built.

| Key | Where | English |
|---|---|---|
| `offer` / `openModels` | pane foot | A model on this computer can point to the sentence to reread. Nothing leaves this computer. / Set up in Models |
| `notLocal` | pane foot | {address} is not this computer, so Atlas sends it nothing. Choose a runner on this computer in Models. |
| `remote` | pane foot | {model} forwards text off this computer, so Atlas sends it nothing. |
| `checkTitle` | under the lede | Check {model} before it points |
| `checkBody` | under the lede | Atlas asks it {total} questions with known answers, on this computer, in about {minutes} min. It reads this folder's documents and code changes; nothing leaves this computer. |
| `checkPress` | button | Check {model} |
| `checking` | status line | Checking {model}: {done} of {total} |
| `checkPassed` | status line | {model} passed: the right sentence in {right} of {outdated}, a needless one in {wrong} of {held}. |
| `checkFailed` | status line | {model} found the right sentence in {right} of {outdated} known cases and named one where none applies in {wrong} of {held}, so Atlas does not use it here. A larger model may pass. |
| `reading` | status line | Reading with {model} on this computer: {done} of {total} · about {minutes} min left. You can keep working. |
| `pause` / `continue` | status line | Pause / Continue |
| `pausedBusy` | status line | Paused: this computer is busy. Reading continues when it is free. |
| `pausedHot` | status line | Paused: this Mac is running warm. Reading continues when it cools. |
| `pausedPower` | status line | Paused: Low Power Mode is on. Press Continue to read anyway. |
| `done` | status line | Read {total} with {model}: {named} sentences to reread. |
| `unusable` | status line | {count} answers did not quote the document exactly, so they are not shown. |
| `stopped` / `tryAgain` | status line | {model} stopped answering at {done} of {total}. Rows already read keep their sentences. / Try again |
| `row` | under a row | Reread: “{sentence}” |
| `none` | row mark | No sentence named |
| `leftOut` | under a tidy-up row | Left out of All still true: a model named a sentence to reread. |
| `paneHeading` / `changedLine` | pane | Sentence to reread / The changed line it rests on |
| `source` | pane | Named by {model} on this computer. A pointer, not a check. |
| `noneNote` | pane | {model} named no sentence this change makes untrue. That is a hint, not a check: look before you press Still true. |
| `cut` | pane | This change was too long to read whole; the model read its first {lines} lines. |

## Edge cases

- **Zero rows.** No pass and no status line.
- **One row.** The same flow.
- **The largest measured count.** 57 rows, about 4 minutes. The cap is 200 a pass.
- **First run.** Flow 1 and 2. A model change asks for the check again.
- **Hangul.** The sentence is matched byte for byte after Unicode NFC. A Korean document quotes Korean, and the labels stay in the UI language.
- **Two edits at once.** A document or diff that changed since its answer is asked again, because the cache key moved. A row settled during the pass is skipped.
- **A moved or unreadable folder or file.** The row keeps Recheck's own state and is not sent.
- **Offline.** Unaffected; it is all loopback.
- **Text that tries to steer.** Document and diff are quoted as data. Steering can at most suppress a hint, because no answer writes or lowers anything.

## Out of scope

- **Reading in the background, after a commit or while idle.** The foreground pass proves the worth first, and the background needs its own record (Later 1).
- **A model Atlas downloads, or Apple's model.** The check must first show which size passes (Later 2 and 3).
- **A bulk "Still true" for rows with no sentence named.** It is a rubber stamp until measured (Later 7).
- **Model prose on screen.** It cannot be checked; only exact quotes show.
- **Hex and Workshop changes.** Later 1 and 6.

## Acceptance criteria

1. **Capture first.** Given the owner settling 20 first-tier rows on `docs/ontology` in the installed app before the build, when the times are recorded, then the median seconds per row is the baseline. `pnpm ui:look -- --route=/ko/changes/ --vault=docs/ontology` at 1440×900 in en and ko shows a row's `reread.row`, the highlighted sentence and the status line.
2. **The check decides.** Given at least 30 bundled cases from this repository's history (10 outdated, each with its labelled sentence; 20 still true, 8 of them tidy-ups), when a model names the labelled sentence in at least 8 of the 10 and any sentence in at most 4 of the 20, then it passes; otherwise no hint shows. A report for `qwen3.5:9b` and `gemma4:12b` is attached to the pull request. Rust tests on fixtures.
3. **Only exact quotes.** Given an answer whose sentence is not in the body exactly, or whose changed line is not a `+` or `-` line of the diff, then no hint shows and `unusable` counts it. Rust unit tests.
4. **Attention only goes up.** Given a tidy-up row with a kept sentence, then All N still true excludes it. No model result settles, hides, moves down or disables Still true on any row. Contract test over the action descriptors; `RecheckSection.test.tsx`; `tests/e2e/recheck-reread.spec.ts`.
5. **Nothing leaves, everything logged.** Given a non-loopback address, a cloud-named or a remote-marked model, then nothing is sent. Every request writes its audit line before the send, and a refused one writes none. Rust tests beside `src-tauri/src/llm/chat/tests.rs`.
6. **Gates and recovery.** Given a fake gauge at Busy, warm (serious) or Low Power Mode, then no request starts, and one in flight finishes before the pause. Pause and leaving Recheck stop within 1 s of the row ending. When the runner is killed mid-pass, `stopped` shows, read rows keep hints, and Try again resumes at that row. Rust tests; installed-app walk.
7. **Cost.** Given a 57-row pass on the installed app, then reopening Recheck sends no request. Atlas's footprint grows at most 20 MB. Seconds per row and battery percent before and after are recorded in the pull request.
8. **Worth it.** Given the walk of criterion 1 repeated with hints, then the median seconds to settle a row with a named sentence is at most 60 % of the baseline. No row the owner later finds outdated was settled within 5 s of reading `none`.

## Risks

1. **It cries wolf.** 9 of 12 rows were flagged against a base rate near 1 in 4.
   - *Action in slice:* the exact-quote check, measured to cut 9 to 4, plus criterion 2's ceiling of 4 in 20.
   - *Fallback:* if no installed model passes, the slice stops before the screen.
2. **"No sentence named" becomes a stamp.** People press Still true faster on those rows.
   - *Action in slice:* the copy says hint, not check, and there is no bulk press.
   - *Falsifier:* 30 days in, the owner rereads 20 rows settled after `none`; 2 or more outdated removes the mark.
3. **Few people have a runner.** The slice reaches owner-like users first.
   - *Probe:* criterion 2's report says which size passes; that decides Later 2's download.
   - *Answer:* the offer line costs nothing for people without a runner.

## Later

1. Read ahead in the background after a commit or an agent's turn, under Harness › Improve's gate, on power only. Workshop and the agent panel show the count. Next once criterion 8 passes.
2. A built-in model downloaded on a press, the size criterion 2 shows passing. Next once a 4B-class model passes.
3. Apple's on-device model as a zero-download choice behind the same check. Next if Later 2's download proves a barrier.
4. A plain one-line "what changed" on Merged for a non-developer. Next after the hint's labels prove trustworthy.
5. Flaky versus real on Harness › Checks, by rule first. Next when the same red repeats three times.
6. Hex numbers tiles with a named sentence first. Next once criterion 8 passes.
7. A bulk press for rows with no sentence named. Next only if risk 2's falsifier holds over 30 days.
8. A mode that keeps working with the screen off. Next after Later 1 has a month of energy records.

## Who labels the check

The owner decided on 2026-12-17 that the lead labels the 30 cases, not the owner. To keep the check from
repeating one agent's opinion:

- Two labellers work independently, each seeing only the document, its change and the rule, never the other's labels or any model's output: the lead, and a second agent on a different model family than the one under test.
- Each label quotes the sentence and the changed line that make it outdated, or says why the document still holds.
- Only cases both labellers agree on enter the set; a disagreement is replaced by another case from history.
- The owner may spot-check any case; a case they overturn leaves the set.

## Revisions

- 2026-12-17: The owner chose the lead, not themselves, to label the check; two independent labellers, agreement only.
- 2026-12-17: First draft. It turns the "probably still true" proposal into an exact sentence to reread after the 12-row probe.
