---
id: d3ff052c-98ed-4c8c-af31-dc10f5e88f9f
date: 2026-12-28
---
## 2026-12-28 — Harness reads the opened folder's own agent files before any code folder is connected

**Why**: every code folder Atlas makes holds `AGENTS.md`, `CLAUDE.md`, three skills, `.mcp.json` and `.codex/config.toml`, and its map names a project from the first concept on. Harness stopped there and said nothing was connected, on a page 77% empty at 1728 px, while the agent opened in that folder reads all seven files.
**Prior**: extends d048ad3e by one case. Its other terms stand: a connection record, even an empty or damaged one, ends the reading; the same refusals hold (home and folders holding it, system folders, the folder the app makes maps in, a folder below a dot or secret-named one); nothing is written.
**Decision**: with no connection record and a project on the map, the file scan takes the opened folder itself (`own_folder_root`): the same file list, the same code and the same returns, with no path outside the folder and no link followed out of it. The page asks for it by a flag and still sends no source path. A folder with none of the files, or one the app refuses, keeps the way to connect a code folder. Improve, Conflicts, Experiments and the home folder's settings still wait for a connection.
**Dissent**: the page may be taken for the harness of the person's code, which it is not. The list is titled as this folder's and its last group says no code folder is connected.
**Falsifier**: the scan returns a file outside the opened folder, or reads beside a connection record; or people who see these files stop connecting their code.
**Owner**: Ontology Atlas owner
