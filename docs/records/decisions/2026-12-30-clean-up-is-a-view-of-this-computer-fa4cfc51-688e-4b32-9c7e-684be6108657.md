---
id: fa4cfc51-688e-4b32-9c7e-684be6108657
date: 2026-12-30
---
## 2026-12-30 — Clean up is a view of This computer, one press, and it reads the size of whole worktrees

**Why**: someone who runs several agents, each in its worktree, is left with merged worktrees, branches and tens of GB of build cache, and fears deleting what is in use. Two presses on two screens took them away, and neither said what stays and why.
**Prior**: widens the read of `031362b2`, which took `target` folders alone, and overturns in `22f872ca` the disk opened on the right side of the overview (`view=disk`). `1607f967` stands: what may be removed, the fetch before it, Put back, and the question after a removal that was cut off. `7367e8e8` stands for the rule.
**Decision**: `?view=clean-up` shows each worktree of the granted repository once: merged and goes, its build cache goes, or it stays, with the reason. For that Atlas reads the names and private sizes of every file in each worktree on the repository's disk, no content, only when this view asks. As it opens the plan is judged from `origin` as last fetched; only a press fetches, of **Clean up** or, while nothing merged stands, of **Fetch**, which removes nothing. One press runs two acts in order, the cleanup and then the clear of whole build output. The page is the plan, so no dialog asks, and the clear is given the worktrees whose cache stood there as going; where the fetched plan holds something no row showed, nothing is removed and the page shows it first. The steps, rules and log lines of both acts are those they had.
**Dissent**: reading whole folders took 15 s on the Mac it was built on, where build output alone took 6. The page grows old while it is open. The clear is held to the worktrees it named, not to their folders, so a second build folder of such a worktree that came free since the reading goes with the first: it costs a build and no work.
**Falsifier**: a person says that something went which the page had shown as staying; people press Clean up in Work's worktrees and never here; or the reading takes over a minute in a repository of ordinary size.
**Owner**: Stark
