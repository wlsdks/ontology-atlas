# hardened-git

The one place that starts the person's own `git` against a repository that may be attacker
authored: a vault or a connected source can carry a config that makes `git` run code on `status`,
`add` or `log`. Every run goes through this crate, which neutralises what the repository's own
config could execute before `git` honours it. It depends on neither `tauri` nor an async runtime,
and it and `confined-files` are the only crates that may name `std::process`.

| File | Owns |
|---|---|
| `src/argv.rs` | The argument list of a run: no bare or embedded repository, no fsmonitor, literal pathspecs, no `log.follow`, no mailmap a config names, no diff order file and no file of commits a blame skips, hooks off except for a person's commit, a merge marked as theirs (`as_persons_merge`) and the worktree of `src/persons_worktree.rs` (`as_own_run` marks one Atlas makes by itself, which `git` also refuses where nobody set a name and an email), no diff, textconv or signature program, and on a network run no `ext::` transport, no submodule update, no automatic clean-up and no stash of unsaved edits. A `git diff` never writes the repository's index |
| `src/environment.rs` | The environment of a run: no setting that conflicts with literal paths or relocates the repository, no prompt, no editor, and on a read no lazy fetch, no transport and no optional lock, which is what keeps `git status` from writing the index; and, where a stand-in for a filter asks for it, a name that tells the run's own `git` from one a hook starts |
| `src/config_overrides.rs` | Turning off the programs a repository's own config names: a filter and a `git-lfs` extension pass content on where a run only compares and get what `filter_values.rs` gives where it stores or writes files, a merge driver becomes `git`'s text merge, each unless the person's own config gives that name a program (in `merge-tree`, which only looks, none of the person's drivers starts either), and a named hook, an alias that stands in for a missing helper, a helper that is a file of the repository, `core.alternateRefsCommand` and `gc.recentObjectsHook` do not start. A commit Atlas makes by itself starts no named hook of any config, the person's own too, and is not signed where the repository names the signing program (`own_commit_goes_unsigned` tells, so that the app holds a commit that must be signed). `merge_starts_named_signer` tells the same of a merge, for whoever merges with nobody there. A run is refused when a repository setting would be read under a condition the check did not meet |
| `src/program_keys.rs` | The one table of the keys that name a program or a file `git` reads whole; what `git config` is asked for and what a config's text is searched for both come from it |
| `src/named_programs.rs` | What each of those keys comes to, kept until a file that decided it changes; a config that includes other files is read for every run |
| `src/nested_repositories.rs` | Whose config counts: `git status` runs `git` in every checked-out submodule and a pull may run it in any that is kept, so theirs are read too, at any depth, within a bound on count and time that only a folder made for it meets |
| `src/direct_read.rs` | Reading a config's text and an index without `git`, so that a submodule that names no program and holds no other repository costs no process; what these readers do not know for sure they leave to `git` |
| `src/filter_values.rs` | What stands in for a filter that does not run, where a run stores or writes files: it passes on only what the index already holds, tells the run's own `git` that any other file it merely looks at differs, and stops `git` at one the run would store. `git` looks at every file as new as the index on nearly every run, so a value that always fails would break a commit over a file nobody touched |
| `src/replaced_filters.rs` | Refusing, before `git` starts and with the files' names, a run that would store or write a file whose filter only the repository's config names: a tool that encrypts files in `git` registers its filter there, and without it `git` would store plain text. A verb nobody listed is refused over any such file |
| `src/stopped_by_filter.rs` | `checked_output`: a run that failed at such a file after it started gets the same refusal with the file's name, and no line with what stands in for the filter is passed on. `run_git` reads every answer through it, and so does whoever starts a `hardened_command` and shows what `git` said |
| `src/late_config.rs` | Whether a pull could change the repository's config for a program that reads it afterwards: the config comes from a file of the working tree, and a filter program of the person's or a merge strategy that is a script would start |
| `src/repository_files.rs` | Where a repository keeps its files, and the stamps (size, times, inode) that say whether they are still the ones read |
| `src/text_files.rs` | The files of text `git` reads whole, at a fixed place (`info/attributes`, `info/exclude`, `info/grafts`, `info/sparse-checkout`, `objects/info/alternates`, `shallow`) or named by the repository's config (`core.attributesFile`, `core.excludesFile`): the run is refused when one is a pipe, a device or larger than 16 MiB |
| `src/pre_read.rs` | The `git` runs made before the one asked for, with a time limit and a size limit: the run is refused when one cannot finish, cannot read the config, or finds a name that cannot be turned off |
| `src/last_moment.rs` | `ending_by`: every run that one question starts, with what each asks first, ends by one moment, held for the thread that asks |
| `src/runner.rs` | `hardened_command`, the one way to start a hardened `git`, and `run_git`: one process, bounded output on both streams, a timeout that can end a process group of its own, standard input, no console window, and no wait on a stream a process git left running still holds |
| `src/index_copy.rs` | The index a `git diff` with the files on disk reads: a copy in a private folder of the system's temporary folder, gone after the run; one that a killed process left goes a day later. `git diff` leaves out a file that was only touched and then writes the index, and no setting turns off the second alone. `hardened_command` makes no copy, so a `diff` started from there lists a touched file |
| `src/kept_index.rs`, `src/kept_index/` | For a question asked again and again (`GitInvocation::kept`): a private index kept from one to the next, so that `git` reads each touched file and each unchanged folder once. `question.rs` says which runs are such a question and what `git` is told for them, `rules.rs` which files besides the index decide the answer, or would if they were there, `run.rs` what of a run is kept. Anything it does not know for sure is asked of the repository's own index, and so is every question outside a local APFS disk |
| `src/persons_worktree.rs` | `add_persons_worktree`, the one run whose repository programs start: the new worktree a person starts work in runs that repository's `post-checkout` hook and content filters, as in their terminal. It writes its own arguments, so it can be no other command |
| `src/history_state.rs` | `HistoryState`: the commit `HEAD` names plus the shallow, graft and replacement files, so a caller can keep what a `log` said until one of them moves; and the commits a shallow clone ends at, which date nothing |
| `src/head_moves.rs` | `head_moves`: the log Git keeps of where `HEAD` or a branch stood, and which of its rows made a commit there and did not only move to one |
| `src/repo_path.rs` | `RepoPath`: a place in a repository, checked when built; the names an agent wrote are refused for any spelling that could be an option, and the real names of a folder never are |
| `src/repository.rs` | `Repository`: typed reads (head, status, history, blobs, touched paths) built from checked values |
| `src/working_tree.rs` | `git status --porcelain=v2 -z` read as rows and a head |
| `src/touch_history.rs` | `git log -z --raw` read as the paths each commit touched |

Start with `Repository` for a read and `run_git` for a verb the typed reads do not cover. The app
starts its own runs from `hardened_command` and reads them with `checked_output`. The
tests: `tests/hostile_repositories.rs` plants a repository whose config would run a program and
shows none runs, `tests/repository_programs.rs` does so for the programs a pull, fetch or merge
reaches and compares the merge with `git`'s own, `tests/nested_repositories.rs` does so for
submodules and for a config that changes between two runs, `tests/endless_files.rs` plants a pipe
and a huge file where `git` reads a whole file, `tests/index_left_alone.rs` asks each kind of question
beside a file that was only touched and compares the Git folder before and after,
`tests/repeated_questions.rs` compares the answers over a kept index with plain `git`'s after named changes
and after steps drawn by chance, and `tests/typed_reads.rs` holds the typed reads against real repositories.

The files `git` keeps for itself at a fixed place (`HEAD`, `index`, `packed-refs`, a ref, a pack, the
commit graph, the alternates of an alternate) are not looked at first. Only a folder received with
its `.git` could hold a pipe there, no config can name one, and a typed read ends at its timeout.

A merge driver whose whole value is `true` or `:` stays as it is. It says "keep our version of this
file", and no program of the repository runs for it.

The programs a network run connects, signs in, signs and moves large files with (`core.sshCommand`,
`core.gitProxy`, `credential.helper`, `remote.<name>.uploadpack`, `receivepack` and `vcs`,
`gpg.program`, `gpg.<format>.program`, `gpg.ssh.defaultKeyCommand`, `lfs.standalonetransferagent`,
`lfs.customtransfer.<name>.path` and `args`) are not turned off, because a fetch, a signature or a
download would fail without saying why. `repository_network_program` names the first one that the
repository or a submodule sets, or for a pull the setting `src/late_config.rs` found, and the app's
network commands refuse to run when there is one. The same settings in the person's global config
keep working.
