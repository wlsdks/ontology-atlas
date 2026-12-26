---
id: b65782e7-ff0e-4a3f-a594-7d4abcc9d053
date: 2026-12-26
---
## 2026-12-26 — A started task's line keeps what came of it

**Why**: Work says that a task finished and which files it changed, not what the agent did, decided, left out or did not check. That stands in the agent's last message, at the end of a terminal nobody scrolls, and a restart takes it away. A person who runs several tasks learns of what was left out by meeting it.
**Prior**: widens the line approved in `docs/specs/2026-12-24-start-work.md` (what must change, point 2) and the sentence of Work that Atlas saves nothing written in a terminal. `0dfee3d5` and `3ba5f983` stand: the message is heard by the hook a task's agent already has. The end is kept beside the vault and not in it, since it is what one person asked of one task.
**Decision**: the line holds of the newest end that matters its id, how it ended, at most 2,000 characters of the agent's last message with secrets masked, and whether the person read it or put it away. A report is read by four fixed English headings and never by a model; any other text is told as what the agent said. The sentence that asks for a report is written by Rust, shown in the box, and sent only where it was shown. How a task ended is told by the hooks and never by its words, and landed in main is told beside it and never as done.
**Dissent**: an agent's last message can hold a secret no list knows, and it was on no disk of Atlas before. English headings look odd in a talk in another language. A report is the agent's own word; a person may read it as checked.
**Falsifier**: a report under a heading the agent did not write; a secret of a known form in `started-work/`; an end that comes back as new after it was put away; or fewer than half of the tasks started with the sentence end in a report that is read whole by the form.
**Owner**: the lead, on the plan of 2026-12-26; the widened line waits for the owner's yes
