---
paths:
  - "src/shared/lib/**/tauri-*.ts"
  - "src/entities/vault-session/**"
  - "src/features/docs-vault-local/**"
  - "src-tauri/src/**"
  - "src-tauri/capabilities/**"
  - "src-tauri/*.json"
  - "src-tauri/crates/{act-door,agent-file-scan,agent-harness,agent-setup,agent-steps,agent-undo,agents-at-work,atlas-hand,automations,branch-acts,build-depth,build-output-clearing,changed-file,computer-load,confined-files,connected-code,document-recheck,folder-projects,git-accounts,git-auto-pull,git-calls,git-history,git-review,granted-vault,gray-area,hand-rules,hardened-git,mac-hand,mcp-server,open-folder,project-source,repository-survey,session-reading,shown-changes,source-library,source-reads,source-scan,standing-reasons,started-work,stopped-merge,task-changes,ticket-ties,turn-door,vault-agent,vault-archives,vault-index,vault-screens,vault-search,vault-validation,work-screen,work-tickets,workarounds,worktree-cleanup,worktree-conflicts,worktree-files}/**"
  - "tests/e2e/web-surface-smoke.spec.ts"
  - "tests/e2e/design-audits/responsive-overflow-audit.spec.ts"
  - "src/shared/config/mcp/mcp-server-launch.ts"
  - ".github/workflows/e2e.yml"
---

# Written exceptions to local-first reads

Each section is one written exception to `local-first.md`'s rule against reads
outside the vault, in decision order: what it may read, run, send or write, its
gate and its record (`surfaces.md` owns the bridge roster). Another exception
needs a decision record and a section here.

Nine of Workshop's (the third, fifth, sixth, ninth, thirteenth, fourteenth,
twentieth, thirtieth and thirty-first) live in `surface-exceptions-workshop.md`, in the same order and
numbering; a folder a Workshop slice creates adds its path to that file in the
same commit. The fifteenth, a terminal profile's Claude login, is gone
(`cbd5ffbb`): no code reads a Claude sign-in.

## Reading the person's agent config files

The first:

| | |
|---|---|
| Files | `~/.claude.json` (user scope plus **only** the open folder's `projects[<path>]` block), `~/.codex/config.toml`, `~/.cursor/mcp.json`, and the open folder's `.mcp.json` |
| Returned | server name, transport, command and arguments or URL, and env/header **key names** |
| Never returned | any `env` or `headers` **value**, and any other file |
| Direction | read only; `discovery_never_writes_anything` fails the build if a writer appears |
| Gate | `no_env_value_survives_serialization` in `src-tauri/crates/agent-setup/src/connectors.rs` |

A fifth file, or any value, needs a record.
`resolve_connector_runtimes` maps a fixed allow-list (`npx`, `node`, `uvx`,
`python3`, `docker`) to an absolute path or nothing, opening, taking and running
nothing else (`the_runtime_allow_list_is_fixed_and_small`). Connector tokens
live only in the OS keychain.

## Reading a connected repository's harness files

The second, for Harness only:

| | |
|---|---|
| Files | root guides (`AGENTS.md`, `CLAUDE.md`, the Gemini, Cursor and GitHub Copilot guide files, the agent ignore files, `.gitignore`), one-level `<dir>/AGENTS.md`, files under `.claude/{rules,hooks,skills,agents}`, `.agents/{skills,agents}`, `.cursor/rules`, `.codex/hooks`, one-level `.githooks/*`, `.github/workflows/*.y(a)ml`, `.github/check-programs.yml`; `docs/experiments/*.md` (not `README.md` or a subfolder) in Experiments' own listing pass, at most the 2,000 greatest names and 256 KiB a file; and `atlas-push-times.tsv` in the repository's common Git folder, found as the sixteenth finds it (a `.git` folder, or a `.git` file's `gitdir:` admin folder inside its `commondir`'s `worktrees/` that names the root back, or, with no `commondir`, the folder its `gitdir:` names, unless that is another checkout's `.git`), by fixed name, regular, no link followed, a single name (no hard link), at most its last 256 KiB |
| Returned | those files' text; from `.mcp.json`, `.claude/settings.json`, `.codex/hooks.json`, `.codex/config.toml` and the root `package.json` only server names, hook commands, permission counts, MCP headers and scripts; every other file's name, never its text; from `atlas-push-times.tsv` its whole lines (lane names, outcomes, seconds, end times, budgets and the branch names the record holds) and its path; from a `docs/experiments` file whose info block declares `doc_type: experiment` its `experiment-record/v1` fields in the list, and its text only when selected |
| Never returned | any other file's text, an env or header value, settings beyond hook commands and permission counts, any secret-named path; any other file in a Git folder, or a listing of one; an undeclared `docs/experiments` file's text or name |
| Root | the opened vault's one recorded binding, inside the existing source grant; with no connection record and no project named by the page, the granted project the map stands in (`<project>/atlas`) or the vault itself when it is code (any code folder inside a granted vault), for the file scan alone; with no connection record and a project named, the vault itself, for the file scan alone; never a source path from the page |
| Direction | read only |
| Gate | `a_map_without_a_connection_reads_only_the_project_opened_around_it`; `a_code_folder_opened_as_it_is_reads_its_own_files`; `a_map_with_no_code_folder_reads_the_agent_files_of_its_own_folder_alone`; `the_shared_read_scope_table_holds` and the `harness_source` tests over `tests/fixtures/harness-read-scope-cases.json`; `only_the_push_times_file_is_read_in_the_git_folder`; the Experiments tests named by `docs/contracts/experiment-records.md` |
| Record | `e35a25fe`; no connection: `aaad627f`, `d048ad3e`; `.github/check-programs.yml`: `d37b8e2e`; push times: `d0d0a522`; experiment records: `dce9a005` |

A new path, or any value, needs a record.

## Reading agent settings from every scope

The fourth, for Harness, and for the mode of a chat that leaves planning:

| | |
|---|---|
| Files | the constant table in `src-tauri/crates/agent-harness/src/harness_scopes/paths.rs`: `~/.claude/settings.json`, Claude Code's Local settings file where Claude Code reads it, Claude Code's managed file, `~/.codex/hooks.json`, Codex's System `hooks.json`, the connected repository's `.claude/settings.json` and `.codex/hooks.json`, and `[hooks.<Event>]` headers in `~/.codex/config.toml` and the repository's; `settings.json` in the app's `CLAUDE_CONFIG_DIR` and in each terminal-profile home, read as User; plus a `settings.json` or `hooks.json` the person picked, held by Rust until the app closes |
| Returned | per hook, at most 500 per file: an event name from the tool's documented list, matcher, type, and for a `command` hook its command, timeout and `async`; per file: its path, shown without control, bidirectional or format characters, and its on-disk path for Copy path only when that has no control character; status, size, modified time, `disableAllHooks` (also resolved per settings folder), `allowManagedHooksOnly`, permission-rule counts, how many hooks past 500 and how many undocumented event keys; for `config.toml` documented event names only; whether Git tracks or ignores the Local file; for Guardrails, from Claude files only: `permissions.defaultMode`, `disableAutoMode`, `skipDangerousModePermissionPrompt`, `sandbox.autoAllowBashIfSandboxed`, `sandbox.enabled`, `enableAllProjectMcpServers` and `crossSessionInbound` per file, each resolved per settings folder with its source, and the count that skips asking |
| Never returned | `env`, `apiKeyHelper` or any other key; an `http` hook's address or headers; a `prompt` or `agent` hook's text; permission-rule text; an undocumented event key or any `[hooks.state]` header; a parse error; an unknown value of a named field past 64 characters, or its control, bidirectional or format characters, or any content of a value of another JSON type; `~/.claude/.credentials.json`, `~/.codex/auth.json` or any other file |
| How | fixed names, never a path the page sends; one folder listing only, of the fixed terminal-profile root (`machine-calls/src/terminal_profiles.rs`): its entries' `home` folders checked without following a link, at most 16 kept, sorted, the rest counted; every component below the home, repository, system or settings folder opened without following a link, folders opened only to search them (`O_SEARCH`, `O_PATH`); a regular file of at most 1 MiB parsed into allow-listed structs; a picked file inside a Git work tree refused unless it is that repository's own settings file |
| Of a chat | the mode alone, as `harness_scopes/start_mode.rs` resolves it for the `--permission-mode` of Claude Code; also the Local file at the repository's root, and `settings.json` in the settings folder that keeps the chat's file, its last link followed, and `version` in the last lines of that file |
| Direction | read only |
| Gate | `no_planted_value_leaves_any_reader_result` and the `harness_scopes` tests over `tests/fixtures/harness-scope-files.json` and `tests/fixtures/harness-skip-asking.json` |
| Record | `4923bef1`; of a chat `ddfca6fc` |

The Local settings file stays in `DENIED_NAMES` for the second exception's
text reads; only this reader opens it. A new path, or any
value, needs a new decision record.

## Harness › Improve: agent memory and session files

The sixteenth and the seventh's slice 1 write (a new note and one index line)
are built in `src-tauri/crates/agent-harness/src/harness_improve/`; the seventh's other writes and
the eighth are specified, not built
(`docs/specs/2026-11-27-harness-self-improvement.md`):

| | |
|---|---|
| 7: read | the repository's Claude Code memory folder by real path from config homes, and `autoMemoryDirectory` in user or managed settings only; its `.md` files |
| 7: write | after a Keep, over an unchanged file: one index line appended, or one path or index link changed, or one note deleted, each with a version first and then a swap; a new note created, never replacing an existing name (Keep in Improve) |
| 8 | later, not in the spec's slices: typed text read, sent to the person's agent after Send, a rule line appended to an existing instruction file (the 2026-11-27 text at commit `d55ec2e7bd`) |
| 16: when | in the app, once a repository is connected and its one-line notice has rendered once (a flag per repository), unless switched off; no press; at most once per the person's interval (1, 3, 6, 9, 12 or 24 hours; 6 by default), on a new idle session or memory change, at normal memory pressure and load, or any load once due for 24 hours; background priority |
| 16: read | Claude Code session files by the tenth's folder and file rules: its fields, turn and hook durations, hook and tool names, tool call ids, times and `run_in_background`, result lengths, typed or not, a per-check keyed Bash command hash and whether the command only waits or checks status, neither stored; to find worktrees outside the repository's encoding, without running Git: the granted folder's `.git`, its `gitdir:` record's `commondir` (with no `commondir`, the folder its `gitdir:` names is the common folder, unless that is another checkout's `.git`), the common folder's `worktrees/*/gitdir` (256 at most) and each listed worktree's `.git` file, then the project folders of the main checkout and of worktrees whose records point back both ways, a session counted only when its first `cwd` lies in one |
| 16: store | app data per repository, mode 0700: numbers per session file, per-check load numbers and per-Keep rows, for the retention chosen in Settings (30 days, 120, a year, or off); findings as file name, line number and line SHA-256; dismissals; Delete in Settings; deleted when the repository leaves the app's list; My constellation reads the numbers and gives its page counts per day and week alone (`a40bdba8`) |
| Never | note, message, command, tool or error text, a session-file path or a full session id in a store, log, error or payload; a folder from project settings; a new instruction file; a write without Keep; a send |
| Gate | the spec's criteria 2, 5, 6 and 7 |
| Records | `d73dd377` (7), `aa764ca0` (7: new note), `a5248290`, `4090ce40` and `0dd7655c` (16); `4919ff56` (8) |

Another folder, field, recipient, store or file needs a record.

## Harness › Tokens: session usage figures

The tenth, folded into Improve's sixteenth (`a5248290`), which keeps its folder,
file and Never rules and now stores figures
(`docs/specs/2026-11-28-harness-token-inspector.md` keeps the measurements).

| | |
|---|---|
| Read | Claude Code session files (regular, no link below `projects/`) in folders whose name begins with this repository's encoding, counted when their first `cwd` is in it: ids, model, usage, effort, times, cache misses, compactions, `cost-state`, tool groups, sizes and call names |
| Never | message, tool or error text, a session-file path or a full session id in a payload, log or file |
| Gate, record | `no_planted_text_leaves_any_inspector_result`; `d55c209e`, `a5248290` |

Another file or field needs a record.

## Workshop › Asked, not done

The eleventh, specified, not built (`docs/specs/2026-11-27-missed-requests.md`):

| | |
|---|---|
| When | only after Check now in Workshop, one run per repository; Stop cancels the request in flight within 1 s; no schedule, idle, power or priority read |
| Read | config homes' `projects/` folders, each by real path once; lines whose `cwd` is the checkout, a path under it by whole parts, or a worktree Git lists; never `subagents/`. From a typed message only: text (2,000 characters), time, file name, `uuid` (held once), worktree, `gitBranch` |
| Send | each message alone, quoted, to the Agents › Models runner: a loopback host resolved and pinned, `noproxy`, proxy variables removed; a model `is_cloud_name` flags or `refuse_remote_model` finds remote is refused first, then the bundled check |
| Write | app data per repository, mode 0700: requests, verdicts, commit vectors, marks; a run-log line before the first send and one after the last, never text; items past 90 days deleted |
| Never | agent text, tool fields, commands or environment values; a secret-shaped line; the vault, the repository, `llm-audit.jsonl`, any memory or instruction file, the network |
| Platforms | macOS and Windows |
| Gate, record | the spec's criteria 2, 3, 5 and 6; `19077fe5` |

Another field, recipient, schedule or file needs a record.

## Agent panel: the API-key agent's tools

The twelfth, for the conversation beside the map with an API key or a local
model (`babe4baa`):

| | |
|---|---|
| Read | through the bundled MCP server: the granted vault, and the project it sits in as `atlas/` only while that project is a granted source (`OATLAS_REPO_ROOT`); a read naming a folder outside those two never reaches the server |
| Run | the app's bundled server, one per conversation and vault, in a cleared environment (vault, profile, the provider as client name); killed on a vault change, Clear, window close, a timeout or a closed pipe |
| Send | each tool reply, cut at 6,000 characters (55,152 when it carries a `revision`), to the provider the person chose, with the next request, which the app composes; the page never holds a reply's text, a preview and an Apply error aside |
| Gate | the construction profile plus `get_constellation` only; a granted vault; a write applies at once only under the rule crate `turn-judge` with the turn's undo copy taken, and any call binding a folder outside the opened ones waits on a card that shows its arguments and previews nothing; a held write is applied only by its id, with the arguments the app kept |
| Record | every remembered reply a request body carries, as `toolReplies` (tool, characters, SHA-256; never the text) in `.ontology-atlas/llm-audit.jsonl` |

Another tool, folder, recipient or record needs a record.

## Harness › Conflicts: lines two worktrees both changed

The eighteenth (`docs/specs/2026-12-12-harness-conflicts.md`), in
`src-tauri/crates/worktree-conflicts/`:

| | |
|---|---|
| Read | committed content of the branches checked out in the connected repository's listed worktrees and of its base branch; both sides' lines and the text before both only for a file whose trial merge stops, and up to three commit subjects a side; names only for a file whose name looks like it holds secrets; which files are uncommitted, never their text; Workshop's snapshot: the third's process listing for which tool works in a worktree, and each listed worktree's folder, branch and commits past the base branch |
| Returned | per pair side and per compared branch: branch, worktree folder, agent tool (Claude Code or Codex), commits ahead; for a stopped file the lines above; never uncommitted text |
| Run | Git through the hardened runner, with every merge, filter, textconv and hook program that the repository names off, and those of the person's own Git settings on; objects only in a temporary folder of the app, removed after the read; no fetch |
| When | Harness, whose tab row counts the pairs, or Workshop is visible, at most once in 10 s, at most 200 trial merges a read |
| Write, store, send | nothing; the note reaches the clipboard on the person's press |
| Record | `ded93434` |

Uncommitted text, another computer's branches, a write or a send needs a record.

## Wiki: what the commits behind today's code said

In `src-tauri/crates/standing-reasons/` and `src-tauri/src/compositions/wiki/`
(`docs/specs/2026-12-29-wiki-written-by-work.md`):

| | |
|---|---|
| Read | in the connected repository the person granted, and only when its top folder is granted too: messages, days and changed file names of commits before `HEAD`; the committed text of code files at `HEAD`, for which lines hold a word and for `git blame -w`; never a file's uncommitted text |
| Returned | a commit's title, words, day, file names and line counts; never a line of code, an author or an address |
| Run | Git through the hardened runner; no fetch |
| When | the Wiki is open; every 5 s it asks where `HEAD` stands, and reads again only after a commit. A search reads when typing stops |
| Write, store, send | nothing; answers stay in memory |
| Record | `8fd63927` |

An author, uncommitted text, a store or a send needs a record.

## Merged: starting Git in the project above an Atlas-made folder

The seventeenth, built:

| | |
|---|---|
| Run | `git init`, nothing else, through `runner.rs` in the folder `enclosing` (`src-tauri/crates/git-history/src/enclosing.rs`) names untracked: the granted project above an Atlas-made `<project>/atlas` whose project records no binding, not the `~/Ontology Atlas` container, with no `.git` entry in it or above it and inside no work tree; the page sends only the open folder, and Rust takes its parent |
| When | only on the person's press of Start Git on Merged's stage; never on mount, focus or refresh |
| Write | the `.git` folder Git creates in that project |
| Never | a project path from the page; an add, commit, configuration, remote or push; an ungranted, already tracked or nested folder |
| Gate | `a_press_starts_git_in_the_untracked_project_and_adds_nothing_else`, `a_press_starts_nothing_where_the_page_would_not_offer_it` and `the_just_start_container_is_never_taken_for_a_project` in `src-tauri/crates/git-history/src/enclosing/tests.rs` |
| Record | `ecf008f2` |

Another folder or Git command needs a record.

## Map: the folders of a project before its first concept

The twenty-first:

| | |
|---|---|
| Read | file and folder names of the project a map stands in, or of the open folder, through `VaultRoot`; at most twelve folders are answered (`crates/folder-answers/src/project_outline.rs`) |
| When | the Map is open on a folder with no concept |
| Never | a file's text; hidden, dependency and build folders; an ungranted project, whose name alone is drawn; anything kept |
| Gate | `only_the_projects_own_work_counts` and `at_most_twelve_are_named` in that file; `a_project_is_not_listed_for_its_map_alone` (`vault-screens/src/open_vault/picked_folder.rs`) |

A file's text, or another folder, needs a record.

## A picked folder before anything of it is opened

The twenty-second:

| | |
|---|---|
| Read | names in the folder the person picked, four folders down, and at a project's top, source folders and map places; of each repository its `.git` line, both ends of `logs/HEAD` and of its worktrees', and `config`: regular files, 64 KB at most; of each folder above, up to home, whether `.git` is there (`crates/folder-projects`) |
| When | on that pick, or a press of "again"; the page names no folder |
| Returned | names, paths, a date, a language, whether a map is there, which is a copy of which |
| Opened as one | the picked folder, or the one project the look told, on a press or where the look left nothing to ask; the page names no path, and what a folder opened today is granted is granted then (`projects_folder_as_one`) |
| Never | a program, Git included, but `open` with the fixed address of the system's Files & Folders page, on that press; a link followed anywhere on the way; an address, a name or a line of those files, told, logged or kept; a grant; anything only in the cloud listed or read; more than 2 seconds for one folder |
| Gate | `crates/folder-projects/tests/planted/`; `a_look_through_a_folder_grants_nothing_in_it` (`src-tauri/src/compositions/projects_folder/`) |
| Record | `8f1d16f6` |

Another file, or a folder nobody picked, needs a record.

## The projects chosen in a picked folder

The twenty-third:

| | |
|---|---|
| Write | `<app data>/chosen-projects.json`: of each picked folder its place, and of each project found there its place, those it had before, a hash of its Git log's first line, and whether it is open; the places offered as new, whether the last look saw everything, and whether a damaged record was replaced |
| When | on a press of Open, Close or No thanks, on a press that takes the place shown in the system's panel, and when a look at an open folder ends |
| Granted | what this record says was opened, also what was closed since, for one run at a time: each project alone, never the picked folder, one above it or the repository around it; one that moved, when it is gone from its place and the one place with its hash was not there at the look before, both looks having seen everything and read every log |
| Gone | with the folder's row in the app's list; what it held is granted no more at the next launch, but for a row at a project or in one |
| Never | a path the page names that no look, panel or earlier choice gave; an address, a name or a line of a log |
| Gate | `crates/folder-projects/tests/planted/chosen.rs` and `chosen_safely.rs`; `crates/granted-vault/src/chosen_projects.rs`; `only_the_chosen_projects_are_granted_and_nothing_beside_or_above_them` |
| Record | `4bc6e789` |

## Other programs' windows: whether they hide Atlas

The twenty-fourth, macOS alone:

| | |
|---|---|
| Read | of each window on the screen: its owner's process number, layer, opacity and bounds (`src-tauri/src/app_shell/system_calls/macos/window_list.rs`) |
| When | the window has no focus and the system calls it visible: once a second, four times while it is hidden; a look under way as the focus returns goes on for up to 30 s, its answer dropped. While the guide to the hand's permission stands (`app_shell/hand_guide.rs`) and System Settings or Atlas is in front: four times a second, up to 30 while that window moves |
| Returned | one yes or no: every point of the main window is hidden (`app_shell/covered_window.rs`). To the guide: where System Settings' windows are, to stand beside them |
| Never | a title or a program's name taken out of the answer, a picture, a permission asked of macOS; a fact of a window logged, sent or kept past the guide |
| Gate | the tests in `covered_window.rs` and `hand_guide/`; `src/shared/lib/desktop-shell/tauri-covered-window.test.ts` |
| Record | `fcd01b36` |

Another fact of a window needs a record.

## The Mac's list of what opens at login

The twenty-fifth, macOS alone:

| | |
|---|---|
| Read, write | Atlas's own entry in that list, through `SMAppService`: whether it is on, off or turned off by the person in System Settings |
| When | read as Settings › General shows and as its window gets the focus; written on a press there, and once by itself as the first agent or terminal works while closing keeps Atlas |
| Never | another app's entry; a second time by itself; over a no given in System Settings, which a press only opens; in a run that checks the app |
| Gate | `it_is_turned_on_by_itself_once_and_never_again` (`src-tauri/src/app_shell/opens_with_mac.rs`) |
| Record | `a8600513` |

Another entry, or a helper of its own, needs a record.

## Exports: a file the person saves

The nineteenth:

| | |
|---|---|
| When | on a press of an export button, then Save in the system's panel; Cancel writes nothing |
| Write | the one text the screen held, whole or not at all, to the place the person chose in the panel |
| Never | a folder the page names or learns: it offers a file name and gets one back |
| Gate | `an_offered_name_says_no_folder` and `the_text_is_written_whole_over_the_file_the_person_chose` in `src-tauri/src/app_shell/save_text_file.rs` |
| Record | `7e54f6d9` |

A write without the panel, or a read of what stands there, needs a record.

## Work: the menu that adds a project, and a project that is not here yet

The twenty-fourth:

| | |
|---|---|
| Read | as the **+** over the list of projects opens, and as the place of a new one is worked out: of each folder the person chose before, when its `.git`, or `logs/HEAD` in it, last changed; no name in it, no line (`crates/granted-vault/src/recent_projects.rs`) |
| Look | as an address or a name is typed: whether something stands at the one place it would get, and whether a `.git` stands in a folder above it. No Git runs and nothing goes out |
| Where | the folder the person showed in the system's panel this run, else beside the project worked on last; the page names none, and says back the one the person saw, which Rust compares |
| Run | on **Clone**: `git clone --quiet -- <address> .` in a folder Atlas made just before with `create_dir`, 2 hours at most, ended by **Stop**; only an `https`, `http`, `ssh` or `user@host:path` address, and none whose host another reader could take for a second one, or that shows part of a password. The person's own Git settings may still lead it elsewhere (`url.insteadOf`). On **Create**: `git init` and one empty commit in the person's own name, without hooks |
| Write | that one new folder, never one that exists; it is granted as a code folder once whole. A failed one is deleted only while it is empty, but for the `.git` that Create itself made a moment before; else it is named |
| Never | an address, which may hold a password, logged, kept or told back: the page gets its host, and Git's own line with the address taken out; a second folder; a submodule; a file of a folder that stood there |
| Gate | `crates/git-history/src/new_project/tests.rs`; `NewProjectDialog.test.tsx` |
| Record | `cea62a77` |

Another folder, form of address or Git command needs a record.

## Git: what a press writes in the repository

The twenty-first (`docs/specs/2026-12-22-git-one-screen-two-jobs.md`), built by
its landing 1a; until a command stands, nothing here runs:

| | |
|---|---|
| Run | through `runner.rs`: `commit --only` over paths on standard input; `add -N` of a ticked new file and its undo; `reset` of the ticked paths, of the commit's other paths that were not staged before it, and of the person's paths before a merge's abort; `merge-tree` to tell those apart; `restore` of one file; `commit` and `merge --abort` of a stopped merge, the abort after `update-index --refresh` and on a copy of the index under Git's own lock; `add` or `rm` of one conflicted file whose side was chosen; `config` of `user.name` and `user.email`. Outside Git: `open -t` of one listed file, and the system's Trash |
| When | one press each, after the page showed the files, lines or values; never on mount, focus, a timer or from an agent |
| Write | the ticked files' commit; one discarded file; one conflicted file's chosen side, on disk and in the index; an edit an abort set aside, put back; the index as it was before a merge press Git refused, whole and under Git's own lock (`stopped-merge/src/merge_stop/way_back.rs`; the other index Atlas puts in place itself is a merge's, `branch-acts/src/merging/taking_back.rs`), and an abort's. The lock, that copy and who holds them lie in `atlas-index-lock-*` beside the index; where Atlas ended there, the next look ends that step alone: a finished copy becomes the index, unless somebody took the lock away and staged, or `HEAD` moved, and the lock goes (`git-calls/src/index_lock.rs`); a new file moved to the Trash; a changed text too large to hold, copied there, never one with a secret name; the repository's own config, a plain file inside its common Git folder |
| Branches, stashes | `branch-acts`: `branch`, `update-ref -d` of one the same press made and could not go to, with its own `config`; `switch --no-overwrite-ignore`; `symbolic-ref` where no file moves; `stash apply`, `drop`, `store`, never `push`: Atlas makes the stash on index copies in the temporary folder, proves its bytes, sets the files aside in `.atlas-set-aside` at the worktree's top, and deletes them once all are the same. Only the holder of `atlas-set-aside.lock` in Git's folder touches that folder. What a crash left there goes back, and is named, at the next look or the page's first read after a start, while the press's branch and commit are checked out; else it stays in the stash or in `kept` there. What would be written over or lost is named first, and a refusal changes nothing; the act log holds branches and hashes, never a stash's name. Merged branches go by one `update-ref --no-deref -z --stdin` of `delete <ref> <hash>` lines after a `verify` of the default branch, each only where the default branch reaches its tip and no worktree has it or rebases it; the way back is the same with `create`; never `branch -D`, a remote's branch, or the name's `config`. A rename is `branch -m`, or `-M` where the two names differ in case alone on a disk that folds it, after `config --remove-section` of what an earlier branch of the new name left; `symbolic-ref HEAD` of the same branch first where this checkout spells it otherwise, then `branch --unset-upstream` where it followed the remote's branch of its old name, and on the way back `config` of `branch.<name>.remote`, one of the repository's own remotes, and `.merge`; never one another worktree has open |
| Merge | `branch-acts`: `merge --no-overwrite-ignore --no-autostash` of the commit the person saw, with the repository's hooks and signing program as at a commit; never at the look (`merge-tree`), the way back or a Pull. The widening is a lead agent's, not yet put to the owner. Way back, while nothing came after and no remote known here has it: `switch --detach`, `update-ref` from the merge's commit, `symbolic-ref`. Beside it: `fmt-merge-msg`; `update-index --refresh`; `stash create`, on the list by `stash store` where Git did not return the edits; `update-ref -d MERGE_AUTOSTASH` of the same edits. What only a failed merge would take has a hard link in Git's folder meanwhile, as at a Pull, and what stood in its place as it goes back moves there. One ended before Git noted it: `reset --merge HEAD` on a copy of the index under Git's own lock, only where the index is that merge and nothing else; otherwise Atlas writes `MERGE_MSG`, `MERGE_MODE` and `MERGE_HEAD`, and it is open |
| Ask | a comparison with the files on disk reads a copy of Git's index, in a private folder of the system's temporary folder until that run ends (a day where Atlas was killed); no question writes the index itself, but that a look ends a step of Atlas's own that was cut off (Write) (`crates/hardened-git/src/index_copy.rs`). On a Mac the questions the Work and Git screens repeat read one copy a working tree, kept in the app's private cache folder until Atlas next starts, also after it was killed, or any folder leaves the list; a removed working tree's until the next of these questions, if that is sooner (`kept_index.rs`) |
| Keep | discarded text in memory only, 8 MB at most, until Atlas closes |
| Never | a file whose filter Atlas replaced; a path Git did not list; a plain `open`, or one of a link; `--no-verify`, `--force`, `reset --hard`, `clean`; the person's own Git settings; a withheld file's text; a lock deleted, but Atlas's own, whose process and Git are gone; a program a repository names, but on a commit or a pressed merge its hooks and signing program |
| Gate | the spec's criteria 1 to 6 |
| Record | `208cc002`; the name and email: `8b5cfddc`; branches and stashes: `7e2f7689`; deleting merged ones: `db037c97`; a rename: `2eff8e5c`; merge: `d8a4b162` |

A Git command not named here needs a record.

## Git: the account a repository works under

Built (`docs/specs/2026-12-22-a-git-account-per-project.md`, first slice):

| | |
|---|---|
| Read | of a chosen key's file whether it is there, its mode and owner; of Git's settings `user.*`, `core.sshCommand`, `credential.*.username`, `url.*.insteadOf`, `url.*.pushInsteadOf` and `origin`'s addresses; whether `GIT_SSH_COMMAND` or `GIT_SSH` is set |
| Run | a Fetch, Pull or Push with the repository's `core.sshCommand`, only as `ssh -i '<path>' -o IdentityFile=none -o IdentitiesOnly=yes -o ControlPath=none`, only as the one program it names, and only while `<app data>/git-accepted-keys.json` holds that exact value for it; a submodule's own likewise, by its Git folder; only for a checkout that the repository itself keeps. A key file that is missing or open to other users starts nothing |
| When | one press each: choose, its way back, *Use this key*; the system's own window for a key's place |
| Write | the repository's own config, a plain file inside its common Git folder, whole or not at all: `user.name`, `user.email`, `core.sshCommand`, `credential.https://<host>.username`, `remote.origin.url` |
| Keep | `<app data>/git-accounts.json`: label, name, email (typed, or a repository's own that a choice replaces), a key's path or a user name and host, and per repository the chosen account with the address `origin` had, four digits of a hash of the sign-in it left and the user name it wrote; `<app data>/git-accepted-keys.json`: the accepted line per repository. What a choice replaced in memory, until Atlas closes |
| Never | a key's content, public or private; `~/.ssh` written or listed; a password or token read, kept or logged; an address that holds or may hold a sign-in, changed or kept; the person's own Git settings; a repository changed by editing or removing an account; what the page says of an acceptance |
| Gate | `src-tauri/crates/git-accounts/src/tests/`, `git-calls/src/{accepted_keys,key_command}.rs` |
| Record | `6127df66` |

Making a key, a `known_hosts` line or a question to a host needs a record.

## Git: `main` moved with nobody there

Built (`docs/specs/2026-12-29-git-auto-pull.md`), off until a person switches Auto-pull on for a repository:

| | |
|---|---|
| Run | through `runner.rs`: `fetch --no-write-fetch-head --no-tags --no-prune --no-prune-tags --no-recurse-submodules --refmap= origin +refs/heads/main:refs/remotes/origin/main`, that one branch and nothing else, with no prompt, `credential.interactive=false` and no `fetch.bundleURI`; the reads the rules need: `worktree list`, `for-each-ref`, `rev-list`, `status`, `merge-tree` and Pull's look at files in the way. To move: `merge --ff-only --no-autostash --no-overwrite-ignore` of the commit looked at, or, where no folder has `main` open, `fetch --no-write-fetch-head --no-tags --no-prune . <commit>:refs/heads/main`, which asks this repository alone and which Git refuses for a branch that is open. No hook of the repository, filter program or maintenance runs, and where the move could start a program its settings name, nothing moves |
| Read | which folders of Atlas's list lie in a worktree of the repository, so that a removed one ends nothing; in every worktree: Git's own files of an unfinished act. In the one that has `main` open, whether or not Atlas shows it: `git status`, its reflog's last entry, its locks, the time and the `main` line of `FETCH_HEAD`, and, only when there is something to bring in and under the list's own switch, whether a Claude Code session works or waits there. After a move that did not end: the content of the files it was to write, to tell them from the person's |
| When | at the press, at a start, then every 10 minutes for the fetch; each minute without the network. The fetch is left out for 10 minutes after another program's, ends once a press waits for the remote or after 60 s, then 5 and 10 minutes for the next tries, and stops after a refused sign-in or the third such try until a fetch of the person's went through or they press Auto-pull's own ask |
| Write | what `origin`'s `main` has and `main` lacks: its files, index and branch in the worktree that has it open, or the branch alone. A line with `"by":"rule"` stands in `<app data>/acts.log` first; no line, no move |
| Keep | `<app data>/git-auto-pull.json`: the real path of the shared Git folder, the folder open at the press, the branch, and a hash of origin's address without its sign-in; another branch or address stops it until a new press; missing, damaged or a newer Atlas's allows nothing, and Off removes the entry. The rest in memory |
| Never | a move that is no fast-forward; one while a rule of the spec holds, or while what was looked at differs at the second look; another branch; a stash, merge commit, push or prune; `FETCH_HEAD` written; a mirror fetched; another branch or a tag of origin's fetched; a write through a name of Git's that stands for a branch; a folder off Atlas's list; a lock taken away; an address in a file or log; a path from the page beside the granted repository |
| Not proved | that an SSH agent which asks for approval stays quiet with nobody there; that a credential helper which ignores `credential.interactive` and a missing prompt opens no window; that a mounted disk on Linux which takes two spellings for one name is seen as one |
| Gate | `src-tauri/crates/git-auto-pull/src/tests/` |
| Record | `1b5ed682`, in place of "on a press" of `208cc002` and `7e2f7689` for this one act |

Another branch, another Git command or a seventh thing it looks at needs a record.

## Git: GitHub asked with nobody pressing

Off until a person switches it on for a repository:

| | |
|---|---|
| Run | one unsigned GET to `api.github.com` at a time: the newest 100 runs, one run's jobs, 100 deployments, one deployment's status. It names `origin`'s owner/name and an id GitHub gave |
| When | only while the Git page shows that repository in a window that is not hidden, and only what `git-history/src/github_checks/follow/due.rs` calls due; 12 of GitHub's 60 an hour stay for presses |
| Keep | `<app data>/github-follow.json`: the real path of the shared Git folder and the `owner/name` agreed to. Another origin, a missing, damaged or newer file is off; Off removes the entry. Answers in memory |
| Never | a branch, commit or folder in a request; a sign-in; a second request beside another; a request the page asks past the switch or the time |
| Gate | `git-history/src/github_checks/tests/following.rs`, `follow/due.rs` |
| Record | 2027-01-02, `github-kept-up-to-date`, widening `bff88622` |

## Git: what agents of tasks changed, kept and taken back

Built (`docs/specs/2026-12-31-undo-by-agent-task-and-ticket.md`):

| | |
|---|---|
| Read | in the worktree of a task Atlas started, before and after each call of its agent that may write: `git status`, and the bytes of each file that differs from `HEAD`, 8 MB at most; `git diff` between two commits a call moved between; the names Git ignores, looks past or stashed; the text of one whose name may hold a secret, in memory alone, to know that text under another name; on a Mac the mark of who wrote a changed file last, compared in memory |
| When | while that agent runs, told by the hook of its own calls; a look ahead as it starts and at each message. It waits 1.8 s at most, again when the person answers a question about a call, a key in the terminal that may be that answer 0.25 s at most, and says no to no call; three slow looks and it rests for five minutes |
| Keep | `<app data>/agent-steps/<hash of the Git folder>/`: each changed file as it was and as it became, the task's id, the agent's command, the request's id and time, the branch; the rights of one that goes, where the repository lies, its branch names and the commits of its branches and stashes; none of the person's words. 14 days, 1 GiB a repository, also while the app stays open; gone with the folder's row or with Clear all |
| Run | on a press alone: `git merge-file -p` in a private folder below the same place, gone with the merge |
| Write | on that press, the files that were shown, in a worktree Git lists for a granted repository, each only while it is as it was shown, once the step is written down; no index, commit or branch |
| Never | a hook that holds a call back; a path through a link; a file whose same lines somebody else changed since; a copy of a secret-named file, of a whole copy of one that a look finds, of one Git ignores or showed only after a call (a value inside other text and a rewritten one can still be copied); an undo of what is not shown to be the agent's; the copies read as the ontology or sent |
| Not proved | Claude Code's own hook on macOS with this; an agent that Atlas did not start, as one opened in a tab, is not seen |
| Gate | `src-tauri/crates/agent-steps/tests/`; `src-tauri/src/compositions/agent_changes/` |
| Record | `d5f9a9e0` |

Copies of another folder, for longer, or an act without a press needs a record.

## Mac apps: the apps of this Mac and the picked ones

The twenty-sixth, macOS alone, like the three after it
(`docs/specs/2026-12-25-press-the-app-you-build.md`); all four are off without
the build switch `ATLAS_MAC_HAND`:

| | |
|---|---|
| Read | names, identifiers, icons and declared kinds of the app bundles in `/Applications`, `/System/Applications` and `~/Applications`, two folders deep, and of the apps that run in the Dock |
| When | the Atlas Hand screen, Settings › Agents or a chat panel shows, or an agent names an app |
| Keep | the picks, of this Mac, with each app's identifier, place and signing requirement, which the running app has to meet before each look and act, and whether every app is allowed; without that word it is not: one item of the login Keychain; where Atlas is signed with a provisioning profile, which releases are not, of the data protection keychain, in a group only an app with Atlas's signature is let into |
| Never | an app's own files or data; a list of apps given to an agent; a pick, or the yes for every app, through a tool an agent has; a Keychain item of another program |
| Limit | without a profile another program of the person, an agent's shell too, can write over the item, and so allow an app nobody picked, and Atlas cannot always tell. The shut list, the signatures and the turn still hold. Not tried yet with a real profile, nor checked whether macOS guards the keychain's own file against a delete or an older copy |
| Gate | the tests of `picks.rs` and `picks_item.rs` in `mac-hand` |
| Record | `965e1e0e`; the place of the picks: `40771278`, in a release `fa353794`; every app: `44b705f2` |

## Mac apps: looking at and pressing an allowed app

The twenty-seventh:

| | |
|---|---|
| Read | the text and parts macOS's accessibility tree gives of one allowed app, for one agent, in a turn the person started; where the person let Atlas Hand record the screen, which Atlas never asks for, also a picture of a list that such an app has open and does not tell, read on this Mac, deleted at once and never sent; it goes to that agent's maker, which the card and the outbound list say |
| Do | press, write, set a value, choose from a menu, press a key, open the app behind the others; each a line in the record before it is sent and one after |
| Ask | an app nobody picked, unless the person allowed every app: that one yes covers every app that is not shut, mail and bank apps too, but for one of an unknown maker, one of `hand-rules`' list of apps that run commands (never complete), one replaced during the request, and one refused in that conversation; in one request, an act in a second app after another was read, and again once a further one was read; each act, not each look, under Ask before every write. A new message of the person starts anew: which apps were read before it is forgotten |
| Wait | while the person uses that app |
| Off | the person's switch on the Atlas Hand screen, in the small window on the screen or by Control-Command-Period: every call of every agent is refused before the helper hears of it, what runs is stopped, open questions close and the helper ends; only a press in Atlas turns it on. Every app off again holds before the keychain or the act log is asked, and the page says where it was not kept |
| Keep | in the app's folder: `hand/record.jsonl`, what was pressed and what was seen after it, what may be a secret masked, 30 days and 1 MiB at most; `hand/turned-off`, there while the switch is off, and whatever stands there counts as off; `hand/app-picked` (an app was picked or every app allowed) and `hand/control-hidden`, whether that window is there. Where Atlas is signed for the group of the picks, a second item there says off as well; one that cannot be read, or is missing while there are picks, counts as off |
| Limit | with every app allowed, text read in one app can lead an agent to look into any other that is not shut, unasked; an act there is asked about first. Another program of the person, the shell of the refused agent too, can change every file named here: the record proves nothing against one, and it can hide or show that window. Removing `turned-off` turns nothing on where the item says off. Without a profile, as in a release, the file alone says it, so there "only a press in Atlas turns it on" holds until Atlas starts again; so it does where the item did not take Off, which the page says |
| Never | an app of `hand-rules`' shut list (terminals, code editors, passwords, System Settings, AI apps, Finder, browsers, Atlas), picked or not and with every app allowed; an app with no valid signature; a password field; the person's own pointer, keyboard or front window (a part without an action gets a click sent to that app's window alone, where the app says the part lies); an act twice; an act that cannot be written down |
| Window | reads no window list and, of the keyboard, those keys alone, given by macOS while it stands |
| Gate | `presses_tests.rs`, `calls_tests.rs`, `switch_tests.rs` and `every_app_tests.rs` in `mac-hand` |
| Record | `965e1e0e`; Stop and Off without the act log: `be40f8a7`; Off out of reach: `40771278`, in a release `fa353794`; every app: `44b705f2` |

## Mac apps: the helper Atlas Hand

The twenty-eighth. The macOS permission belongs to it, not to Atlas, so no
command of an Atlas terminal gets it:

| | |
|---|---|
| Run | `Contents/Helpers/Atlas Hand.app`, started by Atlas through macOS for one socket; it ends after 60 s without an ask, with Atlas, and when it hangs over an ask |
| Heard | by the Atlas signed with the same certificate alone, checked by both sides before a word is read; a build without a certificate has only a stand-in that presses nothing |
| Never | a port, a server, a file of the person, an ask from another program |
| Gate | the tests of `machine_calls::signed_by`, `mac-hand/src/atlas_hand/`, and the packaging guard |
| Record | `965e1e0e` |

## Mac apps: the door an agent calls through

The twenty-ninth:

| | |
|---|---|
| Run | the shipped MCP program as a pipe (`--relay`) to one socket a conversation, in a private folder that goes with it |
| Read | the names of the servers in `.mcp.json` of the folder and those above it, and in the `.claude.json` of the home folder and of each account Atlas knows: a conversation gets no door where one has its name |
| Heard | a process below the agent Atlas started, one connection at a time, while a turn is open, and of it only a call that Atlas judged and let go, once |
| Never | a tool offered to an agent outside Atlas; a call of a helper agent; a call before or after a turn; an act in a turn that only reads |
| Gate | the tests of `turn-door`, `panel_hand_tests.rs` |
| Record | `965e1e0e` |

Another kind of app, a way in for another program, or a longer record needs a
record.
