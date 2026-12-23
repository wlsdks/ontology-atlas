---
id: f72cb26b-11a6-48b8-8b3d-f8bc506be474
date: 2026-12-23
---
## 2026-12-23 — Disconnect takes the folder's own entry out of `.mcp.json`, on one press with Undo

**Why**: Connect writes `.mcp.json` into the open folder on one press, and the page offered no way to take it out again. The person had to find the file and edit JSON by hand. A file that named only other servers also read as "unreadable", which was false.
**Prior**: the 2026-08-09 entry of `docs/DECISIONS.md` on what `ready` means in an agent config stands: only an entry that reads ready offers Disconnect. The write rule stands too: Atlas never writes over a config it did not make.
**Decision**: a `.mcp.json` that holds this folder's entry shows Disconnect beside the entry it would take out. One press removes that entry and leaves every other byte; a file that held nothing else is removed, because an empty config would read as broken and block Connect. The toast offers Undo, which puts the exact text back and is refused when anything wrote the file since. A file naming the entry twice, or no longer the text just read, is refused unchanged. The file is inside the open folder, so no read or write outside it is added. A readable config without the entry now says so and hands over the entry to add.
**Dissent**: a press that edits a file other tools share is a wider write than creating one, and Codex's `.codex/config.toml` still has no Disconnect, so the two agents differ until it does.
**Falsifier**: a byte outside the entry changes in anyone's `.mcp.json`, or people press Disconnect expecting a running agent session to end.
**Owner**: Stark
