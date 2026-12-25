---
id: faba1f0b-06ac-450e-89c6-dc0bc84d4df5
date: 2026-12-25
---
## 2026-12-25 — Atlas asks Claude Code and Codex, in a terminal, who is signed in

**Why**: the wrong account opened and nothing showed it. After the owner changed accounts in the terminal, Atlas's chats stayed on the old one until its limit.
**Prior**: widens the thirteenth exception (`1468b60b`), whose terminals ran only on Start. The chats' own question reads an exit code alone and stands until chats sign in for themselves.
**Decision**: when a person looks, Atlas runs `claude auth status` or `codex login status` in their own login shell with their own set-up files, as a terminal of Work does, so an alias or a key they set counts. It keeps in memory, for a minute, the address, or the name of the setting the tool says it uses first, and drops the rest of the answer unread. One question runs at a time and Atlas ends none, since a question cut short has signed people out: Quit leaves the tool to finish. A shell whose set-up files last over a minute is closed before the tool starts. The tool gets no input, so a question signs nobody in. A Claude Code before 2.1.317 is not asked. No sign-in file and no keychain item is opened by Atlas.
**Dissent**: the tool may answer from a copy of its own that lags behind the account it uses, so the address can be wrong for a while. Nothing on screen may say who is billed.
**Falsifier**: a person signed out by a question; or a terminal of Work that opens on another account or key than the answer named.
**Owner**: the owner, asked by the lead on 2026-12-25
