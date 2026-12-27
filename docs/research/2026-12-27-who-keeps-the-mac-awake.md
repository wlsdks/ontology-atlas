---
title: Who keeps the Mac awake while an agent works
doc_type: research
status: draft
area: agents
date: 2026-12-27
---

# Who keeps the Mac awake while an agent works

Does Atlas have to keep the Mac awake for its agents? On the one Mac that was read, no: Claude Code holds it awake
itself while it works and lets go while it waits. What did put that Mac to sleep was its lid, which no such hold stops (S1).

## Findings

**Read on the owner's Mac**, 2026-12-27, macOS 27.3, Claude Code 2.1.358, Codex 0.163.0. No setting was changed and no session file was opened.

| What was read | Result |
|---|---|
| `claude agents --json` beside the running programs, 4 times in 36 s, 4 sessions | both busy sessions had a child `caffeinate -i -t 300`; both waiting ones had none |
| The same, idle sessions and a command left in the background | not seen: none was idle, none was tried |
| The Mac's power log (`pmset -g log`), 2026-12-20 02:44 to 12-27 02:44 | no idle sleep. All sleep began with the lid closed on battery, on 2 days: 74 minutes on 12-21, 4 hours on 12-23 |
| The minute before each | 12-23, 18:04: a hold two minutes old, so something worked, on battery, and the Mac slept all the same. 12-21: no such hold |
| Codex | its own switch `prevent_idle_sleep` is there, marked experimental, and off |
| Absences of 10 minutes or more that the log proves, overlaps joined | 56 in 7 days, 15 of them over an hour. In 53 some `caffeinate` hold stood; in 46 one that had lasted a minute or more ended |
| Sessions by state, once | 2 waiting, for 55 and 62 hours; 2 busy; 0 idle |

- *Why no idle sleep:* this Mac's display is set never to turn off, and macOS itself holds the Mac awake while the display is on. For the last 63 of those hours a `caffeinate -dims`
  that the person had started kept both on besides. So the missing sleeps show nothing; the four readings do.
  So the log says nothing for a Mac with macOS's own settings. The readings of busy against waiting do not depend on that.
- *Why the absences are a lower bound, and the holds an upper one:* the log notes the last key or click about every 15 minutes;
  and a hold is any program's `caffeinate`, of which Claude Code's is only one.
- **It does so on battery too, as far as the log can tell.** On 12-23 the Mac ran on battery from 22:04, at 100%, until shortly before 00:35, at 14%. In that time 11 holds were given up after exactly
  4 minutes, which is how 2,465 of the week's 3,430 ended and fits a hold of 300 seconds renewed early. The log does not name who started them. So nobody can promise that a Mac on battery sleeps as the person set it while such an agent works.
  The same command was reported for 2.1.156 on another Mac, by a person who wants to switch it off; the issue was closed with no answer (S2).

**What macOS offers**, from the text Apple installs with Xcode's SDK 27.3 and with macOS. Apple's web pages are closed to agents here, so none was
read; the addresses below are for a person, and what stands here is from the headers. The words on `caffeinate` and `pmset` are from their manuals on the Mac.

| Need | Call | What Apple's text says, in short | Tried here |
|---|---|---|---|
| Hold the Mac awake | `IOPMAssertionCreateWithDescription`, type `kIOPMAssertPreventUserIdleSystemSleep` | stops sleep for lack of use only; the display may still turn off; lid, Apple menu, low battery and other reasons still put the Mac to sleep (S1) | taken without a question, given back within a second |
| Bound it | `kIOPMAssertionTimeoutKey` | an outer limit in seconds, after which macOS drops the hold by itself (S1) | not by Atlas; Claude Code's holds use it |
| The stronger type | `kIOPMAssertionTypePreventSystemSleep` | deprecated, not to be used (S1) | no |
| What the person sees | `pmset -g assertions` | lists each hold with its owner and name | the trial's name stood there; no other place was looked at |
| Power or battery | `IOPSGetTimeRemainingEstimate`, notice `kIOPSNotifyPowerSource` | the notice comes only when the source changes (S3) | read without a question |
| Low Power Mode, heat | `isLowPowerModeEnabled`, `thermalState` | each has a notice of its change (S4) | read without a question |
| Since the last key or click | `CGEventSourceSecondsSinceLastEventType` | seconds since any input (S5) | 0.01 ms a call. The terminal had the leave to watch input already, so it is not shown that Atlas needs none |

## What stays unproven

- Whether Claude Code holds a Mac that has macOS's own display and sleep settings, for a whole long turn, and while only a background command runs.
- Whether a Codex task on power is put to sleep there with its switch off. By Apple's text it would be.

## Sources

| Id | Source | Author, published | Read | Licence or terms | What we took | Words | Strength |
|---|---|---|---|---|---|---|---|
| S1 | [Power assertions, `IOPMLib.h` in MacOSX SDK 27.3](https://developer.apple.com/documentation/iokit) | Apple, undated | 2026-12-27, refused | Xcode's licence; ideas only | what a hold stops and does not stop; from the header on the Mac, the web page is refused to agents and was not opened | ours | asserted |
| S2 | [Issue 64522](https://github.com/anthropics/claude-code/issues/64522) | aaronphua-git, 2026-06-01 | 2026-12-27, full | no licence seen; ideas only | the same command on another Mac | ours | asserted |
| S3 | [Power sources, `IOPowerSources.h`, same SDK](https://developer.apple.com/documentation/iokit) | Apple, undated | 2026-12-27, refused | Xcode's licence; ideas only | when the power source tells of itself; from the header, as S1 | ours | asserted |
| S4 | [`NSProcessInfo.h`, same SDK](https://developer.apple.com/documentation/foundation) | Apple, undated | 2026-12-27, refused | Xcode's licence; ideas only | heat and Low Power Mode; from the header, as S1 | ours | asserted |
| S5 | [`CGEventSource.h`, same SDK](https://developer.apple.com/documentation/coregraphics) | Apple, undated | 2026-12-27, refused | Xcode's licence; ideas only | the time since the last input; from the header, as S1 | ours | asserted |
