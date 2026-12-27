---
id: ba7997e3-01d5-4530-8655-7a461255d3be
date: 2026-12-27
---
## 2026-12-27 — Stopping the hand also runs when a full disk leaves no room for its line in the act log

**Why**: the hand presses in apps that hold real mail and real money. A Stop that is refused because the disk is full leaves it pressing at the moment the person wants it to end.
**Prior**: `40f6fe71-a959-49e9-9ca4-6afd5ce6b25f` gave this to `talk_stop` and said that no other act gets it. This adds `hand_stop`, for the same reason, and no other.
**Decision**: where the disk has no room, `hand_stop` tells the helper to start no further act, and its line follows once there is room. It only stops: no app is reached, nothing is sent or deleted. A log that another Atlas holds, or that cannot be locked, still refuses it, as every act. The strip in the conversation shows that it was stopped, and the answer to the press says that it has no line. An act of the hand itself is still not sent when its own line cannot be written.
**Dissent**: the act log is worth less for each act that may be missing from it, and ending Atlas stops the hand too.
**Falsifier**: a stop is found to have done more than stop; or an act of the hand goes out on a full disk without its line.
**Owner**: the lead, 2026-12-27
