---
id: 27956867-ec81-4cf8-b34e-48931b0afeb9
date: 2026-12-28
---
## 2026-12-28 — A start may go on with a branch that is there, or open a terminal with no agent

**Why**: a person who has a branch already, their own or a colleague's on origin, had to make its worktree in a terminal; and one who wants only a folder to type in had to start an agent for it.
**Prior**: widens *Run*, *Where*, *Read from Git*, *Write* and *Kept* of `hosted-agent-terminal` (`1468b60b`), which made a new branch each time and always opened the agent. The place of a new folder and the settings of a project (`5d2cf1a5`) stand.
**Decision**: (1) The page names a branch by its full reference, `refs/heads/x` or `refs/remotes/origin/x`; Rust takes only one that the repository has. (2) One that is on origin alone gets a branch here that follows it (`git update-ref`, then `git branch --set-upstream-to`), one that is here as well means the one here. A start fetches nothing; Fetch in the window is a press of its own. (3) Where the branch has a worktree in which no task works, the task goes on in it and Atlas makes nothing; the answer says how many files are not committed there. (4) A branch open in the project's main checkout or in the folder the person opened is refused, and one a task has is answered with that task. (5) A start that fails never moves or deletes a branch that was there; it takes back only the branch and the settings it made. (6) With "terminal only" the person's shell opens and no agent: the text names the branch, is given to nobody and is not kept beyond the first sentence every task keeps. The kept line has one more word, `withoutAgent`. (7) As the window opens, the subject and time of each branch's last commit are read, and nothing of them is kept.
**Dissent**: work of another program may stand half written in the worktree a task goes on in, and a count of files does not say whose it is. The person sees the count before Start and nothing in the folder is changed by Atlas.
**Falsifier**: a start moves, resets or deletes a branch that was there before it; two tasks work in one worktree; or a terminal-only start opens an agent or shows it the text.
**Owner**: the lead, for the three additions the owner approved on 2026-12-28
