---
id: ff851189-4b5b-4c47-a58f-ffcf82f9bfa2
date: 2027-01-02
---
## 2027-01-02 — A switch keeps the Mac awake while an agent works

**Why**: the owner asked on 2027-01-01 for a switch that keeps the Mac awake only while an agent works, lets go by itself once the work or Atlas ends, and changes no system setting.
**Prior**: overturns "Atlas does not keep the Mac awake" in `docs/specs/2026-12-27-away-and-back.md`. Claude Code still holds the Mac itself while it works, so the switch adds the other agents. Of Codex Atlas then knew only that it runs; now it hears each turn of every agent it starts.
**Decision**: (1) One switch in Settings › General, off by default, on a Mac alone. (2) With it on and the Mac on power, Atlas holds `PreventUserIdleSystemSleep` while a turn in Atlas or a listed Claude Code session works. Waiting for the person, rest, failure and what Atlas cannot tell let the Mac sleep. (3) Each hold lasts 10 minutes at most and is renewed only by a look that saw work, every 30 seconds; macOS drops it when Atlas ends. (4) A turn said to run for 12 hours counts no more; the spec's 4 would cut off long runs left for a night. (5) The spec's pauses for Low Power Mode and heat are left out: a hold that fails for a reason the row does not name reads as broken. (6) The display may turn off and a closed lid still sleeps; the row says both.
**Dissent**: with Claude Code alone the switch changes next to nothing, and "only on power" may be read as a promise that nothing holds the Mac on battery, where Claude Code still does.
**Falsifier**: `pmset -g assertions` names Atlas a minute after the last agent came to rest, or 10 minutes after Atlas hung; or a Mac on power with the switch on sleeps for lack of use while an agent in Atlas works.
**Owner**: Stark
