---
title: Atlas Hand
doc_type: feature
status: current
area: agents
routes: [/atlas-hand]
---

# Atlas Hand

### `/atlas-hand` — Atlas Hand

A tile of its own on the rail, after Agents, in every folder but the example and with none, by `G S`
(decision "Atlas Hand is a destination of its own", 2026-12-28; before that it was a tab of Agents). In a build without
the hand the tile, the key and the search row are absent, and the address opens Agents (`useDestinationsHere`).

Only on macOS in a build with the hand, as each release is since the one after 2.19.0 (`src/features/mac-hand/`; what it may do:
`.claude/rules/surface-exceptions.md`, "Mac apps").

**One sentence on what this screen does**: lets AI use this Mac's apps, once macOS allows it, and says which.

- **Set-up first.** While macOS's permission is missing or not known, a notice under the title holds the page's one
  primary press, Open System Settings, with nothing picked. Opening the screen asks macOS for nothing and starts no
  helper, and only a running helper can tell; so after a start the notice says "not checked yet" where the last kept
  turn went through, else that it is still to be set up. Once allowed, one line says Ready.
- **Mac control** turns every agent's use of the Mac off and on.
- **Allow every app**, off at first (decision `44b705f2`): no question for each app, mail and bank apps
  included. Shut apps stay shut. An app of an unknown maker, one that can run commands (Blender, Obsidian and others
  in `src-tauri/crates/hand-rules/src/shut.rs`; no such list is complete), one the person refused in that chat, and a
  press in a second app within one request are still asked about; reading a second app is not. The list to pick from
  is then folded away. The apps agents used stay with their last use, and picks that need their own yes stay with
  their press to remove them. Off holds at once, and a row says so if the Keychain did not keep it. The other picks
  are then as they were.
- **Show the small control on the screen**, then the picked apps and every other app to pick.
- **Entry points**: the tile, `G S`, the screen search, and a row in Settings › Agents that says Ready, Not set up, Not checked yet or Off.
- **A secret stays one.** What may be a secret in a text an agent types, by its shape or by the name of the field, is
  `••••` in the question about it, in the chat's result and steps, in the small control and in the record
  (`mac-hand/src/kept_words.rs`); one an older version wrote there is masked once Atlas opens it. In a field named for a secret all of
  the text goes, and what was masked once stays so wherever the app shows it later in that conversation, which Atlas
  remembers in memory alone. The app gets every
  letter. What a look gave the agent is shown as it came, where the person opens that step.
