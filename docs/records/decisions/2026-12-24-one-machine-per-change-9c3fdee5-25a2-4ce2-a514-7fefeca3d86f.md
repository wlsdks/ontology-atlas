---
id: 9c3fdee5-25a2-4ce2-a514-7fefeca3d86f
date: 2026-12-24
---
## 2026-12-24 — A change takes as few machines as its work needs; a push to main plans from the last green commit

**Why**: On 2026-12-24 `Checks` took 477 machine minutes for 21 heads of pull requests and 116 for seven pushes to main. Of a job, 27 to 66 s were start-up, paid up to nine times a run. Fourteen of the 21 planned the whole unit suite: eight because a Vitest configuration file was named beside the tests, which Vitest answers with every test, four for one entry in a list inside that configuration, two for a change of the planner. The release program took 121 s in a job of its own whenever a change planned its size check.
**Prior**: Overturns, of 2026-12-11 35c7cdee, planning a push against `github.event.before`; its reuse of a tree's verdict stays, when the commit before the push was green. Keeps 62a3deef's one required context.
**Decision**: One plan job prepares the Rust programs and says how many machines the change takes: one, and one more for each further four minutes of its tests. A machine runs every lane it holds side by side. `Required checks` is green only when the plan and all of its machines are. Pushes to main share one group: one runs, the newest waits, and each plans from the newest main commit whose own push run was green. The release program's size is measured in the full set alone, which every release requires. A change of the planner or the workflow runs every gate and the tests that reach it, no longer every test.
**Dissent**: A program grown past its size ceiling is found at the release instead of the pull request. Two lanes on one machine slow each other. A red main names every merge since the last green one, not one.
**Falsifier**: Over the next 50 pull request runs the median is above 20 machine minutes or the median wait longer than before, or a lane fails only because another ran beside it.
**Owner**: Atlas maintainer.
