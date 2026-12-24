---
id: 26561f8e-4e7f-4ae0-9efb-150975775baa
date: 2026-12-24
category: Changed
---
Atlas changes a repository one change at a time. A press of Commit, Pull, Push, Fetch, Restore, Discard or a merge's buttons that comes during another change waits for it, and the Git page says at once that it waits and for what: a commit, a pull, a fix, a cleanup of worktrees. After 30 seconds it gives up and says so, and the commit message and the chosen files stay. Stop ends a commit while others wait for it. A slow remote no longer holds up a commit during Fetch or Pull.
