---
id: be40f8a7-11c0-419e-945d-649c1be56e2a
date: 2026-12-27
---
## 2026-12-27 — Turning Mac control off, and Stop, run whatever is wrong with the act log

**Why**: the switch is what a person reaches for when an agent does something in their apps they do not want. Refused because Atlas cannot write its own log, it leaves the agent pressing.
**Prior**: `ba7997e3-01d5-4530-8655-7a461255d3be` let `hand_stop` run without its line on a full disk only, and kept it refused where another Atlas holds the log or it cannot be locked. This overturns that limit, and adds `hand_turn_off`, which does the same for every conversation.
**Decision**: these two run after any failure to write the log, one that another Atlas holds included. The line follows if it can be written right after; else the answer says it is unrecorded. They declare it by `NEEDS_NO_LOG`, which no other act has: the acts of `ONLY_TAKES_AWAY` still run for want of space alone. That it is off may not be kept either: it then holds until Atlas ends, and the Mac apps tab says so. `hand_turn_on` and `hand_go_on` are refused without their line.
**Dissent**: the act log is worth less for each act that may be missing from it, and two Atlases may each act on their own agents.
**Falsifier**: Off or Stop is found to have done more than stop and keep out; or an agent's call reaches the helper while it is off; or it is turned on by anything but a press of the person.
**Owner**: the lead's briefs for the on/off control, 2026-12-27
