---
title: May Atlas open the person's own Codex for a task
doc_type: research
status: current
area: agents
date: 2027-01-02
---

# May Atlas open the person's own Codex for a task

**Question.** A person has installed Codex and signed in to it. May Atlas open
that program in a terminal for a piece of work, and how may it name it?

**Answer.** Nothing we could read forbids it, and nothing we could read is a
permission. OpenAI's terms of use, usage policies and brand rules are closed to
our agents (S4), and no person has read them for us. Knowing that, the owner
let the choice go to `main` on 2027-01-02 under the conditions below. Nothing
here is legal advice.

## What we read

- Codex's source is open under Apache-2.0. That licence gives no right to
  OpenAI's names and marks beyond the customary way to say where a work comes
  from (S1). Atlas ships no part of Codex, so the licence is not what decides.
- Codex's own read-me recommends signing in with a ChatGPT plan (S2).
- Asked about forks and other apps that use that sign-in, an engineer of OpenAI
  called the terms and the licence permissive, said they were no lawyer, and
  advised legal advice for a product that is sold. Later questions about apps
  given to other people stood without an answer when we read them (S3).
- OpenAI's own kit for "Sign in with ChatGPT" says it is for developers of
  open-source apps that run on a person's own machine (S5). Atlas is open
  source and runs there, but uses no such sign-in of its own.
- Whether a local app may open the person's Codex was asked twice in Codex's
  repository and had no answer when we read it (S6).
- Another app doing the same is no permission either.

## What follows for Atlas (our inference)

1. Open only the program the person installed, on their press, as they would
   type it. Never read, keep or send its sign-in.
2. Pass no option that skips its approvals, its sandbox or its question about
   hooks, and offer no way round a limit of use.
3. Write the name "Codex" in text. Put its mark in no new place; the Work screen
   has a plain one.
4. Ask again before Atlas is sold, or runs an agent on a server.

## What stays unconfirmed

- Whether the terms say anything about another program that opens Codex, above
  all where they speak of automated use. A person reads S4.
- Whether the brand rules allow the name or the mark in a list of agents.
- Search results say that paid apps and apps on a server need OpenAI's approval
  to use a ChatGPT sign-in. We read no page of OpenAI that says so. Atlas uses
  no such sign-in: it stays inside Codex.

## Sources

| Id | Source | Author, published | Read | Licence or terms | What we took | Words | Strength |
|---|---|---|---|---|---|---|---|
| S1 | [Codex: licence](https://github.com/openai/codex/blob/main/LICENSE) | OpenAI, undated | 2027-01-02, part, api | Apache-2.0 | Section 6, on names and marks | ours | rule |
| S2 | [Codex: read-me](https://github.com/openai/codex/blob/main/README.md) | OpenAI, 2026-12-28 | 2027-01-02, part, api | Apache-2.0 | Signing in with a plan is the recommended way | ours | rule |
| S3 | [Codex discussion 8338](https://github.com/openai/codex/discussions/8338) | A user, 2025-12-19 | 2027-01-02, part, api | GitHub terms; facts only | An OpenAI engineer's answer, and questions up to 2026-08-27 left open | ours | asserted |
| S4 | [OpenAI terms of use](https://openai.com/policies/row-terms-of-use/) | OpenAI, undated | 2027-01-02, refused | Closed to automated reading | nothing | none | none |
| S5 | [Sign in with ChatGPT devkit: read-me](https://github.com/openai/sign-in-with-chatgpt-devkit) | OpenAI, undated | 2027-01-02, part, api | Repository's own; facts only | Whom the kit is for | ours | rule |
| S6 | [Codex issue 66660](https://github.com/openai/codex/issues/66660) and [discussion 48837](https://github.com/openai/codex/discussions/48837) | Users, undated | 2027-01-02, part, api | GitHub terms; facts only | The question, and that nobody had answered | ours | none |
