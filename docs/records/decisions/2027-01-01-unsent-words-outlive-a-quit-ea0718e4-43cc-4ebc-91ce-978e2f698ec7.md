---
id: ea0718e4-43cc-4ebc-91ce-978e2f698ec7
date: 2027-01-01
---
## 2027-01-01 — Words for an agent that were not sent outlive a quit

**Why**: in the first-day walk of v2.23.0 a half-written task survived every screen and was gone after a quit; the question before quitting offered only to lose it or to stay. A terminal keeps its history, and a mail program its drafts. The owner, shown that a rule has to change for it, asked for it that day.
**Prior**: changes the storage list of `.claude/rules/local-first.md`, which named no such words, though a document's unsaved text has been kept in localStorage all along. Keeps the six trust promises: nothing leaves the computer, and the folder stays the only record of meaning.
**Decision**: (1) The sentence of a new task with its ticket, a task's message box, the notes on lines of its changes with the lines they quote, and the folder conversation's box are kept in the app's own localStorage, as plain text, until sent or cleared. A removed task's and a forgotten folder's go with it, and a first map takes its project's along. (2) Quitting asks about them only where the write failed or a pasted picture, which ends with Atlas, stands among them. (3) Nothing is sent by itself at the next start. (4) A conversation or panel the next run does not have, a message left in a terminal, what Atlas wrote itself and forms that may hold a secret are not kept, and quitting asks as before.
**Dissent**: a person may have taken quitting as a way to throw words away, and a pasted secret in an unsent message now lies on the disk in plain text until the box is cleared. The choices beside a task's sentence come back as the usual ones, which may be overlooked.
**Falsifier**: words sent before a quit stand in the box after it; a box shows the words of another task or folder; or somebody asks how to have Atlas forget what they did not send.
**Owner**: Stark
