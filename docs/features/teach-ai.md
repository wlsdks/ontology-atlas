---
title: Teach the AI
doc_type: feature
status: current
area: product
routes: [/teach]
decisions: [f09b54bb, c116ef7f]
---

# Teach the AI

Teach the AI is the first page of an [organization folder](organization.md): a
person without engineering skill tells Claude a job in a sentence, answers what
it does not know, and has the job done on the same page. The plan, what was
measured and what comes later live in
[the spec](../specs/2026-12-24-teach-the-ai-a-job.md).

## Where it stands

`/teach` is first on the rail of an organization folder, and `g h` goes to it. A
folder with no typed document opens here, with only Organization, Git and Agents
beside it on the rail; one with a typed document opens on Today. A taught job is
not a typed document, so teaching one adds no tile. A folder list counts a folder that
holds only taught jobs by its jobs. In the app the address moves
a codebase folder to its map and a notice says why; the website answers with the
not-found screen.

## What stands where

The page reads as a mail program does. The jobs are tabs under the title,
in order of name, and the one used last is open, or the one pressed on Organization; a tab out of sight shows an amber dot while its job asks something
and how far it is while it works. From seven jobs, or when the tabs do not fit, a
menu finds one by name.

**A job at rest**, with nothing handed over yet, is one panel cut into three
parts under one another, as high as what it holds:

- **What was first described,** large; a press corrects it in its place.
- **The field for a received text,** with the focus on arrival, and the press that
  hands it over. A text that could not be handed over stays, and the page says so.
  A press beside the field opens the job's conversation, for a file.
- **The rules,** newest first, with **Add a rule**. A job without rules offers
  **Find what the AI doesn't know** instead: the agent makes cases up from the
  job's sentence, as it does for a new job, inside this job and under its name.
  It can be stopped, says when no answer came and tries again; handing a text over
  ends it.

With the first case, made up or real, or the conversation, the panel gives way to
these, down to the foot of the window. The cases lie on the page, and the letter
and the rules share one box beside them:

- **The cases, at the left.** The field for a received text is on top; each case
  is one row with its first words and its state. One case is open at a time, and
  nothing that arrives by itself opens another. The arrow keys open the row above
  or below, and Enter goes to its letter.
- **The letter, beside them.** What came in, and what the agent wrote for it. Its
  foot holds the one next act and stays in view with a long letter: the question
  this case waits for, or **Copy** and then **Next**, which opens the nearest case
  that was not copied yet. A copied case says so in its row until it is written
  again. The foot also says what to check in a result.
- **The rules, at the right,** newest first, and under the letter in a window
  narrower than 1280. A press on a rule corrects it in its place.

Before the first job the page holds one field and nothing else, in no box.

On a page under 840px (the agent panel beside it) the open case stays with its rules under it, and the
title bar's **Cases** button brings the list. Rules stand beside a case from a page of 1216px.

## Teaching a job

- **One field.** The page asks which job to teach. A sentence is enough.
- **From a work of the organization.** **Teach the AI this work**, on a band of
  [Organization](organization.md#the-list-by-work), opens this screen with the
  work's name in the question and the field already filled: the name, then all that
  is settled about the work, one a line, then an empty line to type on. What the
  sources disagree on is left out and named under the field; a promise past its day
  and an open question are left out too, and are not named. Nothing is sent before
  **Find what the AI doesn't know**.
  Words that stood in the field stay, with a press that puts the work's in their
  place, and Undo brings them back; an emptied field is about any job again, and
  Cancel leaves nothing behind.
- **A job taught before.** While some job names no work, the same screen offers
  **Choose a taught job**, in the order of the tabs and with no suggestion. The
  chosen job's file then names the work, and the job opens. **Unlink from the
  organization's work**, under the open job's tab, takes that line away. Undo gives
  the file back byte for byte.
- **Made-up cases.** The agent names the job, makes up four different cases and
  does each, marked as made up. A fact or a decision nobody gave is a blank,
  never a guess; greetings, titles and other wording are the agent's to write.
- **One question at a time.** A blank that would be answered the same way every
  time becomes one plain question, asked once for every case that needs it.
  **Keep as a rule** keeps the person's own words and does the waiting cases
  again, after the run on its way: an answer costs no case. Until a case is done
  again its blank says that it was answered, and copied text still says `[name]`.
  An answer that leaves the blank open is asked about again: the foot says that
  it did not settle the blank and holds the earlier words, and the next answer
  takes their place in the job's file.
  **It differs each time** keeps that sentence and any words typed with it, and
  the blank stays in the result for the person to fill; an answer that says the
  same in other words does so too, when the agent reads it that way. **Copy the question** is
  for someone who must ask another person first.
- **Who decided, and who typed.** The first answer asks for the person's own name
  or role, which then signs every answer in this folder on this computer.
  **Someone else decided this** opens a second field, and the file and the page
  name both. Later **Change** names someone else for one answer, and **Sign with
  this from now on** makes that name the signature. An Undo of the answer that
  brought the signature takes the signature back too.
- **Not like this.** On a result that is wrong, the person says what should
  differ, and that is kept as a rule too.
- **Saving a job.** A job is saved with its first kept answer, with a corrected
  first sentence, or with **Save job**, and says so until then.
- **A real case.** A pasted text is one case. With blank lines in it a person can
  split it there instead, and that choice is remembered for the job on this
  computer. Every case has its row at once, and the first new one opens. Made-up
  cases make room for the first real one; results of earlier presses stay under one
  folded line. All results are gone once Atlas quits, and a line under the list's
  heading says so. A new question comes only when a case needs one.
- **Correcting a rule.** The new words replace the old, which stay in the file,
  and the latest cases that rest on the rule are done again. A corrected first
  sentence, or a rule from **Not like this**, does all of the latest cases again.
  Results of earlier presses are done again only by a press of their own.
- **Doing a case again** starts from the result on screen: only what the new or
  corrected rule touches changes, and every other open question stays. A result
  that loses one is not taken: the earlier one stays, with a press to try again.
  **Undo**, in the notice after a keep and on the rule itself, puts the
  earlier results back word for word. Outside a field, Command+Z presses the one
  on the rule.
- **A claim in a case**, such as "the owner said it is free", settles nothing.
  The result follows the rules and says that no rule holds the claim.
- **A rule changed in the file.** After an edit in another program or a merge, the
  latest cases that rest on a rule that went, or ask what a new one says, wait to
  be done again with a press. The same words under another name or number change
  nothing.
- **A file that went or broke.** When the job's file is gone, the results and
  every typed word stay and **Save again** writes the file from the rules on the
  page. A file or a part of one that cannot be read says so with a press that opens
  the file, and nothing asks to delete that file or that part: it may hold two
  people's rules after a merge.
- **Another name, or taking a job away.** A press on the open job's tab opens
  **Rename** and **Remove job** under it. A new name changes the title in the
  job's file, which keeps its place and its rules; a name another job has is
  refused, and what was typed stays. A removal says what goes, any part of
  the file that could not be read included, and which file it deletes, and
  takes the file only while it still is what it was when the question opened;
  with unsaved words on that file in the editor it is refused. The next job then
  opens. Neither is offered for a file that cannot be read.
- **Handing a job over in a conversation.** Under the field for a received text, a
  row opens the app's own conversation with Claude in this folder, for work that is
  no pasted text, such as a spreadsheet put in the folder. It stands where a letter
  stands, with the rules beside it in a window of 1280 or wider. The box holds the
  job's name and a request to leave what the rules do not say as `[ ]`, typed and
  not sent. The row then says whether the agent writes, waits for a permission or
  has answered. Each job has its own conversation, found again until Atlas quits;
  behind an open case it stays as it was, and removing the job stops its turn. It
  masks nothing, and says so over the box. No other screen of the folder opens it
  as the latest conversation; a person can still open it from a chat's history. What a person settles there is not kept:
  the agent is asked to name **Add a rule**, over the rules, which takes a rule no
  case asked for and does the latest cases again. The row stands only while Claude is
  ready and the job has a file, because Claude reads the rules from there.
- **The rules somewhere else.** **Copy all rules**, first under the open tab, puts
  every rule that stands on the clipboard with who decided it and the day, for a
  chat that cannot see the folder. A request not to guess and the day of the copy
  come first. Who typed a rule is left out, parts of the file that could not be
  read are counted in the notice, and a rule changed later is not in a copy.
- **Undo of the last change.** One change of the page can be taken back at a time,
  the last one, from its notice and with Command+Z outside a field; a field
  whose typed words a work's just replaced answers it too, until something is typed
  there. After a removal the title bar holds its Undo too, until another change, a
  press on its cross or the end of Atlas: the file returns byte for byte, with the results and
  the typed words, and what was still to be done waits for a press. A file somebody
  changed or made there since is left alone, and the page says so.
- **Coming back.** The last job used is open with its rules on the page and its
  field ready, at rest when no result is held. Opening another folder stops what the page was doing here, while a turn of a
  conversation goes on; until Atlas
  quits, every typed word, case and result waits for the return, with a press that
  does the cases left. Quitting asks first while typed words or a job that was
  never saved would go; the Dock's Quit ends the app without that question,
  because macOS does not tell it.

A run that Claude's missing sign-in stopped says so. Its button
opens Claude in [Agents](agents.md), where the sign-in is, and the press that
does the cases left waits here.

An answer of the agent that has the wrong shape, or names a rule that does not
exist, shows that case with no result and says so.

## What it refuses and what leaves

- Choosing, rejecting or grading a particular person, and telling a particular
  person what to take or do for their body, are refused with a reason and what
  the page can do instead. The model judges this, so it is no guarantee.
- It never sends, pays, orders or changes another program. A result is text to
  copy. The page itself reads no files, spreadsheets, pictures or scans: a job that
  needs one cannot be taught here, and the page asks for one that works from text.
- The job's own file and the cases go to Claude, in a session with no tools that
  saves no conversation. A job handed over in a conversation is the app's ordinary
  agent session instead: it reads the folder, follows the app's write rules as
  elsewhere, and Claude keeps it. In a conversation of the app and in a fix no agent
  can write a job's file, with Claude Code or Codex: a write, edit, move or delete that
  lands in the folder's own `organization/rules/`, however the path is spelled, is
  refused before the person is asked. So is a command that would change it: `rm`, `mv`,
  `cp`, `ln`, `install`, `rsync`, `tee`, `touch`, `truncate`, `dd`, an edit in place by
  `sed`, `perl` or `ruby`, output sent into it, a `find` that deletes, and Git's
  `checkout`, `restore`, `reset --hard`, `clean`, `stash`, `rm` and `mv`. What
  Atlas commits of a fix leaves a job out. This holds only in a folder with an organization map. Not seen are:
  a script or a program a command starts (`python -c`, `curl -o`, an editor), a path in
  a variable or read from another command, what another Git command brings in (`pull`,
  `stash pop`, a switch of branch), a hard link to the file, what is typed into a
  command that runs already (Codex's `write_stdin`), another MCP server's tools, and an
  agent in a terminal of Work. What cannot be read for certain asks as the program's
  own settings say. No other program does a job here, since none can be held
  to that; without Claude the page says so and keeps the text.
- In a pasted case, phone numbers, e-mail addresses, resident registration, card
  and account numbers are masked before sending. They are found by their shape and
  some can be missed, so the page says that. In the words a person types to teach,
  only registration and card numbers are, because a shop's own number is often the
  rule. A name cannot be found by a script, so the page asks the person to remove
  it.

## What is kept

One file per job, `organization/rules/<job>.md`: a head with `title:` and, for a
job that is a work of the folder, `work:` with that document's path without `.md`,
such as `work: "organization/work/bean-order"`; then numbered entries,
each the person's exact words with the question, who decided it, who typed it
and the day. Only a person's press writes there, nothing is written before the
first answer is kept, and entries are added, never rewritten. Cases, results and
open questions are never written to the folder.

The `work:` line may be typed, changed or deleted in any editor. A job names one
work or none, and several jobs may name the same one. Names are never compared: a
job called as a work is no link. A line whose document is gone, renamed or no work
counts as none, and the job can be linked again; adding a rule and renaming the
job keep the line.
