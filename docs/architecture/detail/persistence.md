---
title: "Persistence: who writes where, and how a write survives a crash"
doc_type: architecture
status: current
area: architecture
date: 2026-12-21
---

# Persistence: who writes where, and how a write survives a crash

**In one minute.**

- Atlas writes in six places, and each holds one kind of thing: the **vault** (the truth), **app
  data** (consent, records, what can be rebuilt), the **cache** (only what can be rebuilt), the
  **log folder**, a **scratch folder** and the **Git folder** of a repository (work tickets). Every file has one writer, named in one list.
- A file is written in one of two ways, and no third. **Replace**: a new file beside the old one,
  flushed, checked, renamed over it. **Append**: one whole line in one write, to a file that only
  grows.
- A write to the person's file **names the version it read**. If the file changed, the write is a
  failure of class `changed`, never an overwrite.
- A crash leaves the old file or the new one, never half. An append leaves at most one torn last
  line, which every reader skips.
- A lock keeps two writers apart on one computer. It is never what makes a write correct.
- Atlas's own files are UTF-8 with line feeds. The person's files are never normalised.

Words: `glossary.md`. Failure shape: `errors.md`. Numbers: provisional ids at the end.

## 1. Before the refactor, measured on 2026-12-21

The helpers below exist and are right. The rules of this file make them the only way.

| What exists | Where |
|---|---|
| Replace by a new file beside the target: created with `create_new`, written, `sync_all`, the expectation checked, renamed, the folder flushed | VERIFIED `crates/confined-files/src/atomic_write.rs:1-4,310,334,359,369-376,384` |
| A write names what it read: `Expectation` (a modified time or the text), and a mismatch is a `VaultConflict` | `atomic_write.rs:21,38,409,428` |
| Temporary names in fixed shapes, each starting with a dot, and one recogniser the vault-open sweep removes debris by | VERIFIED `crates/confined-files/src/temporary_name.rs:1-14,30,62` |
| An advisory exclusive lock for a file two programs append to | VERIFIED `crates/confined-files/src/plain_file.rs:89-101`; `crates/model-calls/src/llm_audit/log_file.rs`; `crates/confined-files/src/directory_handles.rs` |
| A log of acts: a line before and a line after, trimmed past a size | the act log, `crates/act-door`; Cleanup's own writer is gone |
| The person's Markdown is not normalised: byte-order mark, CRLF and comments are kept; a file with one CRLF is written with CRLF | VERIFIED `crates/vault-document/src/document.rs:5,196-204` |

What was not held (MEASURED at `7cfd84fb46`, production text of each file, lower bounds):

| What | App crate | Other crates |
|---|---|---|
| plain `fs::write(` (no temporary, no flush) | 8 | 12 |
| `from_utf8_lossy` | 28 | 60 |
| scratch files made by hand under the system's temporary folder | 4 sites (`lib.rs:889`, `gray-area/src/rpc.rs:202`, `vault-agent/src/agent_setup.rs:125`, `vault-agent/src/agent_setup/stable_copy.rs:162`) | |

What a flush costs on this Mac (MEASURED: 200 appends of one 200-byte line, Python, in the
scratchpad): no flush 0.003 ms; `fsync` 0.03 ms at the median; a full flush to the disk
(`F_FULLFSYNC`) 4.0 ms at the median, 7.1 ms at the 95th percentile, 11.1 ms at most.

## 2. Six places

**R-PERS-1. Atlas writes in six places, and each file has one writer on one list.**

| Place | Holds | May it be deleted? | Who writes |
|---|---|---|---|
| **The vault** (a granted folder) | the person's Markdown; under `.ontology-atlas/`: the ledger, `llm-audit.jsonl`, `activity.jsonl` | never by Atlas, except by an act the person pressed | only an act of authority class Vault, through `confined-files` |
| **App data** | consent (grants, allowances, switches); records (the act log); what can be rebuilt (the line per live hosted agent, the agent undo store, folder records) | the rebuildable part, yes; Atlas then reads again | the one module that owns each file |
| **The cache** | the derived index, models, generated previews | always | its owner |
| **The log folder** | the app log, `panic.log`, a keeper's counts | always | the log sink; a keeper |
| **Scratch** | files that live for one operation | always | the owner on its line of `app-files.toml` |
| **The repository** (`ontology-atlas/` in the Git folder all its worktrees share) | work tickets | never by Atlas, except by an act the person pressed | `work-tickets` alone, from the app and from the tool server |

- The list is a committed file, `app-files.toml`: path pattern, owner module, kind (record,
  derived, log, scratch; section 2.1), whether it holds the person's consent, format number, size
  cap. The inventory test of invariant I11
  reads it: a file the app process can write that is not on the list fails the test.
- Nothing is written outside these six except through a section of `surface-exceptions.md`.
- A secret is never in any of them: it is in the keychain.

```toml
[[file]]
path  = "acts.log"               # under app data
owner = "act_door::act_log"
kind  = "log"
format = 1
cap   = "768 KiB of its newest lines …"   # Q13
```

*Why.* (a) Today: each feature picks a folder; ten places call `app_data_dir()` and nobody can list
what Atlas keeps. (b) One "storage service" every write passes through: a service every crate would
depend on, against the layering. (c) Chosen: a list and a test. A new file is one line in a diff a
reviewer sees.
*Held by.* Generated-and-compared: the test walks the write calls of the app's crates and compares
with the list ("[R-PERS-1] this path is not in app-files.toml: add its line with an owner and a
kind: record, derived, log or scratch").

### 2.1 A file another build of Atlas meets

Stable, beta and development builds share one identifier (`tauri.conf.json:5`), so one app data
folder, one cache and one keychain item; and an update replaces the app's files while the old
process runs until relaunch. So a file written by a newer build being read by an older one is an
ordinary day, not a corner. A file's kind decides what any build does with a format it does not
know. There are four kinds and no fifth.

| Kind | Another format number means | Unknown fields | Which files |
|---|---|---|---|
| **record**: the person's or the folder's truth, consent among it | a larger number: read nothing, write nothing, delete nothing, keep the file and say "written by a newer Atlas". A smaller number: read by its own reader, and rewritten in the new format only by an act the person can see | kept on rewrite | grants, allowances, switches, settings, the act log, the ledger, crash journals, undo records, the vault's sidecar records, frontmatter |
| **derived**: rebuilt from records or sources | a later format lives under a folder named by its number, so two builds keep two copies and neither discards the other's. Format 1 stays at the path it always had (`vault-scan.json`, `public-pr-copies/copies.json`, `models/bge-m3`), and format 2 goes to `vault-scan/2/`, `public-pr-copies/2/`, `models/bge-m3-2`; the index and the last places had a folder per format already. Another format's own folder that no build has opened for 30 days, counted from its last open, is removed (Q53), unless it holds a name this build does not know, which keeps the whole folder | not kept | the derived index, caches, models, a window's place |
| **log**: lines appended | a line of a larger number is kept and **counted**: the reader shows "N lines from a newer Atlas" beside what it can read, never a shorter log in silence; an unknown "will do" line of the act log is unsettled, never skipped | kept, lines are not rewritten | `activity.jsonl`, `llm-audit.jsonl`, `map-analysis.jsonl`, `rounds-ledger.jsonl`, the act log's lines |
| **scratch** | not read by another build | not kept | per operation |

A record that does not parse is set aside beside itself by the save that replaces it, never deleted
on sight; its copy goes after 30 days, except a grants copy, which is consent evidence and is kept.
Only a file that states a larger number is a newer Atlas's; anything else that does not parse is
damage. So a later format of a file that names no format today, the two grant lists and
`vault-root`, must be an object whose `format` is its number.

**A read that failed is an error, never an absent file.** Another program may hold the file, or a
disk may be away. Only "not found" is absent. A record of app data is therefore read with
`read_stored` and saved with `replace_stored` (`confined-files/src/stored_record.rs`): the read
gives something to save with only for a file that is absent, damaged or this build's own, and the
save refuses when the file is no longer the one that was read. The undo store's records and index,
which are appended to and swept, follow the same rule with readers of their own.

`agent-undo/…/content/index.txt` is lines, not JSON, and format 1 names no format. A later format's
**first line** must be `format <number>`: an index is a newer Atlas's only by that line. Any other
line that does not parse is one a crash cut short; it is passed over and the sweep goes on.

**A delete the person asks for deletes what it names, whichever build wrote it.** Atlas never drops,
overwrites or sweeps a newer file on its own. Delete in Settings takes every repository's Improve
history, Clear takes every saved pull request copy, and Remove from list takes the folder's index,
workaround weeks, changed files of its tickets, undo store, agent steps and Improve history, a newer Atlas's among them: "deleted" is then true. What could not
be deleted is said: the folder stays on the list. A folder the launch did not read off the list is
looked for in the list as it stands, and one on a newer Atlas's list is refused, as this build
cannot take it out, unless the person chose it in this launch and that list surely leaves it out. The
removal reaches the list for a granted folder too, before anything is deleted; the grant itself lasts
until Atlas quits.

**A removal takes every recorded root that grants the folder** (`granted-vault/src/grants/narrowing.rs`,
`TakenOff`). A person
picks a project and Atlas lists the map inside it, so the root to take out is often above the folder.
The page sends the folders that stay on its list; those that only a removed root granted are recorded
in its place, in the same save, and one outside every such root adds nothing. A root that is itself
still listed stays. When a staying row is the same folder by another name, only the row goes. When no
root grants the folder, its undo store goes and the answer is `folder-permission-not-found`: the row
goes and the person is told.

**What a removal takes is told before the press, by the code that takes it.** `vault_removals_told`
(`granted-vault/src/removal.rs`) applies the same `TakenOff` to a copy of both records and compares what the next
launch would let Atlas read, so the answer and the removal cannot differ. It names each map that stays
and loses its code: the folders it is connected to, or, for a map connected to none, the project
around its `atlas` or `docs/ontology`. A code folder that only removed maps read loses its recorded
grant with them, in either record, and is named too; one that is itself listed stays. Both records
change or neither. Rows that leave together leave one after another, and are told so. A map whose
connections cannot be read now (not there, not granted, a damaged file or a newer Atlas's) is
`MapCode::Unknown`. While one stays, a picked code folder that holds no removed folder keeps its
grant, and the question names none; when a root around a removed folder goes, the question says that
Atlas could not check. The limits: of an unknown map only the project around it can be
named, and code it kept is counted in Settings once no row reads it.

**A pick is recorded when a folder is opened by it.** The page names the pick with the open
(`open_vault_start`, `picked`), and Rust records it when its picker granted it in this launch and it
is the opened folder or one around it, whatever the list held before. A folder turned down at "Create
an atlas folder?" is named by no open, so its grant ends when Atlas quits. The limit: the page saves
the row before the open starts, so a quit between the two leaves a row Atlas has no permission for; it
asks the person to choose the folder again.

**Clear all in Settings empties both records and deletes every undo store**, a row for them or not,
and what was read of tickets once the records are empty.
The choices of projects in picked folders go with the records, and what agents of tasks changed goes after
both are written: where one cannot be written, nothing is deleted and the folders stay. Where what the agents
changed cannot be deleted, the choices and the records are written again, and what was read of tickets goes
all the same.
A store is known by its folder's name, so one that does not say whose it is goes too; one that is a
link stays, and when the folder of all stores is a link none goes. Every store is marked
before the records are emptied, and unmarked when they cannot be emptied: beside a newer Atlas's record
nothing changes. The records are emptied also when a store takes no mark. A store that could not be deleted is said as that, keeps Clear all in Settings, and
is deleted by the next launch that can read the list, or before the next turn in it; one without a
mark waits for Clear all, which Settings keeps until it closes. Settings counts the grants no row shows,
and says so when it cannot tell.

**An undo store goes with its folder.** One removed during a turn goes when that turn ends. When the
person chose the folder, or one around it, again before that end, that turn keeps its undo and the
rest of the store goes. An entry another program deletes first does not end the deletion. A removal marks the store (`taken-off-the-list`) before the list is written, and
takes the mark off when it fails; choosing the folder again does too. So a launch can end what a crash
cut short (`vault::undo_store::finish_removals`): it deletes each marked store whose folder no
recorded root grants, and unmarks one whose folder is listed. The mark of Clear all says so
(`everything`), and then a store in the app's own folder, or without a readable owner, goes too. Absence from the list alone deletes
nothing, as a list can lose a folder nobody took off. The limit: a store without a mark, left by a crash of an earlier
build or by a turn begun after the removal, stays until the person takes its folder off the list
again.

**The vault's own files follow the same kinds.** The page writes `library-collections.json` and
`acp-work.jsonl` whole, so the one writer of the open folder refuses, with `written-by-newer-atlas`,
a text that would replace a newer set file or leave out a newer line (`granted-vault/src/newer_sidecars.rs`). It
refuses the same way to replace or remove a newer `map-check-result.json`, read at the rename. The
fold of `map-analysis.jsonl` keeps every newer line, whatever its caps. The records under `analyses/`
and `meaning-transitions/` are made once and never replaced; a newer analysis is counted apart from
the damaged ones, and a newer meaning transition is refused as such on read.
An artifact names no format: its name is the digest of its bytes, so other bytes there are refused.

**A list asks for a page.** A fetch of a file that grows, a log or a folder of records, answers a page
the screen names, and never the whole file or a fixed count for every caller. The rounds ledger is not
the pattern to copy: it gives up to 500 whole lines to a runner above every screen, which needs each
schedule's last run, and past 16 MiB it fails. Its sentence says that the file may be too large.

How such a fetch is written:

- **Its input** names how many rows the screen shows and `before`, an optional cursor. Rust sets the most
  it gives, so a page asks for no whole file.
- **Its answer** holds the rows, the newest first, and `older`, the cursor of the next page, or `null` at the
  beginning of the file. For a log the cursor is the byte offset of the oldest line told and a digest of that
  line. If the line at the offset is another one, because a writer cut the log, the answer is `moved` and the
  screen asks for its first page again. For a folder of records the cursor is the name of the oldest file told.
- **The log is read backwards from its end**, in blocks, until the rows are full. The size of the file then
  costs nothing and refuses nothing; only one line past its limit is damaged.
- **A count of the whole file is a question of its own**, asked by the one screen that shows it. A page's
  `newer` and `damaged` are those of the lines read for it.
- **A runner above every screen asks its own question**: for the ledger, the last run of each schedule and
  what a recheck compares with. It does not take a screen's page and search in it.

`vault_analyses` is the first step of this: it reads 30 files whatever the folder holds and answers
`hasOlder`, and no screen asks for more yet. The sent log and the ledger still give a fixed count.

**Half a character is still a record.** The page and other JavaScript programs can write `\ud83d`, half
of a UTF-16 pair, which `serde_json` refuses with the whole line. A reader of such a file, those of
Claude Code's session files too, reads through the crate `whole-characters`, which gives U+FFFD for it,
and the page cuts a text with `cutText`.

A later format of the undo scan moves the format of `open-turn.json` with it. An older build tells
what a turn cut short changed from both, and would else compare that turn with its own older scan.

A new file names its format in a field called `format`, a whole number from 1. The six spellings
that exist (`v`, `version`, `schema` as a number and as a string, `contractVersion`, SQLite
`user_version`) stay in their files, each named in its line of the list.

*Why.* (a) One rule for every file, "a newer file is never rewritten": it is wrong for derived
files, which must be rebuilt, and for logs, whose new lines are appended beside old ones. (b) A
separate data folder per channel: a person moving from beta to stable would lose every grant and
setting, and the update between them would no longer be a downgrade Atlas can meet. (c) Chosen:
the kind is declared once in the list, and each kind has one behaviour that holds whichever build
is older. The derived folder per format number is what stops two builds from discarding each
other's index on every switch, at the price of one more copy on disk.
*Held by.* The older-build suite (T22): for each line of the list, a committed file of format
number +1 is read by this build and the kind's behaviour is asserted (bytes unchanged for a record,
the other folder untouched for derived, the count shown for a log).

**File by file, before S25 and since.** These broke the kind they belong to. The first column of what was wrong
is of 2026-12-21; every row but the last is met by the slice named, each with its case in `app-files.toml`:

| File | Kind | What was wrong, or how it is met | Slice |
|---|---|---|---|
| `harness-improve/settings.json` | record | another `schema` reads as absent, so defaults with the feature on and a fresh salt are written over the newer file (`agent-harness/src/harness_improve/runtime/store.rs:186-203`) | S25 |
| `recheck-pending/<hash>.json` | record | a journal that does not parse is deleted and the documents it would restore stay changed (`document-recheck/src/recheck.rs:795-800`) | S25 |
| `agent-undo/` records | record | a record this build cannot parse is skipped, so its copies leave the keep set and the next sweep deletes them (`agent-undo/src/undo_store.rs:979-994,1050-1058`) | S25 |
| `last-places.json` | derived | another `v` reads as none, then the next save writes the whole file from that empty read (`granted-vault/src/last_place.rs:183-206`) | S25 |
| `project-meaning.json`, `project-sources.json` | record | an added key is malformed, and `repair` of the bindings drops every project's binding (`project-source/src/source_bindings.rs:253-258`) | S25 |
| the derived index | derived | another `user_version` discards and rebuilds, so two builds rebuild on every switch (`vault-index/src/lifecycle.rs:412-414`) | S25 |
| `llm-audit.jsonl` | log | its reader counts the lines of another `v` and the screen says how many (S28d); its writer only appends, and a request's end is a line that names it (S28e) | met |
| `workshop-cleanup.log` | log | an older Atlas wrote it and nothing ever read it; the act log replaces it, and the file stays on disk, untouched and unread | S10 |
| `server-stop.log` | log | an older Atlas wrote it and no screen ever showed it; the act log replaces it, and the file stays on disk, untouched and unread | S11 |
| `rounds-ledger.jsonl`, `map-check-result.json`, `agent-activity.json` | log, record, scratch | Rust reads them (S28f): the newer lines of the ledger are counted, a newer check or heartbeat answers `newer`, and a screen says so. The page writes them; a write or a removal over a newer check is refused | met; the writing moves with S19 and S10 |
| `analyses/`, `library-collections.json`, `acp-work.jsonl` | record, record, log | Rust reads them (S28g): newer records and lines are counted, a newer set file answers `newer`, and a screen says so. The page writes them; a write over a newer set file, or one that leaves out a newer line, is refused | met; the writing moves with S19 and S10 |
| `rounds.json`, `map-check-schedule.json` | record | written and parsed by the page, each with its own version rule, against "the page reads no note" (`connectors.json` was a third until S30) | S22: S19 was built as something smaller and left them |

`src-tauri/app-files.toml`, which S04 wrote from the write calls of the code, names every file; its inventory
test fails for one it does not name.

## 3. Two ways to write

**R-PERS-2. A file is replaced whole or appended to. Nothing else.** No write in place, no seek and
write, no truncate and rewrite.

### 3.1 Replace

```rust
write_atomically(&target, text.as_bytes(), Expectation::ModifiedAt(read_at), options)?;
// 1 a new file beside the target, created with create_new (a name clash is refused, not shared)
// 2 the bytes written
// 3 flushed to the disk                       (sync_all)
// 4 the expectation checked again             (the file is still what the caller read)
// 5 renamed over the target                   (atomic within one file system)
// 6 the folder flushed, best effort
```

- The temporary is **beside** the target, so the rename never crosses a file system.
- The target's permission bits are kept (`atomic_write.rs:221`).
- A failure at any step removes the temporary and leaves the target as it was.

**R-PERS-3. A write to a file Atlas did not just create names the version it read.** The caller
passes what it saw; a mismatch is a failure of class `changed` (`vault-conflict`), and nothing is
written. This is today's `expected_mtime` and `patch_concept(expected_revision)`, made the only
form.

*Why.* (a) Lock the file while the person edits: an editor does not take Atlas's lock. (b) Last
writer wins: an agent's write silently eats the person's edit. (c) Chosen: the check costs one
`stat`, works across programs and on a network folder, and turns a race into a sentence.
*Held by.* The type: `write_atomically` has no form without an `Expectation`; `Expectation::Absent`
is for a new file. Clippy `disallowed-methods` for `std::fs::write` and `File::create` in service
crates ("write through confined_files::write_atomically: it keeps the old file whole on a crash").

### 3.2 Append

```rust
let mut line = serde_json::to_vec(&entry)?;      // one object, no line break inside
line.push(b'\n');
log.append(&line, Durable::Yes)?;                 // one write of the whole line; then a flush
```

**R-PERS-4. An append is one whole line in one write, to a file opened for appending.**

- The line is built in memory first, ends with a line feed, and is at most 4 KiB (ps-3). One
  `write_all` on a descriptor opened with `O_APPEND`.
- A file more than one program appends to (the two logs in the vault) is appended under the
  exclusive advisory lock that exists today (`plain_file.rs:89-101`).
- Each line carries its format number, `"v"`.

**How durable each append is:**

| Line | Flush | Why |
|---|---|---|
| the act log's "will do" | full flush to the disk before the effect | invariant I6; costs 4 ms at the median here, once per act |
| the act log's outcome | none | if it is lost, the next start finds "will do" with no outcome and answers `unsettled`, which is safe |
| a run's counters (replaced whole, not appended) | full flush | a reservation must be on disk before its step (`crash-table.md`) |
| the ledger's lines; `llm-audit.jsonl`; `activity.jsonl` | none | a record. A lost ledger line is written again from a receipt; a lost log line costs only the line |
| the app log; a keeper's counts | none | evidence, not state |

MEASURED: Rust's `sync_all` and `sync_data` both cost 4.1 ms at the median here, which is the cost
of the full flush (`attack-fixes.md`, I4). So `Durable::Yes` is `sync_all`, and there are two
levels, not three: flushed to the disk, or handed to the operating system. An app crash loses
neither; only a power cut can lose the second.

*Why.* (a) A database for the logs: a second store and a new format the person cannot read.
(b) Rewrite the file on every line: a crash in the rewrite loses all of it. (c) Flush nothing: after
a power cut an act could have happened with no line. (d) Chosen: appends that cannot tear more than
their own last line, and a flush only where a lost line would let something run twice.

## 4. After a crash

**R-PERS-5. Every reader of an Atlas file accepts what a crash can leave.**

| Left behind | By | What the next reader does |
|---|---|---|
| a temporary beside a target | a crash between steps 1 and 5 of a replace | nothing reads it: its name starts with a dot and has a fixed shape. The vault-open sweep removes names of exactly those shapes (`temporary_name.rs:1-14`), never a file that merely mentions the marker |
| the old file | a crash before the rename | reads the old file. The act that was writing is `unsettled` or "did not", by its own `settled` |
| a last line with no line feed, or one that does not parse | a crash or a full disk inside an append | skips it and counts it. The next append first writes a line feed if the file does not end with one. The file is never rewritten to repair it |
| a log over its size | normal growth | trimmed by writing the kept lines to a new file and renaming it; an open "will do" is always kept (`failure-modes.md` 7.2) |
| some files of a change that touches several | a crash in the middle of an act on several files | there is no transaction across files. Each file is whole. The act writes in an order in which every prefix is valid (the new file before the link to it; the link removed before the file), and its receipt lists what was done per file. The agent undo store restores a turn's files |
| a file from a newer Atlas | a downgrade | shown as "written by a newer Atlas" and never rewritten |
| a file that is not what its format says | damage | consent: the safe default (nothing granted), said to the person. A record: the damaged part is skipped and counted. Rebuildable: deleted and rebuilt |

How the act log and the ledger agree after a crash between their lines is one table of its own:
`crash-table.md`.

*Why no transaction across files.* It needs a journal, which is a second store, for a case the door
already handles: the receipt says per target what happened, and `Unsettled` covers the rest.
*Held by.* Review. The replace, the append and the sweep each have their tests of a cut
(`atomic_write.rs`, `own_log/tests.rs`, `temporary_name.rs`), and each reader its own of a torn file; no
suite runs over the whole list.

## 5. Locks

**R-PERS-6. A lock keeps two writers of one computer apart; it is never what makes a write
correct.**

| Lock | Kind | Held for | If it cannot be taken |
|---|---|---|---|
| the act log's writer | exclusive `flock`, on a file beside the log that nothing replaces; never released while the app runs | from the first press to the end of the app process (Q43) | this process refuses every act: with `another-atlas` when another holds it, with `cannot-lock-record` when the disk cannot lock |
| a keeper's lock file | kernel record lock (core spec 7.9) | the life of the keeper | a second keeper for that agent exits |
| an append to a file two programs write | exclusive `flock` | one write | waits at most 2 s (ps-4), then the append fails with a code of class `not-now` |
| a replace | none | | the expectation check decides |

- A lock is never held across a wait on another program, a network call or a message to another
  actor. It is taken, the bytes are written, it is released.
- Taking a lock has a deadline. The two loops that wait for one today (`llm_audit/log_file.rs`,
  `git-history/src/briefing/prs/cache/confined.rs:52`) move to the one helper with the deadline.
- **A lock file is never deleted.** Deleting it while another program holds it gives two programs
  "the" lock.
- Advisory locks are not reliable on a network or cloud folder, and an editor ignores them. So a
  vault write is protected by R-PERS-3, and a vault lock only spares two Atlas programs a wasted
  write.

*Why.* (a) No locks: two tool servers interleave half lines in one log. (b) Locks as the guard:
false safety on exactly the folders people sync. (c) Chosen: locks for politeness, the expectation
for truth.

## 6. Encoding and line endings

**R-PERS-7. Atlas's own files have one form; the person's files keep theirs.**

| | Atlas's own files (app data, cache, `.ontology-atlas/`) | The person's files |
|---|---|---|
| Encoding | UTF-8, no byte-order mark | read as UTF-8. A byte-order mark is kept. A file that is not UTF-8 is not read: the code `not-utf8`, which exists today |
| Line ending | line feed; the file ends with one | kept: a file with any CRLF is written with CRLF (`document.rs:196-204`). A new file gets line feeds |
| Shape | a log is JSON Lines: one object a line. A settings file is JSON with two-space indent and sorted keys, so a diff is small | nothing is normalised: comments, blank lines and key order are kept (`document.rs:5`) |
| Time | whole milliseconds since 1970 in UTC, as a number (`"at"`, as `act_log.rs:13` has) | as the person wrote it |
| Text Atlas did not make | never stored (a name is a `Label` with control characters removed; a path is relative to its grant) | |

- `from_utf8_lossy` is allowed in one place: the process port, for a program's output that is
  shown and never written back. Anywhere else it would write replacement characters into a person's
  file.
- A path is compared and stored through `confined_files::real_path`, as `clippy.toml` already
  requires in place of `canonicalize`.

*Why not normalise the person's files.* A changed line ending or a removed byte-order mark shows as
a whole-file diff in Git, for a change the person did not ask for (trust promise 4: the data stays
ordinary Markdown).
*Held by.* The round-trip tests of `document.rs`: a CRLF file with a byte-order mark is read, patched and
written with every other byte equal. That no text read with `from_utf8_lossy` is written back is held by
review.

## 7. Permissions, scratch and size

**R-PERS-8. What Atlas creates, only the person can read.** App data, cache, log and scratch
folders are mode `0700`; files in them `0600`; a socket `0600` in a `0700` folder. A replaced vault
file keeps the mode it had.

**R-PERS-9. Withdrawn: scratch files made by one crate, `scratch-files`.** It was never built. Each scratch
file has its line and its owner on `app-files.toml` (R-PERS-1), and the owner removes what it made.

**R-PERS-10. Every file Atlas grows has a cap on the list, and something that enforces it.** The act
log is trimmed (Q13); the app log rotates (`observability.md`); a keeper's counts file is replaced,
not grown; the ledger is cut into one file per run when its fold at start becomes slow (`bot.md`).

*Held by.* The inventory test: a line of kind log with no `cap` fails. Four have none, by name in the test:
the two `llm-audit.jsonl`, of which nothing is dropped, `map-analysis.jsonl` and `panic.log`. That
something enforces the bound it names is held by review.

## 8. Across the joints

| Joint | How this file's rules cross it |
|---|---|
| an operation → the disk | through a port (`confined-files`, the log port); an operation holds no path it built itself |
| a write failure → the caller | `WriteError` already has a class and a public code (`atomic_write.rs:47,58`); each maps to one failure code: a conflict is `changed`; permission denied, disk full and read-only are `outside` with `what: disk` and the OS number |
| the page | reads no file and writes none; it sends an act and shows a failure sentence |
| the tool server | the same `confined-files` helpers and the same temporary names, so the app's sweep knows its debris |
| a keeper | writes its lock file and its counts file, nothing else (invariant I12) |
| tests | one in-memory double of the file port that can fail at each step; no test writes outside a folder the test owns |

## 9. Numbers

This file's numbers (`ps-1` to `ps-7`) are in [quality-and-budgets.md](../quality-and-budgets.md), section 8, with the package's other numbers.
