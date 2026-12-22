---
title: A local model without a terminal
doc_type: idea
status: draft
area: agents
date: 2026-12-22
description: "Someone without a coding agent installs Ollama from its own page; Atlas notices it, fetches one fitting model on a press, and answers questions from the passages it found."
---

# A local model without a terminal

**In one minute.** Atlas does not build a model in and does not install Ollama. It sends the person to
Ollama's own download page, notices when Ollama runs, recommends one model for this computer, and asks
Ollama to fetch it on a press. Then the model does one job: it words an answer from passages that Atlas
found. **It can be built.** Whether a model that fits an ordinary laptop is good enough is not known, and
one evening can tell. Rough size: medium.

Ollama is a free program that runs language models on the person's own computer. A *model* here is one
file of several gigabytes that writes text.

## Person and moment

Someone opens a wiki or a customer folder in Atlas and has no coding agent, because they do not write
code or may not send the documents out. They ask a question, get eight passages, and must read all
eight. The owner asked for this on 2026-11-21 and again on 2026-12-22. Nobody was observed.

**This is not Atlas's core person**, who already hands work to Claude Code or Codex. For them it adds
little. That decides its place: one line under *Other ways*, never the first door.

## Problem

Atlas already talks to Ollama, LM Studio and llama.cpp. The way there is typed: when nothing answers, it
says to run `ollama serve`, and without a model, `ollama pull qwen3:8b` (`messages/en/agents.json:140-142`).
After all that, the Wiki still says: "A local model can only write wiki pages. Asking and checking need a
connected coding agent." (`messages/en/library.json:759`)

**Today** they read the passages themselves, or paste the documents into a chat page in the browser. The
second is what we compete with. It is easier, and it sends the documents away.

## Idea

1. **Get Ollama.** Beside a question's results stands one line: *Answer with a model on this computer*. It
   says what that takes: a program by Ollama, a download of 0.24 GB (the Mac file on 2026-12-22), then a
   model of 3 to 8 GB. The press opens Ollama's page in the browser. The person installs it.
2. **Atlas notices.** While that dialog is open, Atlas asks this computer's own address each time the
   person comes back to the window. Once Ollama answers, the next step stands there.
3. **One model, with the reason.** "This Mac has 16 GB of memory." Before the press: size, maker, licence,
   where it is kept, and that nothing from the folder is sent.
4. **Fetch on a press.** Ollama's local interface has a [pull request](https://docs.ollama.com/api/pull)
   that reports bytes done and total, and
   [resumes a stopped one](https://github.com/ollama/ollama/blob/main/docs/api.md). Atlas shows it as it
   shows its own downloads.
5. **The question that was waiting is answered.** Two to four sentences, each with the passage it rests on.

**The smallest version worth using** is all five steps with one job. For a person whose Ollama already
runs, steps 3 to 5 alone are useful and smaller, and
[the Wiki spec](../specs/2026-12-20-wiki-empty-stage-shows-the-model.md) already recommends that hookup as
its next slice. **Start there.**

**What holds from the plan of 2026-11-21** (on the local branch `docs/local-model-plan`):

- **Atlas chooses the evidence, the model only words it.** Every job gets a short text Atlas picked.
- **Its jobs, in its order:** an answer draft from found passages; the explanation of a period of changes,
  which works with a local model today; a plain summary of one page; a translation shown beside the
  original; a path on the map in words.
- **Never:** make, rename or relate concepts, approve, write to the folder, run tools, or read files the job
  did not hand it.
- One recommendation with its reason, no silent wait, a draft that looks like one, with the model's name.

**What no longer holds:** a model inside Atlas with its own engine and pinned files. Ollama brings the engine,
newer and larger models, and one copy shared with other programs. **What the person gives up:** one more
program on the computer, which starts at login and
[updates itself](https://docs.ollama.com/faq), and a model whose exact bytes Atlas did not choose.

## A first trial, 2026-12-22

On the owner's Mac, with models that were already there, nothing left the computer. Twelve questions, six in
Korean, on eight or fewer passages from our English guide. Eight had an answer in the passages, four did not.
One reader, ourselves, judged the answers.

| Model | 8 with an answer | 4 without one | Time per answer |
|---|---|---|---|
| qwen3:8b | 8 right, some stiff Korean | 3 refused, **1 made up** | 0.2 to 2 s |
| qwen3.5:9b | 8 right, two with sentences nobody asked for | 3 refused, **1 made up** | 1 to 4 s |
| gemma4:12b | 8 right | 3 refused, 1 talked around it | 2 to 4 s |

The first answer took 6 to 10 seconds, with the model being loaded.

- **The old plan's check is not enough.** It drops a sentence that names no passage or one that was not
  shown. Asked whether a deleted relation can be brought back, two models said yes and named a passage that
  does not say so. Both would pass. So the passage's own words must stand beside each sentence, and the
  screen must call it a draft.
- **This says nothing about an ordinary laptop.** The Mac has an M5 Pro and 64 GB. The two smaller models
  below were not there and were not fetched. A 4B model failed before as a *judge* of finished work
  (`19077fe5`), which is a harder job than wording.

## Which model

Sizes from Ollama's pages on 2026-12-22. The memory lines are ours and unmeasured.

| This computer | Candidate | Download | Licence |
|---|---|---|---|
| 8 GB | none until one passes. [qwen3.5:2b](https://huggingface.co/Qwen/Qwen3.5-2B) is meant by its maker for prototypes | 2.7 to 3.1 GB | Apache-2.0 |
| 16 GB | [qwen3.5:4b](https://huggingface.co/Qwen/Qwen3.5-4B) | 3.3 to 4.0 GB | Apache-2.0 |
| 24 GB and more | [qwen3.5:9b](https://ollama.com/library/qwen3.5) or [gemma4:12b](https://ollama.com/library/gemma4) | 6.6 to 7.6, 7.7 to 8.0 GB | Apache-2.0, both ([Gemma's card](https://gemma.ai/models/gemma-4/model-card/); Qwen's text comes with the installed model) |

Ollama's pages do not show a model's licence, so Atlas must name it from the maker's page. The makers do not
name Korean, though both claim many languages.

## What the rules and terms say

- **Installing.** `.claude/rules/surfaces.md` allows Atlas to install one kind of thing, a coding agent's
  tool, into its own folder at a pinned version. Ollama is none of that. Opening its page in the browser
  needs no new permission. That is a second reason for the owner's way.
- **The model needs a decision record.** Ollama downloads it, but Atlas's press causes it, so it needs its own
  line among the outbound transfers. Today's line for a local model server names only the person's own
  address. The hosts Ollama fetches from were not checked. The record must also say what replaces the pinned
  file check of `9e9ebc55`: Ollama checks each file against the list it fetched, and a name can point to a new
  file tomorrow.
- **Noticing Ollama.** Today the screen never asks a local address by itself, since every check is a line in
  the sent log (`local-runners.ts`). Asking while one dialog is open, after a press, should be part of
  the same record.
- **Cloud models.** Ollama also offers models on its own servers under similar names. Atlas refuses them
  today, and that must stay.
- **Ollama's terms.** The program is under the
  [MIT licence](https://github.com/ollama/ollama/blob/main/LICENSE). Its
  [terms](https://ollama.com/terms) (August 2026) also cover "software", ask for an age of 18, and forbid use
  "to develop competing products". They do not say how that applies to a program that talks to a local
  Ollama. We read it as allowed, since the interface is documented for that. A person should confirm it.
- **What Ollama sends.** Its [privacy page](https://ollama.com/privacy) (March 2026) says that prompts and
  answers stay on the computer, and that it may collect the app version, request counts and facts about model
  downloads. So the screen may say "your documents stay on this computer", never "nothing is sent".
- **Which computers.** [macOS 14](https://docs.ollama.com/macos) or newer, and
  [Windows 10 22H2](https://docs.ollama.com/windows) or newer, without administrator rights there.

## What is new

Many programs talk to Ollama, and we did not compare them. Fetching a model through its interface is not new
either. What would be ours is small: the person never meets the model as a thing to manage, and the evidence
is chosen, shown and checked by Atlas before a word is written.

## What would prove it wrong

- **The model that fits is not good enough.** Fetch qwen3.5:4b, 3 to 4 GB, on a Mac with 16 GB. Ask 30
  questions on a real folder, a third without an answer in it. If fewer than 90% of the sentences are
  supported by their passage, or it makes up more than one of the ten, stop, or offer it only from 24 GB.
  An evening, and nothing to build. **Do this first.**
- **The passages were enough.** Give five people ten questions, half with the draft and half with the passages
  alone. If the draft saves less than a third of the time, or they stop opening the passages and miss the
  made-up one, the search as it is today is better.
- **The way is still too long.** Watch five people without a terminal go from nothing to an answer. If fewer
  than four arrive within 15 minutes, not counting the download, a page in the browser wins.
- **There is nobody.** If none of the first ten people who install Atlas for a wiki or a customer folder lacks
  a coding agent, keep the hookup for people who already have Ollama and drop the rest.
