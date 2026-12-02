---
id: 01b5d13d-6532-40b3-8b22-fb14a008c9b5
date: 2026-12-02
---
## 2026-12-02 — The Terminal seat's column shows what an agent runs, can clean and changed; on a press Atlas moves build folders to the Trash or stops one program

**Why**: owner, 2026-12-02, accepting the picture whose column lists the open agent's programs with ports, memory and CPU, the build folders that can be cleaned, and each changed file with its lines and the agent that changed it too. With 20 to 30 worktrees, freeing disk or stopping a server today means leaving Atlas.
**Prior**: extends d3de3e43 and exception `hosted-agent-terminal`; reuses 43842310 and 635500f0 unchanged for memory and CPU; goes beyond 1c163935 (never stats a file) and ed30a160 (signals a leftover only).
**Decision**: for hosted sessions only, while the seat is visible, with no timer of their own. (1) Listening TCP port numbers of a session's programs, read with the existing 5-second load sample; never an address, peer, path or other descriptor. (2) Lines added and removed per changed file, by two `git diff --numstat` runs when the column opens, the selection changes or the headline changes; files another hosted worktree also changed, compared in memory, other worktrees' names as one-way hashes. (3) Sizes of Git-ignored folders on a closed list of build and cache names: one Git listing and one walk that opens nothing, 300,000 entries at most; never a dependency folder, file or symlink. (4) Two acts, each one press and one question: those folders to the macOS Trash by the system's call, rechecked first, never deleted; `SIGTERM` to one listed program, with End's checks. No session temp folder: Atlas gives an agent none.
**Dissent**: add no read or act and keep the column to what Changes and By folder show; it lost because the person would still leave Atlas. A reviewer may hold that a socket list breaks "never open files"; the answer is one named field in its own exception row.
**Falsifier**: a move takes a folder the person could not put back; an act hits something changed since it was listed; or the walk or port read passes its budget at forty agents.
**Owner**: Stark
