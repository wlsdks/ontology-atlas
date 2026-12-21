---
id: 0b5b52b6-3002-4268-b4bb-408b0bcc45dd
date: 2026-12-21
---
## 2026-12-21 — Running answers an Atlas conversation's command request, and never an agent started elsewhere

**Why**: The owner saw both waiting states drawn, and on 2026-12-21 chose through the lead: answer in place what Atlas started, and show where to answer the rest.
**Prior**: Keeps `620eb550`, `4b41d75f`, `docs/DECISIONS.md` (56), `5e2f4838` and `5439c250`. Narrows `80f8a6cb`'s rule that Running never types into a session: it still never types, and it answers only Atlas's own requests. Extends `ed30a160`'s read of a terminal program to a live session.
**Decision**: When an Atlas conversation asks to run a command, or to reach outside the folder, Running may answer on its row. The answer is that request's own `allow_once` or `reject_once`, one request per press, through the conversation's own path. Focus starts on Deny, and a request without an id is never answered from Running. A write, a change to review, an Allow held back by a review, or a request without `allow_once` opens the conversation instead. Running never sends `allow_always` or a mode change. An outside agent gets the question, the command, its terminal program and its folder, and nothing is sent to it.
**Dissent**: A yes is one glance away on a screen built for watching, and the card shows more.
**Falsifier**: Running answers an outside agent, sends `allow_always`, answers a write without its card, answers a request other than the one shown, or allows a push whose consequence it could not state.
**Owner**: Ontology Atlas owner
