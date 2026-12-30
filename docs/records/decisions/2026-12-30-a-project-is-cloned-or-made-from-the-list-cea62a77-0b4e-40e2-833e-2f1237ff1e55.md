---
id: cea62a77-0b4e-40e2-833e-2f1237ff1e55
date: 2026-12-30
---
## 2026-12-30 — A project is cloned or made from the list of Work

**Why**: the list held only the projects of the open folder. Work in another meant changing the folder of the whole app, and one not on the computer meant a terminal, a clone and a way back.
**Prior**: extends `4bc6e789`, which grants the projects chosen in a picked folder, and `208cc002`, which names each Git command a press may run.
**Decision**: **+** adds a repository opened before, a picked folder, a clone of an address, or an empty project. Rust alone decides the folder: beside the project worked on last, or where the system's panel showed. Atlas makes that folder itself, so nothing that stands there is written into, and after a failure deletes it only while it holds nothing but the `.git` Atlas made there. Only addresses that name another computer pass, since Git reads others as a folder here, a program or an option. Sign-in stays with the computer's own Git. An empty project gets an empty first commit, which a worktree starts from. Not taken: a list of the person's GitHub repositories, which needs a token Atlas does not keep; a clone in a terminal, which leaves the person to find the folder afterwards.
**Dissent**: a clone may bring a stranger's code, yet its folder is granted at once, and an agent started there reads its instructions. So does one cloned by hand and picked. A failed clone that left files leaves them to the person.
**Falsifier**: a folder that existed before a press and is changed by it; an address with a password in a log, a record or the page; or people who look in vain for the sessions their other programs run in an added project.
**Owner**: the repository owner (that projects are added, cloned and made here); its bounds set by the session that built it
