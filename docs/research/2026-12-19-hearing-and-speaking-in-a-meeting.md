---
title: Hearing and speaking in a meeting
doc_type: research
status: current
area: agents
date: 2026-12-19
---

# Hearing and speaking in a meeting

**Question.** Can a desktop app hear a question in a meeting, answer it aloud and join as a participant,
with the sound staying on the person's computer?

**Answer.** Hearing and speaking Korean, yes on a Mac today; on Windows with a free program we have not
tried. Joining as a participant, no: each of the three large meeting services needs a server, a paid
go-between or an interface that is closing (S6, S7, S8).

It serves [the idea "Atlas in the meeting"](../ideas/atlas-in-the-meeting.md). "Ours" marks what we measured on
one Mac (M5 Pro, macOS 26.6) on 2026-12-19.

## Hearing Korean

- **Mac, ours.** Apple's built-in recogniser lists Korean, and the model was already installed. We let the Mac's
  own voice read ten questions into files, 1.8 to 4.9 seconds each, and gave the files back. 8 of 10 came
  back exactly, in 0.08 to 0.33 seconds each. Both faults were names of our project's own parts ("frontmatter
  parser", "Jev"). Handing over those names beforehand, as the system allows, changed nothing.
  This is the easiest case there is: one clean voice, whole sentences, no other sound.
- **Mixed speech.** A study of Korean and English mixed in one sentence finds most models weak at first, and
  better after training on made-up examples (S1). Meetings about code are full of such sentences.
- **Windows.** Microsoft's offline recogniser is marked experimental and not for released apps, and the page
  names no languages (S2). `whisper.cpp` runs on both systems (S14); not tried here.

## Speaking Korean

Windows reads text with the voices installed on it, each for one language (S3). This Mac offers nine Korean
voices (ours); it wrote a three-second sentence to a file in 0.8 seconds. `sherpa-onnx` is a free library for
both hearing and speaking (S15);
whether it has a good Korean voice was not checked. `piper1-gpl` is GPL-3.0: nothing may be taken from it (S16).

## Hearing the others

A Mac app can capture what other programs play from macOS 14.2 on, after the system has asked the person
(S4). Windows can capture everything the computer plays; the page describes no question to the person (S5).
Neither tells the people on the other end. Law on recording differs by place and was not studied.

## Joining as a participant

| Service | What it takes |
|---|---|
| Google Meet | Its live sound interface was a preview, and closes on 15 January 2027. Google points to its Meet REST API instead, and the uses it names are records, summaries and tasks (S6). |
| Teams | A program in Microsoft's language on Windows Server in Microsoft's cloud, reachable from the internet (S7). |
| Zoom | Since 2 March 2026 the person who allowed the app must be in the meeting. The app needs a server part, and some kinds a review by Zoom (S8). |
| All three | Paid services send a visible participant that can talk (S9). They hear the whole meeting. |

## Who answers in meetings already

- Google Meet: a private answer to the one who asks, from captions, their Google files and the web; Korean is
  listed (S10).
- Teams' Facilitator: in the chat, from the meeting and the web (S11).
- Otter: announced a voice agent that answers from a company's past meetings, first in Zoom (S12).
- Jarvis, a research agent that speaks up in a group by itself: reported to stay silent in 97% of the cases the
  group settled alone, and tried with 23 people. The summary gives no rate of wrong corrections (S13).
- `meetily`, free: writes meetings down and sums them up on the computer (S17).

## Not known

Real voices in a room; how long an agent takes to write the answer; anything on Windows; putting a spoken
answer into a video call, which probably needs a second, pretended microphone.

## Sources

| Id | Source | Author, published | Read | Licence or terms | What we took | Words | Strength |
|---|---|---|---|---|---|---|---|
| S1 | [HiKE](https://arxiv.org/abs/2509.24613) | Paik and others, 2026-01-13 | 2026-12-19, part | arXiv's own licence; ideas only | Models start weak at mixed Korean and English | ours | measured |
| S2 | [Windows AI speech recognition](https://learn.microsoft.com/en-us/windows/ai/apis/speech-recognition) | Microsoft, 2026-12-15 | 2026-12-19, part | no licence seen; facts only | Offline, experimental, languages not named | ours | rule |
| S3 | [Windows speech synthesis](https://learn.microsoft.com/en-us/uwp/api/windows.media.speechsynthesis.speechsynthesizer) | Microsoft, 2025-11-21 | 2026-12-19, part | no licence seen; facts only | Uses installed voices, one language each | ours | rule |
| S4 | [Capturing system audio](https://developer.apple.com/documentation/coreaudio/capturing-system-audio-with-core-audio-taps) | Apple, undated | 2026-12-19, part | all rights reserved; facts only | From macOS 14.2, with a question to the person | ours | rule |
| S5 | [Loopback recording](https://learn.microsoft.com/en-us/windows/win32/coreaudio/loopback-recording) | Microsoft, 2025-04-16 | 2026-12-19, part | no licence seen; facts only | An app can capture what Windows plays | ours | rule |
| S6 | [Google Meet release notes](https://developers.google.com/workspace/meet/release-notes) | Google, 2026-10-28 | 2026-12-19, part | no licence seen; facts only | The live interface closes on 15 Jan 2027 | ours | rule |
| S7 | [Teams media bots](https://learn.microsoft.com/en-us/microsoftteams/platform/bots/calls-and-meetings/requirements-considerations-application-hosted-media-bots) | Microsoft, 2026-07-22 | 2026-12-19, part | no licence seen; facts only | Windows Server in Azure, open to the internet | ours | rule |
| S8 | [Zoom on joining outside meetings](https://developers.zoom.us/blog/transition-to-obf-token-meetingsdk-apps/) | Zoom, undated | 2026-12-19, part | no licence seen; facts only | The allowing person must be present; a server part | ours | rule |
| S9 | [Telnyx Meeting](https://developers.telnyx.com/docs/meeting.md) | Telnyx, undated | 2026-12-19, part | no licence seen; facts only | One go-between that joins all three and speaks | ours | asserted |
| S10 | [Ask Gemini in Meet](https://support.google.com/meet/answer/16024610) | Google, undated | 2026-12-19, part | no licence seen; facts only | Private answers, sources, Korean | ours | rule |
| S11 | [Facilitator in Teams](https://techcommunity.microsoft.com/blog/microsoft365insiderblog/keep-meetings-focused-and-production-with-facilitator-in-teams/4456029) | Microsoft, 2025-10-27 | 2026-12-19, part | no licence seen; facts only | Answers in the chat from the meeting and the web | ours | asserted |
| S12 | [Otter's meeting agent](https://www.engadget.com/ai/otterais-meeting-agent-can-schedule-calls-and-write-emails-for-you-130048189.html) | Igor Bonifacic, 2025-03-25 | 2026-12-19, part | no licence seen; facts only | A voice agent over past meetings, Zoom first | ours | asserted |
| S13 | [Jarvis](https://arxiv.org/abs/2610.07506) | Oh and others, 2026-10-25 | 2026-12-19, part | CC BY 4.0 | Silent in 97% of settled cases; 23 people | ours | measured |
| S14 | [whisper.cpp](https://github.com/ggml-org/whisper.cpp) | ggml-org, undated | 2026-12-19, part, api | MIT | A free recogniser we could use | ours | rule |
| S15 | [sherpa-onnx](https://github.com/k2-fsa/sherpa-onnx) | k2-fsa, undated | 2026-12-19, part, api | Apache-2.0 | A free library for hearing and speaking | ours | rule |
| S16 | [piper1-gpl](https://github.com/OHF-Voice/piper1-gpl) | OHF-Voice, undated | 2026-12-19, part, api | GPL-3.0; nothing borrowed | That it is not for us | ours | rule |
| S17 | [meetily](https://github.com/Zackriya-Solutions/meetily) | Zackriya Solutions, undated | 2026-12-19, part | MIT | Writes down and sums up on the computer | ours | asserted |
