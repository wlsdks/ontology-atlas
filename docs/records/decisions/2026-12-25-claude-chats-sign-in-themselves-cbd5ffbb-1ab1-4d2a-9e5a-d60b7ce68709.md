---
id: cbd5ffbb-1ab1-4d2a-9e5a-d60b7ce68709
date: 2026-12-25
---
## 2026-12-25 — Claude chats sign in for themselves; Atlas copies no sign-in

**Why**: a copied renewal token works once, so two copies can sign each other out. Anthropic's legal page forbids developers to "collect, store, or intermediate" Claude.ai credentials. A sign-in question ended halfway has signed people out (`docs/research/2026-12-25-agent-accounts-without-credentials.md`).
**Prior**: overturns `e0c8ea7b`, the part of `d9954ecc` that puts the terminal's sign-in first, and both 2026-09-08 records on the mirror ("follows the terminal login", "The login carrier"). Exception fifteen ends.
**Decision**: no code of Atlas reads, copies, links or compares a Claude sign-in. People sign in and out only on Agents, by subscription or SSO, none chosen; Anthropic Console signs in the whole computer, so it is made in a terminal and only used here; a chat without one leads there, keeps the typed words and sends nothing by itself. The old copy is deleted once, never signed out: only the item or link of Atlas's own folder, only without the mark of a sign-in made in Atlas. An unmarked one found later is not used, and the person's press of a sign-in deletes it first, or starts none: `claude` could sign it out, and it may be the terminal's. Sign out asks again before it says so. Atlas never ends a sign-in question. A planned run before the sign-in ends with the reason. The chat is "Claude Agent", its row "Claude". Codex keeps its link.
**Dissent**: everyone who used the terminal's sign-in signs in once more. Anthropic's Agent SDK page lets no other developer offer a claude.ai sign-in without approval; this does not settle that.
**Falsifier**: an Atlas chat, question or the deletion signs a person's terminal out; or the chats ask again though nothing ended the sign-in.
**Owner**: Stark, who asked for no licence or terms problem. The lead chose. Stark saw a card inside the chat and moved signing in to Agents.
