---
id: aaad627f-eb86-4cd8-9ff0-db9ae7cc1a1f
date: 2026-12-24
---
## 2026-12-24 — Harness reads the opened project before its map holds a project

**Why**: a developer who opens a code project without a coding agent got nothing to use in the first minute. Harness needs neither an agent nor a map to list what agents read, what stops them and what checks them, but it answered with a sample and "Create the first project", because no project concept existed to hold a connection. The folder was already granted: the person opened the project, or opened the map, which grants the Git repository that holds it. In a drawn sample of 100 public repositories pushed in the two weeks before (ten in each of ten languages, 200 to 20,000 stars), 66 held an agent file such as `AGENTS.md`, `CLAUDE.md` or `.cursor`, so the screen has something to show in most of them.
**Prior**: narrows e35a25fe on one point, its "that project's one binding": with no connection record, and no project named by the page, the scan takes the granted project the map stands in. Keeps its file list, its refusals and that the page sends no path. Keeps cd8901ca: folders are never called concepts. The permission rules already take the same folder before a first connection (`connected_code_folder`).
**Decision**: with no project concept the page asks for the opened project, and Rust finds it by `project_root`; a connection record, even an empty or damaged one, ends that reading in Rust; a project concept ends it in the page, which then names the project. Only the file scan does this. Improve, Conflicts, Experiments and the settings of the home folder still wait for a connection. The Map before its first concept offers it in one line where no agent is found. Nothing is written.
**Dissent**: someone without an agent may not care what agents would read; if so only the setup helps, and the Map already leads with it. Once a project concept is made by hand, the page asks for the connection it did not need a moment before.
**Falsifier**: of five developers with no agent, fewer than three can name one thing Harness told them about their repository within a minute. Then the Map's line is removed.
**Owner**: Ontology Atlas owner
