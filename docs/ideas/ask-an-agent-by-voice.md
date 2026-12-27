---
title: Ask an agent by voice
doc_type: idea
status: draft
area: agents
date: 2026-12-27
description: "A person says what an agent should do in a Mac app, reads what was heard, and sends it with one press; the sound never leaves the Mac."
---

# Ask an agent by voice

**In one minute.** The owner wants to tell an agent aloud what to do on the Mac. They saw the drawings on
2026-12-27 and said the same day: later, but keep the plan. So this is wanted, and it waits. It comes after
two smaller things it stands on: the window that explains the macOS permission, and the button that switches
control of the Mac on and off at any time. Rough size: medium.

## Person and moment

Somebody who writes no code has an agent work in their Mac apps. Their hands are busy, or they are in
another app and do not want to open Atlas to type one sentence: "put milk and eggs on the shopping list".
The owner asked for it. Nobody was observed.

## Problem

Today they go to Atlas, find the conversation and type. The hand can work behind other windows, but asking
it still costs a visit.

What we compete with is macOS dictation in Atlas's own message box. It is free and already works. If the
visit to Atlas is not what bothers people, dictation is enough and this should not be built.

## Idea

The microphone sits on the small on/off control of the Mac hand, which is on the screen in every app.

1. **Speak.** A press on the microphone, or control-command-/, starts listening. Bars move with the real
   loudness, and the words appear as they are heard. Two seconds of silence, 60 seconds in all, or *Done
   talking* ends it.
2. **Read and send.** *Send this?* shows the sentence in a field that can be corrected, and the conversation
   it goes to, which can be changed. *Say it again* and *Send* stand beside it.
3. **It starts.** The panel closes, and the control says what the agent does, as for a typed request.

**Rules that hold whatever the design becomes**

- It listens only after a press. No wake word, and nothing listens in the background.
- Nothing is sent without the person's own press on *Send*. This is also the guard against a video or a
  colleague in the room.
- A voice never answers a question of an agent, never allows an app and never switches control on. Those
  stay presses. "Stop" is also a press: a word that is misheard must not be the only way to stop.
- Sound is not kept and does not leave the Mac. If a language can only be heard by sending it away, Atlas
  says that it cannot listen in that language and sends nothing.
- *Off* on the control ends listening too.
- The microphone is asked for by Atlas the first time it is pressed, never at the start.

**States beside the three:** nothing was heard; the microphone is off in macOS, with a button to its page;
macOS has not downloaded the language yet; no conversation is open, so the sentence starts a new one;
control is off, so there is no microphone to press.

**Words on the screen:** Listening / Sound stays on this Mac / Done talking / Send this? / to {conversation} /
Say it again / Send / Didn't hear anything / The microphone is off in macOS / macOS has not downloaded this
language yet.

**The drawing** is on the owner's Mac, outside Git: `.claude/local/mac-hand-control/4-voice.png`, sizes in
`5-build-sheet.png`. The panel is 360 wide and stands 8 above the control. Atlas draws it, not the helper, so
it works when the helper hangs.

**The smallest version worth using** is all three steps, in Korean and English, into the conversation used
last. Choosing another conversation can follow.

## What we know

- **This Mac can hear Korean by itself.** Asked on 2026-12-27 on macOS 27.3, the recogniser built into macOS
  reports that Korean and English can be heard without sending sound. Its newer recogniser lists Korean,
  English, Japanese and Chinese, with only Korean installed. The older one reports no such ability for
  Japanese and Chinese here, because their files are not on this Mac. How well it hears a real voice
  with a real microphone was **not** tried.
- **It is quick, and names are its weak spot.** Our [earlier study](../research/2026-12-19-hearing-and-speaking-in-a-meeting.md)
  gave it ten Korean questions read out by the Mac's own voice: 8 came back exactly, in 0.08 to 0.33 seconds each,
  and both faults were names of our own parts. Handing over the names beforehand changed nothing. That was the
  easiest case there is, so step 2, reading and correcting, is not a luxury.
- No new library is needed on the Mac, so there is no licence question there. Other systems were not looked at;
  the Mac hand does not exist on them either.

## What is new

- **Claude Code** has [voice dictation](https://code.claude.com/docs/en/voice-dictation) (read 2026-12-27): hold or
  tap a key and speak into its prompt; Korean is on its list. The page says the recording is sent to Anthropic's
  servers and that nothing is processed locally, and it works in its own prompt.
- Ours would differ in three ways: it is reachable from any app, the sound stays on the Mac, and it works for
  every agent that has the hand.
- A spoken assistant that acts at once, without showing what it heard, is quicker. We do not follow it: the hand
  presses real buttons, and a wrong sentence would be carried out.

## What would prove it wrong

Run these before any screen is built. Each can end the idea.

1. **Does it hear well enough?** Thirty requests the owner would really make, half with an English name in them,
   spoken once with the Mac's own microphone, in a quiet room and with music. *Fails* if more than 6 of 30 need
   a correction that changes what would be done. Costs an hour, a small program and the microphone permission,
   for which the owner is asked first.
2. **Is it quicker than what is there?** Ten requests by macOS dictation in Atlas's message box and ten by the
   small program with *Send*, timed from the wish to the start. *Fails* if ours saves less than three seconds.
3. **Is it used?** After a first version: two weeks on the owner's Mac, counted by the owner. *Fails* under five
   spoken requests a week; then it goes.

## When it is taken up again

Both must be in main first: the guide for the macOS permission and the on/off control, because the microphone
sits on that control. Then test 1, then a spec. Open for the owner at that moment: whether two seconds of silence is
right for people who think while they speak, and whether *Send* may also be a key.
