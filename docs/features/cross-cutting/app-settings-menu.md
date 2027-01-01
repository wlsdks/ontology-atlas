---
title: AppSettingsMenu
doc_type: feature
status: current
area: design-system
routes: []
---

# AppSettingsMenu

### `AppSettingsMenu` (app shell + contextual page headers)
- One 960×720 modal sheet, clamped to the window minus the overlay gutter, with the title at the head of the nav column (`src/widgets/app-settings-menu`); there is no `/settings` route.
  The left list holds places only, grouped by **where each value lives** (2026-10-02):

  | Group | Panes |
  |---|---|
  | This computer | General, Agents, New task and Terminal (the app), Notifications, Map, Shortcuts, Privacy · data |
  | This folder | Ontology folder |
  | App | About |

  Each pane head is one short line naming what the pane holds; the group label already says where
  its values live (2026-12-08). Search results carry the scope word. Retired pane ids map forward
  (`background`, `expand`, `footprint` → `map`; `workshop` → `privacy`; `library` → `agents`; `update`, `advanced` → `about`). Group labels in the left list use secondary ink at weight 510 above a
  hairline, so they read apart from the rows they head.
- Every pane keeps one start line: the head (title and sentence), group labels, card edges and
  any caption outside a card share the card's left edge; row text sits inside the card
  (`tests/e2e/settings/settings-reading.spec.ts`, at 1040 and 1440).
- **Panes** (`ui/panes/`), in the list's order:
  - **General**, three groups. *Display*: language, each by its own name; text size, Default / Large / Larger;
    left menu, Icons only (default) or Icons and names, which widens the rail from 52 to 64px at once; Concept
    detail, With code or Plain words, for the open folder (each folder keeps its own, keyed by its absolute
    path; it is set nowhere else). *Opening and closing*, in the app: what opens at launch (ask if several folders exist, the last
    folder, or always ask) and, on a Mac, closing the window, opening at login and plan use, in the menu bar and in the usage panel.
    *Moru*: how he stands on the screen (Face only, Small, Medium, Large), one choice over the two
    preferences his own menu writes, so Face only keeps the size he had; and Move while resting.
    Below them, on a Mac: [keep the Mac awake while an agent works](../menu-bar.md), off at first.
  - **Agents**: the chat's text size and the key that sends a message; Ask before every write, off by default;
    how an agent writes a wiki page and which model writes it; what new work starts on; doors to
    Coding tools, Models · API keys with the Keychain key count, and Atlas Hand where the build has it.
  - **New task**, **Terminal** and **Notifications**: see below.
  - **Map**: its view (the View menu's own choice, Flat · Hex · Neural, the Hex relief row only while Hex is
    the view, and Replay how it was built, which closes the sheet and plays on Flat), then Canvas (drag
    and zoom speed, whether the concept list starts open, and The path you walked On · Off, on by
    default, kept on this computer as `ontology-atlas:walked-path:v1`).
  - **Shortcuts**: the keys that work on the screens this folder shows, from the list the `?` sheet draws
    (`src/shared/config/keyboard-shortcuts.ts`).
  - **Privacy · data**: what can leave this computer as aligned columns (when it happens, whether it carries
    folder content, whether Atlas records it, and every destination host as a chip, with the audit log path once
    below the list); a switch for each read Work runs (session status, session names, what each agent is
    doing, file changes, and memory, CPU, GPU and ports); allowances on this computer (MCP servers and
    automations per folder); recent folders with the count of folders Atlas may read that no list shows, or that
    it cannot tell, whose Clear all takes back every permission and deletes every undo store, and stays while
    either is left; each forget behind a two-press `ArmedChip`.
  - **Ontology folder**: folder, path, shape, documents, import from another folder with its Undo, which removes
    only the files it made and keeps one changed since, last the one row that empties the concepts, and what
    the folder keeps: agent connections (MCP), every automation the Automations screen lists, Git, project sources.
  - **About**: current app or website version, automatic update check On · Off, and when a version waits with its
    notice put away the result line names it and carries the install, restart or show-notice action; what's
    new, source, licences; then Troubleshooting (copy diagnostics, show log folder, frame meter On · Off).
- **Notifications** ends with what reaches you while Atlas is in the background. Under **Finished** stands
  *Only work longer than* (any length; 1, 5, 15 or 30 minutes), gone while Finished is off. Waits and failures
  are told of whatever their length. On a Mac its line says that tasks of Atlas are told of at any length and that a length adds Claude Code outside Atlas, or, while
  Session status is off in Privacy · data, that it cannot ([the notice](../menu-bar.md)). *Moru from the menu bar*, on a Mac alone, has
  [Moru come out](../menu-bar.md#moru-on-the-screen) for the moments that are on. *Sound*, off at first and gone while
  banners are off, has every notice come with the system's own; quiet hours are left to the system.
- **New task** holds what the new worktrees of one project start with, chosen at the top and at first the one
  open in Work: starting point (automatic), branch prefix (none) and worktree location (beside the
  repository). A dot in that choice marks a project that holds a kept value. Each value shows the branch or
  folder Start would make of a fixed example, as Rust answers it, also while a prefix is typed. A prefix is
  kept with Return or on leaving the field, and Escape takes it back. **Changed**, its count, the dot in the
  left list and every reset look at the project shown alone, and the Changed list names it (`New task · shop`).
  A kept branch or folder that is gone, or a value that cannot be read, stays named under its step. Where the
  file cannot be read, the three controls are off and the pane's head says why; a damaged one waits for
  **Reset all projects**. One a newer Atlas saved waits for an update. The report switch holds for all projects and stands here alone. The pane is not listed
  on the website, where no task can start.
- **Terminal** holds how every terminal looks and what selecting in one does, on this computer: one of five color themes,
  one of three fonts (D2Coding, JetBrains Mono, Menlo), a text size from 9 to 28, and **Copy on select**, off by default.
  Beside them stands a real terminal over fixed words, in which no program runs and nothing can be pressed. Each press
  reaches every open terminal at once, also one that no screen shows, and sends its program nothing but the new number of
  rows and columns. Where a font is not on this computer the row says so and terminals use D2Coding. A value that cannot be
  read counts as its default, alone. A press that could not be saved says so under its row, and the old value stays. The
  pane's code comes with the terminal's library when it is first opened. It is listed where New task is.
  **More**, folded each time the pane opens unless a search led into it, holds the line spacing, the cursor's shape and
  blinking, and the scrollback (1,000, 5,000 or 20,000 lines). An open terminal is never cut shorter: fewer lines hold from
  the next one, and the row says so. Where a font's letters fill the row already, *Tight* says that it changes nothing.
  A program that asks for a cursor of its own keeps it.
- **Search** sits at the head of the left list. Typing replaces the pane with one list,
  best match first, each with its pane's name and, where the catalog can name it, the value it holds now; ↑ ↓ move, Enter opens, Escape clears the query before it closes the sheet. A setting
  result opens its pane, scrolls to the row and focuses its control; a door result leaves in one
  press (typing "API", or the Korean word for key, then Enter reaches Agents → Models). Ranking: label start, a word
  start in the label, the label anywhere, keywords, then the pane name; Hangul-aware, catalog
  order within a tier, at most 30 results. With **Changed** on, a query that matches no changed
  setting says so and offers to look in all settings, with how many it finds there.
- **Changed** counts every setting whose row is drawn and that has a default, also those kept outside the page: the
  background check of Harness and how long its numbers stay. Opening at login has none, since Atlas turns it on by
  itself once, so it is neither counted nor reset. Its reset of all leaves five to the reset
  in their own row, and says so, since their defaults ask less, read by themselves or may delete: Ask before every
  write, how wiki pages are saved, the search index, the background check, and how long its numbers stay.
- **⌘,** (Ctrl+, off macOS) asks a visible settings trigger to open the sheet
  (`requestSettingsOpen`); on an open sheet it focuses search. The shortcut sheet lists it.
- The sheet is a modal like every `<Dialog>` (2026-09-25): opened by a click it takes focus itself, so Escape and Tab work at once, and a click on the dim beside the panel closes it and returns focus to the gear. Only the open sheet owns Escape (2026-09-26).
- Drag speed and zoom speed are five-step segmented rows (0.5×–2×, default 1×), stored per machine (`atlas.appearance.map-drag-speed`, `atlas.appearance.map-zoom-speed`); what each speed changes is in [Canvas](../map/canvas.md).

#### Adding a setting

1. Decide the scope. A computer-scoped value is a `definePreference` in
   `src/shared/lib/preferences/<name>.ts` (key `atlas.<area>.<name>`). A folder-scoped value is a
   file under `.ontology-atlas/` through an entity store that calls `ensureSidecarIgnore`. A
   secret goes in Keychain through a `tauri-*` bridge. Never IndexedDB, which holds the folder
   handle only.
   A value Rust obeys with no page open, such as those of New task, stays in Rust's own file: the page
   caches the answer and announces it with `notifyPreferenceChange`.
2. Register the key in `tests/contract/routes/scope-registry.contract.test.ts`.
3. Render the row with `settingId` (it becomes `data-setting-id`) in its pane under `ui/panes/`,
   and add a catalog entry in `model/catalog/<section>.ts`. Copy goes in the pane's message
   namespace. `tests/contract/settings/settings-catalog.contract.test.ts` fails when the two disagree.
4. If the setting changes what can leave the computer, add or update the row in
   `model/outbound-paths.ts`; the outbound contract fails otherwise.
5. A row that needs the installed app's native side sets `surface: 'desktop'`.
6. When a setting leaves, delete its readers and add its key to
   `src/shared/lib/preferences/retired-preference-keys.ts`, which removes it when Atlas opens.
7. Update this page. Add a decision record when the setting moves a boundary (transfer, agent
   write) or a design spec.

- **AI Connection** (`AiConnectionPanel`, 2026-07-26; moved to Agents → Models as
  `ModelConnectionsPanel` on 2026-09-25, the sheet keeps a door row in its Agents pane) — a second drill-in row for
  your own API key: store it in the operating-system credential store (desktop only), check the
  connection with a request that carries **0 vault characters**, and read the
  tail of `.ontology-atlas/llm-audit.jsonl` where every call is recorded. The
  key is written once and never readable back (only its last 4 characters);
  the Rust side refuses to send at all when the audit line cannot be appended
  (log-before-send). Audit writes reject symbolic/hard-linked and non-regular files and only
  add to the file: a request's line before the send, then a line that names its `id` and
  says how it ended, each under a lock held for that line alone; existing audit files are narrowed to owner-only `0600`. This
  native LLM path is currently enabled only on Unix/macOS;
  the public Windows beta fails closed until equivalent reparse-point and
  file-identity proof exists (the map, vault, and bundled MCP remain available).
  There is no
  chat surface: the panel says in plain words that asking your vault is still
  being shaped.
  - **Named vendors: Anthropic · OpenAI · Google Gemini — frozen at three.**
    All three share one concept (paste a key → OS credential store → last 4 → check), so
    the third costs the reader nothing new. A fourth is admitted only when it
    both (a) uses an auth protocol that a Bearer-compatible arm cannot absorb
    and (b) has demand evidence; every other vendor is meant for the
    user-typed-address arm, which ships together with the feature that
    consumes it. Gemini authenticates through the `x-goog-api-key` header —
    never the documented `?key=` query form, because a URL is a place that
    gets logged.
  - **Connect by Address — Models Running on My Computer (2026-08-01).** Below
    the three named vendors, the fourth row is not a specific vendor but a single
    **entry point** that accepts any runner (runner = the program actually executing the model). Enter the runner address
    (default `http://localhost:11434`) and press [Check Connection]; this single request
    answers three things together: "Is it alive? · Does it speak in OpenAI-compatible format? · Which models can be selected?". Installed models arrive as a list, so the user **only needs to choose** (no typos from typing names). No API key is needed — this branch bypasses the key vault entirely. Ollama · LM Studio · llama.cpp server · vLLM all enter through this single entry point (addresses use OpenAI-compatible `/v1/*`. If each runner required a unique custom API, separate conversion code would have been needed for each runner).
    - **Different messages are shown for each failure reason** — distinguishing cases where the runner is down (connection itself fails), another program is running on that port (404), or no models are installed, and noting what to do next for each.
    - **Unencrypted `http` is allowed only within this machine (loopback).**
      To point to an external machine, `https` is required, and addresses containing username/password are rejected — because the address remains in logs as-is.
    - **"Does not go out" is stated only when true.** If the address points to this computer, it writes "It does not leave this computer, and the log records the destination as `localhost:11434` — that is proof it did not leave." If the user points to another machine via `https`, this sentence is replaced with "This address is outside this computer."
  - Every recorded call names its destination host. The audit line carries
    `host` (e.g. `generativelanguage.googleapis.com`), and the screen states
    that host before you press check — the strongest claim we can prove for a
    named vendor is "it only goes to the official address compiled into the
    code". `host` was added without bumping the schema `v`, so lines written
    before it exist read back fine with a `null` destination.
  - Unregistered vendors collapse to a one-line `name · [Add key]` row that
    expands in place, one at a time — three always-open password fields would
    turn a settings sheet into a form gate.
- **Runtime** (2026-08-16, desktop app only; since 2026-12-09 the chat lanes of the Agents board, `docs/features/agents.md`) — A section where the app finds and displays coding agents (Claude Code, Codex, etc.) already installed on this computer. The one thing this section does is **tell you what can be used right now**.
  - The list splits into two branches: "Ready to use" is expanded, while "Requires installation" is collapsed. Reasons for not being usable are split into four categories: requires installation / needs Node / needs uv / manual installation. Since the user's task differs per category, they are not lumped together as just "installed/not installed." Press [Re-check] to scan again at any time.
  - **The list is plain data committed with the app**
    (`src-tauri/crates/agent-setup/src/listed-agents.json`); it does not call a CDN at runtime, so the list remains available offline, and changes are recorded in git diff. Icons are bundled in `public/acp-icons/` for the same reason (since the registry spec uses 16×16 monochrome SVGs, brand colors do not enter the app).
  - **In-app chat is the person's own Claude Code or Codex in a terminal of Atlas**, which asks as their own settings of it say ([agent panel](../map/agent-panel.md)).
  - **Atlas MCP and provider traffic are separate boundaries.** The Atlas MCP server is a local stdio child with no daemon, port, or network request. The coding agent using it may send prompts, context, and tool results to its own provider.
  - Modes measured to remove the permission gate are hidden. Unmeasured modes remain explicitly unverified; they are never treated as safe by default.
- The persistent shell mounts the rail settings trigger. Current agent work is
  exposed by `AgentActivityChip` in Topology's contextual map controls, while
  `AgentActivitySettings` controls its visibility and notifications in the
  settings sheet; neither is a navigation destination.
