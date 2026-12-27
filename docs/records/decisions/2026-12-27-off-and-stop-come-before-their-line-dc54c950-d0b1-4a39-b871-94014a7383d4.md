---
id: dc54c950-d0b1-4a39-b871-94014a7383d4
date: 2026-12-27
---
## 2026-12-27 — Off and Stop of the Mac hand stop what runs before their line in the act log

**Why**: a disk that hangs is no failure to write, so be40f8a7 did not cover it: in a test of 2026-12-27, Off said "off" for 1.5 s while the helper had not been told to stop, and an act already there could still go out.
**Prior**: `be40f8a7-11c0-419e-945d-649c1be56e2a` lets Off and Stop of the hand run where the log cannot be written. Every other act writes its line first, and still does.
**Decision**: a press of `hand_turn_off` or `hand_stop` stops what runs before the disk is asked for anything (`STOPS_FIRST`). The act then writes its line and does the whole once more. Only an act that `NEEDS_NO_LOG` may declare it, and the source rules name the two.
**Dissent**: if Atlas crashes between the stop and the line, the log does not tell of that stop.
**Falsifier**: a third act asks for it, or the early half is found to do more than stop, refuse or withdraw.
**Owner**: the lead, after the review of the control on the screen, 2026-12-27
