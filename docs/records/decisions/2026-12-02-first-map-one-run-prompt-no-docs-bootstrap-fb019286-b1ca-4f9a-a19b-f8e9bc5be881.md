---
id: fb019286-b1ca-4f9a-a19b-f8e9bc5be881
date: 2026-12-02
---
## 2026-12-02 — Every first-map door sends the one-run prompt; untyped Markdown no longer becomes a map by its folders

**Why**: The owner, 2026-12-02: people built a map from "Build the map from my documents" instead of asking the agent, and the agent they did ask stopped until they answered. Replayed: the start card named only the empty `atlas` folder and asked for review batches, so the agent hunted for code with shell commands (a card each) and ended on "do you approve this batch?", having written nothing.
**Prior**: Applies 2026-11-18 `0f78a22b` to the start card; its falsifier fired. Removes the documents bootstrap (`docs/features/data-sources.md` §2) and its INDEX row. 2026-09-29 `e01fe5de` stands.
**Decision**: The start card and Build-from-code send one prompt, `buildFromCodePrompt`: it names the code folder (the project above `<project>/atlas`, or the open folder, whose code is never written), reads through Atlas reads and the agent's read and search tools on absolute paths, never shell commands, and finishes in one turn without asking. Untyped Markdown shows the empty start card; the agent reads it as evidence. Typed documents still draw on open.
**Dissent**: The bootstrap mapped in one click with no agent. It lost: a folder tree is not meaning, and it pulled people away from the agent.
**Falsifier**: A first-map request from either door ends on a question or approval request with nothing written, or raises a card for a shell command used to look around.
**Owner**: Stark
