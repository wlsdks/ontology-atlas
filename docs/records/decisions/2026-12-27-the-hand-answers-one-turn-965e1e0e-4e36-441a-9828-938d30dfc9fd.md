---
id: 965e1e0e-4e36-441a-9828-938d30dfc9fd
date: 2026-12-27
---
## 2026-12-27 — The hand answers one turn of one conversation, and both ends check each other's certificate

**Why**: three reviews found one gap: the part that decides did not know which turn a call belongs to, so a read-only turn or a schedule could have pressed.
**Prior**: builds D8 of `docs/architecture/decisions.md` for the hand of `df337e60-218c-472d-8158-bcbb9774c6b2`; amends it: no key per session, since a program of the same person can read it.
**Decision**: (1) A server `atlas-hand`, a relay that only passes bytes, goes to each visible Claude chat, never to a fix or a schedule. (2) One socket per agent process, only for what descends from it, one connection at a time. (3) Atlas tells it when a request goes out, who wrote it, what it may do, and when it is answered. No open turn, no call; a read-only turn only looks; an act needs a look in the same turn. (4) Picked apps are one login Keychain item, not a file an agent could write; "this conversation only" stays in memory. (5) Helper and app check each other's signing certificate and identifier in every build; without one, a stand-in touches no app. (6) Each act is recorded before it is sent and after: steps, ending and the written text, 80 letters, 30 days, no password field. (7) Off by a build switch until the first delivery is whole.
**Dissent**: most turns look, press and end within seconds, so this widens a contract before anybody pressed a button. A program the agent starts can use the socket before the relay does. Without a certificate nobody can try the real hand.
**Falsifier**: helper ended between look and press, chat left and reopened, quiet turn started with an app picked: nothing goes wrong without the turn; or an act goes out without one; or the helper serves another program; or an agent adds an app.
**Owner**: the lead, for the drawings the owner approved on 2026-12-27
