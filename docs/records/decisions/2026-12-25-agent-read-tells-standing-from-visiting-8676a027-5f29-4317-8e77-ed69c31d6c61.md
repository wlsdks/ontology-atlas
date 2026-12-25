---
id: 8676a027-5f29-4317-8e77-ed69c31d6c61
date: 2026-12-25
---
## 2026-12-25 — The agent read says whether an agent stands in a folder or only ran a command there

**Why**: a Claude Code of another repository wrote a file in a stopped task's
folder. Work called the task running and took Continue away, because the read
gave the page every folder an agent works in and not which one is its own.
**Prior**: widens what the process read of Monitor returns. What is read stays
as it is: Rust already read the working folder of the agent program.
**Decision**: each agent of a worktree also carries one yes or no: its own
working folder lies there. On Work only an agent whose own session stands in a
task's folder is that task's: by Claude Code's list, else by this answer.
**Dissent**: Work does not list a visitor at a task's folder at all, so a person
who asks who is writing there finds it on Monitor's other tabs, not on the row.
**Falsifier**: a path in the payload for this; a stopped task that turns to
running, or loses Continue, while no Claude Code stands in its folder.
**Owner**: the Work screen's lead asked for the fix; the owner was not asked.
