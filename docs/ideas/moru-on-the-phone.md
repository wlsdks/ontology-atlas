---
title: Moru on the phone
doc_type: idea
status: draft
area: agents
date: 2026-12-26
description: "Away from the Mac, a person learns that an agent waits, reads the whole question and answers it once, without an Atlas server."
---

# Moru on the phone

**In one minute.** The owner's wish: a phone app that connects to Moru. The first use is small: something waits, here is the whole
question, answer it. The hard part is reaching a Mac at home, and being told, without a server of ours.

## Person and moment

Someone who left the Mac while agents work, and comes back to find one that stopped after two minutes. Nobody was observed.

## Problem

An agent that waits loses the whole time away. To check first: Claude Code's own remote control from Claude's phone app
([what is known, and the trial that is left](../research/2027-01-02-talking-to-claude-code-in-atlas-from-a-phone.md)). That is the thing to
beat. As far as we know it shows one agent's talk, not all that waits, nor the place in the product.

## Idea

First: learn that something waits, read all of it, answer once. Second: what ended. Third: a short message to Moru. Not the map, not code.

- **The Mac must be awake**, as the menu bar plan keeps it on power. Asleep, the phone says when it last heard, never "nothing waits".
- **A way to the Mac without an Atlas server:** pairing on the same Wi-Fi, or the person's own private network. A relay of ours would be
  Layer 2 and must keep all six trust promises.
- **Notices:** a push to an iPhone app needs a sender that holds our key, which is a server. The one way found without it is a web page
  the person adds to the Home Screen, to which their own computer sends the push. Nobody here has built it yet
  ([research](../research/2026-12-26-how-a-phone-joins-an-agent-on-the-computer.md)).

## What is new

Every agent in one list, with its place on the map, and no account of ours.

## What would prove it wrong

True before building: what [the spec](../specs/2026-12-26-moru-lives-in-atlas.md) wants in Rust is there; questions were answered from Needs you
for some weeks without a wrong allow; a lost phone can be cut off in one press. Then a plain page on the person's own Wi-Fi, for two weeks:
used on fewer than 3 days, the idea is dropped.

## The owner's two limits, 2026-12-26

- The phone runs no AI and Atlas pays for none. What needs AI is done by the person's own Claude Code on their computer.
- Neither the phone app nor Moru is a personal assistant. The ontology a person sees and corrects is the product; Moru is the agent that knows it and works on it.
