---
paths:
  - "src-tauri/src/work_status/**"
  - "src-tauri/src/system_calls/**"
  - "src-tauri/crates/machine-calls/**"
  - "src-tauri/crates/machine-facts/**"
  - "src-tauri/crates/build-output/**"
  - "src-tauri/crates/confined-files/src/held_profile.rs"
  - "src-tauri/crates/confined-files/tests/profile_clearing.rs"
  - "src-tauri/crates/terminal-host/**"
  - "src-tauri/crates/started-work/**"
  - "src-tauri/crates/task-changes/**"
  - "src-tauri/crates/changed-file/**"
  - "src-tauri/src/compositions/work_changes/**"
  - "src-tauri/crates/hardened-git/src/persons_worktree.rs"
  - "src-tauri/src/app_shell/terminal.rs"
  - "src-tauri/src/app_shell/started_work.rs"
  - "src/shared/lib/terminal-host/**"
  - "src/shared/lib/started-work/**"
  - "src-tauri/src/child_process/**"
  - "src-tauri/src/child_process.rs"
  - "src-tauri/src/git/runner.rs"
  - "src/views/work-status/**"
  - "src/shared/lib/work-status/**"
  - "src/shared/lib/preferences/work-status-preferences.ts"
  - "src/widgets/atlas-git-panel/ui/MergedWorktreesDoor.tsx"
  - "src/widgets/app-settings-menu/model/catalog/workshop.ts"
  - "src/widgets/app-settings-menu/ui/panes/WorkshopPane.tsx"
  - "docs/features/work-status.md"
  - "docs/specs/*workshop*.md"
  - "docs/specs/*start-work*.md"
  - "docs/specs/*work-monitor*.md"
---

# Workshop's written exceptions to local-first reads

Seven of Workshop's sections of `surface-exceptions.md`, which owns the order,
the other exceptions and the rule for adding one; numbering and meaning are its.

## Reading the person's own processes and the agents among them

The third, for Monitor (Work status), for one count of the Git screen, and for
every chat with an agent Atlas started, on whatever screen its dock stands:

| | |
|---|---|
| Read | the person's own processes (uid filter first): parent, start time, working folder, and the executable path of one whose kernel name looks like an agent; for the terminal program an agent runs in, its ancestors' kernel names in that listing and, of one parent outside it, only its parent and kernel name (`PROC_PIDT_SHORTBSDINFO`), kept only when the person is its real user and it is named `login`, the root program Terminal starts a shell through. On macOS, every 5 s while Monitor (`/work-status`) is visible and its load switch (on by default) is on: memory, CPU time, kernel name and listening TCP ports of every process of the person's account; of each that listens on a TCP port, an agent program's own ports and macOS's own programs aside, its working folder, once per pid and start while samples follow one another, also under an agent whose pid the page did not send, and that agent's working folder, to tell whether it lies in a listed worktree and, when it does not, to name it in the list of agents of other folders; of one that listens and is Node.js or Python by its kernel name, the same programs and one an app brought (outside every agent's tree, its file in an `.app` other than Python's own) aside, the kernel's block of its arguments and environment (`KERN_PROCARGS2`), as often; at each sample again the working folder of a server that may be stopped and of its session; the executable path of one outside every agent's tree, and of one that listens and is not Node.js or Python, turned in Rust into a name (the outermost `.app`'s, else the file's; cleaned as a session's name, 40 characters) and, under `/System` or `/usr/libexec`, into the word macOS; and for the whole Mac, memory in use, macOS's pressure level, CPU in use, the 1-minute load average and the GPU's "Device Utilization %". For a chat, whatever Monitor's switches say, the same listing: each time its agent ends without the person's yes; when its screen is left at rest, or its dock has rested shut ten minutes, and every ten minutes after that while the agent stays; at a press on New chat, a past chat, another tool or a mapping run's request while no turn runs, also when the person then stays, and when a turn ends under that question; and every 5 s while the page is visible and shows that question, or shows that a dock, an answer or a map question waits for such an agent. Every listing, whoever asked, covers each agent program recognised on the computer, one started outside Atlas or in another folder too: of every process under one, the working folder and whether it leads a session of its own (`getsid`) |
| Taken from that block | one file name: of the first word after the program that is no option, options passed over by a closed list that says which take a value. Nothing past the argument count is looked at. No name for a program whose first argument is not the runtime's own name (one that renamed itself, as Next.js does, or was started under another), for `-e`, `-p`, `-c`, `-m`, standard input, an option off the list, no UTF-8, a word that holds `=` or `://`, a file name the mask of Steps below would change, or a block not whole. The block is zeroed before the function returns, on every path; no log, error, storage or printing type holds it |
| How | system APIs through crates already in `Cargo.lock`; one process listing per sample, with one usage read and one socket listing a process of the account; for the terminal, at most one read outside the listing per agent and listing; the table of processes leaves memory 10 s after the last ask; no spawned program, no file, no root; the previous sample, with the folders and script names read, is the only one kept, and it leaves memory 10 s after the last ask, at switch-off and when the repository changes; an answer is dropped when the sent pids change too. The worktree list itself (Git, processes, no load) is also read once each time the Git screen opens on a repository, to count its merged worktrees; the last list (paths, branches, heads, last commits with their authors) stays in Rust memory until the next read replaces it or Atlas quits, answers again only while Git's records stand still and for 60 s at most, and is never written |
| Returned to the page | for each worktree, the agent's pid, tool (Claude Code or Codex), start time, whether its own working folder lies there or only a command's it ran (`8676a027`), and terminal program (one of a closed list of nine, else none), and for an agent Atlas started for a chat its pid and tool; for each session pid the page sent (at most 64), the memory and CPU in cores of the processes credited to that session, and their tool groups (a closed list matched by kernel name; any other name counts as other programs) with count, memory and CPU; when the page sent the start of its open step, the CPU in cores of the processes under it that started no earlier than 2 s before that step, every agent program left out, none until a second sample; the Mac's totals, with no GPU figure when none is reported; one row per process that listens, a port it shares with one above it shown at that one, and one for several of the same script name, folder and holder, no session's, that started within 60 s: its ports; its holder (a sent session's pid, an agent whose folder lies outside every listed worktree, an agent, macOS, or none); the kind, and the program's name when it is not Node.js or Python, or an app brought it; the script's name, whole; how many processes it stands for; the last name of its folder, after its worktree's or that of a folder above it when two rows would read alike, each cleaned as a session's name, 40 characters; the older start; their memory; and, where Stop may stand, an offer's number (ninth); for one agent Atlas started, only whether a command it started still runs: yes, no or unknown; outside sessions, at most 40 programs by memory (name, count, memory, CPU) and one rest, and, of agents whose folder lies in no listed worktree, at most 20 rows by tool and folder (that tool, the folder named as a port's is, memory, CPU and tool groups of all under them); never a path, another argument, an environment name or value, an address, connected socket, a pid the page does not already hold, the home folder's name, a folder or script name the mask of Steps below would change, or which agent holds a port the page did not send its session for. A port under an Atlas conversation's session comes under that session, and one under an agent the page did not send under no name; neither has a Stop. Left out, with no row, count or hint: an agent program's own ports, and those under an agent whose pid the page did not send and whose folder lies in a listed worktree |
| Never read | arguments or environment (`KERN_PROCARGS2`, `/proc/<pid>/environ`), of an agent program, an app or a runtime it brought, macOS's own or a program with no port at all, and of any other beyond the block above, open files (listening ports aside), another user's processes beyond that one `login`'s parent and name, a per-program GPU figure |
| Platforms | macOS and Linux for the agent processes; the load read on macOS only; Windows reads none |
| Kept by the page | 15 minutes of the returned load figures in memory (180 samples a series), gone on reload, a repository change or 15 minutes after its row left, never written; ports and outside names go 10 s after the page hides, while the totals stay and dim with their age |
| Gate | `src-tauri/src/work_status/worktrees/tests.rs` (with its `terminal` tests); for a command left running, `src-tauri/src/work_status/operations/one_at_a_time_tests.rs`; the short record's test in `src-tauri/crates/machine-calls/src/macos/processes.rs`; for load, the tests under `src-tauri/src/work_status/load/` (with `step_cpu`, `ports`, `folders`, `programs`, `offers` and `script_name`; `one_place_asks_for_a_programs_arguments`); for the load history, `src/shared/lib/work-status/signals/load-history.test.ts`; for what a hide ends, `src/views/work-status/model/use-worktree-load.test.ts` and `src/views/work-status/ui/resources/ResourcesTab.test.tsx` |
| Record | `87d3ada9`; load: `43842310`; per session: `635500f0`; ports: `01b5d13d`; any listed session, the hour: `80f8a6cb`; step CPU, terminal, 15 minutes: `236a2b21`; outside programs and ports: `e161d909`; folders, ports under other agents: `05d8f261`; agents of other folders: `c7fa3bb3`; script name: `f3b4bb8a`; a command left running: `0d04724b` |

A new field, a signal or a send needs a record.

## Running the person's Claude Code for its session list

The fifth, for Work status, For you and Git:

| | |
|---|---|
| Run | `claude agents --json`, the first file among `~/.local/bin/claude`, `/opt/homebrew/bin/claude`, `/usr/local/bin/claude`; never a `PATH` lookup, an argument or a path from the page |
| How | under `/usr/bin/sandbox-exec` with every network operation denied; once per config home of Session files below that has a `sessions/` folder (8 at most, one after another), environment `HOME`, `CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC=1` and, for a home other than `~/.claude`, `CLAUDE_CONFIG_DIR` set to it; working folder Atlas's app data; no input, error output discarded; its process group is killed when it ends, or after 5 s or 1 MiB |
| When | only for a page's ask, while Work status, For you (`37ad7ca2`) or Git (`f251fdf5`) is visible, its session-list switch is on (the default) and a Claude Code process is seen: once in 10 s, or 1 s after one appears or ends; one at a time, one read serving all three screens. Switched off, no page asks, Rust holds the choice and refuses an ask, and the last list leaves memory. Session files below are read with each list and, while a Running ask came within the last 10 s and the steps read is on, also once in 5 s for the last list's sessions (`a4745bcf`) |
| Returned to the page | how the read went (one word of a closed list), and for a session whose folder lies in a listed worktree, or in the folder of a task Atlas started whose terminal is open here: the worktree's id or the task's, its pid, one of five states, under Name below its name, and under Session files, Subagents and Steps below its model, tool-use counts, subagents and steps; with each answer a read serial that rises when what it says changes. The page sends back only the serial it holds, a plain integer, and an answer unchanged since carries no rows. So a reload of the page gives each session its number and colour again, its session storage, which goes as Atlas quits, holds per session the pid or the Atlas conversation's id, the start time and the number, per task a colour, and which ends were looked at. Git gets, for a session whose folder lies in the open folder's own worktree, only working, waiting or open and that worktree's id, never `steps` |
| Name | read with each list while the session-list switch and Show session names (on by default) are both on, and only within 10 s of an ask from Work status or For you, since Git shows no name; only a string; control and direction-override characters removed, cut to one line of at most 60 characters, never inside a Hangul syllable; empty means no name, and the room says `{tool} {number}`. Held in Rust with the last list and dropped with it, or at once when either switch goes off; the page holds it in view state only, for a session that ended until 15 minutes later or for as long as the page still shows the work it left uncommitted, drops it when either switch goes off or the page is left, and draws it as plain text |
| A name never reaches | a file, a log, error text, storage, a URL, an argument the page sends back to Rust, an agent session, or the network |
| Session files | with each list, for each session joined to a listed worktree or to such a task's folder, in `~/.claude`, a visible `CLAUDE_CONFIG_DIR` and Orca profile homes: the onward read of `projects/<cwd>/<sessionId>.jsonl`, opened without following a link (the whole lines appended since the last read, 256 KiB per file and about 1 MiB per session read, its own file first, then its subagents' most recently active first; when more was appended, or on the first read, only the last 256 KiB; a line still being written is left and read whole the next time, and no whole line twice; with the steps read on, a session is also read back until 15 minutes are covered, at its first reads, after every hide longer than 10 s and over a stretch skipped because more than 256 KiB arrived between two reads: 8 MiB at most with its subagents, given anew once every hand of it is covered, and never over 2 MiB a read; a cursor and its counts kept for an hour after the session or subagent leaves the list; a missing file is no error): its `cwd` (a listed worktree or such a folder, else the file is never read again); the `model` of its latest assistant record (40 characters, control characters removed, else none); each tool-use record's time, returned as counts per 20 s for the last hour; `<task-notification>` ids and statuses of the user's own text; under Steps below, what it names. Never a tool result's content or `toolUseResult`, message text, an input field outside Steps (Write `content`, Edit's strings, a `prompt`); with the steps read off, never a tool's name, input, result or `description` |
| Subagents | in the same homes, `projects/<cwd>/<sessionId>/subagents/`: from `agent-*.meta.json` (64 KiB at most, no link), only the 21 key names measured on 2026-12-10 (another key: unknown) and only the values of `agentType`, `model`, `worktreePath` and the boolean `finished` (`true`: finished, whatever the notifications say); file times; from a running subagent's `agent-<id>.jsonl`, read as the session's, its tool-use times as the same counts and its first and last record times; one quiet since before the first read's tail of the session's file, whose meta does not say `finished`, counts as unknown; the page gets type, model, worktree id or none, start and last record times, counts, or unknown, and its number in start order (its meta file's time, then its id; from 1, never changed). Under Steps below, the meta's `description` as its task and its steps; no other text (`67a26c36`, `845f421c`, widened by `a4745bcf`). A session in a terminal of Work (thirteenth exception) is read as any other. |
| Steps | read while a Running ask (one that says `steps`; Needs you's never does) came within the last 10 s and the steps read (its own switch, on by default, held in Rust memory) and the session-list switch are both on; only such an ask gets them, another gets its rows without them and leaves what is held. Ten seconds with no Running ask, the switch going off, or a repository change, and every step held leaves memory at once, in Rust and on the page; a new conversation in the same process replaces the old one's. For a session and each running subagent: each tool use's id (kept in Rust), name and, of its input, only Bash `command`, `description`, `run_in_background`; Read, Edit, Write, MultiEdit `file_path`; NotebookEdit `notebook_path`; Grep, Glob `pattern`; WebFetch `url`; WebSearch `query`; Task, Agent `subagent_type` and `description`; AskUserQuestion's first `question`; each tool result's `tool_use_id` and `is_error`; a notification's `<tool-use-id>`; the newest assistant record's input and cache token counts and the time of the newest one that uses no tool (`75ea7fef`). Returned: with each list the last 8 steps, and to Monitor's own ask those of the last 15 minutes, at most 200 per session or subagent and 5,000 in all among those at work, those of one that ended until they are 15 minutes old, and since when they are known; each its tool (40 characters), its line, start and end times and failed mark; up to 4 background commands still running; a lead's open question, masked and cleaned as a name, 200 characters; the context size; a subagent's task, masked, 80 characters. A line follows the one rule of `src-tauri/src/work_status/command_line.rs`, which also answers `work_status_command_line` for an Atlas conversation's command: lead-in dropped, whole arguments to 160 characters, never cut inside a character, the home folder as `~`, secret-named values and token-shaped words `••••` (Masked below), the whole command masked to 4,096, a description masked and cut to 80, a script's line count, a kind when certain, an explicit `git push`'s remote and refspecs. Held in Rust memory and dropped when the steps read goes off or 10 s pass with no Running ask; it reaches what a name never reaches only as a name may, the page drawing it as plain text |
| Masked | the value of a name holding `SECRET`, `PASSWORD`, `PASSWD`, `PASSPHRASE` or `CREDENTIAL`, or ending in `TOKEN`, `_KEY`, `APIKEY`, `_PAT`, `_AUTH`, `_PASS`, `_PWD` or `_TOKENS` (the last not when it is a plain number), quoted or not, inside a quoted string (`\"password\":`) or with spaces before `=` or `:`; `Authorization`, `Cookie` and the like; a known token prefix and a bare `eyJ` token; `user:password@` in a URL; curl's user, proxy, cookie and bearer options, `sshpass -p`, `docker login -p`, `mysql -p`. A mask is a list, not a proof. Still readable: a URL password holding `/`, `?` or `#`; `https://TOKEN@host` when the token has no known prefix; `HTTPS_PROXY=me:pw@host` with no scheme; `curl -E cert:password`; quotes nested as `$'..\'..'`; an option no rule lists, such as `redis-cli -a` |
| Never read | a session's `id`; `sessionId` stays in Rust; any field outside the documented ones makes its entry unknown |
| Platforms | macOS; no other platform runs it |
| Gate | `src-tauri/src/work_status/agent_sessions/tests.rs` (`the_program_cannot_open_a_connection`, `no_ask_runs_no_program`, `one_read_in_ten_seconds_serves_monitor_needs_you_and_git`, `nothing_but_a_state_and_a_worktree_reaches_git`, the planted-name tests and the 5 s pace); `tests/e2e/git/agent-here.spec.ts` (Git asks nothing while hidden, left or switched off); the tests under `src-tauri/src/work_status/agent_sessions/session_files/` (the planted cases A to G, no planted string, session id or path in a payload, the planted steps, the steps read off, no result, message or written content in a step); `src-tauri/src/work_status/command_line/tests.rs`; `src/shared/lib/work-status/signals/running-board.test.ts` |
| Built | TW-18, the step each agent is on (`docs/specs/2026-12-09-workshop-tower.md`), widened to Steps above |
| Record | `929c2179`; names: `3c8614d6`; model, tool use: `80f8a6cb`; meta keys, `finished`: `845f421c`; For you: `37ad7ca2`; Git: `f251fdf5`; steps, the 5 s pace, task, question, context: `a4745bcf`; 15 minutes, first reads: `4d90ba17`; a started task's folder: `96a5599f` |

Another program, argument or variable, or a run without the sandbox, needs a
new decision record.

## Watching the repository's worktrees for file changes

The sixth, for Work status and, for its one worktree, Git:

| | |
|---|---|
| Watch | the OS's file-change notices (the shipped `notify` crate) for the folder of each worktree drawn as a room, or while Git asks of the open folder's worktree alone; one watcher at a time; never a shelf worktree's own folder or a folder Git does not list for this repository; a notice from a worktree nested inside a watched folder is dropped, never counted |
| When | while Work status is visible or Git is in front, and the Watch file changes switch (on by default) is on; hidden or switched off, no watcher is alive, and switched off, no count is held |
| Counted | a notice whose path is not under `.git`, not under a fixed list of dependency and build folder names, and not ignored by Git; Git gives that verdict through `runner.rs`, at most one call per worktree in 10 s, never twice for one path until that worktree's `.gitignore` changes |
| Kept in Rust memory | per worktree: the time of the last counted change, counts per 10 s step for 60 minutes (99 at most), and a one-way hash of each path Git already judged (4,096 at most) |
| Returned to the page | per worktree: that time, those counts, and since when it is watched; Git gets no count |
| Never | a file opened or stat'ed; a name or path from a notice in a payload, log, file or the network |
| Platforms | macOS; no other platform watches |
| Gate | the tests under `src-tauri/src/work_status/file_pulse/` |
| Record | `1c163935`; Git: `10c3e187` |

Another folder, a kept name or path, or a watch while hidden needs a new
decision record.

## Workshop › control tower: acting on the person's processes

The ninth. Built, on macOS: one press stops one dev server
(`docs/specs/2026-12-22-work-monitor.md`, R9). Specified, not built: leftovers
(`docs/specs/2026-11-27-workshop-control-tower-controls.md`, amended by
`docs/specs/2026-12-09-workshop-tower.md`):

| | |
|---|---|
| Read | not built: while visible, each minute, from the existing listing, for own processes parented by launchd, folder, terminal, any child; a leftover's memory; no spawn. For a dev server, the third exception's ports and tool kinds; right before its signal, one fresh listing |
| Press | Rust cannot tell a press from a page script; the guard is the content policy (`tests/contract/security/web-csp-parity.contract.test.ts`) |
| Signal | one press on a list Rust offered, then a question in place: not built, `SIGTERM` to a leftover; built, `SIGTERM` to one dev server: a process under the tree of a pid the page sent that Rust's own listing names as Claude Code or Codex, not the agent program, holding at least one listening TCP port, of the kind Node.js, Python or Java (never Agent programs, Git, Xcode build, Rust build, Gradle daemon or Other programs), sharing no port in its session but with what runs below it, and only where the agent's direct child above it is a shell; the question naming every port it holds, the session and, where it is wide enough, the GB, in place of the row that names the kind |
| Dev server's offer | the page names the server as its row shows it: repository, pid, second of its start, ports and session pid. Rust believes none of it: it makes an offer only when a fresh listing and the row agree on all of it; the offer is held in memory and answers one press |
| Dev server's check | for the offer, and again after its line is written and right before the signal, in one fresh listing, all of: the same start in microseconds, user, direct parent, kernel name and folder; the same nearest sent session by pid and start, in a worktree of the granted repository; still listening on exactly the ports the question named, no more and no fewer; sharing none in its session but with what runs below it; not an agent program, ACP adapter, Atlas or its ancestor. Otherwise no signal. The number's reuse between check and signal is accepted by `ed30a160` |
| Write | in `<app data>/acts.log`, a line written before the look that ends in the signal, so nothing stands between the two; no line, no signal: time, program, up to 8 ports, a hash that only a guessed repository path matches and, once known, the result or why nothing was sent; no path or pid. `server-stop.log` of an older Atlas stays, unread |
| Said after | the row says stopped, with the memory read just before; still running, when the server did not end within 5 s and one of its ports listens; still running with its ports closed; stopped while another program holds a port; started again, when a process of the same session that did not listen there before does within a second; or that nothing was stopped, and why |
| Never | `SIGKILL`, `SIGSTOP`, group signals; agent programs, Atlas or its ancestors, pid 1, another user, a terminal's job other than that dev server; a pid whose start, uid, parent, name or folder changed; a priority change; a worktree unlocked or removed (the one-press cleanup below does that); acting hidden or unpressed |
| Gate | for the dev server, the tests under `src-tauri/src/work_status/dev_server_stop/` and `src-tauri/src/work_status/process_signal/`, and `tests/e2e/monitor-resources.spec.ts`; for leftovers, the controls spec's criteria |
| Record | `ed30a160`; the dev server, priority and removal dropped: `80f8a6cb`; its offer, check, shell rule and log: `e161d909`; every port named: `05d8f261` |

Another read, signal or target needs a record.

## Work: the person's terminals and agent in a folder of their own

<!--exception:hosted-agent-terminal-->
The thirteenth, `hosted-agent-terminal` (`docs/specs/2026-12-24-start-work.md`;
`src-tauri/crates/started-work/`, `src-tauri/crates/terminal-host/`,
`hardened-git`'s `add_persons_worktree`):

| | |
|---|---|
| Run | on Start, a new branch by `git update-ref` that refuses a name in use, then `git worktree add` with the repository's own `post-checkout` hook and content filters, 2 minutes at most. Then the person's shell from the account record as a login shell: plain, running what the person types; or, zsh and bash only (`/bin/zsh` for another), with `-i -c` and one fixed line that runs `claude --session-id <id>` with the first message as its one argument, or `claude --resume <id>` and, when that leaves with status 1, the same id begun, with the message only as Sent once allows; then their own shell. Once Claude Code refused both, each later Continue resumes the first and, only after a status 1 within 60 seconds, resumes or begins a second conversation, without the message. Atlas makes both ids, and a task keeps both |
| When | only on the person's press in Work. Rust cannot tell a press from a page script; the guard is the content policy (`tests/contract/security/web-csp-parity.contract.test.ts`). Looking at the box runs nothing of the repository |
| Where | a new folder in `<repository>-worktrees/` beside the repository's main checkout. The person granted the checkout they start from: that one, or a worktree which Git itself names as one of the same repository; never inside another repository that does not ignore it; the path is made in Rust from the branch name. Later the same worktree, while Git lists it |
| Read from Git | the repository's top, common folder and worktrees, `core.worktree`, the base branch and its commit, local and remote branch names and tags; the commit a work's branch began at, from the branch's reflog; the time of the last fetch (`FETCH_HEAD`), whether files the new folder will lack are ignored; of a repository around it, its top and whether it ignores the place. Listing the works asks this again without a press, only of repositories the person granted: the top, the folders and the worktrees, and whether a work's branch is there. In a work's own folder no Git runs for it: its `.git` file is read as text, 16 KB at most, and not where that file is a link; so are the `gitdir` files of the repository's worktree entries, and a submodule's `config` |
| Write | that branch and that folder. When a start fails or is stopped before Git finished the folder: the folder only if empty, the branch only if it stands at its first commit and no worktree has it. Atlas deletes no file; Git itself takes away a checkout it had half written when it is stopped. No file of the original folder is changed by Atlas; the repository's hook does what it does in a terminal |
| Not sandboxed | the person's own tools need the network and the files, as in their own terminal; macOS charges their file access to Atlas: a folder allowed to Atlas opens without a prompt, one refused fails, and a prompt names Atlas |
| Passed to the hook and filters | Atlas's own environment with the person's search path, without what would move the repository, prompt or open an editor: what any `git` Atlas runs gets |
| Passed to the shell | `HOME`, `USER`, `LOGNAME`, `SHELL`, the system `PATH`, `PWD`, `TERM`, `COLORTERM`, `TERM_PROGRAM`; from Atlas's own environment only `TMPDIR`, `SSH_AUTH_SOCK`, `__CF_USER_TEXT_ENCODING`, `LANG`, `LC_ALL`, `LC_CTYPE`. The first message in `ATLAS_FIRST`, taken out before Claude Code starts: programs a startup file starts keep it, and while Claude Code runs every account of the computer can read it among its arguments. Atlas's raised limit on open files |
| Sent once | the first message goes again by itself only when no agent opened, the shell never reached the line, or it knew no `claude`; never when it may have arrived. The row offers the words once the agent left, or where Continue did not go on with the first conversation, until a conversation is known to have begun. After a restart of Atlas none are offered, as the message is not kept |
| Carried | the terminal's bytes: drawn, the newest 1 MiB held in memory until the terminal is forgotten; read only as terminal control sequences and for the fixed line's own marks (Claude Code starts, runs, is paused, left with a code, began anew, went over to the second conversation), which carry a secret made for that terminal, are taken out before the page sees them, and only word a row, refuse a second start or decide whether Continue goes on with the conversation or begins one, and whether the message may go again. At most 16 MiB of typed or pasted text waits. A link in the output opens only if `http` or `https`, on a press |
| Read from the Mac | at spawn, the first program's pid and start time. At the first Enter, and when asked whether a program runs in one plain terminal: that terminal's process numbers and start times, its first program's path, foreground group and line mode; no name or argument. At End: the programs under the shell and on its terminal, by pid, parent, terminal, owner and start time |
| Signal | at End, at Atlas's Quit and on the exit path of Dock Quit, logout, Mac restart and an update's restart: what runs under the shell and on its terminal is listed while that terminal is held open, the terminal closed, then `SIGTERM` once to each after the check below, 2 seconds of looking at most. End or Quit during a start, and its 2-minute limit, end Git and what the hook started, one process group of Atlas's own: `SIGTERM`, and `SIGKILL` after 5 seconds; no agent opens |
| Kept | the branch, the folder, and the line promise 3 names (`started-work/` in the app's data, a file per work, 0600). What the work was is the first sentence of the message, without greetings and with secrets masked by the fifth exception's list, what follows a word like password or token after `:` or `=`, or after a space or "is" when it holds a digit, a symbol or mixed case, and what looks like a part of a token; so are a name the person typed and a branch Atlas proposed. A branch the person typed is kept as typed. The mask is a list and cannot know every secret: one that is an ordinary word after a space or "is" is not known, and is kept. Never the whole message, never Claude Code's own session name. The page keeps one conversation id, of the task last in front (`work-last-task`). The line is written before Git makes anything, and has no conversation until an agent is opened. A second conversation of a work is kept as the first is. A line goes by itself only when Git's whole list has no such worktree and nothing stands at its folder; else it stays until the person takes the work off the list, which removes it at the press, holds it in memory for the ten seconds it can be put back, and then removes its damaged copies too. In memory until taken off, tried again or Quit: a task's message, the last 20 lines Git and the hook said, names and ids. Nothing of a terminal, a message or a branch name is logged |
| Never | `SIGKILL` to a program in a terminal, `SIGSTOP`; a signal to pid 1 or less, to Atlas or its ancestors, to another user's process, or to a pid whose start time, owner or parent changed, except to pid 1 when the parent it had was one of the terminal's own and has ended; a listing by terminal once the terminal is closed; a folder or branch removed on a press; a push; a settings, transcript or session file opened or written by this exception (Work reads the session as any other, under the third and fifth); a clipboard read answered; a listening port; the network, save that Git fetches the files a partial clone lacks as it writes the folder |
| Not covered | a program in a terminal can print the marks and falsify its own row; one that left both its parent and its terminal is not found at End |
| Platforms | macOS |
| Gate | the crates' tests: a planted hook, filter and program run on Start and never on looking; every file of the original folder is the same after each failure; a checkout that names another repository is refused; a stranger holding a reused number is not signalled; a variable planted in Atlas's environment is absent from the shell; the message is counted at a stand-in; a `file:`, custom-scheme or `javascript:` link opens nothing |
| Record | `1468b60b`; the end rule: `d3de3e43` |

Another program, argument, variable, kept value, place or signal needs a record.

## Workshop: one-press cleanup of merged work

Built (`docs/specs/2026-12-20-workshop-one-press-cleanup.md`):

| | |
|---|---|
| Run | on a press in Workshop, macOS and Linux: `git fetch --prune origin` through the hardened network runner (`src-tauri/src/git/runner.rs`, outbound row `git-remote`); local Git reads of the repository's worktrees, branches, `origin/*` refs, status with ignored entries, and `check-ignore` in the main checkout |
| Read | once per plan and once per item before its act: the working folder of each of the person's own processes (uid filter first), its parent and kernel name, only to keep a worktree a process works in |
| Write | `git worktree unlock` of a stale lock, `git worktree remove` without `--force`, `git update-ref -d` at the checked sha; Put back: `git update-ref` creating the branch, its `branch.<name>` settings, `git worktree add`; a line before each act and with its result (time, branch or a detached worktree's folder name, sha, how many worktrees, a hash that only a guessed repository path matches; no path) in `<app data>/acts.log` |
| Never | a branch on origin; `--force`; an item outside the plan Rust offered (one plan id, ten minutes); a path or pid from the page; the main checkout, the base, a dirty, locked or occupied worktree, one outside the repository folder, one holding a `.git`, a secret name or an ignored path the main checkout lacks; Windows |
| Record | `1607f967`, widening `ed30a160` |

## Monitor: clearing Cargo's build output

Built (`docs/specs/2026-12-25-build-output.md`), macOS only:

| | |
|---|---|
| Run | `git ls-files -z` and `git check-ignore` through `runner.rs` in each worktree Git lists |
| Read | as Resources opens and after a clear, one repository at a time and four folders at once, given up 15 s after the last ask: names, times and private sizes in each `target` beside a tracked `Cargo.toml`. For the figure and before each folder: the program file of each process, and the working folder of each `cargo*`, `rustc`, `rustdoc` and `clippy-driver` of the person. For the log: Cargo's `.rustc_info.json` in `target`, and `Cargo.lock` |
| Write | on a press, or by the rule below, one folder at a time, with Cargo's own locks held: `incremental`, or `.fingerprint`, `build` and `deps` too, deleted and not moved to the Trash; a read-only folder inside them is made writable first. A line before each folder in `<app data>/acts.log`, on a full disk right after it |
| Never | a folder with no `.cargo-lock`, a held lock, a program running from inside, Cargo at work in its worktree, something compiled within 10 minutes (whole: an hour), something Git tracks or does not ignore, a link in its path, another volume, or under 1 GB to return; anything else in `target`; a lock file made or deleted; a path from the page beside the granted repository; a path, repository or branch name in the log; the network |
| By itself | only in a repository where the person picked an amount of free space (`<app data>/build-output-rule.json`: its real path, the folder open then and the amount; an unreadable file allows nothing), only while it is granted and less than that is free: looked at each minute while Atlas is open; the choice and the grant are read again before each folder; its log lines say `"by":"rule"` |
| Not covered | a `target` two worktrees share through `CARGO_TARGET_DIR` while the other runs doctests: no lock is held then, and only the time of the last compile keeps the folder |
| Gate | `src-tauri/src/work_status/build_output/tests.rs`, `src-tauri/crates/confined-files/tests/profile_clearing.rs` |
| Record | `031362b2`, in place of the Trash of `01b5d13d` for these folders; the rule: `7367e8e8`, in place of "never automatic" of `ed30a160` for these folders alone |

Another tool's output, another folder or a clear while Atlas is closed needs a record.

## Workshop: what a started task changed

The fourteenth, `hosted-worktree-facts`, for Work's right pane, macOS only. The read is built, the pane is not:

| | |
|---|---|
| Run | through `hardened-git` in the worktree of a task on the list: `git status`, `git diff --raw --numstat` from the commits it is counted from, `check-attr`, `config` for the names of filters, and what finds those commits, the branch's reflog too. No hook, pager, `textconv`, external diff or filter, the person's own neither; no network |
| Read | the size and time of each changed file. **Atlas opens each file Git does not track yet, to count its lines**, 8 MB of one and 64 MB of a task at most; the text stays in that function. Not one whose name may hold a secret |
| Returned | per task: changed paths with line counts, kind and time; the concept or folder each stands in; which other task changes the same concept or path, with its id |
| When | on an ask of the page while Work shows; no timer. One question starts one Git process at a time; two about one repository compare its worktrees in turn, and only the short look for where its tasks stand can overlap. 15 s for a question |
| Write, keep | nothing on disk, Git's index neither: each `git diff` has `diff.autoRefreshIndex` off; the last answer in memory, names and counts |
| One file | on a press on a changed file, view only (`started_work_file`, `src-tauri/crates/changed-file/`): that file's rows before and now, from the list's commit, when Git, asked anew, lists it as changed in that task. `ls-tree`, `cat-file`, a patch read for line numbers alone, and what tells where a text came from. 8 MB a side, 3,000 changed rows, 2,000 characters a line, 5 s |
| Its text withheld | for a secret's name or a login file's, before or after a rename, or a text that came from one, by the Git screens' own rule; a link, a filter, `ident`, `working-tree-encoding`; what cannot be told. The page gets the reason alone |
| Never | any other file's text returned; a text logged or kept past its answer; text or line count of a file whose name may hold a secret, which is only named: Atlas opens none, and Git compares a tracked one itself; a link followed; an ignored file; a file outside the task's folder, also where a `core.worktree` points there; a path from the page beside the granted repository; a worktree that is no task's |
| Gate, record | `src-tauri/crates/task-changes/tests/`, `src-tauri/crates/changed-file/tests/`, `started_work_file_tests.rs`; `docs/specs/2026-12-24-start-work.md`, rule 5; `01b5d13d`; one file: `d1512910` |

Another folder, another file's text, an act or a timer needs a record.

## Monitor: names of the repository's files

The twentieth, `monitor-file-names`, for the page at `/work-status`
(`docs/specs/2026-12-22-work-monitor.md`):

| | |
|---|---|
| Run, read | via `runner.rs`, one at a time: `git ls-files -z` in each listed worktree with a session and in the main checkout, session or not, once and again when its stamp moves, at most once per worktree in 10 s, 64 worktrees at most, Git's output read no further than 100,000 names or 64 MiB, 10 s at most; a worktree Git gave no list for again after a minute; the uncommitted names the activity read already gets from `git status` |
| When | only for an ask of that page while it is visible; the list leaves memory 10 s after the last ask or on a repository change |
| Kept in Rust | the names, each one's place on the field, and each worktree's uncommitted names, all gone 10 s after the last ask; the activity read keeps up to 60 committed file names a branch for as long as its commits stand, a hide included |
| Returned | positions; names of the folders drawn, of files that are not committed, and of the one dot asked for; per such file, the worktrees where it is not committed and when it was last written there. At most 2,000 lit files in all, newest first, drawn from uncommitted lists of up to 5,000 names a worktree; a worktree past that, past 100,000 names or past the 64th is left out, and the screen says how many; in the activity answer, at most 500 uncommitted names a worktree |
| Never | a file opened; in the field's answers, the whole list, or a path outside the listed worktrees; a name in a log, file, storage, URL or the network |
| Said on screen | under What this screen reads; no switch, since it is a Git read like the worktree list |
| Platforms | macOS and Linux; Windows reads none |
| Kept by the page | the paths of lit files and the name asked for, gone 10 s after it hides; each listed worktree's uncommitted (500 at most) and committed (60) names while the page is open, hidden or not |
| Gate, record | the tests under `src-tauri/src/work_status/field/` and `src-tauri/src/work_status/tracked_files/`, `src/views/work-status/model/use-field.test.tsx`, `tests/e2e/monitor-field.spec.ts`; `d1ed501c`; the main checkout: `080ffabb` |

Another command that names a file, or a file's content, needs a record.
