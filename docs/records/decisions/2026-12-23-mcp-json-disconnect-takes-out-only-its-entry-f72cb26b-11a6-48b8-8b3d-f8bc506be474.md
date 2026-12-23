---
id: f72cb26b-11a6-48b8-8b3d-f8bc506be474
date: 2026-12-23
---
## 2026-12-23 — Disconnect takes the folder's own entry out of `.mcp.json`, on one press with Undo

**Why**: Connect writes `.mcp.json` into the open folder on one press, and the page offered no way to take it out again. The person had to find the file and edit JSON by hand. A file that named only other servers also read as "unreadable", which was false.
**Prior**: the 2026-08-09 entry of `docs/DECISIONS.md` on what `ready` means in an agent config stands: only an entry that reads ready offers Disconnect. The write rule stands too: Atlas never writes over a config it did not make.
**Decision**: a `.mcp.json` that holds this folder's entry shows that entry as the file has it, with the names in `env` and none of their values, and Disconnect beside it. An entry unlike the one Atlas writes says so first, because a hand edit goes with it. One press removes the entry shown and leaves every other byte, a byte order mark among them; a file that held nothing else is removed, because an empty config would read as broken, and both the sentence before the press and the notice after it say which. The page also says that a file in Git carries the change to others with the next commit. The toast offers Undo, which puts the exact text back; it is refused when anything wrote the file since or another folder is open. Refused unchanged, each in its own sentence: an entry named twice, an entry that is no longer the one shown, and a `.mcp.json` that is a link. A readable config without the entry says so and hands over the one member to add; one that holds nothing at all (`{}` or an empty `mcpServers`) is written by Connect as a missing file is. The file is inside the open folder, so no read or write outside it is added.
**Limit**: a file that was removed whole comes back from Undo with the system's usual permissions, not its own (0600 returns as 0644), since the page's writer carries no file mode.
**Dissent**: a press that edits a file other tools share is a wider write than creating one, and Codex's `.codex/config.toml` still has no Disconnect, so the two agents differ until it does.
**Falsifier**: a byte outside the entry changes in anyone's `.mcp.json`, or people press Disconnect expecting a running agent session to end.
**Owner**: Stark
