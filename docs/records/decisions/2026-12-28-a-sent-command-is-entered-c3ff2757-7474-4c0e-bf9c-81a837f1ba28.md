---
id: c3ff2757-7474-4c0e-bf9c-81a837f1ba28
date: 2026-12-28
---
## 2026-12-28 — Atlas enters a command the person sends, and shows its terminal

**Why**: the owner found that commands do nothing in the panel: they were typed into a terminal nobody saw and waited there for another Enter, while the panel said that it worked.
**Prior**: overturns rule 4 of `docs/specs/2026-12-25-the-task-as-a-conversation.md` for `/`; its rule 2 (Enter only behind the person's own words, seen whole) stands.
**Decision**: a message that begins with `/` is entered once it stands whole in the input line, and the terminal comes forward with its menu or result. A line that begins with `!` still waits for the person's own Enter.
**Dissent**: Enter behind a list may run another command than the one written, as `/cos` runs the first that fits. It is what the same keys do in the terminal, and the person sees what ran.
**Falsifier**: a command runs that the person did not send, or an Enter of Atlas's chooses in a menu.
**Owner**: stark
