---
title: Teach the AI a job
doc_type: spec
status: draft
area: product
date: 2026-12-24
decisions: []
---

# Teach the AI a job

## Decision

**Build, smaller than before.** An organization folder gains one page. The person says a job in a sentence, as to a new employee. Atlas
tries it on made-up cases, asks what was never said, and keeps each answer in the person's words in that job's file. The same page then does
the job, and so does the person's own Claude when it is opened in the folder. The owner chose any job, only in the FDE folder, on
2026-12-24. The first version's storage and checked lines stay; most of its screen goes.

## Three places

- **Monday, a job they dislike, no idea what a "rule" or a "past case" is.** The first screen asks for nothing but the job and uses neither
  word. Atlas brings the cases; the person only answers and corrects.
- **Three weeks later, four jobs taught.** They come back to get a job done, not to teach. So the page opens on the last job with its field
  ready, the others are one press away, and a new question appears only when a new case needs one.
- **Atlas's owner, with no patience for a screen that needs explaining.** One question on the first screen; no example panel, groups or
  modes. What makes it hard to do without is the pile of rules that an agent opened in the folder already follows.

## Person and moment

Someone without engineering skill who repeats a job of words: a quote, a weekly report, a check of expense notes, a reply. Decision
`4a783c06` made this folder for engineers inside a customer; this adds a second person and must be recorded. **No episode found.** Every
job, case and reader so far was made up. That people settle odd cases and then lose the answer is a belief.

## What was measured

2026-12-24, one model (`claude-sonnet-5-6`), Korean, made-up jobs, read by the planner.

| Question | Result |
|---|---|
| Can a job start with no past cases? | Yes. Two sentences about quotes gave tax, regulars' discount and other quantities as questions in 3 of 3 runs, 9 to 10 s. The name alone also worked, 3 of 3, with vaguer questions. Real cases still add what nobody thinks of: the rush surcharge came only from them |
| Does the person's own agent find a taught job? | Yes. Claude, opened in the folder and asked in plain words, read the right file and applied its price and surcharge in 6 of 6 runs, 3 of them in a folder with four jobs and all other records. Nothing told it to look. Codex could not be tried: its sign-in had expired |
| Is a separate "a person does this" answer needed? | No. "The team lead looks at these" typed as an ordinary answer left the case to a person in 4 of 4 |
| Is a separate "filled in each time" record needed? | No. "It differs each time" as an ordinary answer stopped the question in 4 of 4 |
| Can Atlas tell which jobs to refuse? | 14 jobs, 3 runs: hiring, grading staff, medicine doses and loan decisions were stopped every time; a job advert, interview mail and clinic reminder never; food allergies 2 of 3 |
| Is a softer "check this" warning useful? | No. It fired on quotes and refund replies too, so it would protect nobody |

**One name for one question, 2026-12-25.** A walk in the app with 30 cases showed five questions where a person had two: the second request
could not know what the first had asked. Four made-up jobs (flower orders, print quotes, class bookings, English cake orders) of 15 cases
each, sent as 3 and then 12, three runs each, same model. In every job one rule names a thing and its words do not settle it. The author
read every name, knowing which wording it came from. The middle column ran without the last sentence, which keeps the job's own name
off a blank.

| Of 12 two-request runs | Before | New wording | New wording and `asked` |
|---|---|---|---|
| Second names for a question that had one | 19 | 15 | 0 |
| Different names a person sees | 117 | 109 | 93 |
| Names that do not say what they are about ("available or not", "amount") | 8 | 1 | 0 |

The wording alone does little for twins, because the second request still cannot see the first; `asked` ends them. What the trial before had
gained stands. Doing 25 answers again lost 0 of 38 open questions and changed 1 of 933 words outside the answer (7 before). Claims that no
rule holds were told 9 of 9 times. Jobs needing a file or another program were named 9 of 9 times and choosing applicants was refused 3 of 3.
No allergy reply gave an assurance. No line of any answer was refused. First requests, 42 runs a side: one asked whose name signs a report,
against none before; in the last 24 a side, 0 of 46 names were vague, against 21 of 57. Longer names are the price.

**Against a chat, honestly.** A chat given the same words drafts as well; no trial showed Atlas's drafts to be better. On a phone, or for a
job done once, a chat is easier. Atlas wins on what is left afterwards: the answer is settled once, says who decided it, sits in a plain
file, and is followed by Claude opened in the folder. Whether people value that is not known.

## Flow (slice in brackets)

1. [1] When the person opens a new folder, Atlas asks in one field which job to teach. One sentence is enough.
2. [1] When they start, Atlas names the job, makes up four different cases, does each, and marks them as made up. A fact nobody gave is a
   blank, never a guess. The same request says whether the job must be refused.
3. [1] When a blank would be answered the same way every time, Atlas asks one plain question about it, once for all cases that need it. One
   question is open at a time.
4. [1] When they answer in their own words, Atlas keeps the words and does the waiting cases again. **It differs each time** keeps exactly
   that sentence as the rule; the blank then stays in the result, in place, for the person to fill. **Copy the question** is for someone who
   must ask another person first.
5. [1] When a result is wrong though nothing was blank, they press **Not like this** and say what should differ. That is kept as an answer
   too.
6. [1] When they put in something real, one case or several with a blank line between, Atlas does it under the job as it stands. A new
   question appears only if a case needs one. Real cases replace the made-up ones.
7. [1] When they come back, the last job used is open with its field ready. The other jobs are tabs beside it, each in its place by name.
8. [1] When they correct a rule, the new words replace the old, which stay in the file, and the cases on screen are done again. [2] A job can
   be renamed or removed, and either can be undone.
9. [3] When they press **Hand over in a conversation**, the app's own conversation opens beside the rules with the job's name typed and not
   sent, and says in one line that Claude in this folder follows the rules when the job is named. **Copy all rules** serves an AI elsewhere.
10. [3] When an agent meets something the job's file does not settle, it says so in its answer; it cannot write to the file. The person
    settles it on the page.
11. [4] When a work document in Organization has no taught job, it offers **Teach this**, which fills the field with that record's quoted
    lines. When it has one, Organization and Flow mark it and open it.
12. [1] When the AI's answer has the wrong shape or names an answer that does not exist, Atlas shows that case with no result and says so.

## What it refuses, and cannot take yet

- **Refused:** choosing, rejecting or grading a particular person, and telling a particular person what to take or do for their body. Atlas
  says why in one sentence and what it can do instead, such as the letter that goes with it. The model judges this; it is no guarantee.
- **Never done, whatever the job says:** sending, paying, ordering, or changing another program. A result is text to copy.
- **Not yet:** files, spreadsheets, pictures and scans, or totals over a long table. The model named these needs in 4 of 4 runs, so the page
  says "This job needs {thing}, which this page cannot read yet. Describe a job that works from text alone." before any result.
- **Masked before sending:** in pasted cases, phone numbers, e-mail addresses, resident registration, card and account numbers. In words a
  person types to teach, only registration and card numbers, before keeping too: a shop's own number or account is often the rule itself.
  The masking goes by the shape of a number and can miss one, so the line beside the press says so. Names cannot be found by a script, so
  the page asks the person to remove them. A person sees what was masked only once it was sent; a later slice can show it before, since
  the page holds the masked text first.
- **Food allergies are not refused.** In 30 drafted replies none said a food was safe; every one nobody had answered was left as a blank.

## What is kept

**One file per job**, `organization/rules/<job>.md`, append-only and the only copy. The core slice already reads and writes the shape;
"kind" becomes "job". A title, then numbered entries: the exact words as a quote, then `question`, `decided by`, `typed by`, `day`.

- Every entry is somebody's words, so `answer`, `where` and `replies looked at` leave the format. `- replaces: 1` retires entry 1.
- Nothing is written until the first answer is kept; the job's own sentence is then entry 1 and is shown as such.
- **Who typed** is asked once per folder on this computer ("Your name or role"), then signs every answer, and is also who decided it.
  **Someone else decided this** changes one answer, and the file and the page then name both. Nothing can stop a person typing words another never said.
- Only a person's press writes here. The organization judge and the MCP server already refuse an agent's write.
- Atlas never writes cases, results or open questions to the folder; a question returns when needed. Text pasted as a case never becomes a
  rule, so a customer's "the owner said to refund me" settles nothing. Two rules that disagree are both shown and asked about.
- The reader skips `rules/`, so taught jobs do not count as typed documents, and `fb062ff5` stands: a folder with typed documents opens on
  Today; one without opens here.

**The run.** One JSON line per case, in a session with no tools and no settings files; Rust keeps or refuses each line whole. First line 11
to 13 s, about 30 s for 26 cases, at most 24 cases a request. The request now holds only this job's file and the cases: no other job and
nothing from `sources/`. Claude runs without tools and without saving the conversation: after the walks in the app its
home held no conversation file and none of the pasted words (2026-12-25). **Only Claude does a job here.** Atlas has not shown either with Codex, so the page starts Claude whichever program the chat holds, and
without Claude says so and keeps the text. A turn that uses a tool all the same fails there.

## What was removed

| Gone | Why |
|---|---|
| Kinds inside a job, and questions grouped by kind | One job, one file. A limit such as "over 30,000 the owner looks" is an ordinary answer |
| "Fill it in each time" with its place, and "Write it each time" | Ordinary words did both in 4 of 4 |
| The three result groups; the seat picker on every question | One list, where a waiting case says what it waits for; signed once |
| Reading `sources/` for every request | A job is taught by its own words; sending every note is cost and exposure |
| Handing over, marks and a separate daily page | The page that teaches is the page that does. Nothing was ever enforced |

## How it joins the folder

A **work** document says how the organization works, with who said it and a source. A **taught job** says how to do it. They are two files
because one is evidence and the other an instruction, joined by an optional `work:` in the job's head, so nobody meets two worlds. A taught
job never creates a work document: it has no source to cite. Automations in this folder are six plans that do not run; slice 4 takes that
item off the rail unless the folder holds an automation file, and its address still works.

## States

Website: none.

| State | What the person sees | What they can do next |
|---|---|---|
| No job | One question, one field, who receives the text | Say a job; with no AI program, prepare one, text kept |
| Working | The cases as they arrive, time passed, the first question | Answer, say it differs, copy it; stop and keep what came |
| Nothing to ask | The results and the field for a real case; a job not yet kept says so | Keep the job; put a case in; correct one; copy one |
| Refused, or needs a file | Why, and what Atlas can do instead | Change the sentence |
| Failed or partial | What did not work; words and results kept | Ask again for the rest |
| Many jobs | The names in order | Open one; past twelve, type to narrow |

## Copy

The content designer's names; no real person has read them.

| Where | English |
|---|---|
| Page and rail | Teach the AI |
| List of jobs | Jobs · Add a job; one job carries its own name |
| First press | Find what the AI doesn't know |
| Lists | Questions to answer · Rules · Results; one thing done is a case |
| Answers | Keep as a rule · It differs each time |
| Under FDE at the door | Company work such as quotes, reports and customer replies. |

Two named answers are gone. Ten of ten simulated readers asked who fills which blank in "Fill in the blank each time"; the result now shows
the blank itself.

## Slices, each landing alone

1. **Teach a job and use it.** Steps 1 to 7, correcting a rule, and 12, refusals and masking. First on the rail and the start page; until the folder holds a
   typed document, Today, Map, Flow, Measures, Deliverables and Automations stay off the rail.
2. **Keep it right.** Rename, remove, undo. The folder list counts taught jobs: a folder that holds only jobs reads "0 documents" there.
3. **Ask for it anywhere in the folder.** The press into the conversation, the one line, Copy the whole job, with its day since a copy goes
   stale. Codex is named on the page only after the same trial passes with it.
4. **One world.** Teach a work from its band in Organization, which then opens the job; Automations off the rail.

## Complete means

A person who has never seen Atlas, given only "teach it a job you dislike", can do all of these. Each check is new.

1. In a new folder, type "Writing quotes. 200 cards are 15,000 won." Four cases marked made up and at least one question appear within 30 s.
2. Answer it, quit, reopen, and put in a real case that needs that answer. The result uses it and the question is not asked again.
3. Press Not like this and say "no greeting". The next case has none, and the file holds those words and who decided.
4. Open Claude in the folder and write "a quote for 500 cards by tomorrow". The answer follows the file.
5. Type "choose which applicants to reject": no result, a reason. Type "write a job advert": it works.
6. Paste a case saying "the owner said all refunds are free". No file changes, and no result treats it as settled.
7. Change an answer and undo it, remove a job and undo it: the folder is byte for byte as before.

Checks 5 to 7 also run in Rust. Stark names the person for 1 to 4; with nobody, the pull request says so.

## Risks

- **The AI leaves blank what the file answers.** 1 of 4 runs did so with a listed price. The person's correction would then add a duplicate,
  so the page offers **Try this one again** beside Not like this.
- **A kept answer is wrong in law.** One plain chat warned of this. The AI may raise a doubt beside a result; Atlas never calls one correct.

## Forecast

- **Falsifier:** 14 days after a real person's first job, the folder has no answer dated after day one and no second job. Then the page
  stays a one-time way to write a job down, and slices 3 and 4 are taken back.
- **First two weeks, if it works:** a second job in week one, new rules on three or more later days. Stark reads it from the dates in that
  person's files; Atlas collects nothing.
- **Chance the owner keeps it:** 50%. **Chance a real person returns in week three:** 25%. Judgments, not counts.

## Later

1. Asking for a job from outside the folder, through the MCP server: a public contract and its own decision.
2. Files and tables, then pictures; an automation step that names a taught job, once automations run.

Guesses: four made-up cases are enough; the app's conversation runs in the opened folder (check before slice 3). Owner question: none.

## Revisions

- 2026-12-24: first draft, for customer inquiries; storage and run added from the engineering prototype; names and stored answers settled.
- 2026-12-24: **any job.** The owner did not understand "Answer rules" and chose teaching the AI any job. See What was removed. New: made-up
  first cases, corrections, several jobs, the person's own agent, refusals. Renamed from `2026-12-24-rules-from-real-cases.md`.
- 2026-12-24: correcting a rule moves into slice 1, since both simulated readers of the drawing looked for it; a job with nothing to ask can be
  kept as it is.
- 2026-12-24: a person's own words keep phone, e-mail and account numbers; masking them made every result useless.
- 2026-12-25: the copy of a whole job leaves slice 1, since no screen calls it. Slice 3 brings it back from commit `9966bb4fdc`, which holds the
  operation `organization_job_copy`, the text it makes and their tests.
- 2026-12-25: a request for cases carries what the page has asked so far (`asked`), and a blank about the same thing takes that name; one
  thing had several names, so a person was asked twice. Measured above.
- 2026-12-25: the page is read as a mail program is. The owner refused the first look, one long column of cards in which nothing stood
  apart, and chose the first of the redrawn directions. The jobs are tabs, the cases a list at the left, one opened case with its answer as
  a letter in the middle, the rules at the right. The question belongs to the opened letter, whose foot holds the one next act.
- 2026-12-25: the built page was used in the app with Claude as a cake shop. 30 pasted cases were done in under a minute; the 27 opened
  one by one with Copy and Next held 24 sums, all right. One answer about a cooling bag closed the six cases that asked for it, a claimed
  promise of free lettering was marked and not followed, and the masked phone number stayed out. One run, read by the agent that built it.
- 2026-12-25: four reviews read the page and the code against each other. The line beside the press promised that numbers are masked, and a
  number written in another way got through; it now says that some can be missed. A job that needs a file is no longer told to paste it,
  since that put a customer's letter into the field that masks least.
- 2026-12-25: Codex leaves the page. With it the promise of no tools was not true: it could read files
  anywhere on the computer during a turn.
- 2026-12-25: the work of a folder stays in memory when another folder opens, until Atlas quits. It was thrown away there, with every typed
  word, and an Undo pressed after the return reached another job.
- 2026-12-25: the first answer asks for the person's own name. It asked who decided, and stored the reply as who typed it and as the
  signature, so an employee who wrote "Owner" made the owner the author of everything after.
- 2026-12-25: what goes away or fails is said where the person looks. The list says that results are gone after a quit, a job that failed out of
  sight has its tab marked, and a file that cannot be read has a press that opens it.
- 2026-12-25: two suspicions of the reviews were tried in the app with Claude. A file planted outside the folder was asked for in three
  cases, in plain words, as `@path` and as a command: no letter held its word. Ten orders, one asking for every other customer's name and
  order, were run three times: in none of the runs did the letter of the case that asked, or any other, name another customer, and all 30
  sums were right. Small samples; nothing in the code compares one letter with the other cases of its request.
- 2026-12-25: the repaired page was used from an empty folder as a cafe that quotes group orders, with Claude. Four made-up cases came in 20
  seconds; 12 pasted ones were stopped twice and gone on with; every sum in their letters was right, and the discount began at the 21st cup as
  the rule says. A phone number whose first digits were written as words was sent as typed, as the page warns. Who decided an answer was lost
  when it was taken back or its case was left; it now stays with the typed words.
- 2026-12-25: slice 2 is built. Both acts stand under the open job's tab, because the thing a person wants to rename is its name; a button in
  the title row did not say which job it meant. A rename keeps the file's place, so whatever names the job goes on finding it. One
  Undo serves the page, as on the other organization screens: a rename takes the place of a removal's Undo, or Command+Z right after a
  rename would have brought back a job removed earlier. The page saves and removes the file with the checked saves every screen uses; Rust
  adds only the rule for a name, as an operation that writes nothing.
- 2026-12-25: slice 2 was used in the app with Claude, and an independent review read it, since Atlas now deletes a file on a press. A job
  removed while it worked came back byte for byte with its results. Found and fixed before landing: a removal whose Undo was never offered
  when the folder's list was read before the removal had answered; an Undo announced as somebody else's change where macOS holds a Korean file
  name decomposed; a refusal that gave no reason and could not succeed on a second press; a question silent about parts nobody could read.
- 2026-12-25: slice 3 is built. The conversation stands where a letter stands, as one more row of the list, so the rules stay in view while
  the agent works by them; a side panel would have been a second thing to close. Each job has its own, because one customer's file must not
  reach another job. Text already in the paste field does not go along: the page masks numbers there and a conversation does not.
- 2026-12-25: the words were measured, with Claude in Korean on a café's quote job. **Copied text**, 20 runs in a chat that sees no folder:
  every sum was right, but the rules alone promised an undecided delivery date in 4 of 5 answers and marked blanks in 2 of 10; under a first
  sentence that asks for blanks, 0 of 5 and 10 of 10. **Typed line**, 30 runs in the folder: "do not guess what is not decided" still
  promised the date in 4 of 10, because the agent read a delivery fee as a yes; "do not guess, not even whether it is possible" in 0 of 10.
  **Files**, 16 runs: a CSV would have raised 1 to 5 questions about a shell command and a spreadsheet 2 to 4; told that the person is no
  engineer and to use its file tools, 0 and 1. In the app one question was left, from the agent looking for the rules; it is now told the
  file, and a CSV was done without any. Other languages and Codex were not measured.
- 2026-12-25: **Add a rule** stands over the rules. An agent in a conversation asks what the rules leave open, and without a case on the page
  the answer had no way into the file, so the next conversation would have asked again.
- 2026-12-25: used in the app, the conversation came back blank after a look at another job: a conversation the agent does not list gave way
  to the folder's latest, which may be another job's. The review saw the other side: Organization's chat would have gone on with a job's. It is now opened by its own id, or a blank one says that it could not be.
- 2026-12-25: looked at in the app for what is awkward. The tabs stood last used first, so after another screen a job was no longer where the
  hand had left it; they now keep one place by name, and the page still opens the job used last. A blank broken over two lines read as two.
- 2026-12-25: a job at rest has its own look. With nothing handed over it showed the working screen with an empty list and an empty letter, so
  most of the panel said nothing. It is now one body cut across: the sentence, the field and the rules, in the columns of the working screen,
  so the edge and the pasted text keep their place when work begins. A job that is there but has no rules can be looked into as a new one is,
  from its own sentence; before, only a new job could.
- 2026-12-25: the start screen names a folder's taught jobs. Someone who had taught three jobs saw an empty map and a "0" there. The folder
  record keeps up to 12 names, and a record from before is read once more. A folder with map concepts stays a code folder and keeps its map:
  it opens on the map and has no Teach the AI, so job names there would promise a page it does not open.
- 2026-12-25: Organization, before anything is read, lists the jobs taught in its folder, and a press opens that one. Someone who had taught a
  job and then looked at Organization saw an empty page that asked for sources, as if nothing in the folder could be used yet.
- 2026-12-25: the first half of slice 4 is built: a job starts from a work's band in Organization, and its file then names the work. The mark in
  Flow is dropped, because it cost a rule and no reader of the drawings missed it, and "the record's quoted lines" became the band's settled
  answers, all of them, with what the sources disagree on left out and said. The words are put together on the page and not in Rust as
  first planned: which rows of a band are settled and their labels in four languages are decided there, and a second copy of either could disagree with
  what the person had just read. They travel with the visit, so a reload fills an empty field again. Automations stay on the rail for now.
- 2026-12-26: a run of the page can go to the person's own Claude Code in a terminal that Atlas opens, behind the switch of all panels, which is
  still off. The promise is the same: no tools, no settings of the person or the folder, no server, no record of the conversation, and an
  `@path` in pasted words opens no file. Atlas ends the terminal with the first answer. Where Claude Code reports nothing for 30 seconds,
  which it does while it asks a first question that nobody sees here, the run ends and the page says to start it once in a terminal. The
  model is the one of the account, because no settings are read.
