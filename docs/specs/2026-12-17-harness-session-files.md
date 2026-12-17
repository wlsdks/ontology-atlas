---
title: Session files in Harness — see, open and move to the Trash what agents leave on this Mac
doc_type: spec
status: draft
area: harness
date: 2026-12-17
decisions: []
---

# Session files in Harness — see, open and move to the Trash what agents leave on this Mac

**Words.** A *conversation* is one Claude Code session file (`<id>.jsonl` plus its `<id>/` folder)
or one Codex rollout file. A *temporary item* is one folder or file under Claude Code's temporary
folder `/private/tmp/claude-<uid>/`. *In use* means Atlas will not move it (rule under Flow, step 4).

## Person and moment

The owner, 2026-12-17, translated: "in our Harness tab, one click should open a popup to manage tmp
and the local session conversations … view them, delete them, all of it, and have them analyzed
too". They run several Claude
Code and Codex sessions across worktrees (the core person of decision 1c8b10e1). Their disk fills
under agent folders they never open; they cannot tell what is there, how big, or what is safe to
remove, and the substitute today is `du`, Finder, or `rm -rf` on a folder a running session still
uses. No capture of this moment exists; criterion 1 takes one.

- **Learning coding agents (not observed):** the about line says what these files are; the list is
  sorted by size, so the one action worth taking stands out.
- **No agents:** both tabs say there is nothing, and nothing else changes.

**Remembered for:** Atlas shows what your agents left on this Mac and clears it without breaking a
running session.

## Today

Measured 2026-12-17 13:13 KST on the owner's Mac, by `du`, `find` and `stat` (names, sizes and
times only; no file was opened):

- `/private/tmp/claude-501/` holds **46 GB in 646,847 entries**; a full stat walk took 2.2 s. Of it,
  `s/<number>/scratchpad` folders hold 41 GB in 19 folders (one of 27 GB, one of 8.5 GB, both
  changed today); this repository's `<encoding>/<sessionId>/tasks/` hold 5.1 GB, nearly all in one
  background task's `.output` file of 5.1 GB; 25 of 176 `.output` entries are links into a
  config home. Folders dated 2026-12-14 are still present.
- `~/.claude/projects/` holds 7.1 GB: 37 project folders, 52 top-level session files, 592 `.jsonl`
  in all, 25 over 50 MB, 3 older than 30 days; this repository's 11 folders hold 4.7 GB. Each of
  the 4 Orca profile homes' `projects` is a link to `~/.claude/projects`.
- `~/.codex/sessions/` holds 2.0 GB in 351 files (19 over 20 MB); `archived_sessions` 157 MB.
- Code: Harness has five views (`src/shared/lib/navigation/screen-searches.ts:105`) and a header
  action row per view (`src/views/architecture/ui/HarnessPage.tsx:355-375`); Where settings opens
  a `Dialog size="lg"` from it (`src/widgets/harness-scopes/ui/WhereSettingsDialog.tsx:397`), the
  shape this popup copies. Config homes are found in
  `src-tauri/src/work_status/agent_sessions/session_files/homes.rs:14-21`; a session written in the
  last 30 minutes counts as still going (`src-tauri/src/harness_improve/analysis/mod.rs:52`); a
  typed message is one whose text does not begin with `<`
  (`src-tauri/src/harness_improve/analysis/records.rs:114-126`). No Trash call is built: the
  fourteenth exception's move is specified only (`.claude/rules/surface-exceptions-workshop.md:135`),
  and `objc2-foundation` lacks the file-manager feature (`src-tauri/Cargo.toml:246`).
- Rules: Atlas reads session files for named fields only, never message text (tenth and sixteenth,
  `.claude/rules/surface-exceptions.md:88-90`, `:105`); sending typed messages is decided but
  unbuilt (`4919ff56`); a Trash move must be restorable (`01b5d13d`, falsifier).

**Unknown:** whether `CLAUDE_CODE_TMPDIR` or another variable moves the temporary folder; whether
Codex keeps a temporary folder; how `s/<number>` maps to a session (not by session id); Codex's
rollout field names on this Mac (slice tests use planted files only).

## Patterns that already worked

| Pattern | Mechanism, why it worked | How it fails | Atlas borrows |
|---|---|---|---|
| macOS Storage › Documents ([Apple](https://support.apple.com/guide/mac-help/find-and-delete-files-syspf5a64aa6/mac)) | a list of large items sorted by size, select, delete, Show in Finder | deletes outright; opaque categories | size-first order and Show in Finder |
| DaisyDisk Collector ([guide](https://daisydiskapp.com/guide/deleting-files)) | items are staged and reviewed before one delete; protected folders are refused | permanent delete, no undo | one selection reviewed under one question; Atlas-refused items |
| Claude Code's `/resume` picker ([docs](https://code.claude.com/docs/en/sessions)) | a session is recognised by its first prompt, branch, time and size | the label drifts when sessions are renamed | row title = first typed message, then branch, time, size |
| Finder's Trash, Put Back (assumption: common macOS habit) | a slip is undone where people already look | space is not freed until emptied | Trash only; the done line says to empty it |

New in Atlas: the in-use rule from the live process and session lists Atlas already reads, so a
running session's files cannot be selected.

## Problem and alternatives

**Ranked by value against cost.** (1) Temporary files: 46 GB unseen, and the obvious fix (`rm -rf`)
can break a running session: data risk first. (2) Conversations: 9.3 GB across both tools, 4.7 GB
of it this repository's. (3) Not knowing which conversation is which: view, needed to judge (1)
and (2). (4) Analyze: the only part that sends text off the Mac, needs its own record and is the
least frequent: slice 2.

| Option | Gives back | Costs | Verdict |
|---|---|---|---|
| Status quo: Finder, `du`, `rm -rf` | everything | raw JSON, no in-use signal, permanent | loses |
| Settings › Privacy · data, Stored on this computer (`messages/en/settingsPrivacy.json:71`) | an existing size + Delete list | that page lists Atlas's own data; agents' files would blur its one job | loses |
| A sixth Harness tab | room | a tab every visit for an occasional job | loses |
| **Header button on every Harness tab, one dialog with two tabs, reader as a drill-in, one question in place** | one press from anywhere in Harness | a new written exception | **chosen** |
| Delete: real delete | space at once | no undo; 01b5d13d's falsifier | loses to Trash |
| View: open the file in an editor | nothing to build | raw JSON lines, 300 MB files | loses to the reader |
| Analyze: API-key agent | built path (twelfth) | sends to a provider that may never have seen this conversation | loses |
| Analyze: local model only | nothing leaves | weak on long sessions; most people have none | offered beside |
| **Analyze: the same tool that made the conversation, through ACP** | the provider that already holds it | 4919ff56's dissent: Atlas's agent account may differ | **slice 2** |

## Flow (slice 1)

1. When the person presses **Session files** in the Harness header (any tab, app, connected
   repository), Atlas opens one dialog; any open hint or popover closes. Conversations shows at once;
   Temporary files counts with a running figure.
2. When they sort, Atlas orders by size (default) or latest change; the choice and the tab last
   shown are kept for this app run in memory.
3. When they press **Open** on a conversation, the dialog body becomes the reader: their messages,
   the agent's replies, one line per run of tool calls by name, 200 messages per page, text drawn as
   plain text. **Back to the list** returns with the selection kept.
4. When they select rows, in-use rows have no checkbox. *In use*: a conversation written in the last
   30 minutes or whose session is in the fifth exception's live list; a temporary item changed in
   the last 24 hours, or after the start of a Claude Code or Codex process still running (third
   exception's listing). A hosted session's files are not listed.
5. When they press **Move to Trash** (or ⌘⌫), the action bar becomes one question in place. On
   **Move to Trash**, Rust rechecks each item (same device, inode, size, modified time; not in use;
   under its root, no link followed) and moves it with the system's Trash call; a conversation's
   `.jsonl` and `<id>/` move together. A log line precedes each move.
6. **Wrong or missing:** an item changed or came into use since listing stays, the done line counts
   it, and the list is read again; macOS refusing a move leaves the item and says so; a file that
   cannot be opened shows *Can't be read* and its row keeps Show in Finder.
7. When they press **Show in Finder** on a temporary item, Finder reveals it; nothing launches.

## Where it connects

Every entry carries only an opaque id Rust issued; no session id or path enters a URL.

| From | Press | Lands |
|---|---|---|
| Workshop, an agent's session row (`src/widgets/work-tracks/ui/SessionLineRow.tsx:11`) | **Open conversation** (`workStatus.sessionFiles.open`) | Harness, the dialog open on that conversation's reader; a hosted session's row shows `workStatus.sessionFiles.hosted` instead (thirteenth exception never opens it) |
| Harness › Improve, a proposal's Where it happened (`ImproveProposalDetail.tsx:273`; Tokens folded into Improve, `a5248290`) | **Open these sessions** (`harnessImprove.sessionFiles.open`) | the dialog's Conversations filtered to those sessions, with `sessionFiles.filter.shownFor` and **Show all** |
| The reader | **Back to the list**; Workshop's room for a live session is Later 4 | the list |
| The reader (slice 2) | **Ask {tool} about this conversation** | the answer in the reader, then **Continue in the agent panel** hands the answer, not the conversation, to the person's connected agent as a draft |
| A finished turn's touched concepts | not in slice 1: Atlas reads no tool input, so touched files are known only from Git; Later 3 | — |
| The dev-environment spec of 2026-12-17 (written in parallel, not yet on `main`, unread) | one link in the dialog footer, labelled by that spec | that screen; its disk line links back here. The revision that adds it cites both specs |

No dead end: every state below names its next press.

## States

| State | Web | macOS app |
|---|---|---|
| Closed | Out of scope — Harness is an app route; the website shows the app-only page | `sessionFiles.open` button in the header; press opens the dialog |
| Listing | Out of scope — app route | Conversations at once; Temporary tab shows `counting` (`312,000 so far`) and `countingNote`; reading conversations meanwhile works; closing stops the walk |
| Ready | Out of scope — app route | tabs with `tabs.*` sizes; rows; `otherProjects`; `temporary.other`; next: Open, select, Show in Finder |
| Empty | Out of scope — app route | `empty.conversations` / `empty.temporary`; next: the other tab or Close |
| In use row | Out of scope — app route | `row.inUse` with `row.inUseConversation` / `row.inUseTemporary` hint; no checkbox; Open still works |
| Unreadable row | Out of scope — app route | `row.unreadable`; next: Show in Finder |
| Reader | Out of scope — app route | `reader.note`, `reader.range`, messages, `reader.tools`, `reader.summarized`, `reader.subagents`; next: `reader.next`, Back |
| Reader, long read | Out of scope — app route | `reader.reading` (`120 MB of 310 MB`); Back cancels |
| Reader, gone / unreadable | Out of scope — app route | `reader.gone` / `reader.unreadable`; next: Back, which reads the list again |
| Question | Out of scope — app route | `move.question`, `move.confirm`, `move.cancel` replacing the action bar |
| Moving | Out of scope — app route | `move.moving` (`3 of 12`); the dialog stays open; Close waits for the current item |
| Done / partly done | Out of scope — app route | `move.done`, `move.leftChanged`; list read again; next: more moves or Close |
| Move refused | Out of scope — app route | `move.failed`; next: `tryAgain` or Show in Finder |
| List failed | Out of scope — app route | `listFailed`; next: `tryAgain` |
| Windows, Linux | Out of scope — app route | the button opens a dialog with `unsupported` only; next: Close. Nothing is read |
| Largest measured | Out of scope — app route | 646,847 entries walked in about 2 s; a walk past 1,000,000 entries shows sizes as at least |

## Copy

All keys under `harness.sessionFiles.*` unless named; English as written in
`messages/en/harness.json`, Korean in `messages/ko/harness.json`.

| Key | Where | English |
|---|---|---|
| `open`, `openHint` | header button, its title | Session files · This project's agent conversations and temporary files |
| `title`, `about` | dialog head | Session files · Atlas lists this project's Claude Code and Codex conversations and Claude Code's temporary files on this Mac. It reads a conversation only when you open it, shows it only here, and sends nothing anywhere. Moving items to the Trash is the only change it makes. |
| `tabs.conversations`, `tabs.temporary` | tabs | Conversations · {size} · Temporary files · {size} |
| `counting`, `countingNote` | Temporary tab while walking | Counting temporary files · {count} so far · With many files this takes a few seconds. You can read the conversations meanwhile. |
| `sort.size`, `sort.recent` | sort control | Largest first · Latest first |
| `row.untitled`, `row.meta` | row | {tool} conversation · {tool} · {branch} · {when} · {size} |
| `row.inUse`, `row.inUseConversation`, `row.inUseTemporary` | row mark, hint | In use · Written in the last 30 minutes, or its session is still running. Atlas leaves it alone. · Changed in the last day, or after a running Claude Code or Codex started. It may belong to a running session, so Atlas leaves it alone. |
| `row.unreadable`, `row.open`, `row.reveal` | row | Can't be read · Open · Show in Finder |
| `temporary.scratchpad`, `temporary.taskOutput`, `temporary.other` | Temporary rows | Scratchpad {id} · Background task output · {title} · Other temporary files · {size}. Atlas does not move these. |
| `otherProjects` | Conversations foot | Other projects hold {size} in {count} conversations. Only this project's are listed here. |
| `selectAll` | list head | Select all not in use |
| `move.action`, `move.question`, `move.confirm`, `move.cancel` | action bar, question | Move to Trash · {count} items, {size} · Move {count} items ({size}) to the Trash? Claude Code and Codex cannot resume a moved conversation until you put it back from the Trash. The space returns when you empty the Trash. · Move to Trash · Keep them |
| `move.moving`, `move.done`, `move.leftChanged`, `move.failed` | after the question | Moving {done} of {count} · Moved {count} items ({size}) to the Trash. Empty the Trash to free the space. · {count} items stayed where they were: changed or came into use after Atlas listed them. The list has been read again. · macOS did not move {count} items to the Trash, so they stay where they were. Nothing was deleted. Try again, or move them yourself with Show in Finder. |
| `reader.back`, `reader.you`, `reader.tools`, `reader.summarized` | reader | Back to the list · You · Used {count} tools: {names} · The conversation up to here was summarized |
| `reader.hiddenSecret`, `reader.cut` | inside a message | (hidden: looks like a key or password) · (the rest of this message is not shown: {count} more characters) |
| `reader.range`, `reader.next`, `reader.note`, `reader.subagents`, `reader.reading` | reader head and foot | Messages {from} to {to} of {total} · Show the next {count} · Read from the file on this Mac. Tool inputs and results are not shown. · {count} subagent runs are not shown here. · Reading the conversation · {done} of {total} |
| `reader.gone`, `reader.unreadable` | reader errors | This conversation is no longer where Atlas found it; it may have been moved or removed. Go back to the list to read it again. · macOS did not let Atlas open this conversation file. The file is unchanged. Check its permissions in Finder, then try again. |
| `filter.shownFor`, `filter.showAll` | list head from Improve | Shown for {count} sessions from Improve · Show all |
| `empty.conversations`, `empty.temporary` | empty tabs | No Claude Code or Codex conversations for this project on this Mac yet. · No Claude Code temporary files on this Mac. |
| `listFailed`, `tryAgain` | list error | Atlas could not read the session folders, so nothing is listed. Nothing was changed. Try again. · Try again |
| `unsupported` | Windows, Linux | Session files works on macOS only. On Windows and Linux Atlas cannot see which agent sessions are running, so it cannot tell which files are safe to move. Claude Code keeps your conversations in the .claude folder in your home folder. |
| `workStatus.sessionFiles.open`, `.hosted` | Workshop row | Open conversation · Atlas does not open the conversation of a session it hosts. |
| `harnessImprove.sessionFiles.open` | Improve evidence | Open these sessions |

## The written exception (the nineteenth, for `surface-exceptions.md`)

| | |
|---|---|
| When | only while the dialog is open: on opening, Try again, Back after an error and after a move; no timer, no background; one walk at a time; closing ends it |
| Read: list | config homes (`~/.claude`, a visible `CLAUDE_CONFIG_DIR`, Orca profile homes), each `projects/` once by real path; folders of this repository's encodings by the sixteenth's worktree rules: sizes and times by stat, and from each `.jsonl`'s first 256 KiB its first `cwd`, `gitBranch` and first typed message, cleaned as a Workshop name (one line, 80 characters, never inside a Hangul syllable). `~/.codex/sessions/**` and `~/.codex/archived_sessions/`: from the first line `cwd`, time and branch; from the first 256 KiB the first typed message, cleaned the same. Other projects' folders: stat only, one size and count, no names. `/private/tmp/claude-<uid>/`: a stat-only walk (1,000,000 entries at most) of `s/*` and this repository's encodings' `<sessionId>/`; the rest summed |
| Read: open | on Open, one listed conversation by its list id, page by page: typed messages, the agent's reply text, tool names, compaction markers, subagent count; 200 messages and 1 MiB of text a page; one message cut at 20,000 characters |
| Returned | per row an opaque id valid while the dialog is open, tool, kind, branch, title, sizes, times, in use; per page the entries above with secret-shaped strings replaced |
| Page holds | the list and the open page in view state only, dropped on close; never in a URL, storage, log, error text or clipboard write; only ids go back to Rust |
| Write | on Move to Trash after one question: each item rechecked (device, inode, size, modified time, not in use, under its root, no link followed) to the macOS Trash by the system call; a log line in app data first (kind, count, bytes; never a path or title; last 1,000) |
| Never | a delete; moving anything unlisted, in use, a link, outside the named roots, a hosted session's file or a `memory/` or settings file; tool inputs or results, thinking, system, hook or wrapper text, environment values; a path, full session id or any text in a log or payload; a path from the page; a send; the network |
| Specified, not built (slice 2) | Analyze, after the person sees the exact text and presses Send: one conversation's reader entries, 100,000 characters at most (start and end kept), to the same tool that made it through ACP, in a fresh config folder deleted after, no MCP server, every permission `reject_once`; or to a loopback local model chosen in Agents › Models; a line in the vault's `.ontology-atlas/llm-audit.jsonl` before the send (kind `session-analysis`, tool, characters, SHA-256; never text), the provider's own traffic outside it; the answer in view state only. Never the API-key agent's provider |
| Platforms | macOS; Windows and Linux show one line and read nothing |
| Gate | criteria 2 to 6 below |
| Record | the lead's decision record for this spec |

Another folder, field, act or recipient needs a record.

## Edge cases

- **Zero / one / largest:** empty states; one row; 646,847 entries, a 27 GB folder, a 5.1 GB file
  and a 310 MB conversation (paged, with a running figure).
- **First run:** no setting; the about line explains; nothing was read before the press.
- **Hangul:** titles cut on syllable boundaries; Korean search is Later.
- **Moved, renamed, unreadable:** a repository moved since a session counts under other projects;
  a file gone since listing gives `reader.gone`; mode 000 gives `row.unreadable`.
- **Two at once:** Claude Code appending while the reader reads: whole lines only, the last partial
  line left; a change between listing and move leaves the item (`move.leftChanged`).
- **Links:** the Orca `projects` links count once; a link inside `s/` is never followed or moved.
- **Offline:** nothing in slice 1 needs the network.

## Out of scope

- Other projects' conversations by name: reads beyond this repository; Later 2.
- Subagent conversations in the reader: more reads, rarely needed to judge a move; Later 5.
- `~/.claude/file-history` (19 MB) and other Claude folders: small as measured.
- Putting back from inside Atlas: Finder's Put Back already works.
- A size on the Harness button: needs a walk on every Harness visit; Later 6.

## Acceptance criteria

1. Given the installed app on the owner's Mac with a connected repository, when the owner presses
   Session files on any Harness tab, then both tabs list with sizes within 5 s; an owner walk
   records whether they moved something and what they said (installed-app walk).
2. Given planted markers in message text beyond the first, tool inputs, tool results, thinking and
   `<system-reminder>` text, when the list and a reader page are built, then no marker, path or
   full session id appears in either payload or in the log (`src-tauri/src/session_files/tests/`).
3. Given a message holding `sk-ant-` followed by 40 characters and `<img src="http://…">`, when
   it is opened, then the key shows `reader.hiddenSecret` and the tag draws as text with no request
   made (`src/views/architecture/ui/session-files/*.test.tsx`).
4. Given a conversation written 10 minutes ago, one in the live list, and a temporary folder changed
   after a running Claude Code's start, then none has a checkbox and Rust refuses a move naming its
   id (`src-tauri/src/session_files/tests/`).
5. Given a planted conversation and `s/<n>` folder in a test home, when moved, then both are in
   the Trash and restorable, the `.jsonl` and its `<id>/` together, and the module calls no
   delete; a file changed after listing stays (`src-tauri/src/session_files/tests/`).
6. Given a link in `s/` to the home folder and an id the list never issued, when a move names them,
   then nothing moves (`src-tauri/src/session_files/tests/`).
7. Given a listing failure from the faked runtime, when Try again succeeds, then the list shows and
   no state lacks a next press (`tests/e2e/harness-session-files.spec.ts`).
8. Given Windows, when Session files is pressed, then only `unsupported` shows and the bridge makes
   no call (`src/shared/lib/session-files/*.test.ts`).

## Risks

1. **A running session's files moved anyway** (the 24-hour and process-start rules miss a resumed
   session). Action in slice 1: Trash only, Rust's recheck at move time, in-use by two signals.
   Probe: criterion 1 with five sessions live.
2. **"It freed nothing"** because the Trash is not emptied. Action in slice 1: the question and the
   done line both say so. Probe: the owner's reaction in the walk.
3. **Shown text leaks** (a pasted secret during screen sharing, text in a log). Action in slice 1:
   plain text, secret masking, view state only, criteria 2 and 3. Probe: grep the app log after the
   walk.

## Later

1. Analyze (slice 2, contract above): next when the owner opens three or more conversations to
   understand them.
2. All projects by name: next if `otherProjects` exceeds this project's total for the owner.
3. A finished turn to its concepts on the map, through the worktree's Git changes: next once the
   dev-environment and Workshop specs settle where turns end.
4. Reader of a live session to its Workshop room: next with criterion 1's walk asking for it.
5. Subagent conversations in the reader.
6. A size on the button or a nudge past a size the person sets: next when the owner asks to be told.

## Owner question

Analyze ships in the next small release, not this one: it is the only part that sends conversation
text off the Mac and needs its own record. Reverse by folding slice 2 into slice 1. Is that right?

## Revisions

- 2026-12-17: first draft.
- 2026-12-17: added Where it connects, after the owner's ADE direction that the pieces link into one.
