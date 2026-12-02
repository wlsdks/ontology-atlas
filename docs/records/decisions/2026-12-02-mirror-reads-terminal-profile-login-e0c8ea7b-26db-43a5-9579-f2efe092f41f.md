---
id: e0c8ea7b-26db-43a5-9579-f2efe092f41f
date: 2026-12-02
---
## 2026-12-02 — The mirror also reads a terminal profile's Claude login

**Why**: on the owner's machine the terminal's Claude was signed in with a Max plan until December 8. The app still showed Claude as signed out, then sent the owner to a second browser sign-in. The terminal runs under a profile folder (`~/Library/Application Support/orca/claude-profiles/<id>/home`) set as `CLAUDE_CONFIG_DIR`. The mirror read only `Claude Code-credentials` (signed out) and the item named after `~/.claude`, whose login expired on October 21. It copied the expired login and reported that it "already matches". The rule that the app reads no other app's profile folders is what made the owner sign in twice.
**Prior**: overturns the last sentence of `2026-12-02-claude-signs-in-from-the-app-d9954ecc-22dc-47c7-b19f-04ae5f565f1a.md` ("The app reads no other app's profile folders") and takes up its dissent. The 2026-09-08 mirror and its rule for choosing the carrier stand unchanged.
**Decision**:
- The mirror adds one carrier per `<root>/<profile>/home` folder. It reads at most 16 of them, in sorted order, and follows no link.
- Each carrier's keychain item name is computed with the measured formula, `Claude Code-credentials-<sha256(folder)[0..8]>`. Nothing is guessed.
- Among disagreeing carriers, the login whose access token lapses last wins (`claudeAiOauth.expiresAt`, read in memory and never logged). Measured on the owner's machine: a `claude auth status` against the expired `~/.claude` login rewrote its keychain item, so the newest-write rule of 2026-09-08 copied the dead login. Newest write decides only when a carrier carries no expiry.
- The account document comes from the chosen carrier's own folder.
- Nothing else in a profile folder is read.
- Detection no longer trusts the terminal's default folder for Claude. When that folder is signed out, detection first prepares the app's folder the way a session start does, then asks that folder. A session can then open exactly when the screen says it can. This replaces the rule in `d9954ecc` that only a folder with the sign-in mark is asked.
- A folder that the person signed in from the app keeps its own login until they press Reconnect.
**Dissent**: listing another program's folder is a read outside the vault. It is bounded to folder names under one fixed root and the keychain items those names compute. With several profiles on different accounts, the most recently refreshed one wins, which may not be the one the person means.
**Falsifier**: an app session that bills a different account than the terminal the person last used.
**Owner**: Stark
