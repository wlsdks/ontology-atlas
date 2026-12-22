---
paths:
  - "src-tauri/**"
  - "src/views/work-status/**"
  - "src/shared/lib/work-status/**"
  - "src/widgets/workshop-tower/**"
  - "src/shared/lib/preferences/work-status-preferences.ts"
  - "src/widgets/app-settings-menu/model/catalog/workshop.ts"
  - "src/widgets/app-settings-menu/ui/panes/WorkshopPane.tsx"
  - "docs/features/work-status.md"
  - "docs/specs/*workshop*.md"
  - "docs/specs/*work-monitor*.md"
---

# Workshop's written exceptions to local-first reads

Seven of Workshop's sections of `surface-exceptions.md`, which owns the order,
the other exceptions and the rule for adding one; numbering and meaning are its.

## Reading the person's own agent processes

The third, for Work status only:

| | |
|---|---|
| Read | the person's own processes (uid filter first): parent, start time, working folder, and the executable path of one whose kernel name looks like an agent; for the terminal program an agent runs in, its ancestors' kernel names in that listing and, of one parent outside it, only its parent and kernel name (`PROC_PIDT_SHORTBSDINFO`), kept only when the person is its real user and it is named `login`, the root program Terminal starts a shell through. On macOS, every 5 s while Work status is visible and its load switch (on by default) is on: memory, CPU time and kernel name of each process under an agent program; memory, CPU time and working folder of a process named `java` outside every agent's tree; and for the whole Mac, memory in use, macOS's pressure level, CPU in use, the 1- and 5-minute load average and the GPU's "Device Utilization %"; under a hosted session, each listening TCP port, nothing else of its sockets |
| How | system APIs through crates already in `Cargo.lock`; one process listing and one usage read per process under an agent per sample, never per process on the Mac; for the terminal, at most one read outside the listing per agent pid and start, its answer kept while that agent runs; no spawned program, no file, no root; the previous sample is the only one kept |
| Returned to the page | for each worktree, the agent's pid, tool (Claude Code or Codex), start time and terminal program (one of a closed list of nine, else none), and for a process that is, or sits under, a hosted session (thirteenth exception), that session's id, so Workshop draws the agent once; per worktree, memory and CPU in cores, and every tool group with a process there, the page showing the five largest (a closed list matched by kernel name; any other name counts as other programs) with count, memory and CPU; groups outside every room; for each session pid the page sent (at most 64), the memory, CPU and groups of the processes credited to that session, and when the page sent the start of its open step, the CPU in cores of the processes under it that started no earlier than 2 s before that step, every agent program left out, none until a second sample; the Mac's totals, with no GPU figure when none is reported; never a folder, path, unlisted program name, or a pid the page does not already hold; per hosted session, each listening program's ports, kind, memory, CPU |
| Never read | arguments or environment (`KERN_PROCARGS2`, `/proc/<pid>/environ`), open files (listening ports aside), another user's processes beyond that one `login`'s parent and name, a per-program GPU figure |
| Platforms | macOS and Linux for the agent processes; the load read on macOS only; Windows reads none |
| Kept by the page | 15 minutes of the returned load figures in memory (180 samples a series), gone on reload, a repository change or 15 minutes after its row left, never written |
| Gate | `src-tauri/src/work_status/worktrees/tests.rs` (with its `terminal` tests); the short record's test in `src-tauri/src/system_calls/macos/processes.rs`; for load, the tests under `src-tauri/src/work_status/load/` (with `step_cpu`); for the CPU history, `src/shared/lib/work-status/signals/cpu-history.test.ts` |
| Specified, not built | each listening TCP port under the tree of a pid the page sent that Rust's own listing names as Claude Code or Codex, nothing else of its sockets, not only under a hosted one, returned the same way (`docs/specs/2026-12-09-workshop-tower.md`). For `docs/specs/2026-12-22-work-monitor.md`, with each load sample, every process of the person's account is read, in place of only those under an agent: one usage read (memory, CPU time) and its listening TCP ports, and, outside every agent's tree, the executable path, turned in Rust into a name (the outermost `.app`'s, else the file's; cleaned as a session's name, 40 characters); returned for at most 40 names and one rest: name, count, memory, CPU, ports, and that no session holds it; never a path, folder, argument, pid, address, connected socket or another account's process, and no act on one. One row per port and holder. A port under an Atlas conversation's session is returned under that session, with no Stop. Left out, with no row, count or hint: an agent program's own ports, and the ports and names of programs under an agent program whose pid the page did not send. A sample is dropped when the repository or the sent pids change, and 10 s after the last ask |
| Record | `87d3ada9`; load: `43842310`; per session: `635500f0`; hosted session id: `d3de3e43`; ports: `01b5d13d`; any listed session, the hour: `80f8a6cb`; step CPU, terminal, 15 minutes: `236a2b21`; outside programs and ports: `e161d909` |

A new field, a signal or a send needs a record.

## Running the person's Claude Code for its session list

The fifth, for Work status and For you:

| | |
|---|---|
| Run | `claude agents --json`, the first file among `~/.local/bin/claude`, `/opt/homebrew/bin/claude`, `/usr/local/bin/claude`; never a `PATH` lookup, an argument or a path from the page |
| How | under `/usr/bin/sandbox-exec` with every network operation denied; once per config home of Session files below that has a `sessions/` folder (8 at most, one after another), environment `HOME`, `CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC=1` and, for a home other than `~/.claude`, `CLAUDE_CONFIG_DIR` set to it; working folder Atlas's app data; no input, error output discarded; its process group is killed when it ends, or after 5 s or 1 MiB |
| When | only for a page's ask, while Work status or For you is visible (`37ad7ca2`), its session-list switch is on (the default) and a Claude Code process is seen: once in 10 s, or 1 s after one appears or ends; one at a time, one read serving both screens. Switched off, neither page asks, Rust holds the choice and refuses an ask, and the last list leaves memory. Session files below are read with each list and, while a Running ask came within the last 10 s and the steps read is on, also once in 5 s for the last list's sessions (`a4745bcf`) |
| Returned to the page | how the read went (one word of a closed list), and for a session whose folder lies in a listed worktree: the worktree's id, its pid, one of five states, under Name below its name, and under Session files, Subagents and Steps below its model, tool-use counts, subagents and steps; with each answer a read serial that rises when what it says changes. The page sends back only the serial it holds, a plain integer, and an answer unchanged since carries no rows |
| Name | read with each list while the session-list switch and Show session names (on by default) are both on; only a string; control and direction-override characters removed, cut to one line of at most 60 characters, never inside a Hangul syllable; empty means no name, and the room says `{tool} {number}`. Held in Rust with the last list and dropped with it, or at once when either switch goes off; the page holds it in view state only and draws it as plain text |
| A name never reaches | a file, a log, error text, storage, a URL, an argument the page sends back to Rust, an agent session, or the network |
| Session files | with each list, for each session joined to a listed worktree, in `~/.claude`, a visible `CLAUDE_CONFIG_DIR` and Orca profile homes: the onward read of `projects/<cwd>/<sessionId>.jsonl`, opened without following a link (the whole lines appended since the last read, 256 KiB per file and about 1 MiB per session read, its own file first, then its subagents' most recently active first; when more was appended, or on the first read, only the last 256 KiB; a line still being written is left and read whole the next time, and no whole line twice; a cursor and its counts kept for an hour after the session or subagent leaves the list; a missing file is no error): its `cwd` (a listed worktree, else the file is never read again); the `model` of its latest assistant record (40 characters, control characters removed, else none); each tool-use record's time, returned as counts per 20 s for the last hour; `<task-notification>` ids and statuses of the user's own text; under Steps below, what it names. Never a tool result's content or `toolUseResult`, message text, an input field outside Steps (Write `content`, Edit's strings, a `prompt`); with the steps read off, never a tool's name, input, result or `description` |
| Subagents | in the same homes, `projects/<cwd>/<sessionId>/subagents/`: from `agent-*.meta.json` (64 KiB at most, no link), only the 21 key names measured on 2026-12-10 (another key: unknown) and only the values of `agentType`, `model`, `worktreePath` and the boolean `finished` (`true`: finished, whatever the notifications say); file times; from a running subagent's `agent-<id>.jsonl`, read as the session's, its tool-use times as the same counts and its first and last record times; one quiet since before the first read's tail of the session's file, whose meta does not say `finished`, counts as unknown; the page gets type, model, worktree id or none, start and last record times, counts, or unknown, and its number in start order (its meta file's time, then its id; from 1, never changed). Under Steps below, the meta's `description` as its task and its steps; no other text (`67a26c36`, `845f421c`, widened by `a4745bcf`). A session whose root is a hosted session's root (thirteenth exception) is skipped: its `.jsonl`, `agent-*.meta.json` and `agent-*.jsonl` are never opened (`d3de3e43`) |
| Steps | read while a Running ask (one that says `steps`; Needs input's never does) came within the last 10 s and the steps read (its own switch, on by default, held in Rust memory) and the session-list switch are both on; only such an ask gets them, another gets its rows without them and leaves what is held. Ten seconds with no Running ask, or the switch going off, and every step held leaves memory at once. For a session and each running subagent: each tool use's id (kept in Rust), name and, of its input, only Bash `command`, `description`, `run_in_background`; Read, Edit, Write, MultiEdit `file_path`; NotebookEdit `notebook_path`; Grep, Glob `pattern`; WebFetch `url`; WebSearch `query`; Task, Agent `subagent_type` and `description`; AskUserQuestion's first `question`; each tool result's `tool_use_id` and `is_error`; a notification's `<tool-use-id>`; the newest assistant record's input and cache token counts. Returned: the last 8 steps, each its tool (40 characters), its line, start and end times and failed mark; up to 4 background commands still running; a lead's open question, masked and cleaned as a name, 200 characters; the context size; a subagent's task, masked, 80 characters. A line follows the one rule of `src-tauri/src/work_status/command_line.rs`, which also answers `work_status_command_line` for an Atlas conversation's command: lead-in dropped, whole arguments to 160 characters, never cut inside a character, secret-named values and token-shaped words `••••`, the whole command masked to 4,096, a description masked and cut to 80, a script's line count, a kind when certain, an explicit `git push`'s remote and refspecs. Held in Rust memory and dropped when the steps read goes off or 10 s pass with no Running ask; it reaches what a name never reaches only as a name may, the page drawing it as plain text |
| Specified, not built | (`docs/specs/2026-12-22-work-monitor.md`) in place of the last 8 steps, those of the last 15 minutes, at most 200 per session or subagent and 5,000 in all, and since when they are known; in place of only the last 256 KiB, a session is read back until 15 minutes are covered, at its first reads, after every hide longer than 10 s and over a stretch skipped because more than 256 KiB arrived between two reads: 8 MiB at most with its subagents, given anew once every hand of it is covered, and never over 2 MiB a read. Masked too: quoted passwords; curl's user, cookie and bearer options; `user:password@` in a URL; `sshpass -p`, `docker login -p` and `mysql -p`; values named `*_PASS`, `*_PWD`, `*_TOKENS` (unless the value is a plain number) or `*PASSPHRASE`; a bare `eyJ` token. The home folder in a line reads `~`. Rust and the page both drop the steps they hold when the switch goes off, on a repository change and 10 s after the page hides, and a new conversation in the same process replaces the old one's; per step, under Monitor's file names below, the tracked files it certainly opened. Fields, the other masks, switch, pace and what is never read stay as above |
| Never read | a session's `id`; `sessionId` stays in Rust; any field outside the documented ones makes its entry unknown |
| Platforms | macOS; no other platform runs it |
| Gate | `src-tauri/src/work_status/agent_sessions/tests.rs` (`the_program_cannot_open_a_connection`, `no_ask_runs_no_program`, the planted-name tests and the 5 s pace); the tests under `src-tauri/src/work_status/agent_sessions/session_files/` (the planted cases A to G, no planted string, session id or path in a payload, the planted steps, the steps read off, no result, message or written content in a step); `src-tauri/src/work_status/command_line/tests.rs`; `src/shared/lib/work-status/signals/running-board.test.ts` |
| Built | TW-18, the step each agent is on (`docs/specs/2026-12-09-workshop-tower.md`), widened to Steps above |
| Record | `929c2179`; names: `3c8614d6`; model, tool use: `80f8a6cb`; meta keys, `finished`: `845f421c`; For you: `37ad7ca2`; steps, the 5 s pace, task, question, context: `a4745bcf`; 15 minutes, first reads: `4d90ba17` |

Another program, argument or variable, or a run without the sandbox, needs a
new decision record.

## Watching the repository's worktrees for file changes

The sixth, for Work status only:

| | |
|---|---|
| Watch | the OS's file-change notices (the shipped `notify` crate) for the folder of each worktree drawn as a room; one watcher for every room; never a shelf worktree's own folder or a folder Git does not list for this repository; a notice from a worktree nested inside a watched folder is dropped, never counted |
| When | while Work status is visible and its Watch file changes switch (on by default) is on; hidden or switched off, no watcher is alive, and switched off, no count is held |
| Counted | a notice whose path is not under `.git`, not under a fixed list of dependency and build folder names, and not ignored by Git; Git gives that verdict through `runner.rs`, at most one call per worktree in 10 s, never twice for one path until that worktree's `.gitignore` changes |
| Kept in Rust memory | per worktree: the time of the last counted change, counts per 10 s step for 60 minutes (99 at most), and a one-way hash of each path Git already judged (4,096 at most) |
| Returned to the page | per worktree: that time, those counts, and whether it is watched |
| Never | a file opened or stat'ed; a name or path from a notice in a payload, log, file or the network |
| Platforms | macOS; no other platform watches |
| Gate | the tests under `src-tauri/src/work_status/file_pulse/` |
| Record | `1c163935` |

Another folder, a kept name or path, or a watch while hidden needs a new
decision record.

## Workshop › control tower: acting on the person's processes

The ninth, specified, not built (`docs/specs/2026-11-27-workshop-control-tower-controls.md`,
amended by `docs/specs/2026-12-09-workshop-tower.md`):

| | |
|---|---|
| Read | while visible, each minute, from the existing listing: for own processes parented by launchd, folder, terminal, any child; a leftover's memory; no spawn. For a dev server, the third exception's ports and tool kinds; right before its signal, one fresh listing |
| Press | Rust cannot tell a press from a page script; the guard is the content policy (`tests/contract/security/web-csp-parity.contract.test.ts`) |
| Signal | one press on a list Rust offered, then a question in place: `SIGTERM` to a leftover; `SIGTERM` to one dev server: a process under the tree of a pid the page sent that Rust's own listing names as Claude Code or Codex, not the agent program, holding a listening TCP port, of the kind Node.js, Python or Java (never Agent programs, Git, Xcode build, Rust build, Gradle daemon or Other programs), the topmost in its session on that port, and only where the agent's direct child above it is a shell; the question naming port, kind and GB |
| Dev server's offer | a number Rust gives, never used twice in an app run, bound to repository, session, process and port; the page sends back only the repository and the number its question was drawn from; 256 held at most, each gone 10 minutes after it was last offered, all gone at switch-off, on a repository change and 10 s after the last load ask |
| Dev server's check | in that listing, all of: the same start in microseconds, user, direct parent, kernel name and folder; the same nearest sent session by pid and start, in a worktree of the granted repository; still listening on the port asked about; not an agent program, ACP adapter, Atlas or its ancestor. Otherwise no signal. The number's reuse between check and signal is accepted by `ed30a160` |
| Write | a log line before each signal (no path, last 1,000); for a dev server in `<app data>/server-stop.log`: time, port, kind and, once known, the result; no path, name or pid |
| Never | `SIGKILL`, `SIGSTOP`, group signals; agent programs, Atlas or its ancestors, pid 1, another user, a terminal's job other than that dev server; a pid whose start, uid, parent, name or folder changed; a priority change; a worktree unlocked or removed (the one-press cleanup below does that); acting hidden or unpressed |
| Gate | the controls spec's criteria; the tower spec's slices TW-12 to TW-14 and its criterion 7; for the dev server, TW-12 and TW-14 as changed by R9 and criterion 7 of `docs/specs/2026-12-22-work-monitor.md` |
| Record | `ed30a160`; the dev server, priority and removal dropped: `80f8a6cb`; its offer, check, shell rule and log: `e161d909` |

Another read, signal or target needs a record.

## Workshop: hosting the person's agent tools in terminals

<!--exception:hosted-agent-terminal-->
The thirteenth, `hosted-agent-terminal`, specified, not built
(`docs/specs/2026-12-01-workshop-terminals.md`):

| | |
|---|---|
| Run | the program the existing lookup resolves for the fixed name `claude` on the captured shell's `PATH`, by absolute path with an argument array; the `verify` channel only the stand-in agent, from one fixed place in the build tree; and the person's shell from the account record, once per app run (again on Read settings again), in the home folder, with one constant command called by absolute path that prints its environment |
| When | only on the person's press in Workshop, with the terminals switch on. Rust cannot tell a press from a page script; the guard is the content policy (`tests/contract/security/web-csp-parity.contract.test.ts`) |
| Where | a worktree Git lists for a granted repository; never a folder from the page |
| Not sandboxed | the person's own tool needs the network and the files, as in their own terminal; macOS charges its file access to Atlas: a folder allowed to Atlas opens without a prompt, one refused fails, and a prompt names Atlas |
| Passed to the agent | answers to its terminal queries, made only of Atlas's fixed values and never more than 64 KiB waiting; the captured environment; `TERM`, `COLORTERM`, `TERM_PROGRAM`; two variables of Atlas's (notice socket path, session token); hook entries for this session on its command line. The agent also inherits Atlas's raised limit on open files in place of the shell's own |
| Read from the agent | one word per hook event; nothing from a hook's payload; no transcript or session file of a hosted session is opened, and the fifth exception skips them (the tenth reads named fields of session files, never conversation text) |
| Carried | its terminal bytes: drawn, held in memory, read only as terminal control sequences; never logged, stored, signalled, put in a fact sheet or sent. Typed input is parsed only to tell Enter, a digit, a lone Escape and Ctrl+C apart; a link in the output opens only if `http` or `https`, on a press |
| Read from the Mac | at spawn, the root's pid and start time; at End, one listing of the session's programs: pid, parent, group, terminal, owner, start time |
| Signal | at End, at Atlas's Quit, on the exit path of Dock Quit, logout and Mac restart, and before an update's restart: the PTY closed, then `SIGTERM` to each listed program after the check below. On Stop of one listed program, after one question: `SIGTERM` to it, same check |
| Kept | the notice socket file, new for each run, in `<app data>/sessions/<channel>/` (0700) or, for a long home path, the per-user temporary folder; one line per live session (repository, worktree id, tool, start time) in one file (0600), always in app data, never the temporary folder. In `<app data>/settings.json` (0600): the switch, notifications on, finished turns on. In memory only: a start name (20 characters at most); the last hour's words, 256 at most |
| Said on screen | before a start: it ends when Atlas quits. Before Atlas's own Quit or the last window's close with agents alive: how many will end. After End, always: programs an agent detached earlier may still be running and Atlas cannot see them |
| Never | `SIGKILL`, `SIGSTOP`; a signal to pid 1 or less, to Atlas or its ancestors, to another user's process, or to a pid whose start time, owner or parent changed; a listing by process group once the root has been collected; a program outside a session Atlas started; a settings, transcript or session file opened or written; a captured environment value in the page, a log or a file; a clipboard read answered; a listening port; the network |
| Not covered | what one macOS account lets any program do: read another session's token from the process table and falsify its row |
| Platforms | macOS; Windows and Linux show one line |
| Gate | no planted marker leaves the terminal road; no listening port; the tool's settings file byte-identical before and after; a wrong token moves nothing; a variable planted in the app's environment is absent from the agent; a stranger holding an exited root's number is not signalled; a planted session file of a hosted stand-in is never opened; a hosted session's root is in the follower's skip set; a `file:`, custom-scheme or `javascript:` link opens nothing |
| Record | `d3de3e43`, `d966966e`, `96633169`, `01b5d13d` |

A line leaves the file when its session ends, when an exit that ran the end
rule removes it, when the person dismisses its row, or at a start that finds
its repository ungranted or its worktree unlisted. Another program, argument,
variable, kept value or signal needs a record.

## Workshop: one-press cleanup of merged work

Built (`docs/specs/2026-12-20-workshop-one-press-cleanup.md`):

| | |
|---|---|
| Run | on a press in Workshop, macOS and Linux: `git fetch --prune origin` through the hardened network runner (outbound row `git-remote`); local Git reads of the repository's worktrees, branches, `origin/*` refs, status with ignored entries, and `check-ignore` in the main checkout |
| Read | once per plan and once per item before its act: the working folder of each of the person's own processes (uid filter first), its parent and kernel name, only to keep a worktree a process works in |
| Write | `git worktree unlock` of a stale lock, `git worktree remove` without `--force`, `git update-ref -d` at the checked sha; Put back: `git update-ref` creating the branch, its `branch.<name>.remote` and `.merge`, `git worktree add`; a log line before each act and with its result (time, action, branch, sha; no path; last 1,000) in `<app data>/workshop-cleanup.log` |
| Never | a branch on origin; `--force`; an item outside the plan Rust offered (one plan id, ten minutes); a path or pid from the page; the main checkout, the base, a dirty, locked or occupied worktree, one outside the repository folder, one holding a `.git`, a secret name or an ignored path the main checkout lacks; Windows |
| Record | `1607f967`, widening `ed30a160` |

## Workshop: worktree changes and build folders

The fourteenth, `hosted-worktree-facts`, Terminal seat only, specified, not built:

| | |
|---|---|
| Run, read | via `runner.rs` in a hosted worktree: `git diff --numstat`, Git's ignored-folder list; changed paths with line counts, hashes of other hosted worktrees' changed paths, listed build folder sizes by a stat-only walk (300k entries at most) |
| Returned | names with counts; which another hosted session also changed, with its id; build folder paths and sizes; ids for the two acts |
| When | while the seat shows, on an open, a headline change or a finished move; no timer; one Git process, one walk at a time |
| Write | on Move to Trash, after one question: each folder still real, ignored and listed, to the macOS Trash; a log line first, no path |
| Never | file text; a delete; a symlink, file, dependency folder, `.git`, tracked or outside path moved; a path or pid from the page; the network |
| Gate, record | terminals spec criteria 5, 7; `01b5d13d`; macOS only |

Another folder, act or timer needs a record.

## Monitor: names of the repository's files

The twentieth, `monitor-file-names`, for the page at `/work-status`, specified,
not built (`docs/specs/2026-12-22-work-monitor.md`):

| | |
|---|---|
| Run, read | via `runner.rs`, one at a time: `git ls-files -z` in each listed worktree with a session and in the main checkout, session or not, once and again when its stamp moves, at most once per worktree in 10 s, 64 worktrees at most, Git's output read no further than 100,000 names; the uncommitted names the activity read already gets from `git status` |
| When | only for an ask of that page while it is visible; the list leaves memory 10 s after the last ask or on a repository change |
| Kept in Rust | the names and each one's place on the field |
| A step's file | only a literal path that is a tracked file of a listed worktree, given to Read, Edit, Write, MultiEdit, NotebookEdit, or to `cat`, `head`, `tail`, `sed`, `nl`, `wc`, `grep`, `rg`; a variable, wildcard, loop, heredoc, folder or failed step names none; follows the steps switch |
| Returned | positions; names of the folders drawn, of files a step opened or that are not committed, and of the one dot asked for; per such file, which sessions read or changed it, when, and the worktrees where it is not committed. At most 2,000 lit files in all, newest first, drawn from uncommitted lists of up to 5,000 names a worktree (a longer list is left out, and said); in the activity answer, at most 500 uncommitted names a worktree |
| Never | a file opened; in the field's answers, the whole list, an untracked path a step named, or a path outside the listed worktrees (a step's own line, under the fifth, may name any path); a name in a log, file, storage, URL or the network |
| Said on screen | under What this screen reads; no switch, since it is a Git read like the worktree list |
| Platforms | macOS and Linux; Windows reads none |
| Gate, record | the spec's criterion 5; `d1ed501c`; the main checkout: `080ffabb` |

Another command that names a file, or a file's content, needs a record.
