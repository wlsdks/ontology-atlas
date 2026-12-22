---
id: 4d90ba17-4ccc-4b88-9d39-69b6b7df4c4a
date: 2026-12-22
---
## 2026-12-22 — Atlas keeps 15 minutes of each session's steps in memory, and first reads far enough back to have them

**Why**: On 2026-12-22 the owner approved 15 minutes of steps instead of the last 8. On this Mac 8 steps reach back 1.1 minutes at the median, and the first read of the last 256 KiB reaches back 1.0 minute, so a timeline or a field of files opened now would be nearly empty.
**Prior**: Widens `a4745bcf`, which keeps the last 8 steps, and the first-read limit of the fifth exception, set under `80f8a6cb`. Every field, mask, switch, pace and place of those records stands, and two masks are added.
**Decision**: For a session and each subagent Atlas keeps the steps of the last 15 minutes, at most 200 each and 5,000 in all, in Rust memory. They leave when the steps switch goes off or 10 seconds pass with no ask from Monitor. The first reads of a session go back until 15 minutes are covered, at most 8 MB for a session with its subagents and 2 MiB in one read. Since hiding the page for more than 10 seconds drops the steps, that deeper read happens again after every such hide, not once per app run. The page drops the steps it holds at the same moments as Rust, and on a repository change. The value after `curl -u` or `--user` and a bare `eyJ` token are masked too, and the home folder in a line reads `~`. Each answer says since when the steps are known, so a shorter history is never shown as a quiet one. Nothing is written to a file, and no new field is read.
**Dissent**: More commands are visible for longer on a shared screen. At the cap, twelve sessions are 96 MB of reading, each time the page returns after more than 10 seconds hidden.
**Falsifier**: A step is held, in Rust or on the page, after its switch goes off or 10 seconds after the page hides. Or a step reaches a file, a log or the network. Or the reads cost more than 1 % of one core over 10 minutes. Or a missing stretch is drawn as quiet.
**Owner**: Ontology Atlas owner, for the 15 minutes in memory; the limits of the reads are the lead's
