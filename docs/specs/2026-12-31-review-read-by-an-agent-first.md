---
title: "Review read by an agent first"
doc_type: spec
status: current
area: product
date: 2026-12-31
decisions: [aa8a4f06-c5df-4c00-94cc-246f6c71a12d]
---

# Review read by an agent first

**One sentence.** Press in Review, and an agent reads the next ten descriptions whose code moved; you are left with the ones that are wrong, each with
the words that would replace them, and the ones it could not tell.

## The person and the moment

Somebody opens Review a week after agents changed the code. It asks 53 questions, one a page, and does not say which of them
matter. They answer three and close it, and the map goes stale. This repository's own map held 53 such questions on 2026-12-30.

## What the owner chose

On 2026-12-31, from three drawn forms: the list on the left, the document and the changed code on the right, with the agent's answer over them.
After a trial, three changes to it: **Correct it like this** is not the primary button; a second agent reads each correction, and where it doubts one
the reason stands in the place of the button; the heap of what was marked is called **Nothing wrong after this change**, not **Still right**.

## What happens

1. **Before.** A card over the list says how many wait, which agent reads and that the descriptions and the changed code go to the service it is
   connected to. It is offered from three questions on; fewer a person answers sooner. After a hand-over that was cut short
   it is offered from one on, and says why the last one ended.
2. **While it reads.** One press reads up to ten concepts and stops. The card then says how many were read and how many are left, and the next ten
   take another press. The person may go on answering, leave and come back, or stop it; a card tells the end elsewhere.
   A concept the agent answered is not sent again, and one that got no answer goes behind those no run took.
3. **After.** The questions stand in heaps: no longer right, cannot tell, then what no agent read. The tab counts all of them.
4. **Nothing wrong after this change** is folded under them. Each opens with the agent's reason over its document, what was not checked, and
   **Undo, I will look**, which makes it a question again. It stays a week. The page draws what
   changed in the code from the commits and the source folder its run recorded, so it shows what the agent read. Once the mark is merged there is no
   Undo, and the page says so.

## What an answer may do

| The agent says | Atlas writes by itself | On the person's press |
|---|---|---|
| accurate | one `evidence_checked` line, committed | Undo |
| outdated, with words | nothing | the words the person sees, or their own, with the mark in one commit |
| outdated, without words | nothing | the correction by an agent, as before |
| cannot tell | nothing | the usual answers |

- A replacement counts only where its passage stands exactly once in the body, is a sentence and not a heading, a table or a fence; three a concept.
- **The second agent** gets the old and the new words and the file names, never the first one's reason. It is asked to find the case that makes a claim
  false. "Holds" gives the button; a doubt gives its reason; no answer says that there was no second check. One doubted or unchecked replacement
  withholds the button for every replacement of that document, and its words are drawn grey instead of green.
- Words a person types in place of a proposal stay with the question until they are saved or answered another way.
- The turns are read-only: no tool that writes, no shell. The key `evidence_checked` stays refused to every tool.

## Where it is committed

On a working branch as before: on it. With the remote's default branch checked out: on the local branch `atlas/recheck`, whose commits are made from
the objects of the repository, with no checkout, no index and no hook. The files on disk do not change.

- Each commit there names every document it answered and the text of it at `HEAD`. An answer stands exactly as long as `HEAD` has that text,
  on every branch that has it.
- **What an answer covers** is told by a commit, not by its date: the answer's own while it waits there, and once it is on the checked-out branch the
  commit its `evidence_checked:` line names, for a document nobody edited since. A mark that a merge brought in beside a later edit counts too. A cited file that is not at `HEAD` as it was in that commit asks again,
  also after a squash, a rebase or a merge, whose commit is younger than code nobody read. The vault's own Markdown does not count here.
- **A document with a correction that waits there** is not marked over, nor one whose words a person changed there. When its code changes again the
  question returns, says that a correction waits for its merge, and takes an answer once that is in.
- **When the default branch changes a document whose correction waits,** the next commit there brings the correction to the new text, and to the new name
  of a moved document. A corrected line goes only where that line stood once before and stands once now under the same heading. Where both changed the same sentence, or the
  document is gone, the default branch's stands and the correction is left out: the foot of the list names the document, until it is answered again or
  written anew on the default branch. The commit that left it out says so in its message, with the text the default branch had. A correction the
  default branch once held in full is not named, whatever became of the document since.
- **A correction outlives the commit that brought it.** After Git cleaned that commit away the words still wait for the merge, but nothing tells which
  code they were read against, so the question returns.
- **Commits taken off the default branch,** by a reset or an amend, do not stay in the branch: its next commit starts from the default branch again and
  names the answers it keeps.
- The default branch is the one `origin/HEAD` names, else `main` or `master` on `origin`.
- The branch is not written to where a commit on it is not Atlas's or a checkout has it open, the person's own too. The page says which, and what to do.
- At the foot of the list stands how many documents were answered there, and **Draft a merge request**: a request drafted in the map's conversation, which the
  person reads and sends. It says to follow the repository's own way, and to open a pull request where that is the way.

## What it was measured on

A trial of 20 replayed past changes and 20 questions open that day, before the second agent existed, with the marks fixed first:

| Mark | Opus | Sonnet |
|---|---|---|
| Of 20 replayed changes that did make a description wrong, called accurate: at most 1 | 1 | 1 |
| The passage found once: at least 95 % | 45 of 45 | 42 of 42 |
| A false statement in a correction: at most 5 % | 3 of 45 (7 %) | 9 of 42 (21 %) |
| Right as written: at least 80 % | 41 of 45 (91 %) | 32 of 42 (76 %) |

The false statements mostly said more than the code does ("always", "every"). That is why the second agent exists. Its effect is measured on
questions not used here, by the same marks, before anybody calls the 5 % met.

The second trial, with both agents (Opus) and 38 questions, 7 of them on concepts of the first trial with another change, judged blind by a third
reading ([`the post`](../experiments/2026-12-31-a-second-agent-held-back-every-false-correction.md)):

| | |
|---|---|
| Read as outdated, accurate | 28, 10 |
| Corrections the second agent passed | 27, of which 27 right |
| Corrections it doubted | 10, of which 4 false and 6 right |
| Offered with the button, one doubt withholding a whole document | 22, all right; withheld 15, of which 11 right |
| Called accurate, though the judge found a sentence outdated | 3 of 10 |
| Cost of both agents | $13.69, 36 cents a concept, $6.58 of it the second agent |

So the page withholds 11 of the 33 right corrections (33 %, over the trial's mark of 25 %): a person reads them grey, with the doubt over them, and
may take the words over by hand. Offering the undoubted ones of such a document alone would leave its question open; it waits for use to show the need. 27 of 27 is few: a true rate of up to
about 10 % false would still show none that often, one time in twenty. The accurate ones stay the weaker half, which is why their heap claims only
that this change made nothing wrong, and why each can be opened.

## Known limits

- By dates alone, as before: the code of a connected folder in another repository, what an agent hears from the MCP server, and a check whose commit this
  computer does not have, as after another person's rebase.
- A correction brought to a new text of a document that mixes line endings gives all its lines the Windows one.
- A read made while a commit lands may miss the answers aside once; the next read has them.
- A word written with an ideographic variation selector, as some Japanese names are, is refused in a correction.
- A left-out correction is named no more after its document is marked, also where that mark is taken back.
- Corrected words that were left out can be read again only in the earlier commits of `atlas/recheck`.
- An answer below the newest 4,096 commits of the branch counts as none.

## Left out

- Accepting several corrections at once. Each is a sentence somebody will rely on.
- A push, a pull request opened by Atlas, or a merge of `atlas/recheck`.
- Another agent than Claude Code: the read-only turn exists for it alone.
- Reading by itself, without a press. The nightly recheck in Automations stays what does that. A recheck allowed before this change asks once more, since
  it now also runs on the default branch.
- A question that was taken back ("Undo, I will look") and then lost its commit to a squash merge is not asked again.
- The line of code that proves each replacement, and the names of the documents being read.

## Revisions

- 2026-12-31: first version, with the build.
- 2026-12-31: after four reviews and the second trial: answers are compared by commit, a waiting correction is not marked over, no Undo after the merge,
  one doubt withholds the button of the whole document, and a recheck allowed earlier asks again.
- 2026-12-31: after an independent review of the code: a check is compared by its commit also once it is merged; a waiting correction follows its document
  through edits and a rename; commits taken off the default branch leave the branch; `main` or `master` stands in where `origin/HEAD` is not recorded;
  a correction read back from the folder is held to the same rules as a new one.
- 2026-12-31: after the second review: a corrected line that stands twice is not guessed at, a correction that finds no place is named on the page, one
  outlives its commit, a merge that joins two changes of a document leaves its question open, and a hidden selector character is refused.
- 2026-12-31: after the third review and a walk in the built app: lines that came and went are not taken for changed ones, nor one that moved under another heading, a left-out correction is told
  while the default branch has the text it was left out of, also with nothing else to merge, one that was merged is never told, and a passage in a
  block of code is refused at the press too.
- 2027-01-02: one press reads one run of up to ten, where it read on until nothing waited. The owner asked for a press before each batch, so that
  what goes to the agent's service is what a person just pressed for. Of 53 questions that is six presses.
