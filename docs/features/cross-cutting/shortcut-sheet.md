---
title: ShortcutSheet
doc_type: feature
status: current
area: design-system
routes: []
---

# ShortcutSheet

### `ShortcutSheet` (`?` to open)
- 5 sections grouped: navigation · topology · search palette · hub rail · workspace palette. A row names a key or a control that exists; what is only a command (pin, copy file path, rename, print) stands behind the command key
- 2-column grid on sm+, focus trap, `Esc` closes
- Opens with `?` on every screen the rail stands on (2026-09-26): the map keeps its own, and the shell draws it everywhere else (`ShellKeyboardSurfaces`, with screens that answer a key themselves claiming it through `shared/lib/keyboard/shell-key-claims.ts`). It does not open over another dialog. Navigation — the section every tab shows — lists only keys every screen answers; `D` moved to the map's section.
