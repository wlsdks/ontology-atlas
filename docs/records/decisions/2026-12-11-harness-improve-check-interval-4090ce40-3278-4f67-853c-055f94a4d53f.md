---
id: 4090ce40-3278-4f67-853c-055f94a4d53f
date: 2026-12-11
---
## 2026-12-11 — The person chooses how often Harness Improve checks, every 1 to 24 hours, 6 by default

**Why**: The owner, 2026-12-11, wants the check cadence in their hands rather than fixed near once a day. A check still needs a new finished session and an idle Mac, and costs seconds when it runs. Spec: `docs/specs/2026-11-27-harness-self-improvement.md`.
**Prior**: Extends `a5248290`, replacing its "20 h after the last check" with the person's interval; everything else in it stands.
**Decision**: The interval is 1, 3, 6, 9, 12 or 24 hours, 6 unless changed, per app, chosen in a popover in Improve's header and stored as a preference. A changed interval applies from the next look. The 24-hour deadline after which load is ignored counts from when a check fell due.
**Dissent**: A 1-hour interval on a busy Mac starts more checks; each still reads only changed files.
**Falsifier**: A check that starts sooner than the chosen interval, or under load before it has been due 24 hours.
**Owner**: Stark (2026-12-11, relayed by the lead)
