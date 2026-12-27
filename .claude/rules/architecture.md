---
paths:
  - "src/**"
  - "app/**"
  - "vite.config.ts"
  - "eslint.config.mjs"
  - "scripts/**"
  - "mcp/src/**"
  - "src-tauri/**"
  - "src-tauri/src/**"
  - "src-tauri/crates/**"
---

# Architecture rules

## Layers

Root `app/` holds only the stylesheet (`globals.css`, `styles/`); `src/app/`
is the app layer with the router's route modules and the providers. `src/`
imports flow `app → views → widgets → features → entities → shared`, and
`eslint-plugin-boundaries` blocks upward imports and any import between two
`features` or two `entities` slices that `eslint.config.mjs` does not list.
Avoid same-layer cross-imports: move shared behaviour down one layer. The
remaining edges only fall (`same-layer-cross-import-ratchet.contract.test.ts`).
Units of `src/shared` form no cycle (`shared-unit-cycles.contract.test.ts`).

## Slice layout

- A slice splits by segment: `ui/` renders, `model/` holds state, hooks and
  domain logic, `lib/` holds helpers its segments share. A test sits beside
  its source.
- When one folder holds about 15 source files, group them into subfolders
  named for what they own (`composer/`, `permission/`), never by kind
  (`hooks/`, `utils/`, `components/`).
- A folder or file name says what it owns, in the product's words. No mockup,
  option or work-order labels (`a1`, `option-b`, `new`, `old`, `v2`) and no
  kind names (`utils`, `helpers`, `common`); a version belongs in a name only
  when it is the version of a data format the code reads or writes.
- A small feature the shell mounts or Settings shows stands in one folder and
  one line of `src/features/listed/list.ts`, so it can leave whole: how is
  `docs/architecture/layers.md` 5.1.
- Spelling: folders and modules are kebab-case (`agent-talk/`,
  `use-talk-session.ts`); a file holding one React component is PascalCase and
  named after it (`AgentTalkPanel.tsx`), while `shared/ui` primitives keep
  kebab-case (`button.tsx`); Rust modules are snake_case.
- Idiomatic TypeScript: function components and hooks; data as types plus
  pure functions in `model/`. A class only for something with a lifetime or a
  resource (a cache, a connection, a worker); no service, manager or
  dependency-injection classes.

## Build output

One Vite bundle is the installed app's folder, and the website is the same
bundle plus pages prerendered at build time (`pnpm build`); nothing runs on a
server. Build-time fetching reads only the committed dogfood manifest under
`docs/ontology/`; add no external build fetch. The manifest is a fallback before
a vault is chosen, and a selected vault always wins. Server-runtime bans:
`forbidden.md`; one canonical store: `local-first.md`.

## URL contract

- Routes are the modules under `src/app/routes/$locale/` (`_app/` for the
  installed app's screens, `_site/` for the website's public pages), their
  views under `src/views/`. The route list lives only in
  `docs/ARCHITECTURE.md`.
- `/` shows the gateway in a plain browser and the map/first-run flow in the
  installed app, and the shell chrome and the content must always agree on
  which (`src/shared/lib/navigation/nav-destination.ts`). Never make `/` the
  gateway inside the app: it would tell an app user to download the app.
- Every link that promises the map points to `/topology`.
- In-app navigation uses TanStack Router's typed addresses: `Link` from
  `src/shared/ui/routing/link.tsx` (the router's `Link` written from
  `/$locale`, a page load in a plain browser, a pane crossfade) and the
  router's `useNavigate`. An address is data (`AppAddress`,
  `src/shared/lib/navigation/app-address.ts`) whose `to` the compiler
  checks; only text that arrives from outside becomes one through
  `addressOfText`. A screen reads its query through `Route.useSearch()`,
  typed by its route's `validateSearch`, never from `window.location` while it
  renders, and writes it back with `useReplaceSearch`
  (`src/shared/lib/navigation/use-replace-search.ts`), a router navigation;
  nothing writes `window.history` and no state copies the query.

## Do not compute data for a surface that is not rendered

The condition that renders a surface also guards building its model:
`{open && <Card model={model} />}` is still expensive when `model` is computed
unconditionally. Gate this by call count, never milliseconds
(`src/views/home/model/inspector/use-full-detail-model.test.ts`).

## Code explains itself

Code that reads well for a person reads well for an agent. Write what the
current need requires, so the source alone carries the meaning.

- Names carry intent: a function names what it returns or does, a boolean
  reads as a question, a unit sits in the name (`delayMs`, `widthPx`), and a
  meaningful literal is a named constant beside its use. Write words out
  (`index`, `value`, `process`, not `idx`, `val`, `proc`); only `id`, `url`,
  `ctx` and `i` in a short loop stay short. One concept keeps one name across
  layers, and one verb keeps one meaning (`read` from disk, `load` into state).
- A file's name is the name of what it exports: a PascalCase file holds the
  component of that name; a file of several small parts is kebab-case and
  named for what they share (`settings-primitives.tsx`).
- One function, one job. When a comment explains what a block does, rename or
  extract so the code says it, then delete the comment.
- Add no wrapper layer, option object, parameter or defensive branch that no
  current caller needs, and no helper that duplicates one that exists.
- Write no comment by default: names, types and tests carry the meaning. A
  comment stays only when the code cannot hold it and losing it would do harm:
  a safety argument (`// SAFETY:`), a license marker (`// Adapted from`), a
  marker a gate reads (`// measurement window:`, `dont:`), or a constraint or
  reason no name or type can express, in at most three lines. A doc comment
  (`///`, `//!`, `/** */`) follows the same rule: it stays only when the name
  and signature leave a caller guessing. Delete comments that restate code,
  say what a block does (rename or extract instead), narrate history (dates,
  "used to", incidents, measurements), draw section banners, or keep
  commented-out code. History that still matters is a `pnpm record:new`
  record cited by its `.md` path in one line (`pnpm docs:comment-refs`
  resolves it). A numeric bound may keep one line naming its measurement.
- Algorithmic code (layout, search and matching, diffing, parsing, graph
  traversal) states its complexity in a name, type or one line and chooses its
  data structure on purpose. A change to its algorithm or complexity lands only
  after an independent `code-reviewer`; other edits there do not need one.
- Split a file when it stops being one job, by responsibility into a cohesive
  subfolder within its layer; add an `index` only where the layer's public API
  already has one. `pnpm review:facts` marks a changed file over 800 lines:
  a prompt to look, never a reason to split.
- Dependencies, adapted code and borrowed assets follow
  `docs/engineering/third-party-code.md`; its `// Adapted from` license marker
  is a required comment, never cleanup.

## When to split a file

Split when any of these holds, and say which in the commit:

- **Mixed reasons to change.** Parts change for different reasons (what is
  drawn, what state is kept, what rule decides, what is read or written), so
  one edit means reading the others.
- **An untestable rule.** A condition, calculation, parse or security decision
  sits inside a component, effect or I/O call, so testing it needs a render or
  a disk. Extract it as a pure function with a test beside it.
- **A copy.** The same rule lives in two places; keep one and import it.
- **No one-sentence name.** Saying what the file does needs "and".

Do not split for length alone: a table of data, a fixture, or one algorithm
whose steps share per-frame state stays whole. A split is done when each new
file has a one-sentence job, each extracted rule has a test that can fail, and
behaviour is unchanged, proven by the tests that already covered it.
