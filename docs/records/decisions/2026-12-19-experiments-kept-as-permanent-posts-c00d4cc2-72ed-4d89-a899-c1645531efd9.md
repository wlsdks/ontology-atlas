---
id: c00d4cc2-72ed-4d89-a899-c1645531efd9
date: 2026-12-19
---
## 2026-12-19 — Every experiment is kept as a permanent post in docs/experiments

**Why**: the owner asked (2026-12-19) that every experiment be kept as a post
in `docs/` so agents and the Harness tab can improve from accumulated data;
the day's experiments lived only in transcripts and pull request bodies.
**Prior**: overturns for experiments the `AGENTS.md` rule "Write no other
plans, retrospectives, handoffs or notes", set in 6b280e2d1f (2026-10-09) and
narrowed for specs in 207f22c260 (2026-11-19) with no record.
`decisions:find retrospectives notes scratch` finds none; its nearest hit,
2026-08-29 "Deterministic scratch receipts…", stands. The rule stands for all
other notes; records stay immutable.
**Decision**: a measured test of a name, agent, formation, gate, harness or
product change gets one post in `docs/experiments/` with aggregation
frontmatter; `pnpm experiments:list` prints it as JSON. A committed post is
never deleted, renamed or rewritten, only given an appended dated `Follow-up`
line (`decisions:check` enforces it). The `tech-writer` writes posts, last.
**Dissent**: the rule existed because stale notes mislead agents; the same
day's audit found ~79 overturned decisions unmarked. Posts add such text;
`status: historical` and follow-up lines only reduce the risk.
**Falsifier**: within 60 days an agent acts on a post a later post overturned,
or no Harness view, brief, decision or spec has read a post.
**Owner**: Stark
