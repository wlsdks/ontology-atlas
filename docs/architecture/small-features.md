---
title: Small features, in and out
doc_type: architecture
status: current
area: architecture
date: 2027-01-01
---

# Small features, in and out

For a feature with a setting, a stored choice, a Rust side, a part on every screen or a place on the map. It
stands in its own folders, two lists hold one line each for it, and nothing else names it but the one screen
that may draw it. `src/features/agent-attention/` is one of them; copy its shape. `src/features/gray-area/` is
one that stands on the map, and `src/features/list-folders/` one in the list of Work.

A part of one screen with none of these is an ordinary folder that its screen imports, and needs nothing
from this page. A new screen is not a small feature: [layers.md](layers.md), section 5, says where it goes.

Below, `desk-lamp` is the folder, `deskLamp` the id and `desk_lamp` the Rust module.

## Add one

**The page side**, in `src/features/desk-lamp/`:

1. `feature.ts` declares it, and does no work while it loads:

   ```ts
   import type { Feature } from '@/shared/lib/features/feature';
   import { onOffPreference } from '@/shared/lib/preferences/preference-storage/on-off-preference';

   export const feature: Feature<'deskLamp'> = {
     id: 'deskLamp',
     shell: DeskLamp,
     settings: {
       section: 'screen',
       rows: [{ id: 'deskLamp.on', labelKey: 'deskLamp.label', captionKey: 'deskLamp.caption', onOff: onOffPreference('atlas.feature.deskLamp.on', true) }],
     },
   };
   ```

   Leave out what it does not use. `shell` is a component mounted once, on every screen. A row with `onOff`
   is a whole switch: Settings draws it, finds it, marks it as changed and resets it.
   `available: () => isTauri()` keeps a row off the website, where there is no Rust to ask.

   - **A choice that a component reads** stands in a file of its own, as `model/`, which `feature.ts` and the
     component both import.
   - **A button in Settings**, or any other control, is a row without `onOff`, and needs a `group`: a component
     that draws every row of the feature, each with its row's `id` as `settingId`, in a `SettingsGroup`. An
     `OnOffSettingsRow` draws a switch and a `SettingsRow` the rest, all three from `@/shared/ui/settings/`.
   - **Drawn on one screen**, it has no `shell`: export the part from `src/features/desk-lamp/index.ts`, and one
     file of `src/views/` or `src/widgets/` draws `<FeaturePart id="deskLamp"><DeskLamp /></FeaturePart>`
     (`@/shared/ui/features/feature-part`).
2. `src/features/desk-lamp/messages/<locale>/deskLamp.json` holds its words, for `en`, `ko`, `ja` and `zh`:
   `{ "label": "Desk lamp", "caption": "…" }`. Read them with `useTranslations('deskLamp')`. Korean is polite
   and never formal (the `-haeyo` ending), and Japanese uses full-width punctuation.
3. Every key it stores starts with `atlas.feature.deskLamp.`. Keep only preferences there, since the keys are cleared.
4. Add its line to `src/features/listed/list.ts`:
   `export { feature as deskLamp } from '../desk-lamp/feature';`

**On the map**, `map` of `feature.ts` puts an action on what a person chose, a concept or a saved set, and
opens the feature's panel at the right:

```ts
map: {
  action: { labelKey: 'deskLamp.entry', icons: { row: Lamp, chip: Lamp }, offers: ({ documents }) => documents.length === 1 },
  panel: () => import('./ui/LampPanel').then(({ LampPanel }) => LampPanel),
},
```

- `offers` is asked at every choice, so it reads the documents' fields and nothing else.
- The panel gets `MapPanelProps` of `src/shared/lib/features/map-seat.ts`. Its `map` is all it reaches: the
  concepts, the agent, and five things to do on the map. What it reads of the folder itself it takes from
  `@/entities/vault-session`.
- One panel stands at a time: opening another feature's closes it. It loads at its first press and stays mounted
  while the map does, so a notice it gave keeps its Undo: draw and compute nothing once `open` is false and the
  way out has ended. What it throws, or a file that does not load, the map says in its place, with Try again and
  Close.
- A question it asks the agent goes through `map.agent.ask`, with the name of its conversation and what that says
  when it would not start; its answer comes back in `map.agent.run`.

The seat does not carry these yet, since no listed feature needs one. A feature that does widens the seat first:

- an action without a panel, as one that leads to another screen;
- an entry in the menu a right-click on the map opens;
- an action on a concept that has no document, or with nothing chosen;
- a mark drawn on the map itself, a count on the entry, a shortcut, or an address that opens the panel.

The entry in the concept's menu, the chip beside a saved set and the way back from another screen are the
map's; a feature writes none of them.

**In the list of Work**, `list` of `feature.ts` puts boxes among the projects, each with a head and the projects it
holds. `src/features/list-folders/`, the folders a person sorts projects into, is the one that does:

```ts
list: { useBoxes: useLampBoxes },
```

- The hook answers a `ProjectBoxes` of `src/shared/lib/features/list-seat.ts`: which projects each box holds, what
  to keep when one is moved, and how the boxes, their menus and a row in the list's options are drawn.
- The list moves the projects, by the pointer, the keys and the menu, and tells the screen reader. The feature
  draws by the `ProjectList` it is handed, and reaches nothing else of the screen.
- One feature sorts the projects at a time; the list takes the first that has `list`.
- Where its drawing throws, its projects stand in the list without boxes. What the hook throws is not caught, so
  read a damaged value as none.
- It is read before the first screen. Words that come with Work alone, as those of an editable name, the list
  draws for it (`nameField`).

It does not carry these yet: a sign or a button in a row, a button at the head of the list, an order of the tasks.

**The Rust side**, only if it needs the system, the window or a file:

5. With `feature.ts` and its line in place, write each operation with

   ```sh
   pnpm operation:new -- --domain=desk-lamp --feature --kind=<kind> --name=lamp_flash --summary='<one sentence>'
   ```

   | Kind | For | Runs |
   |---|---|---|
   | `query` | an answer from memory | at once, on the thread of the window |
   | `cue` | a small effect on the person's own screen that keeps nothing, as a notification | the same |
   | `fetch` | an answer that waits on a disk or a program | off that thread, within its deadline |
   | `stream` | what flows from one owner in memory: its present, then each item that changes it | opening at once, on the thread of the window |
   | `act` | a change; [Add an act](#add-an-act) says which of three it is | off that thread, once a person pressed it |

   The first one also makes `src-tauri/src/features/desk_lamp.rs` and adds `desk_lamp;` to
   `src-tauri/src/features.rs`. What an operation needs of the app, `Needs::of(app)` takes from the
   `AppHandle`: a window, or a plugin the feature brings. A query or a cue says in `NEVER_WAITS` why it is
   done at once.
6. Fill in the operation and its two tests. A quantity is a `Count`, `ByteSize` or `Millis`, and a person's
   text a `Text<MAX>`, all of `atlas_contract`. A failure of its own is an enum as `AttentionFailure` of
   `src-tauri/src/features/agent_attention.rs`, which a fetch gives as `Halt::Refused(…)`.
   Then run `pnpm catalogue:check -- --write`. It writes
   `src/features/desk-lamp/contract.ts`, and `call('lamp_flash', { … })` from
   `@/shared/lib/atlas-client/call` is typed from then on. Ask only when `nativeInvoke()` of
   `@/shared/lib/desktop-shell/native-invoke` is not `null`: on the website nobody answers.
   A test of the page answers the call with `invokeOf` from `tests/helpers/fake-operations.ts`.
   **What it reads of the open folder** it takes as an `AskedVault` in its input, which the page fills with the
   folder's path, and reads by the names below it. Nothing else of the folder reaches a feature, and no path:

   ```rust
   #[wire(input)]
   pub(super) struct LampNotesInput {
       vault_path: AskedVault,
   }
   // In `fetch`, with `type Failure = VaultRefused`:
   let files = input.vault_path.files().map_err(Halt::Refused)?;
   for note in files.notes().map_err(Halt::Refused)? {
       let text = files.read_text(&note).map_err(Halt::Refused)?;
   }
   ```

   `notes()` names every Markdown file and `names(folder)` what stands in one folder; `read_text` and
   `open_file` read one. A hidden file, or one named like a credential, is not there. An act claims a file with
   `vault_path.claim(name)` and takes it away with `remove_file`, while it still holds what was shown. A test
   of the feature grants a `TestFolder` with `EnforcedScope::granting`.
7. A failure code of its own has its sentence in every `messages/<locale>/deskLamp.json`, under
   `failures.<code>`; one of the app's own, as every code of `VaultRefused`, has the app's. An operation that reads a disk outside the open folder is named in
   `REACHES_ELSEWHERE` of the same file as `MAY_USE`, below, and has its section in
   `.claude/rules/surface-exceptions.md`, or its row in `surfaces.md` when a person chose what is read, as a
   connected code folder. A feature that is a crate is always named there, since no rule reads its files.

**A Rust side too large for a folder** is a crate named as the feature, `src-tauri/crates/desk-lamp/`, of the
kind `area`, and `features/desk_lamp.rs` hands its `operations` on, as `features/gray_area.rs` does. It lists
them with `register_typed`, and names the feature `typescript` in both places of `src-tauri/Cargo.toml`. Such a
crate is judged as any area is, not by the short list below, and has its lines in `shrinking-lists.toml` and
`app-files.toml`.

**Where it can stand** is what `Feature` in `src/shared/lib/features/feature.ts` names, and one screen. A row in
Needs you or a tab has no place there yet, because no feature on the list asked
for one: the first that does adds it to `Feature` as `map` was added, and the next pays one line.

**What it uses.** On the page, `src/shared/` and `src/entities/`. In Rust, Tauri, the crates it brings and the
short list `MAY_USE` in `src-tauri/crates/source-rules/tests/structure_rules/feature_folders.rs`; a module of the app
that only reads joins that list with what it is for. It uses no other feature. What two of them need moves down
to `src/shared/` first, as `src/shared/lib/agent-chat/chat-waits.ts` did.

**What it changes.** Its own stored choices, and what an act of its own changes. The file of a `fetch`, and
modules below it, may read the open folder or run a program and change neither. The file of an act, and modules below
it, may change both, but not where it only reads: `offer`, `look`, `recorded` and `claims`. No check sees what
a program changes, so run none in those four that writes.

What a part throws stays inside it: the app and the other features stand, and Settings says which rows it
could not show. What `feature.ts` throws while it loads is not caught, because the list is read before the
first screen; every test of the list loads it, so such a feature does not land.

## Add an act

Better than all below is a change that keeps what it takes, since a person can undo it. For what is left, ask
the scaffold, which asks back what becomes of what is changed:

```sh
pnpm operation:new -- --domain=desk-lamp --feature --kind=act --name=lamp_reset --summary='<one sentence>'
```

| It changes | `--changes=` | What is written |
|---|---|---|
| what nothing keeps: a folder, a process, a message sent | `no-way-back` | an act: `offer` shows exactly what goes, the press looks again, and the log holds a line before the change |
| a repository, where Git or the change itself keeps what was there | `repository` | a command that holds the repository's turn. It belongs to the crate that owns the repository's part, as `--domain=git-review` without `--feature`, and stays there when the feature leaves |
| a file of the person's own in the open folder | `file` | a checked save, in `model/`: `write` replaces the text that was shown, or throws `ChangedOnDiskError` |

For an act:

1. `Seen` holds every fact the choice rests on. `look` reads each of them again from the world. The door calls
   it at the press and changes nothing once one differs.
2. `claims` says what no other change may touch meanwhile, as `Claim::repository`. Whatever `perform` calls to
   change something takes `&Turn`, so it cannot be called without one. A slow part that nobody else can reach
   any more may let the turn go (`Cleared::out_of_turn`).
3. Answer `Became::Unknown` when nobody can say how it ended, and `NotDone` only when nothing was changed or
   the code says what was.
4. Write the first test: offer, change what the offer read, press, and find it as it was.
5. On the page, `offer('lamp_reset', …)` and `press(…)` of `@/shared/lib/atlas-client/act`. Show what the offer
   answers before the button that presses it. A test answers both with `invokeOf`.
6. If Atlas stops on the way, Needs you says so after the next start, by the act's name. A sentence of its own
   is `cutOff.act.<name>` in `messages/<locale>/forYou.json`, a `title` and a `look`; an act that deletes a
   folder has one. Without it the general sentence is said.

An act leaves as any operation does: its two files and its line in `operations.rs`, then the page that asked
it. A line it left in the log is still told, in the general sentence.

## Take one out

1. Delete `src/features/desk-lamp/` and its line in `src/features/listed/list.ts`.
2. Delete `src-tauri/src/features/desk_lamp.rs`, the folder `desk_lamp/` beside it, and its line in
   `src-tauri/src/features.rs`. Of one that is a crate, delete the crate too, with its lines in
   `src-tauri/Cargo.toml`, `shrinking-lists.toml` and `app-files.toml`.
3. First read what its folder does today: a feature that grew there and is not this one moves out before the
   folder goes. Then run the checks below. They name the screen that drew it and a crate that only it used.
   They are silent about a part that stands elsewhere under another name, as the notices the closed window
   sends, about what it added to a shared module, and about words no code reads any more: search for those
   by what the feature does, not by its name.
4. Correct what a person reads about it in `docs/`; no check reads prose.

Its stored choices stay for 30 days from the first start without it, and then go by themselves. To bring it
back, revert the commit: inside those days the choices are as they were. There is no way to list a feature
and keep it off; take it out and revert.

## What the checks ask

While you work, run these, in a minute or two together. Each failure names the file and the line to write.

```sh
pnpm typecheck && pnpm test:contracts && pnpm knip
pnpm catalogue:check   # with a Rust side
```

Before the pull request, `pnpm checks:changed -- --run --slice` picks what else the change needs.

| Asked | By |
|---|---|
| each folder has its one line in the list, and each line its folder; both lists merge without a hand | `feature-list.contract.test.ts` |
| no file outside its folders names it, asks its operations or reads its words, but the one screen that draws it | the same |
| its keys start with `atlas.feature.<id>.`, or it takes a former key off the disk | `scope-registry.contract.test.ts` |
| its words are in every language and in its manner, its rows name only its own words | `pnpm messages:check`, `pnpm test:contracts`, the type check |
| each failure code has its sentence | `coded-failure-sentences.contract.test.ts` |
| its operations are listed, typed and tested, and say why they never wait; its Rust names no other feature, uses only what is listed, reads the open folder only through its grant, in a fetch or an act, and changes a file only where an act performs | `pnpm catalogue:check` |
| no word is left in the catalogue that no code reads | `unread-message-keys.contract.test.ts` |
| no code and no crate is left that nothing uses | `pnpm knip`, `pnpm catalogue:check` |
