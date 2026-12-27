---
id: be40f8a7-11c0-419e-945d-649c1be56e2a
date: 2026-12-27
---
## 2026-12-27 — Turning Mac control off also runs when a full disk leaves no room for its line in the act log

**Why**: the switch is what a person reaches for when an agent does something in their apps they do not want. An Off that is refused because the disk is full leaves the agent pressing.
**Prior**: `ba7997e3-01d5-4530-8655-7a461255d3be` gave this to `hand_stop`, for one conversation, and to no other act of the hand. This adds `hand_turn_off`, which does the same for every conversation, and no other.
**Decision**: where the disk has no room, `hand_turn_off` stops every agent in the Mac apps and lets none in, and its line follows once there is room. It only takes away. That it is off may then not be kept either: it holds until Atlas ends, and the Mac apps tab says that it may be on after that. `hand_turn_on` is refused without its line, as every act that gives something is. A log that another Atlas holds still refuses both.
**Dissent**: the act log is worth less for each act that may be missing from it, and Stop reaches the conversation in sight already.
**Falsifier**: Off is found to have done more than stop and keep out; or an agent's call reaches the helper while it is off; or it is turned on by anything but a press of the person.
**Owner**: the lead's brief for the on/off control, 2026-12-27
