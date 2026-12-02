---
id: d9954ecc-22dc-47c7-b19f-04ae5f565f1a
date: 2026-12-02
---
## 2026-12-02 — A signed-out Claude folder signs in from the app

**Why**: on the owner's walk, Claude was signed in in their terminal, yet the app said to sign in once in a terminal. That terminal keeps its Claude under its own `CLAUDE_CONFIG_DIR`, so the login sits in a keychain item named after that folder, which the mirror never reads. A person with that setup had no way forward. Claude Code's own ACP adapter (claude-agent-acp, Apache-2.0) offers its clients a terminal sign-in for exactly this, `auth login --claudeai`.
**Prior**: overturns the "there is no app-side login" half of 2026-08-16 (9), "Ready checks all the way through login, and does not install in the user's place", for Claude only. The terminal mirror of 2026-09-08 stays first: the app still copies the terminal's login before every session.
**Decision**: the doctor's `login` check is fixable for `claude-acp` when its CLI is found. The fix runs `claude auth login --claudeai` with `CLAUDE_CONFIG_DIR` set to the app's own folder, so the person signs in in their browser. Its output is never read, and an attempt is dropped after ten minutes. The mirror no longer overwrites an app-folder login whose keychain write is newer than the terminal's. Detection counts a Claude whose app folder is signed in as ready. Reset connection still deletes the app's item, this login included. Codex keeps the terminal hint, because its folder links the terminal's login file. The app reads no other app's profile folders.
**Dissent**: reading the terminal's `CLAUDE_CONFIG_DIR` from the login shell, as Orca does, would follow that login without a second sign-in. It lost because it reads another program's keychain items by a name the app has to guess. It can come back as a recorded surface exception.
**Falsifier**: either of these brings back the hint-only check:
- a person who signed in from the app still sees "login needed" on the next detection;
- an app session bills a different account than the one they signed in with.
**Owner**: Stark
