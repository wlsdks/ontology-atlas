---
paths:
  - "src/shared/lib/**/tauri-*.ts"
  - "src/entities/vault-session/**"
  - "src/features/docs-vault-local/**"
  - "src-tauri/src/**"
  - "src-tauri/capabilities/**"
  - "src-tauri/*.json"
  - "src-tauri/crates/{act-door,agent-file-scan,agent-harness,agent-setup,agent-steps,agent-undo,agents-at-work,automations,branch-acts,build-depth,build-output-clearing,changed-file,computer-load,confined-files,connected-code,document-recheck,folder-projects,git-accounts,git-auto-pull,git-calls,git-history,git-review,granted-vault,gray-area,hardened-git,mcp-server,open-folder,project-source,repository-survey,session-reading,shown-changes,source-library,source-reads,source-scan,standing-reasons,started-work,stopped-merge,task-changes,ticket-ties,vault-agent,vault-archives,vault-index,vault-screens,vault-search,vault-validation,work-screen,work-tickets,workarounds,worktree-cleanup,worktree-conflicts,worktree-files}/**"
  - "src-tauri/crates/{terminal-host,web-address}/**"
  - "tests/e2e/web-surface-smoke.spec.ts"
  - "tests/e2e/design-audits/responsive-overflow-audit.spec.ts"
  - "src/shared/config/mcp/mcp-server-launch.ts"
  - ".github/workflows/e2e.yml"
---

# Surface contract — the app and the website

Authority: `docs/records/decisions/2026-11-27-browser-workbench-removed-ce69837e-d990-42fe-8566-460052231c0a.md`
(Atlas opens a folder only in the installed app; it narrows 2026-07-27, "web and
app do not promise identical screens"); narrative in `docs/ARCHITECTURE.md`,
"Surface contract". This file owns the bridge roster and the rules for adding
to it.

## Jobs

- **App:** the vault's home. A person reads and judges the map, talks with Claude Code and Codex in
  terminals of the app, connects external MCP agents, and reviews their work. It is the only
  place a folder is opened.
- **Website:** introduces Atlas and hands over the app: the gateway (`/` and
  `/download`), the guide and the changelog. It draws no map of its own, opens,
  reads and remembers no folder and never installs an agent. Every app address
  opened in a plain browser shows one page, "Ontology Atlas runs in the
  installed app", with links to the download and to running the MCP server
  from source.

## One build, thin bridges

Tauri loads the app folder, the Vite bundle without the website's `/download`
page and its media (`frontendDist`, checked by
`scripts/desktop/check-app-folder.mjs`); the website
is the same bundle plus its prerendered pages, so the installed app and the
website run one bundle. A bridge calls the native ability
and answers "no runtime" when there is none, which only a test browser without
the faked app runtime (`installDesktopRailRuntime`) or `pnpm dev` ever sees; no
screen offers a web substitute or an explanatory card. Every new desktop
capability uses `getInvoke()`/`isTauri()`; never a parallel router or surface
fork.

| Capability | Bridge | In the app |
|---|---|---|
| Vault absolute path | `src/shared/lib/vault-folder/native-vault/tauri-vault-handle.ts` | the folder-handle shape over native commands; the remembered record carries the absolute path |
| Git | `src/shared/lib/git/tauri-git.ts` | runs Git for the whole repository around the vault: reads its changes and history, and writes only what a press names (`surface-exceptions.md`, "Git"); on a press, starts Git in the untracked project above an Atlas-made folder (seventeenth exception below) |
| Keychain | `src/shared/lib/llm-connection/tauri-secrets.ts` | API keys live only in the OS keychain |
| Gray-area check | `src/features/gray-area/model/tauri-gray-area.ts`, `src-tauri/crates/gray-area/src/` | reads the connected code folder, outside the vault, by its source grant, and both Git histories; macOS only |
| Source-folder read grant | `pickTauriSourceDirectory` in `src/shared/lib/vault-folder/native-vault/tauri-project-source.ts`, `src-tauri/crates/granted-vault/src/location.rs` | the native picker grants read-only source access, not vault write access; Atlas keeps the pick across launches in its own record in app data, refuses it again at each launch, and drops it when its path no longer resolves to itself |
| Harness source read | `src/shared/lib/project-source/tauri-agent-file-scan.ts`, `src-tauri/crates/agent-harness/src/agent_files/`, `src-tauri/crates/connected-code/src/harness_source/` | scans allow-listed harness files, dot directories included (second exception below) |
| Code reader | `src/shared/lib/project-source/tauri-code-reader.ts`, `src-tauri/crates/connected-code/src/code_reader/` | reads the bound code folder, which lies outside the vault folder |
| Code file of a concept | `src/shared/lib/project-source/tauri-concept-code-file.ts`, `src-tauri/src/app_shell/concept_code_file.rs` | the native picker answers a path under the concept's code folder; no file is opened |
| Agent settings scopes | `src/shared/lib/harness-scopes/tauri-harness-scopes.ts`, `src-tauri/crates/agent-harness/src/harness_scopes/` | opens home and dot folders (fourth exception below) |
| Jev evidence check (experimental) | `src/shared/lib/llm-connection/tauri-jev.ts`, `src-tauri/crates/vault-agent/src/jev.rs` | sits on the models tab |
| LLM call | `src/shared/lib/llm-connection/tauri-agent-turn.ts`, `src-tauri/crates/vault-agent/src/llm/agent_turn/` | the user's own key or local model, opt-in, each send in the local audit log; Rust runs the agent's turn and Compile's, composing each request and writing its line before the send, and the key never leaves Rust; no chat command takes a composed body or a scope from the WebView |
| Agent setup | `src/shared/lib/desktop-shell/tauri-bundled-mcp-server.ts` | writes the absolute path of the bundled server into the agent's config |
| Agent programs | `src/shared/lib/agent-chat/agent-runtimes.ts`, `src-tauri/crates/agent-setup/src/` | finds and installs them; a chat is a talk over a terminal |
| Connector discovery | `src/shared/lib/connectors/tauri-connectors.ts`, `src-tauri/crates/agent-setup/src/connectors.rs` | reads the person's agent config files (first exception below); adding one by hand also works and the list lives in the vault |
| Save a file | `src/shared/lib/desktop-shell/tauri-save-text-file.ts`, `src-tauri/src/app_shell/save_text_file.rs` | writes an exported text where the person says in the save panel; the window saves no file a link points at (nineteenth exception below) |
| Install link | `src/shared/lib/navigation/tauri-install-link.ts`, `src-tauri/src/app_shell/deep_link.rs` | takes the form address of a pressed `ontology-atlas://mcp?install=…` link, which Rust keeps until the page asks, and that of a row pressed in the menu bar's panel |
| Opening at login | `src/shared/lib/opens-with-mac/tauri-opens-with-mac.ts`, `src-tauri/src/app_shell/opens_with_mac.rs`, `src-tauri/src/compositions/opens_with_mac/` | macOS alone: enters Atlas in the system's list of what opens at login, once by itself and else on a press (twenty-fifth exception) |
| Connector secrets | `src/shared/lib/connectors/tauri-connector-secrets.ts`, `src-tauri/crates/agent-setup/src/connectors/secrets.rs` | Rust hands the token to the program it starts, so the WebView never holds it |
| Connector runtimes | `src/shared/lib/connectors/tauri-connector-runtimes.ts`, `resolve_connector_runtimes` in `src-tauri/crates/agent-setup/src/connectors/runtimes.rs` | typed absolute path of a fixed allow-list of runtimes |
| Folder watch | `watch_folder` in `src-tauri/crates/granted-vault/src/watch.rs` (from `open_vault_start` and `start_vault_watch`), `src-tauri/crates/vault-screens/src/open_vault/changes.rs`, `TauriVaultWatchBridge.tsx` | the OS watcher (on Linux one watch for each folder the app reads, `watch/read_folders.rs`) hands changed paths to the folder Rust holds, inside the app, which sends the page only the changed rows; a batch past 10,000 paths or with dropped events comes as `reset` and the folder again; `vault-changed` still reaches the page; every 60 s and on focus (`SAFETY_POLL`) the page has Rust compare each file with the version it holds (`open_vault_check`) and send what the watcher missed |
| Git history moved | `src-tauri/crates/vault-screens/src/open_vault/history_stamp.rs`, `TauriVaultHistoryBridge.tsx` | every 1.5 s while visible, the time and size of `HEAD`, `logs/HEAD`, `MERGE_HEAD` and `reftable/tables.list` in each checkout the notes are read against; none is opened; a change has Git looked at again |
| Library sources | `src/shared/lib/vault-folder/native-vault/tauri-library-sources.ts`, `src/shared/lib/vault-folder/native-vault/tauri-note-vault.ts`, `src-tauri/crates/source-library/src/library/` | Rust hashes whole scans so files do not cross IPC; a note-vault scan reads the chosen vault without writing to it, and only its offers replace a copy under `sources/obsidian/<vault>/` |
| Discovery outside the folder | `discover_source_candidates` in `src-tauri/crates/source-library/src/library/source_discovery.rs` | a bound project root is an absolute path |
| Reveal a file in Finder | `reveal_vault_file` in `src-tauri/crates/source-library/src/library/reveal.rs` | hands over the granted file; reveal, never launch |
| Work status | `src/shared/lib/work-status/tauri-work-status.ts`, `src-tauri/crates/work-screen/` and the crates it stands on | runs Git and reads the lock holder's start time, which no page could; reads agent processes and the terminal each runs in, this computer's load, Claude Code's session list, its session and subagent files with each agent's steps, the repository's file names, and file-change notices; tells a chat whether a command its agent started still runs; on a press, stops one dev server (third, fifth, sixth, ninth and twentieth exceptions) |
| My constellation | `src/shared/lib/work-year/tauri-work-year.ts`, `src-tauri/crates/agent-harness/src/work_year.rs` | counts, for a granted vault, the person's commits made with an agent in its repository's history and Improve's stored session numbers; Git's user name and address are compared in Rust and reach no page, log or store; writes nothing |
| Unfinished changes | `src/shared/lib/acts/tauri-cut-off-acts.ts`, `src-tauri/src/compositions/cut_off_acts/` | reads which changes Atlas's own act log has no ending for; a press marks one as seen in that log and touches no file of the person |
| Nightly map check | `src/shared/lib/automations/tauri-map-check.ts`, `src-tauri/crates/automations/src/map_check.rs` | fixed rules compare a granted vault's concepts with the files and Git history of its repository; Rust writes no file, calls no network and ends its Git on a stop, at quit or after 5 minutes |
| Agent undo | `src/shared/lib/agent-undo/tauri-agent-undo.ts`, `src-tauri/crates/vault-archives/src/undo_commands.rs`, `src-tauri/crates/agent-undo/` | copies the vault's Markdown and two binding files into the app's data folder as an agent turn starts, and one other file of the vault as a file tool is about to write it (8 MiB each, 64 MiB a turn); of a larger one, a hidden one, one with secrets or one with a second name it keeps the name and stamp alone. Puts a turn's write groups back through the person's writer; no Git |
| API-key agent turn | `src/shared/lib/llm-connection/tauri-agent-turn.ts`, `src/shared/lib/llm-connection/agent-turn-protocol.ts`, `src-tauri/crates/vault-agent/src/llm/agent_turn/` | runs the conversation's turn with the user's own key or local model: composes each request, sends it after its audit line and runs the tools; the page answers the gate before each tool call and draws the turn's events |
| API-key agent tools | `src/shared/lib/llm-connection/tauri-vault-agent-tools.ts`, `src-tauri/crates/vault-agent/src/vault_agent_tools.rs` | runs the bundled MCP server per conversation for a granted vault, allowlisted to the construction profile plus `get_constellation`, for the turn Rust runs; the page applies a held write by its id; each reply sent is in the local audit log |
| A folder of several projects | `src-tauri/src/app_shell/projects_folder.rs`, `src-tauri/src/compositions/projects_folder/`, `src-tauri/crates/folder-projects/` | the native picker, then a look that says which projects the folder holds and grants none (twenty-second exception) |
| Small features | `src-tauri/src/features.rs` lists them | each one's operations are in its own folder, with no row here (`docs/architecture/small-features.md`) |
| Browser tab in Work | `src/shared/lib/web-tab/`, `src-tauri/src/app_shell/web_tab.rs`, `src-tauri/crates/web-address/` | shows any http or https page in a native view beside Tauri, on macOS; elsewhere the person's own browser. Never give that view a command, a scheme, a permission or a download, and write no address down |
| Work: terminals and agents | `src/shared/lib/started-work/`, `src/shared/lib/terminal-host/`, `src-tauri/src/app_shell/started_work.rs`, `src-tauri/src/app_shell/terminal.rs`, `src-tauri/crates/started-work/`, `src-tauri/crates/{task-changes,changed-file}/`, `src-tauri/crates/terminal-host/` | starts the person's agent, or their shell, in a terminal in a new worktree beside the repository, on a press, and their shell in an opened project's own folder, and draws it (thirteenth exception); counts what each task changed (fourteenth); macOS and Linux |

Reads, runs and writes outside the vault are written exceptions, each with its
gate and record, in `.claude/rules/surface-exceptions.md`; Workshop's in
`surface-exceptions-workshop.md`.

### Folder watch is latency, not a missing ability

The folder Rust holds applies the changed paths the OS watcher reports and
sends the page the changed rows (0.45–0.61 s from save to map end to end on the
page's earlier path, measured 2026-11-19, most of it the watcher's 500 ms
debounce; a burst past 10,000 paths lists the folder again and sends it whole).
Underneath it, every 60 s and on window focus, Rust compares each file with the
version it holds and sends what changed unseen: that catches network drives, a watcher that failed to start and events the OS dropped. Gate the event-driven
invariant, never milliseconds. Never claim "instant"; prefer "updates
automatically".

## Only the vault is shared

Data that agents and other programs read lives in the vault folder, as frontmatter or
`.ontology-atlas/*.jsonl`; `patch_concept(expected_revision)` guards concurrent
writes. The last-opened folder record (IndexedDB), API keys (app keychain) and
display preferences (localStorage; what Rust obeys, in
`<app data>/project-settings.json`) belong to the installed app alone; never
describe them as part of the vault. The website opens, reads and remembers no
folder and stores no choice; a browser that held a remembered folder from the
old browser workbench has that database (`demo-kv`) deleted at its next visit,
and the folder on disk is not touched.

## Do not build app abilities into the website

An app capability creates no website obligation: no folder picker, key, agent
launch or config write goes onto a public page. Rejected: browser BYOK (keys
exposed to any injected script) and writing agent config from a page (no
absolute path).

An ability that works on macOS only and is missing on Windows says so
honestly: a short line states why it is unavailable, where it works, and what
remains possible on Windows. "Coming soon" is not a reason, and calling an
available path unavailable is equally false.

An address that is not public answers with the app-only page (`appOnly.*`
messages, `data-testid="app-only-page"`): it says the screen lives in the
installed app, links the download and the MCP server run from source, and names
the computers that have an app. It never offers a folder in the browser, and a CSS rule keyed on
`data-shell="desktop"` keeps it from ever painting inside the app.

## Web smoke

`tests/e2e/web-surface-smoke.spec.ts` is the website's only standing signal:
the overview renders its call to action, draws no map of its own and leads to
`/download`, which names the MCP server run from source. That every app route
shows the app-only page with working links and no rail is
`tests/e2e/gateway/app-address-in-a-browser.spec.ts`. It runs in every
whole browser run, so before every stable release; a planned dispatch runs it
for any runtime change, including `src-tauri/**`.

Absence below a viewport breakpoint belongs to
`tests/e2e/design-audits/responsive-overflow-audit.spec.ts`, and a direct URL
must still answer. Proof per surface: `testing.md`, "Verify the app and the
website separately".

## Two distribution channels only

The app bundle, whose connect button writes absolute paths, or a source checkout
whose MCP server runs as `node <checkout>/mcp/src/index.js` (a launcher: the
server is a Rust program, so the checkout needs Rust, from rustup at the
version `rust-toolchain.toml` pins, and `pnpm mcp:build-local` once). Neither `ontology-atlas` nor
`ontology-atlas-mcp` exists on npm; `npx ontology-atlas` is a 404. Code
authority: `src/shared/config/mcp/mcp-server-launch.ts`. Gate:
`tests/contract/release/npm-channel-retired.contract.test.ts`.

### Installing an agent tool for the user

The one installation `forbidden.md` allows. All four conditions must hold: the
user initiates it, sees the exact command first, it installs into an app-owned
location, and the version is pinned. Downloading a Node runtime was approved in
decision (89); any other runtime family needs a new record. In Work a press may
instead type the maker's own install command, shown whole first, into the
person's terminal (`1dab2bce`): their own copy, neither pinned nor app-owned.
