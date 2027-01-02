---
id: 7b0196e2-5cc5-428d-8594-7e41d5dbd705
date: 2027-01-02
---
## 2027-01-02 — A post keeps what it measured, and its words may be made better

**Why**: the owner asked (2027-01-02) that all experiment posts be polished until they can stand on a
technical blog: clear titles, one template the writer has to follow, and only true statements. Of 102
posts, 81 closed with "edited by the maintainer". The writer's own brief dictated that line, and no
record shows such an edit. The rule "never rewritten" kept it from being put right.
**Prior**: narrows `c00d4cc2-72ed-4d89-a899-c1645531efd9` (2026-12-19), by which a committed post took
only an appended `Follow-up` line. Its purpose stands: data accumulates and no result is replaced.
**Decision**: a committed post is never deleted or renamed, and its frontmatter stays but for the title.
Its text may be reworded under a dated `Reworded` line, without a number the committed post did not
have; a wrong statement is put right under a dated `Correction` line that names its source. A number
that such a line gives, read or worked out, may stand in the text too, and a pull request, commit or
link may be added as a source. `decisions:check` enforces both for figures; numbers in words, and
whether the source bears the figure out, are for the reader who compares. Every post follows one template (title that says what was found, "In
short", fixed sections), which `docs:meta` checks. Two closing lines say who wrote it, and as of which
day it describes our code.
**Dissent**: a frozen text cannot be made to look better after the fact; a reworded one can lose a
limit while every number stays, and no script sees that. It happened: in the first draft of the 100
rewordings of this day readers found lost limits, firmer titles and wrong corrections. So the first
version stays in Git, the line says so, and an agent that did not write the rewording compares it with
the first before it lands.
**Falsifier**: of ten landed posts compared with their first version again, one lost a limit, a lost arm or
a failed run; or a reader new to the repository cannot say after "In short" what was found.
**Owner**: Stark
