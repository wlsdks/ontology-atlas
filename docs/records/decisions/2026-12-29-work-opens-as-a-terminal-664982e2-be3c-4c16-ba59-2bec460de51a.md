---
id: 664982e2-be3c-4c16-ba59-2bec460de51a
date: 2026-12-29
---
## 2026-12-29 — Work opens as a terminal in the project's own folder, with tabs and +

**Why**: owner, 2026-12-29: he could not tell that Work is a terminal, nor how to make one. He chose direction B of three; this is its first slice.
**Prior**: overturns, of `1468b60b`, that no terminal of Work stands in the folder the person opened and that Work without a task is a form; of `f987cdfe`, that plain terminals stand at the right. Keeps `27956867` (no task on the main checkout's branch), `7ac7d0fe` (one list) and `d3de3e43` (ending at Quit).
**Decision**: (1) With no task chosen Work is the person's shell in the opened project's folder; the first opens on arrival. (2) Rust decides the folder: a granted one gets an id of that run, a shell opens by the id alone, and the folder is checked again before it. (3) An agent started there is a program in that shell: no worktree, row, hook or kept line. (4) Up to three commands of `package.json` stand beside the agents, 1 MiB read at most; a press types the package manager and a script's name of a strict pattern. (5) The title bar has one row of tabs and `+`, for the folder or a task. (6) A terminal that runs a program asks before it closes; 12 at most in all.
**Dissent**: an agent in the project's folder changes the person's own files, which a worktree prevents, and Atlas neither counts its changes nor shows its questions. A shell on arrival runs startup files before anything was typed, as a terminal program does.
**Falsifier**: in two weeks the owner opens a terminal program outside Atlas for this project, or asks how to make a terminal or a worktree in Work; or a shell opens in a folder he did not open.
**Owner**: Stark
