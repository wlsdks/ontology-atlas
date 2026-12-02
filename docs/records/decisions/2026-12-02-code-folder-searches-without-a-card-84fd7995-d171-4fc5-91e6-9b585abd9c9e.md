---
id: 84fd7995-d171-4fc5-91e6-9b585abd9c9e
date: 2026-12-02
---
## 2026-12-02 — Inside the project, an agent looks freely; secret files stay out of its reach

**Why**: Replayed 2026-12-02, a first map from a `<project>/atlas` vault raised five cards in seven minutes, each a look inside the project. Owner, same day: inside the project the agent reaches anything freely; only an outside folder may ask.
**Prior**: Widens 2026-11-24 `e48d2d0a`; its Library precedence and Codex limit stand.
**Decision**: The code folder is the one bound project or, unbound, the granted project above `<project>/atlas`, never one in a dot or secret-named folder. In a running turn the app passes a read, a Grep or Glob whose filters stay relative and name no secret, an Atlas read, and a shell chain (`|`, `&&`, `;`) Rust's `shell_lookup` reads as `ls`, `cat`, `head`, `tail`, `wc`, `stat`, `du`, `pwd`, `grep`, `find`, `tree`, `file`, `sort` or `git log/shortlog/ls-tree/rev-parse`, every path inside project or vault after links resolve; each program takes only listed flags, since tools accept a long flag cut short. A text printer takes no folder or wildcard; no substitution, or redirect beyond `2>/dev/null`. The app's Claude settings deny `Read` of `.git`, `.env*`, key files, credential folders and data files whose name holds a secret word between separators (`github-token.txt`): Read refuses them, Grep and Glob skip them (planted trees, pinned agent); `PasswordResetForm.tsx` and `password-reset.md` stay readable.
**Dissent**: A direct secret read is refused, not asked. A search still returns a name only the card rule covers (`.config/`, `auth.json`, `*.asc`). Codex has no deny rule. Repo config that turns on signature checks makes `git log` run GPG.
**Falsifier**: A planted `.env`, key, Git or secret-word data file, or an outside path, reaches the agent without a card; a listed command writes or starts a program; a first map raises a card for a look inside the project.
**Owner**: Stark
