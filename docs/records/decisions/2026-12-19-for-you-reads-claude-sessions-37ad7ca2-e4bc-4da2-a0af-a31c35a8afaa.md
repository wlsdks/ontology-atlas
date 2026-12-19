---
id: 37ad7ca2-e4bc-4da2-a0af-a31c35a8afaa
date: 2026-12-19
---
## 2026-12-19 — For you may read Claude Code's session list while it is visible

**Why**: a Claude Code session waiting for its person is the commonest wait,
and For you (`docs/specs/2026-12-19-for-you-tab.md`) exists to gather every
wait in one place; without it the tab shows only Atlas's own waits. The owner
answered the spec's question with yes on 2026-12-19.
**Prior**: widens the When of 929c2179 (Work status reads Claude Code's
session list with no network) and the fifth exception of
`.claude/rules/surface-exceptions-workshop.md`, which reads only while Work
status is visible. Its program, sandbox, denied network, fields, size and time
limits, session-list switch and the skip of hosted sessions (d3de3e43) stand.
**Decision**: the same read may also run while For you is visible, under every
condition the fifth exception sets; one read serves both screens and never two
at once. For you takes only a session's state, its worktree and how long it
has waited. The rule's When row changes with the build slice's code.
**Dissent**: a second screen reading the list makes it run more often, and a
person who turned Workshop off may not expect For you to read it; the
existing switch governs both.
**Falsifier**: a read while neither screen is visible, or with the switch off;
a field reaching For you beyond state, worktree and wait; any network attempt.
**Owner**: the repository owner, 2026-12-19 ("of course, I approve it all").
