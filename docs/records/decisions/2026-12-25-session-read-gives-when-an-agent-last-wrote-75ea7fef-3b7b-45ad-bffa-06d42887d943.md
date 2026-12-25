---
id: 75ea7fef-3b7b-45ad-bffa-06d42887d943
date: 2026-12-25
---
## 2026-12-25 — The session read gives when an agent last wrote

**Why**: on Work a row's finish took its time, and the mark that it was seen,
from the last command. An agent that answered and ran nothing was called
finished three minutes ago, or idle although nobody had looked, and while it
worked the row showed a command of before.
**Prior**: widens a4745bcf, which reads each step's name, line, times and error
mark. Its switch, hold in memory, mask and pace stand.
**Decision**: with the steps, a session and a subagent also return one time:
that of their newest assistant record that uses no tool. No word of the record
is read for it, kept or returned.
**Dissent**: a thought between two commands counts as well, so for a moment a
working agent's row may say Working instead of its last command.
**Falsifier**: any text of a message or a thought in a payload; the time read
while the steps read is off; a row that says finished with a command's time
after a later answer.
**Owner**: the Work screen's lead asked for the fix; the owner was not asked.
