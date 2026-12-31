---
title: Answering questions about a Git repository without asking twice
doc_type: research
status: current
area: git
date: 2026-12-31
---

# Answering questions about a Git repository without asking twice

**Question.** Which caching and incremental techniques let a desktop tool answer questions about a Git
repository within 200 ms after a restart, with almost no idle processor time and bounded disk, and never
wrongly?

**Answer.** Keep small facts under names that cannot change, commit ids and pairs of content ids, and
after a restart read only the commits that came after the last head. The cleanup plan and the secret
search should not rest on a kept verdict. Such code exists already in young Rust projects, so a crate of
our own is not justified as a product today; a module inside Atlas is.

**What came of it the same day** [O]. We built this for dates, which this study had put behind the year of
commits. Following each path through merges as Git does gives the date Git has for that path alone, which made-up
histories confirm, and the first look after one merge went from 1,274 to 33 ms
([the improvement](../improvements/app-speed/commit-dates-are-kept-until-history-changes.md)). It does
not need the old head to be an ancestor. The year of commits fell from 214 to 27 ms on a copy, 87 % less,
under the 90 % asked of the work, and was not built. What follows is the study as it stood before.

**Marks.** [P] read in a primary source; [H] told second-hand or seen only in a search result, so
unconfirmed; [O] our reading, arithmetic or guess. Most pages were read through a fetching tool's summary.
No experiment was run for this file: every saving below is a guess unless it says "measured".

## What Atlas has already

Found in our own code on 2026-12-31 [O]:

- `HistoryState` in `hardened-git` names what a history answer depends on: the head, the shallow file, the
  grafts and the replace refs.
- `kept_dates` in `document-recheck` keeps dates under that state, in memory. A new head empties it and a
  restart loses it.
- `kept_index` in `hardened-git` keeps a private Git index between two `status` questions of one process.
- `vault-index` keeps rows in SQLite on disk, under the stamp of one Markdown file.

Two steps are missing: a history answer that survives a restart, and one that is carried over to a new head.

## Ranked: what fits the five reads

| | Technique | Reads | Saving (guessed) | What makes it wrong |
|---|---|---|---|---|
| 1 | Facts per commit, and a last head to go on from | Year of commits, 322 ms; perhaps dates, 551 ms | Year to 30 to 80 ms; first read ever unchanged | Rewritten history; replace refs, grafts, shallow file; a rule of ours that changed |
| 2 | Answers kept under two content ids | Counted lines, 488 ms | At best near the 183 ms a second read takes today | An input left out of the key: settings, attributes, Git's version |
| 3 | Git's own helpers: changed-path filter, `last-modified` | Dates, 551 ms; one document, 1.1 s | Two to six times, by others' figures | Nothing goes stale; it writes into the person's folder, or needs a recent Git |
| 4 | The last answer shown at once, marked, while the true one is made | Cleanup plan, 970 ms | First sight under 200 ms; the true plan as slow as today | A person acting on the old plan |

### 1. Facts per commit, and a last head to go on from

A commit's id fixes its content, so its author, date, parents and changed names need reading once [O].
Two Rust programs work so. fallow keeps the last commit it read; if that is still an ancestor it reads only
what came after, else everything (S1) [P]. commitscape asks whether its old end points are still reachable
and names "history rewritten" as a reason to start again (S2) [P]. Jujutsu builds an index from the nearest
ancestor state that has one, adds the missing commits, and reindexes when a file is damaged or of another
version (S3) [P].

**What makes it wrong.** A replace ref makes one id give another object (S4) [P]. A shallow file makes Git
treat commits as roots, and deepening changes it (S5) [P]. So the key is the commit id, our `HistoryState`
without its head, and the version of our rule [O]. A year is a moving window: keep the date with each fact and cut
when asked, never when stored [O].

**Dates are harder than the year.** By default `git log -- path` follows only one parent of a merge when
the file is the same on that side (S6) [P]. A date found from the old head therefore need not be the one a
full walk from the new head gives [O]. That is why dates stay "perhaps".

**Cheapest refutation.** On a copy, walk 500 heads forward, then 50 jumps: amend, rebase, reset, a merge
of an old branch. After each, compare the carried answer with a full one. One difference ends it for that
read. Then restart with one new commit: over 200 ms ends it too.

### 2. Answers kept under two content ids

The study of build systems parts two kinds of record: one that keeps only the hashes of the inputs, to say
whether the value at hand is still right, and one that keeps the value too, so that another worktree can
take it over (S7) [P]. How many lines differ between two contents is the second kind, and very small. Ten
worktrees with the same two contents share one row [O].

**What makes it wrong.** The same study warns that looking only at the first inputs needs work that always
gives the same result (S7) [P]. Our count of changed lines was left unkept because Git's settings and
attributes can change it. `hardened-git` already switches off outside diff programs and text converters [O];
what is left must be switched off or stand in the key.

**Cheapest refutation.** First time the parts of the 488 ms. If comparing contents takes under 290 ms of
it, the goal is out of reach this way. Then over 50 heads count how often a pair returns; under 80 % is too
few.

### 3. Git's own helpers

**Changed-path filter.** For each commit Git can keep a small summary that says "surely not" or "perhaps"
about a path; after "perhaps" it compares as before, so answers stay the same (S9) [P]. The engineer
who described it saw about 6 times on random paths and up to 20 on rarely changed ones, on a server (S9)
[P]. Our quick look in `docs/ideas/work-out-only-what-changed.md` saw 72 to 19 ms for one file and 819 to
510 ms for forty. It says "perhaps" for commits of over 512 paths (S8). Git uses it for several
plain paths since 2.51 and for wildcards since 2.52 (S10) [P]. It is off unless asked for, and the
documentation urges care where several versions of Git share a repository (S11) [P]. It is not used with replace refs, grafts
or a shallow clone (S12) [P]. It writes into the person's Git folder. Git looks for it in the local object folder first and
then in each borrowed one (S12) [P], so it might stand in a folder of ours that borrows theirs; we have not tried this [O].

**`git last-modified`,** new in 2.52, tells the last commit of many paths in one run. Its page calls it
experimental (S13) [P]. GitHub measured 3.96 s for one `log` per entry against 0.72 s (S14) [P]. The Git on
the owner's Mac is 2.54, so it can be tried today; older ones need the present way [O].

**A warning about versions.** An issue at GitLab reports `log --follow` on one file at 3.3 s with Git 2.52
and 389 s with a later one (S15) [P]. What Git costs is not a constant of ours.

**Cheapest refutation.** Ask for the 444 paths by both ways and by `git log -1` each, in mixed order, with and
without the filter, and compare dates and processor time.

### 4. The last answer shown at once, marked

The web has a rule for this: a cache may hand out a stale answer for a stated time while it asks again
(S16) [P]. The cleanup plan suits it, because everything is read again right before a deletion [O]. The
kept plan must look old, and its delete button must wait for the new one [O]. For the secret search it is
unfit: a stale "clear" shows a secret.

**Cheapest refutation.** Log how often the new plan differs from the one shown. If more than one opening in
ten changes a verdict, a loading picture is more honest.

## How a kept answer is known to be right

- **Names that cannot change** need no check; only what the name leaves out does [O].
- **Stamps.** Git trusts a file's time and size, and reads the content again when the file is as young as
  the index, since a change in the same tick with the same size cannot be seen (S17) [P]. Our two-second
  rule is the same idea [O].
- **Revision counters.** Salsa counts revisions, notes when each input last changed, and when a result
  comes out equal it counts as unchanged, so nothing after it runs (S18) [P]. Shake does it with two times
  per result; a value changed and changed back is redone there, but not where hashes are kept (S7) [P].
- **Adapton** marks what may be out of date first and repairs it only when somebody asks (S19) [H].

## What breaks work carried further

| | Rewritten history | `gc` | Shallow, replace refs, grafts | Partial clone | Several worktrees |
|---|---|---|---|---|---|
| Facts per commit with a last head | Facts stay right, the set changes: full read of ids, no new facts [O] | The old head may be gone after two weeks (S20) [P]; then a full read | Part of the key (S4, S5) | A missing object is "not known", never fetched [O] | One store; one head each, since refs are shared and `HEAD` is not (S21) [P] |
| Git's commit-graph and filter | Nothing: it is about commits, not branches [O] | Git's own care [O] | Not used (S12) [P] | Not checked | Shared [O] |
| Reachability bitmaps | Nothing [O] | Tied to one pack by its checksum (S22) [P], so remade | Not checked | Needs every object to have its parents in the pack (S22) [P] | Shared; one per repository (S22) [P] |
| Incremental views | A removal must be sent as a negative change (S23) [P] | Nothing | As the first row [O] | As the first row [O] | One input for each head [O] |

## What is held, and what goes

**Eviction hardly matters here.** Facts for 27,553 commits at 100 to 200 bytes are 3 to 6 MB [O], so
everything fits. SIEVE won on 1,559 web traces, but its own curves draw together as the cache nears the
size of what is used, and with a very small cache other rules win on some sets (S24) [P]. S3-FIFO (S25) [H]
and W-TinyLFU (S26, summary only) [P] were also tested on large shared caches. Ours should drop whole
repositories by last use and old rule versions at once, as `vault-index` does [O].

**SQLite is enough.** It read 10 KB pieces about 35 % faster than single files, warm, in 2017, and did
worse cold (S27) [P]. In redb's own test SQLite made 370,000 random reads a second and redb 1.18 million
(S28) [P]. At that pace 27,553 single reads cost about 75 ms [O], so facts should be read as a few packed
rows, not one by one. A memory-mapped file of our own would save little and bring its own damage checks [O].

**One question, one run.** moka and quick_cache let several callers wait for one computation (S29, S30) [P].
Atlas does this for some reads already; neither crate keeps anything over a restart.

## Several processes, one computer

- One writer and many readers, on one computer and never on a network drive (S31) [P]. With our setting a
  power cut may lose the last writes but not the file (S31) [P]: right for facts that can be made again [O].
- SQLite 3.7.0 to 3.51.2 could damage a file when two connections wrote or tidied up at the same instant;
  3.51.3 repaired it (S31) [P]. Our `rusqlite` 0.44.0 brings 3.55.0 (S32) [P], so Atlas is past it.
- A database must not be renamed or deleted while another process has it open, nor copied while a
  transaction runs (S33) [P].
- Sapling's log shows the other way: append only, a small file says how much of it counts, writers take a
  lock, readers none, and a failed checksum is an error, not an answer (S34) [P].
- **Untrusted content.** Any program of the same person can write our cache folder, agents included. So a
  row may save time but never grant anything: no kept "no secret here" and no kept "safe to delete" [O].
- **Privacy.** Ids, dates and counts suffice. File names tell something, so keep them only for cited files
  and the map's folder; keep "mine or not", not the address of an author [O].

## What exists

| | Licence, last release seen | Does for this | Does not |
|---|---|---|---|
| commitscape-index (S2) | MIT or Apache-2.0; 0.6.0, 2026-12-11 | Whole and incremental read, lines per commit, blame per head, reasons to rebuild, a lock | Calls itself early; two stars; not offered as a library; no care for shallow clones or replace refs in the three files and the Git reader we saw |
| fallow-core (S1) | MIT; 4.2.0, 2026-12-30 | Goes on from the last commit, else all | Inner part of a program; one head |
| git-history (S35) | Apache-2.0; last push 2025-12-21 | One file's versions into SQLite, skipping commits seen | Python; silent on rebase |
| gry-index (S36) | Apache-2.0; 1.0.8, 2026-12-28 | Code index redone for changed files | Reads every file each time; not about history |
| gitoxide (S37) | MIT or Apache-2.0; gix 0.91.0, 2026-11-22 | Reads commits and the commit-graph in Rust | Blame is not yet as fast as Git's by its own account; whether it reads the changed-path filter we could not confirm |
| Jujutsu (S3) | Apache-2.0; 0.48.0, 2026-12-03 | An index per state, with changed paths | Own repository folder; its changed-path index is called experimental and may take tens of minutes to build |
| Git's own watcher (S38) | GPL-2.0, a program we call | `status` without looking at every file | One watcher for each worktree; no network drives; it knows files, not history |
| Watchman (S39) | MIT; 2026-12-28 | Changes since a clock | After its own restart it is said to list all files anew [H]; one more service |
| Salsa (S18) | MIT or Apache-2.0; 0.29.0, 2026-12-16 | Redoes only what changed; writing to disk is an extra that is off | Knows nothing of Git; first release 1.0 not out |
| moka, quick_cache (S29, S30) | MIT or Apache-2.0, 0.12.16, 2026-08-09; MIT, 1.0.0 | Memory caches | Nothing on disk |
| redb, fjall (S28, S40) | MIT or Apache-2.0; 5.0.1, 2026-12-02; 3.1.13, 2026-10-25 | Stores in Rust | A second engine beside SQLite; fjall allows one process only |
| LMDB (S41) | OpenLDAP licence, outside our list | Fast reads | Ruled out by licence |

## Attractive, and unfit

- **Salsa or a dataflow engine** (S18, S23). Five questions with one or two inputs do not need a graph of
  dependencies [O]. Look again when the reach of a change is worked out as an agent types.
- **Reachability bitmaps** (S22). They tell which objects can be reached; none of the five waits for that [O].
- **Watching files to survive a restart.** What changed while Atlas was closed is not in a watcher's
  memory; Watchman is said to answer with everything then (S39) [H]. The kept index needs a look at the disk [O].
- **A newer eviction rule, a faster store.** Neither is where the time goes [O].
- **Keeping the secret verdict or the cleanup verdict on disk.** See "Untrusted content".
- **Reading history through gitoxide for speed.** With unfinished blame it would have
  to earn its place by measurement (S37) [P].

## Is there a gap for a crate of our own?

**No, not today.** commitscape-index holds nearly the whole mechanism, under a licence we could use, and
fallow holds the core of it in one file. Both began in 2026 and are parts of programs, so what is missing
is a stable library that promises "equal to a full read" and says what it depends on, with replace refs,
shallow clones and several worktrees tested. That is a smaller gap than a new idea [O]. Possible users:
Git windows, review tools and code-health tools; we found none asking for it, and did not search their
issue lists.

Our order would be: build technique 1 as a module of its own inside Atlas, with the comparison against a
full read as its test; compare it with commitscape-index on the same copy; split it off only when a second
program wants it [O].

## Not verified

- Every saving marked as guessed. The tests above would settle them.
- Whether commitscape-index answers rightly for shallow clones and replace refs: run it on such a copy. Its
  walk over merges (`walk.rs`) was not read.
- Whether a changed-path filter works from an object folder of ours that borrows the person's.
- Mercurial keeps a history of lines so that blame is quick; its site refused us (S42).

## Sources

| Id | Source | Author, published | Read | Licence or terms | What we took | Words | Strength |
|---|---|---|---|---|---|---|---|
| S1 | [fallow-core, churn.rs](https://docs.rs/crate/fallow-core/2.97.0/source/src/churn.rs), [crate page](https://docs.rs/crate/fallow-core/latest) | fallow contributors, 2026-12-30 | 2026-12-31, part | MIT | Last commit, ancestor test, else all; 2.97.0 read, 4.2.0 is the latest | ours | rule |
| S2 | [commitscape-index, cache](https://docs.rs/crate/commitscape-index/0.6.0/source/src/cache/mod.rs), [line store](https://docs.rs/crate/commitscape-index/0.6.0/source/src/cache/line_store.rs), [blame store](https://docs.rs/crate/commitscape-index/0.6.0/source/src/cache/blame_store.rs), [README](https://github.com/pixelactstudio/commitscape) | Dev Talan, 2026-12-11 | 2026-12-31, part | MIT or Apache-2.0 | The nearest existing thing and its rebuild reasons | ours | rule |
| S3 | [jj-lib, index store](https://docs.rs/crate/jj-lib/0.42.0/source/src/default_index/store.rs), [changelog](https://github.com/jj-vcs/jj/blob/main/CHANGELOG.md) | Jujutsu contributors, 2026-12-03 | 2026-12-31, part | Apache-2.0 | Index from the nearest ancestor state; changed paths apart | ours | rule |
| S4 | [git-replace](https://github.com/git/git/blob/master/Documentation/git-replace.adoc) | Git contributors, undated | 2026-12-31, part | GPL-2.0; ideas only | One id can give another object | ours | rule |
| S5 | [shallow](https://github.com/git/git/blob/master/Documentation/technical/shallow.adoc) | Git contributors, undated | 2026-12-31, part | GPL-2.0; ideas only | Listed commits count as roots | ours | rule |
| S6 | [History simplification](https://github.com/git/git/blob/master/Documentation/rev-list-options.adoc) | Git contributors, undated | 2026-12-31, part | GPL-2.0; ideas only | Which parent of a merge is followed | ours | rule |
| S7 | [Build Systems à la Carte: Theory and Practice](https://www.microsoft.com/en-us/research/uploads/prod/2020/04/build-systems-jfp.pdf) | Andrey Mokhov, Neil Mitchell, Simon Peyton Jones, 2020 | 2026-12-31, part | CC BY 4.0 at the journal, as a search told | Kinds of record and what each needs; section 5 read | ours | asserted |
| S8 | [Commit-graph format](https://github.com/git/git/blob/master/Documentation/gitformat-commit-graph.adoc) | Git contributors, undated | 2026-12-31, part | GPL-2.0; ideas only | Filters, the bound of 512 | ours | rule |
| S9 | [Commit graph IV: Bloom filters](https://devblogs.microsoft.com/devops/super-charging-the-git-commit-graph-iv-bloom-filters/) | Derrick Stolee, 2018-07-16 | 2026-12-31, part | No licence seen; ideas only | 6 and 20 times; false alarms cost only time | ours | measured |
| S10 | [Git 2.51 notes](https://github.com/git/git/blob/master/Documentation/RelNotes/2.51.0.adoc), [2.52 notes](https://github.com/git/git/blob/master/Documentation/RelNotes/2.52.0.adoc) | Git maintainers, 2025 | 2026-12-31, part | GPL-2.0; ideas only | When the filter serves several paths | ours | rule |
| S11 | [Commit-graph settings](https://github.com/git/git/blob/master/Documentation/config/commitgraph.adoc) | Git contributors, undated | 2026-12-31, part | GPL-2.0; ideas only | Off unless asked; mixed versions | ours | rule |
| S12 | [Commit-graph design](https://github.com/git/git/blob/master/Documentation/technical/commit-graph.adoc) | Git contributors, undated | 2026-12-31, part | GPL-2.0; ideas only | When it is not read | ours | rule |
| S13 | [git-last-modified](https://github.com/git/git/blob/master/Documentation/git-last-modified.adoc) | Git contributors, undated | 2026-12-31, part | GPL-2.0; ideas only | One run for many paths; experimental | ours | rule |
| S14 | [Highlights from Git 2.52](https://blog.github.com/open-source/git/highlights-from-git-2-52/) | Taylor Blau, 2025-11-17 | 2026-12-31, part | No licence seen; ideas only | 3.96 s against 0.72 s | ours | measured |
| S15 | [Git at GitLab, issue 881](https://gitlab.com/gitlab-org/git/-/issues/881) | GitLab, undated | 2026-12-31, part | No licence seen; facts only | A slowdown between versions | ours | measured |
| S16 | [RFC 5861](https://www.rfc-editor.org/rfc/rfc5861) | Mark Nottingham, 2010-05 | 2026-12-31, part | IETF Trust terms, not opened; ideas only | Stale answer while asking again | ours | rule |
| S17 | [Racy Git](https://github.com/git/git/blob/master/Documentation/technical/racy-git.adoc) | Git contributors, undated | 2026-12-31, part | GPL-2.0; ideas only | Young files are read again | ours | rule |
| S18 | [Salsa, the algorithm](https://salsa-rs.github.io/salsa/reference/algorithm.html), [Cargo.toml](https://github.com/salsa-rs/salsa/blob/master/Cargo.toml) | Salsa contributors, 2026-12-16 | 2026-12-31, part | MIT or Apache-2.0 | Revisions, equal results, extra for disk | ours | rule |
| S19 | [Adapton](https://www.cs.umd.edu/~mwh/papers/hammer13adapton.html) | Matthew Hammer and others, 2014 | 2026-12-31, search result | No licence seen; ideas only | Mark first, repair on demand | ours | asserted |
| S20 | [git-gc](https://github.com/git/git/blob/master/Documentation/git-gc.adoc) | Git contributors, undated | 2026-12-31, part | GPL-2.0; ideas only | Two weeks | ours | rule |
| S21 | [git-worktree](https://github.com/git/git/blob/master/Documentation/git-worktree.adoc) | Git contributors, undated | 2026-12-31, part | GPL-2.0; ideas only | What worktrees share | ours | rule |
| S22 | [Bitmap format](https://github.com/git/git/blob/master/Documentation/technical/bitmap-format.adoc) | Git contributors, undated | 2026-12-31, part | GPL-2.0; ideas only | Tied to one pack, needs all parents | ours | rule |
| S23 | [Differential dataflow](https://github.com/TimelyDataflow/differential-dataflow), [DBSP](https://arxiv.org/abs/2203.16684) | Its contributors, undated; Mihai Budiu and others, 2022-03-30 | 2026-12-31, part | Not seen; paper CC BY 4.0 | Changes in, changes out; summary of the paper only | ours | asserted |
| S24 | [SIEVE](https://junchengyang.com/publication/nsdi24-SIEVE.pdf) | Yazhuo Zhang and others, 2024 | 2026-12-31, part | No licence seen; ideas only | Results by cache size; pages 6 to 11 read | ours | measured |
| S25 | [S3-FIFO](https://junchengyang.com/publication/sosp23-s3fifo.pdf) | Juncheng Yang and others, 2023 | 2026-12-31, search result | No licence seen; ideas only | Tested on 6,594 traces | ours | measured |
| S26 | [TinyLFU](https://arxiv.org/abs/1512.00727) | Gil Einziger, Roy Friedman, Ben Manes, 2015-12-03 | 2026-12-31, part | arXiv non-exclusive licence; ideas only | Admission by frequency; summary only | ours | asserted |
| S27 | [Faster than the file system](https://www.sqlite.org/fasterthanfs.html) | SQLite, 2017 | 2026-12-31, part | Public domain by general knowledge; ideas only | 35 % warm, worse cold | ours | measured |
| S28 | [redb](https://github.com/cberner/redb) | redb contributors, 2026-12-02 | 2026-12-31, part | MIT or Apache-2.0 | Reads a second, its own test | ours | measured |
| S29 | [moka](https://github.com/moka-rs/moka) | moka contributors, 2026-08-09 | 2026-12-31, part | MIT or Apache-2.0 | One computation for several callers | ours | rule |
| S30 | [quick_cache](https://github.com/arthurprs/quick-cache) | Its contributors, undated | 2026-12-31, part | MIT | The same, with S3-FIFO | ours | rule |
| S31 | [Write-ahead logging](https://www.sqlite.org/wal.html) | SQLite, 2026 | 2026-12-31, part | Public domain by general knowledge; ideas only | One writer, one computer, a repaired fault | ours | rule |
| S32 | [rusqlite 0.44.0, upgrade script](https://github.com/rusqlite/rusqlite/blob/v0.44.0/libsqlite3-sys/upgrade.sh) | rusqlite contributors, 2026 | 2026-12-31, part | MIT by general knowledge | Brings SQLite 3.55.0 | ours | rule |
| S33 | [How to corrupt a database](https://www.sqlite.org/howtocorrupt.html) | SQLite, undated | 2026-12-31, part | Public domain by general knowledge; ideas only | Renaming, deleting and copying while open | ours | rule |
| S34 | [sapling-indexedlog, log.rs](https://docs.rs/crate/sapling-indexedlog/0.1.0/source/src/log.rs) | Meta, 2024-11-12 | 2026-12-31, part | MIT | Append-only log for several processes | ours | rule |
| S35 | [git-history](https://github.com/simonw/git-history) | Simon Willison, 2025-12-21 | 2026-12-31, part | Apache-2.0 | Skips commits seen | ours | rule |
| S36 | [gry-index](https://docs.rs/crate/gry-index/latest) | gry, 2026-12-28 | 2026-12-31, part | Apache-2.0 | Changed files only, after hashing all | ours | asserted |
| S37 | [gitoxide, state of its crates](https://github.com/GitoxideLabs/gitoxide/blob/main/crate-status.md) | gitoxide contributors, 2026-11-22 | 2026-12-31, part | Apache-2.0 by GitHub's label; MIT too by general knowledge | What is and is not done | ours | rule |
| S38 | [Git's file watcher](https://github.com/git/git/blob/master/Documentation/git-fsmonitor--daemon.adoc) | Git contributors, undated | 2026-12-31, part | GPL-2.0; ideas only | Platforms and limits | ours | rule |
| S39 | [Watchman, query](https://meta.github.io/watchman/docs/cmd/query), [clocks](https://meta.github.io/watchman/docs/clockspec) | Meta, undated | 2026-12-31, part | MIT (repository) | What a clock is; nothing there about a restart | ours | rule |
| S40 | [fjall](https://github.com/fjall-rs/fjall) | fjall contributors, 2026-10-25 | 2026-12-31, part | MIT or Apache-2.0 | One process only | ours | rule |
| S41 | [LMDB, header](https://github.com/LMDB/lmdb/blob/mdb.master/libraries/liblmdb/lmdb.h) | Howard Chu, Symas, 2021 | 2026-12-31, part | OpenLDAP Public License | Licence and limits | ours | rule |
| S42 | [Mercurial, fastannotate](https://repo.mercurial-scm.org/hg/file/6.8/hgext/fastannotate/__init__.py) | Mercurial contributors, undated | 2026-12-31, refused | Not seen | nothing | none | none |
