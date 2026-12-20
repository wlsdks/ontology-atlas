---
id: e454cf78-967c-461c-ae07-3cf035920c48
date: 2026-12-20
---
## 2026-12-20 — Your turn may press Improve's Keep for a Claude Code memory proposal

**Why**: Your turn (`/for-you`) asks "add this note to Claude Code's memory?" and then sends the person to Harness › Improve to press Keep there; design round 6 found the screen that asks is not the one that decides, and every developer deciding at a glance pays a second screen for one press. The owner delegated the ruling to the product-planner, which ruled yes (2026-12-20).
**Prior**: Narrows `.claude/rules/local-first.md`'s "of agent memory only Harness › Improve writes, after a Keep" to Improve's Keep pressed in Improve or Your turn. Keeps `d73dd377`, `aa764ca0` and `a5248290` whole: the same `harness_improve_keep` command (kind and locale only), the same version-then-swap write, the same `harness_improve_undo`, nothing sent off the Mac.
**Decision**: In Your turn, Enter or the Keep button on a habit proposal runs Improve's own Keep; a toast names the file and offers Undo. Where Improve would not offer Keep (unsupported Mac, no check yet, several memory folders and none chosen, or managed settings where Improve shows Copy), the button stays "Open in Improve". A held or repeated Enter, or a second press, never keeps the proposal that moves up next. A file changed since it was read writes nothing and the row stays with the reason.
**Dissent**: A stray Enter changes agent memory; Improve's review context (all proposals side by side) is skipped.
**Falsifier**: In the 14 days after release, more than 30% of Keeps pressed in Your turn are undone; or a Your turn Keep writes bytes that differ from the same Keep pressed in Improve.
**Owner**: Stark (2026-12-20, delegated to the product-planner, relayed by the lead)
