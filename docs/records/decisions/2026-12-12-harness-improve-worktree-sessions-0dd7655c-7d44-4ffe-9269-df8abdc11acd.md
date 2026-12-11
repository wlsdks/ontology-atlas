---
id: 0dd7655c-7d44-4ffe-9269-df8abdc11acd
date: 2026-12-12
---
## 2026-12-12 — Harness Improve finds a repository's sessions through the worktrees Git lists for it, confirmed both ways

**Why**: Claude Code names a session's folder after its working folder, so a worktree outside the checkout writes sessions to a folder the checkout's encoded name never matches; the check missed them. Reading Git's records to find those worktrees reaches folders beyond the repository's encoding, which the sixteenth exception's read row did not name, and a review on 2026-12-12 found a submodule reaching its superproject and a planted `.git` file reaching any folder.
**Prior**: Extends `a5248290`'s read (the sixteenth exception) with Git's own records; its fields, store and Never rules stand. Like `4919ff56`, counts a session whose `cwd` is the main checkout or a listed worktree.
**Decision**: Without running Git, the check reads the granted folder's `.git` (a folder, or a `.git` file's `gitdir:` line), that admin folder's `commondir`, the common folder's `worktrees/*/gitdir` (at most 256 records) and each listed worktree's `.git` file. A worktree counts only when its `.git` file names its record back; the main checkout only from a worktree whose record sits in the common folder's `worktrees/`, and only when its `.git` is a real folder whose canonical path is the common folder. Without `commondir` the admin folder is the common folder, as Git reads it. For each folder so found, it reads that folder's Claude Code project folder by the tenth's folder and file rules, and counts a session only when its first `cwd` lies inside one of them.
**Dissent**: Another repository whose path encodes to the same folder name shares that folder; the first-`cwd` check keeps its sessions out, at the cost of opening each one's first lines.
**Falsifier**: A folder joins the boundary that Git's records do not confirm both ways, such as a submodule's superproject or a folder a planted `.git` file names; or a record's text, beyond the path compared, stored, logged or shown.
**Owner**: Stark (2026-12-12, relayed by the lead)
