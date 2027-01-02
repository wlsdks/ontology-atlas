# Crates and routes

<!-- Written from cargo metadata and the route trees by `ATLAS_WRITE_REGISTER=1 cargo test --manifest-path src-tauri/Cargo.toml -p source-rules --test family_boundary`. Change a manifest or a route, never this file. -->

## Crates

By kind, from `[package.metadata.atlas]` and `description` in each manifest. The app is
`src-tauri/`; every other crate is the folder of its name in `src-tauri/crates/`.

| Crate | Kind | Domain | What it holds |
|---|---|---|---|
| `act-door` | foundation | shared | The catalogue of operations, the one dispatcher that answers every caller from it, and the door every change passes |
| `actor-kit` | foundation | shared | What long-lived and waiting work is built from: where work that waits runs and what a quit waits for, the slots that bound how much of it runs at once, the lane that reads one source for everyone who asks, and the stream that tells what one owner holds to each who attached |
| `agent-accounts` | foundation | hosted-sessions | Which folder a person's Claude account lives in, and which account each project opens on |
| `agent-talk` | foundation | shared | What whoever runs an agent says of it to its conversation, and what it is told to do |
| `agent-undo` | foundation | record | Copies of a vault's Markdown taken as an agent turn starts, and of another file as a tool is about to write it, so the person can put back what the turn changed without Git |
| `answer-format` | foundation | shared | Text as agents read it from the JavaScript server: UTF-16 length and cuts, whitespace and number text |
| `atlas-contract` | foundation | shared | The words every crate shares about an operation: its kinds, who answers them and its failure codes |
| `command-pool` | foundation | shared | Where a command of the page waits: the blocking pool of the runtime Tauri started |
| `confined-files` | foundation | vault | The one type that opens, reads and writes files under a vault or source root |
| `hardened-git` | foundation | repository | The one table and runner for spawning the person's own git against an untrusted repository |
| `hook-relay` | foundation | hosted-sessions | Carries what one hook of an agent reports to the running app, and prints what the app answers |
| `iso-time` | foundation | shared | A moment as JavaScript writes and reads it: toISOString and Date.parse |
| `machine-calls` | foundation | machine | The only code that lists, signals or measures the processes of this computer, where its programs are found, what an app calls itself, what room its disks have, and where the person's home folder is |
| `main-line` | foundation | repository | Which branch of a repository is main, and whether it has the work of a commit |
| `masked-words` | foundation | shared | What a person or an agent wrote, with what may be a secret masked, for the lines Atlas keeps of a work |
| `rfc3339-time` | foundation | shared | A moment as RFC 3339 text, read and printed byte for byte as the app's stored records hold it |
| `rule-versions` | foundation | hosted-sessions | Saved copies of what Claude Code reads in a project, and one of them laid into a task's worktree |
| `secret-text` | foundation | shared | Which names, words and addresses hold a secret, and a text with them masked |
| `sent-pictures` | foundation | hosted-sessions | The pictures a person put into a message: each a private file that an agent reads and the conversation shows again, until it is old, too many lie there or the person deletes them |
| `session-signals` | foundation | hosted-sessions | When to ask Claude Code for its session list: as soon as a session's state changes, and hardly ever while none does |
| `source-rules` | foundation | shared | The tests that hold rules to the source text and manifests of every crate, and to nothing they compile |
| `started-work` | foundation | hosted-sessions | Turns a sentence into a folder and a branch beside the project, with the person's agent running there |
| `terminal-host` | foundation | hosted-sessions | The terminals Atlas runs for the person: their shell, or an agent in it, each with its own output and end |
| `test-acts` | foundation | shared | Offers and presses an act in a test as the page does it |
| `test-folder` | foundation | shared | Gives a test a folder of its own, removed when the test ends, and one place for the search index its vaults build |
| `test-git-settings` | foundation | shared | Keeps the Git settings of the person at the computer out of a test program, and lends tests what is built once |
| `test-tempfile` | foundation | shared | The temporary folders of tests, which fail a test that leaves a file name Windows cannot have |
| `turn-door` | foundation | conversations | The local socket by which the agent of one conversation reaches tools of the running app, and the turn each of its calls belongs to |
| `vault-document` | foundation | vault | Frontmatter, schema, documents, writes, side files, validation, Markdown tree, library and wiki of a vault |
| `vault-index` | foundation | vault | Rebuildable full-text index of a vault's Markdown files, kept in the OS cache directory |
| `web-address` | foundation | shared | The address of a web page a person typed: http or https, and how the page of a browser tab stands |
| `whole-characters` | foundation | shared | JSON a JavaScript program wrote, with half of a UTF-16 pair read as U+FFFD |
| `wire-shape` | foundation | shared | The attributes that spell a type for the wire, refuse a shape the page could misread, and list the codes of a failure |
| `work-tickets` | foundation | hosted-sessions | The tickets agents write about their work, one Markdown file each in the Git folder all worktrees share, and what Git says of them |
| `agent-file-scan` | rule | harness | Which of a repository's agent files Atlas may read, the part of each it keeps, and what one pass over them finds |
| `agent-programs` | rule | agent-setup | What each agent program does its own way: one file a program and one list |
| `agent-steps` | rule | hosted-sessions | What each request of an agent changed in a worktree, by a command or by a tool, and how exactly that is taken back while everything written since stays |
| `analysis-archive-format` | rule | connected-source | The analysis records of a vault: where they are kept, what a record file is called and the one reader of their format |
| `automation-flow` | rule | standing-work | An automation as a Markdown file: its blocks, the lines between them and the AI steps' instructions; the judge every writer passes, the layout order, the parts of its sentence and the writer |
| `build-depth` | rule | connected-source | What a first map still lacks against the code it describes: rules without read lines, dependencies both ways, and the cites a node makes |
| `build-output` | rule | machine | Which build output may be cleared, and which goes next when free space runs short |
| `carried-history` | rule | repository | Carries what was read of a Git history on to a newer commit: which of the commits between changed each path, by Git's own way through merges |
| `changed-file` | rule | hosted-sessions | What changed in one file of a started task, line by line, or why its text is not shown |
| `control-tower` | rule | hosted-sessions | Which agent waits for the person, over every project, and what is not known about it |
| `document-absorption` | rule | library | The plan for absorbing a rules document into typed vault nodes: split at headings, classify, flag instruction hijacks, and write the slim pointer that replaces the source |
| `folder-answers` | rule | vault | The questions a screen asks of the folder Rust holds: what a change reaches, its health, its findings, its Library and its tree |
| `folder-projects` | rule | vault | The projects a picked folder holds, told apart by names and Git's own small files, before any is opened |
| `folder-views` | rule | vault | The lists a folder is read as: the map's index, its censuses, the documents tree, related notes, the wiki index and the Sources table, each made whole from the folder's rows |
| `hand-rules` | rule | machine | What Atlas's hand may do in a Mac app: which apps stay shut, what is said between Atlas and its helper, and what a turn's acts came to |
| `map-analysis-record` | rule | record | The map analysis record of a vault: where it is kept and how its lines are read, for the server that writes it, the app that shows it and the site-data program the browser tests ask |
| `map-layout` | rule | vault | The Flat map's settled positions: ForceAtlas2 per domain cluster, separation and fit passes; the organization map laid out by unit; and the hex board with its route lattice |
| `map-model` | rule | vault | What the map draws of a folder's graph: which domain holds each capability and element, the flows between domains and their order round the circle, kept in step with each saved file |
| `meaning-findings` | rule | connected-source | What a vault's nodes say that their source does not back, and the schema checks a meaning proposal is held to |
| `meaning-transition-record` | rule | record | The meaning-transition record: how it is prepared from a sealed decision, checked, linked to the record before it, written as Markdown and read back, for the app that archives it and the site-data program the browser tests ask |
| `name-match` | rule | vault | Search by name as the app ranks it: names, display names, summary and id, Hangul typed syllable by syllable or by initial consonants |
| `ontology-graph` | rule | vault | Compiler, engine, queries and agent brief over a vault's documents |
| `open-folder` | rule | vault | One open folder held in memory: its notes, graph, projects and tree as rows, the revision they belong to, and what each saved file changes of them |
| `organization-documents` | rule | organization | The organization folder's rules: the shape of a document, the quote check, the signals, what a deliverable's lines rest on, the write judge, ruling a claim out and the read log |
| `project-meaning` | rule | connected-source | What a project's five competency answers claim, whether its measured source and ontology back them, and the receipt that records the check |
| `project-source` | rule | connected-source | The code folder a project node describes: one probe and fingerprint of it, the receipt that records what was measured, and the sidecar file that keeps the binding |
| `raw-source-text` | rule | library | The text of a raw vault source (DOCX, XLSX, CSV, text, HTML) cut into the units a wiki citation names |
| `repository-survey` | rule | connected-source | The breadth map of a repository: its size, product units, entry points and abilities to place |
| `saved-constellations` | rule | vault | The constellations a person saved in a vault's collection file: read the file safely, judge it as the script server did, and list them |
| `source-reads` | rule | connected-source | Exact reads of a repository's source for the survey: line ranges, outlines and symbols with their callers, callees and the code that decides them |
| `source-scan` | rule | connected-source | Files under a source root: staleness of cited paths, imports read from syntax trees, and the architecture check over them |
| `standing-reasons` | rule | connected-source | Why a part of the code is as it is: what the commits said whose lines still stand in it |
| `task-changes` | rule | hosted-sessions | What each started task changed since its branch began, and which other task changes the same part |
| `ticket-ties` | rule | hosted-sessions | Where each ticket was meant to change the repository and which files it changed, read once and kept in the app's cache |
| `turn-judge` | rule | conversations | Whether what an agent asks for goes without the person, is refused or waits for them, from the mandate of its turn |
| `vault-edit` | rule | vault | The exact new text of the vault files a write changes: frontmatter lines, bodies, new nodes, references moved by a rename |
| `vault-records` | rule | vault | The records Atlas keeps beside a vault's Markdown, as the page is told them: one type and one parser for each file, over bytes someone else opened |
| `vault-validation` | rule | vault | What validate_vault reports: the findings of a whole vault, whether its summaries and cited code are current, and the page an agent reads |
| `wiki-pages` | rule | library | The wiki page contract: judge one page against its template, and a folder of pages for the links and shared sources only the whole folder shows |
| `workaround-count` | rule | connected-source | Workarounds in TypeScript and JavaScript source: which line is one, the concept or folder that owns it, the places ranked, and whether a fix removed them |
| `worktree-conflicts` | rule | repository | Which branches open in a repository's worktrees collide when Git merges them, and the lines each side changed |
| `machine-facts` | service | machine | What Atlas holds of this computer: which of the person's processes run and what they spend, each read once for everyone who asks |
| `tower-watch` | service | hosted-sessions | Keeps the control tower's answer true with nobody asking: which project each session belongs to, when to look, and what a look told |
| `turn-engine` | service | conversations | The one conversation a page draws of an agent in a terminal: its turns, their steps and what waits for the person |
| `agent-harness` | area | harness | What instructs a person's agents: their settings from every scope, the files a repository gives them, and the habit notes kept in their memory |
| `agent-setup` | area | hosted-sessions | Having an agent program ready: finding and installing it, taking away what Atlas kept for it, and the servers in its settings |
| `agents-at-work` | area | hosted-sessions | Which agents work in which folder, and what every part of the Work screen asks first: the repository a person granted, its worktrees as Git lists them, and this computer |
| `automations` | area | standing-work | What runs on the open folder by a schedule: its automation files, the ready-made ones, and the nightly check of its map |
| `branch-acts` | area | repository | A branch made or gone to, and uncommitted changes put in a stash and brought back, with nothing a person wrote lost |
| `build-output-clearing` | area | hosted-sessions | What Cargo builds left in the worktrees of a repository: how much of it could go, the press that clears it, and the rule that clears it by itself |
| `computer-load` | area | hosted-sessions | What this computer spends on each agent session, the ports its programs listen on, and the stop of a dev server |
| `connected-code` | area | connected-source | Checked reads inside the one code folder connected to a vault: its harness files, its experiment records and a window of one code file |
| `document-recheck` | area | repository | Whether a document still holds: when it and the code it cites last changed, and the recheck that says so |
| `git-accounts` | area | repository | Whose name, email and sign-in a repository works under, and the Git accounts a person registered |
| `git-auto-pull` | area | repository | New commits of origin's main brought into main by themselves, where a person switched that on and no rule holds them back |
| `git-calls` | area | repository | Every run of Git the app starts, which repository a folder is in, and whose turn it is to change one |
| `git-history` | area | repository | What a repository's history tells, how the open folder stands in it, and its start |
| `git-review` | area | repository | What the Git screens and Changes show of a repository, and what a person's press does to one |
| `granted-vault` | area | vault | The folders a person opened to Atlas: the grants, every read and write of a file in one, what goes with one taken off the list, and the watcher that says what changed |
| `gray-area` | area | connected-source | Whether the documents a person chose still say what the connected code does: the evidence of one check, read and never judged |
| `mac-hand` | area | machine | The desk of Atlas's hand: which Mac apps a person picked, what an agent may do in one now, and the record of what it did |
| `model-calls` | area | consent-and-settings | What Atlas asks a language model and what of it leaves the computer: the HTTP client, the keys, the log of what was sent, chats, checks and embeddings |
| `session-reading` | area | hosted-sessions | Claude Code's sessions in the worktrees of a repository: the session list, the steps out of the session files, and a command line without its secrets |
| `shown-changes` | area | repository | What changed in a repository, and what of it a person may see |
| `source-library` | area | library | The documents a person gathers into a vault, and the code folder its project describes: how each is found, brought in, measured and shown |
| `stopped-merge` | area | repository | What is left of a merge Git stopped on a conflict, and the ways out of it |
| `vault-agent` | area | conversations | The agent that works on a vault with the person's own model: the turn, the bundled server's tools it may call, the Jev check, and where that server lies for an agent program |
| `vault-archives` | area | record | What Atlas keeps beside a vault: the copies that take back an agent's turn, and the records of analyses and meaning decisions, each written once |
| `vault-screens` | area | vault | What the screens of an open folder ask: its map views, searches and lists, the editor's saves, a raw source's text and the organization folder |
| `vault-search` | area | vault | Search in an opened folder by its words and by its meaning: the background passes that keep its index and vectors, and the commands that ask them |
| `work-screen` | area | hosted-sessions | What the Work screen shows and does: which agent works in which worktree and which branches collide, with every part of the screen behind one door |
| `workarounds` | area | connected-source | The workarounds lens: the count of a repository and its last weeks, and the fixes an agent makes in worktrees of their own |
| `worktree-cleanup` | area | hosted-sessions | The one press that removes merged worktrees and branches, and the press that puts them back |
| `worktree-files` | area | hosted-sessions | The files of the worktrees of a repository: what each changed and left uncommitted, and the count of what changes now |
| `atlas-hand` | program | machine | The helper program Atlas Hand: the one that holds the permission of macOS, and looks at and presses an app when Atlas asks |
| `mcp-server` | program | shared | The ontology-atlas-mcp program: stdio protocol loop, tool registry, answer envelope and tool handlers |
| `ontology-atlas` | program | shell | Ontology Atlas desktop app: a Markdown map you and your AI agent keep |
| `site-data` | program | vault | The site-data program: answers a Flat layout request, reads a source's text, searches a folder's names, and validates a vault and reads its notes for the scripts, outside the app |

## Routes

From `src/app/route-tree.gen.ts` (the app's own tree is `src/app/app-route-tree.gen.ts`).

| Route | Layout | In the app | File |
|---|---|---|---|
| `/` | `_app` | yes | `src/app/routes/$locale/_app/index.tsx` |
| `/$` | `_app` | yes | `src/app/routes/$locale/_app/$.tsx` |
| `/agents` | `_app` | yes | `src/app/routes/$locale/_app/agents.tsx` |
| `/all-projects` | `_app` | yes | `src/app/routes/$locale/_app/all-projects.tsx` |
| `/architecture` | `_app` | yes | `src/app/routes/$locale/_app/architecture.tsx` |
| `/atlas-hand` | `_app` | yes | `src/app/routes/$locale/_app/atlas-hand.tsx` |
| `/automations` | `_app` | yes | `src/app/routes/$locale/_app/automations.tsx` |
| `/changelog` | `_site` | yes | `src/app/routes/$locale/_site/changelog.tsx` |
| `/changes` | `_app` | yes | `src/app/routes/$locale/_app/changes.tsx` |
| `/deliverables` | `_app` | yes | `src/app/routes/$locale/_app/deliverables.tsx` |
| `/docs` | `_app` | yes | `src/app/routes/$locale/_app/docs.tsx` |
| `/download` | `_site` | no | `src/app/routes/$locale/_site/download.tsx` |
| `/flow` | `_app` | yes | `src/app/routes/$locale/_app/flow.tsx` |
| `/for-you` | `_app` | yes | `src/app/routes/$locale/_app/for-you.tsx` |
| `/git` | `_app` | yes | `src/app/routes/$locale/_app/git.tsx` |
| `/guide` | `_site` | yes | `src/app/routes/$locale/_site/guide/index.tsx` |
| `/guide/[segment]` | `_site` | yes | `src/app/routes/$locale/_site/guide/$segment.tsx` |
| `/library` | `_app` | yes | `src/app/routes/$locale/_app/library.tsx` |
| `/mcp` | `_app` | yes | `src/app/routes/$locale/_app/mcp.tsx` |
| `/measures` | `_app` | yes | `src/app/routes/$locale/_app/measures.tsx` |
| `/my-constellation` | `_app` | yes | `src/app/routes/$locale/_app/my-constellation.tsx` |
| `/ontology` | `_app` | yes | `src/app/routes/$locale/_app/ontology/index.tsx` |
| `/ontology/edit` | `_app` | yes | `src/app/routes/$locale/_app/ontology/edit.tsx` |
| `/ontology/insights` | `_app` | yes | `src/app/routes/$locale/_app/ontology/insights.tsx` |
| `/ontology/studio` | `_app` | yes | `src/app/routes/$locale/_app/ontology/studio.tsx` |
| `/organization` | `_app` | yes | `src/app/routes/$locale/_app/organization.tsx` |
| `/organization-map` | `_app` | yes | `src/app/routes/$locale/_app/organization-map.tsx` |
| `/overview` | `_site` | no | `src/app/routes/$locale/_site/overview.tsx` |
| `/project/fallback` | `_app` | yes | `src/app/routes/$locale/_app/project/fallback.tsx` |
| `/project/new` | `_app` | yes | `src/app/routes/$locale/_app/project/new.tsx` |
| `/projects` | `_app` | yes | `src/app/routes/$locale/_app/projects.tsx` |
| `/teach` | `_app` | yes | `src/app/routes/$locale/_app/teach.tsx` |
| `/this-computer` | `_app` | yes | `src/app/routes/$locale/_app/this-computer.tsx` |
| `/tickets` | `_app` | yes | `src/app/routes/$locale/_app/tickets.tsx` |
| `/today` | `_app` | yes | `src/app/routes/$locale/_app/today.tsx` |
| `/topology` | `_app` | yes | `src/app/routes/$locale/_app/topology.tsx` |
| `/unknowns` | `_app` | yes | `src/app/routes/$locale/_app/unknowns.tsx` |
| `/work-status` | `_app` | yes | `src/app/routes/$locale/_app/work-status.tsx` |
