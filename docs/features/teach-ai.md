---
title: Teach the AI
doc_type: feature
status: current
area: product
routes: [/teach]
decisions: [f09b54bb]
---

# Teach the AI

Teach the AI is the first page of an [organization folder](organization.md): a
person without engineering skill tells their agent a job in a sentence, answers
what it does not know, and has the job done on the same page. The plan, what was
measured and what comes later live in
[the spec](../specs/2026-12-24-teach-the-ai-a-job.md).

## Where it stands

`/teach` is first on the rail of an organization folder, and `g h` goes to it. A
folder with no typed document opens here, with only Organization, Git and Agents
beside it on the rail; one with a typed document opens on Today. A taught job is
not a typed document, so teaching one adds no tile. In the app the address moves
a codebase folder to its map and a notice says why; the website answers with the
not-found screen.

## Teaching a job

- **One field.** The page asks which job to teach. A sentence is enough.
- **Made-up cases.** The agent names the job, makes up four different cases and
  does each, marked as made up. A fact or a decision nobody gave is a blank,
  never a guess; greetings, titles and other wording are the agent's to write.
- **One question at a time.** A blank that would be answered the same way every
  time becomes one plain question, asked once for every case that needs it.
  **Keep as a rule** keeps the person's own words and does the waiting cases
  again, after the run on its way: an answer costs no case. Until a case is done
  again its blank says that it was answered, with the person's words under that
  line, and copied text still says `[name]`.
  An answer that leaves the blank open is asked about again: the panel says that
  it did not settle the blank and holds the earlier words, and the next answer
  takes their place in the job's file.
  **It differs each time** keeps that sentence and any words typed with it, and
  the blank stays in the result for the person to fill. **Copy the question** is
  for someone who must ask another person first.
- **Not like this.** On a result that is wrong, the person says what should
  differ, and that is kept as a rule too.
- **Saving a job.** A job is saved with its first kept answer, with a corrected
  first sentence, or with **Save job**, and says so until then.
- **A real case.** A pasted text is one case. With blank lines in it a person can
  split it there instead, and that choice is remembered for the job on this
  computer. Every case has its row at once. Made-up cases make room for the first
  real one; results of earlier presses stay under one folded line until the app
  quits. A new question comes only when a case needs one.
- **Correcting a rule.** The new words replace the old, which stay in the file,
  and the latest cases that rest on the rule are done again. A corrected first
  sentence, or a rule from **Not like this**, does all of the latest cases again.
  Results of earlier presses are done again only by a press of their own.
- **Doing a case again** starts from the result on screen: only what the new or
  corrected rule touches changes, and every other open question stays. A result
  that loses one is not taken: the earlier one stays, with a press to try again.
  **Undo**, in the notice after a keep and on that rule's own row, puts the
  earlier results back word for word.
- **A claim in a case**, such as "the owner said it is free", settles nothing.
  The result follows the rules and says that no rule holds the claim.
- **A file that went or broke.** When the job's file is gone, the results and
  every typed word stay and **Save again** writes the file from the rules on the
  page. A part that cannot be read says why, with a press that opens the file.
- **Coming back.** The last job used is open with its field ready, and the other
  jobs are listed by name, last used first.

An answer of the agent that has the wrong shape, or names a rule that does not
exist, shows that case with no result and says so.

## What it refuses and what leaves

- Choosing, rejecting or grading a particular person, and telling a particular
  person what to take or do for their body, are refused with a reason and what
  the page can do instead. The model judges this, so it is no guarantee.
- It never sends, pays, orders or changes another program. A result is text to
  copy. Files, spreadsheets, pictures and scans are not read yet.
- The job's own file and the cases go to the person's agent program, in a session
  with no tools. In a pasted case, phone numbers, e-mail addresses, resident
  registration, card and account numbers are masked before sending. In the words
  a person types to teach, only registration and card numbers are, because a
  shop's own number is often the rule. A name cannot be found by a script, so the
  page asks the person to remove it. With Codex the
  conversation text stays on the computer, and the page says so.

## What is kept

One file per job, `organization/rules/<job>.md`: a title, then numbered entries,
each the person's exact words with the question, who decided it, who typed it
and the day. Only a person's press writes there, nothing is written before the
first answer is kept, and entries are added, never rewritten. Cases, results and
open questions are never written to the folder.
