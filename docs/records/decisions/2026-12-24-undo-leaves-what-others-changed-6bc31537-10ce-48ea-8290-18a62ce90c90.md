---
id: 6bc31537-10ce-48ea-8290-18a62ce90c90
date: 2026-12-24
---
## 2026-12-24 — An agent's Undo leaves out what changed while the agent was not writing

**Why**: `620eb550` accepted that a writer the app does not see (another editor, a sync client, `git pull`) is counted as the turn's, so Undo took a person's words back with the agent's, and nothing said so. Its falsifier names "undo rolling back a later human edit".
**Prior**: Narrows that dissent of `620eb550`; its rule on which writes apply without a card stands. Extends the rule that a save made in Atlas during a turn is left out.
**Decision**: The page tells the undo store when a tool that may write began. A file the disk saw change before that, or while no such tool ran, joins no write group; its name is kept beside the turn's files. A file last changed before the reading before kept its own time while its folder moved, so it counts as the agent's when a tool was at work. Before the app allows any tool that may write, with no other at work, the folder is read once more, so Undo returns to what others had saved until then. A group whose tools worked longer than a few seconds says before the press that a save made meanwhile goes back with it.
**Dissent**: A command the agent left running in the background writes while no tool runs, so Undo leaves that write; it is named only when the request also wrote something else. A person's save still goes back with the agent's when it falls while a tool works, in the two seconds before a tool that did not ask, or in a file a tool that did not ask, a tool beside another at work or any tool in a folder that takes over a second to read then writes too; only the long case is told. So does one that falls within about 16 ms of a reading's start before a tool works, on a disk whose clock steps that far (Windows). A shell command a sandbox stopped partway and that then asks again has what it wrote before asking left out, and so has a tool that writes though it calls itself a reading one. A volume that keeps no time of change (exFAT, a network drive) falls back to counting every change found beside a tool's as the agent's.
**Falsifier**: An agent's file edit or Atlas write left out of its request's Undo; words saved in another editor while the agent was not writing taken back by Undo; or people reading the line about long work as a fault.
**Owner**: Stark
