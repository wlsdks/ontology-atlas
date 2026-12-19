---
repeated_fixes_schema: repeated-fixes/v1
title: "Atlas says the wrong thing about whether a coding agent is signed in and ready"
fixes:
  - "be86c2aa947a722f4020346292b98e01787434b9"
  - "a3e95893111b54d178b512cce12a97a55bac5bea"
  - "28c54290a9a0d057b92e882741e0255c5cbecc5e"
  - "e5d0e83a03529d3b0d2a063f8a45232ce23f13f3"
  - "a94bf11172f2599ee42bc4c0b072095140611386"
  - "cff164a1560125f6384aa54fecfd04a0091aeb08"
---
## What went wrong
Before a coding agent can work, Atlas checks that it is there and signed in. Again and again the answer was wrong. People who were signed in were told to sign in again. A request for the first map was never sent, because Atlas believed that no agent was ready. A Codex user was told to repair something that only Claude Code has.

It stops people at the first step. It is in Agent connector setup, the Agent environment doctor and the In-app coding agent session.

## Why nothing stopped it
Each agent keeps its sign-in in its own place and form, and Atlas often judged all of them by the rules for one. "Not checked yet" was also treated as "no".

The tests use an invented agent that answers clearly. They did not have an expired sign-in, a second profile, a deleted starting folder or an answer that comes late. Five of the six repairs added such a case; the one to the agent check added none. Only a real agent with a real account shows the next surprise, and I found no automatic check that uses one.

## Each time
- be86c2aa947a722f4020346292b98e01787434b9 A Codex user whose sign-in failed was given repair steps that work only for Claude Code.
- a3e95893111b54d178b512cce12a97a55bac5bea The agent check judged Codex by Claude Code's files, so its rows stayed red and the repair button did nothing.
- 28c54290a9a0d057b92e882741e0255c5cbecc5e When the folder that Atlas was started from had been deleted, signed-in people were told to sign in.
- e5d0e83a03529d3b0d2a063f8a45232ce23f13f3 Atlas copied a sign-in that had run out weeks ago and overlooked the one in the person's own profile.
- a94bf11172f2599ee42bc4c0b072095140611386 The first-map request was never sent, because "sign-in not checked" was taken for "no agent is ready".
- cff164a1560125f6384aa54fecfd04a0091aeb08 For a moment the empty Wiki said that no coding agent was connected, although one was.
