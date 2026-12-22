---
id: e161d909-8221-4ae8-8873-0b795a8863bf
date: 2026-12-22
---
## 2026-12-22 — Monitor shows ports and programs that no session holds, by name and read only

**Why**: On 2026-12-22 the owner approved showing programs and ports no agent started, read only, with no stop. Most of this Mac's memory in use belongs to them, and every ordinary listening port did in the sample, so a list of the agents' own answers neither what is loud nor who has a port.
**Prior**: Answers question 7 of `docs/specs/2026-12-21-running-tab.md`. Widens the load read of `43842310`, `635500f0` and `87d3ada9`, which returns no unlisted program name, and the ports read of `80f8a6cb` and `01b5d13d`, which stops at an agent's tree. Stopping one dev server under a session stands as `80f8a6cb` decided it, with no wider target.
**Decision**: With each load sample, for this account's processes only, Atlas reads memory, CPU time, listening TCP ports and the program's path. The path becomes a name in Rust: the outermost application's, or else the program file's, at most 40 characters. The page gets the name, how many run, cores, GB and port numbers, for at most 40 names and one rest. A program outside every session's tree is called outside sessions, never opened by someone else, because a server a session detached is among them. None of them can be stopped, ended or opened from Atlas. The computer switch stops the read. Nothing is stored or sent.
**Dissent**: The names of the person's other programs become visible on a shared screen. An application's name can itself be private.
**Falsifier**: A path, an argument, an environment value or a process of another account reaches a payload. Or a stop is offered outside a session's tree. Or the load sample costs more than 1 % of one core over 10 minutes.
**Owner**: Ontology Atlas owner
