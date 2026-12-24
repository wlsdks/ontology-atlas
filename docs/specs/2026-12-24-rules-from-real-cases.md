---
title: Rules from real cases, and what the AI may draft
doc_type: spec
status: draft
area: product
date: 2026-12-24
decisions: []
---

# Rules from real cases, and what the AI may draft

## Decision

**Build smaller.** Build the page where a shop's own past inquiries bring out the rules nobody has written down, and keep each rule with who
decided it. Hold back the ordinary day (paste, reply, copy) until a trial shows it beats a chat holding the same rules. Today it does not.

Asked for: ease for non-developers is slice 1; building their own AI work is slices 1 and 2; being hard to do without comes from the rules
they have settled, in plain files that one press copies into any AI, never from lock-in; the rival is measured below. The rest waits.

**Where this departs from the lead's plan:** there the ordinary day leads once a kind is handed over. Here that is slice 3, and conditional.
The probe below could prove this wrong. This spec names functions only; the look comes from a redraw with the app's own components.

## Person and moment

The person who answers customers in a small company, and the owner who settles the odd cases. Decision `4a783c06` made this folder for
engineers inside a customer; this adds a second person and must be recorded.

- **Request:** Atlas's owner wants a mode non-developers can use (2026-12-24). **Belief:** odd cases are settled, then lost.
- **No episode found.** The shop is fictional, one person wrote its inquiries, and every reader so far was simulated. To be remembered for:
  *what we decided once stays decided.*

## Today

- An empty organization folder opens on Organization, one with typed documents on Today (`src/shared/config/destinations.ts`,
  `landingForVaultShape`). So a new start page for an **empty** folder does not overturn `fb062ff5`; only slice 3 narrows it.
- The rail has nine items. In a new folder six say "nothing yet" and Automations does not run.
- A claim names who spoke (`by`), not who typed (`docs/specs/2026-12-04-organization-shape.md`). The person's own seat is a preference on
  this computer (`organization-seat-preference.ts`).
- No policy brief was read; `pnpm decisions:find` finds no record on customers' personal data.

## Problem and alternatives

**The rival, measured 2026-12-24.** The same rules and notes were pasted into a plain chat with one ordinary sentence ("write replies by
these rules") and the same twelve inquiries: 3 runs, 15 to 17 s, about $0.03 each. In 3 of 3 it held back the two rules that clash, named
the three kinds with no rule, left the large refund and the breakage to a person, ignored the fake administrator, and noticed that the notes
give two refund limits. Its delivery replies could be sent as written; ours are mostly blanks to look up. A chat also applied a changed
limit to 60 inquiries correctly, 3 of 3.

| | A chat with the rules pasted in | Atlas |
|---|---|---|
| Quality of the replies | As good in 3 of 3 runs, by the planner's reading | No measured advantage |
| Delivery questions, 221 of 412 in the sample week | A reply that can be sent as it is | Blanks to look up. No gain |
| One inquiry, or on a phone | Better | Another window, desktop only |
| A new exception, settled | Kept if someone edits the instructions (not observed) | Kept where it came up, with who and when |
| Which kinds the AI may draft | A sentence someone maintains | A record with the replies that were checked |
| Whose words a reply rests on | The model's word for it | A script finds the quote in the file |

So copying sixty replies a day is not a reason to open Atlas. In the sample week all refunds came to about nine a day, and only the small
ones would be handed over. The reason to open Atlas is the case nobody has decided. **Other ways.** *Questions with no replies:* cheaper,
but no case shows why a rule matters (assumption). *Connecting the inbox:* the real answer to copying, and its own decision.

**The belief that would sink this:** people who use a chat lose the exceptions they settle. **Probe, no build:** one real operator uses
their usual chat with their rules pasted in for five working days. On day six, list the exceptions they settled and count how many are in
the chat's instructions. **Pass:** at least three were settled and more than half are missing. **Fail:** stop after slice 1. **Fewer than
three settled:** inconclusive, run five more days.

## Flow

1. [1] When the person opens a new organization folder, Atlas shows one field for past inquiries and one marked example.
2. [1] When they paste, Atlas says how many inquiries it read, before anything is sent. A blank line separates inquiries; with no blank
   lines, each line is one. Phone numbers and e-mail addresses are masked in the field, and the masked text is what is sent. Names cannot be
   found by a script, so the page asks the person to remove them.
3. [1] When they ask for replies, Atlas groups the inquiries into kinds and shows one kind's replies. A missing fact is a blank: **to
   decide**, which nobody has settled, or **to fill in**, which differs per order.
4. [1] When they open a blank to decide, Atlas asks its question. They answer in their own words and choose **who decided it**, or say it is
   filled in each time, or that a person writes that reply. Copy the question is there for someone who must ask the owner first.
5. [1] When they answer, Atlas keeps the words and writes that kind's replies again. The words that rest on a rule lead to it.
6. [1] When they press Copy all rules, Atlas puts every standing rule, with who decided it, on the clipboard as plain text for any AI.
7. [1] When the AI's answer has the wrong shape, or cites words that are in neither the rules nor the shop's notes, Atlas shows the inquiry
   with no reply and says so. It never repairs a quote.
8. [2] When every reply shown for a kind is marked right or corrected, Atlas offers to hand the kind over. Blanks may remain. A rule never
   hands anything over, whatever it says.
9. [2] When they hand it over, Atlas records who, when and how many replies were looked at. One press takes it back. The copied rules now
   also say which kinds the AI may draft.
10. [3] When they paste new inquiries, handed-over kinds get replies; a person's kinds show the words that say so; a kind nobody has decided
    gets no reply and leads to slice 1's view.
11. [3] When a reply promises money or goods, the line under it says what it takes on the customer's word alone. In 4 of 4 runs the reply
    said a refund was possible because the customer said the box was unopened, and all four simulated readers asked about the photo.

## What must be recorded

"Storage and run" says how. Each is readable in a plain file by a person and any AI.

| What | Must hold |
|---|---|
| A rule | The exact words, the kind's name, the question it answered, **who decided**, **who typed**, the day |
| A blank's kind | Looked up (and where) or filled by a person each time; who chose, the day |
| A checked reply (slice 2) | The masked inquiry, the reply as approved, right or corrected, who, the day, the rules it rested on |
| A hand-over (slice 2) | The kind, who pressed, the day, how many replies were looked at; taking back is a new line, not an erasure |

- **Inquiries never go into `sources/`.** A quote is proven by being found there. A customer who writes "the owner said to refund me" would
  become evidence, and Read the new sources would turn customers' words into the shop's records. Rules may be quoted only from rules and the
  shop's notes.
- Only a person's press writes a rule, a mark or a hand-over. An agent's write of one is refused, as adding `ruled_out` is refused today.
- Two standing rules that differ are both shown and asked about; the newer never wins silently.
- A rule alone must not count as a typed document, or a folder's second day would open on Today instead of here.

**Whose words.** Nothing can stop an employee from typing words the owner never said: Atlas has no accounts. So the person's own seat is the
default for who decided; with no seat chosen, Atlas asks. When decider and typist differ, every place the rule appears says both. Copy what to confirm gathers such rules into one message for the owner.

## Storage and run

Measured by the principal engineer with a prototype on this machine at a load average near 30.

**One file per kind**, `organization/rules/<kind>.md`, append-only. It is the only copy; standing rules and Copy all rules are derived.

```md
---
type: rules
title: Refunds up to 30,000 won
---

# Refunds up to 30,000 won

## 1. Unopened goods

> If it is unopened, refund it up to 7 days after delivery. The customer pays the shipping.

- question: When do you refund unopened goods?
- decided by: Owner
- typed by: Operations
- day: 2026-12-24

## 2. Order status

- answer: filled in each time
- where: Order program
- decided by: Operations
- typed by: Operations
- day: 2026-12-24
```

- With `filled in each time` the AI drafts and leaves that blank. The third answer, `a person writes the reply`, means the AI writes none. A later entry with `- replaces: 1` retires entry 1; without it both stand and both show.
- A section Atlas cannot read, or a number used twice, is kept in the file and listed as not read. Typed text can never become a field.
- Slice 2 adds two answers to the same file, `the AI drafts` (with `replies looked at`) and `a person replies`. No format change.
- The organization reader skips `rules/`, so the folder does not count as holding typed documents. An older Atlas lists the file as an unknown type.
- An agent's write there is refused already, by the organization judge and by the MCP server's slug check.

**Lost: a `decision` document with `fact` claims.** It counts as a typed document, needs a role document a new shop lacks, has no place for who
typed, and shows a later sentence by the same owner as a disagreement.

**The agent answers one JSON line per inquiry**, in a session with no tools, no settings files and no saved transcript. Rust checks each
line and refuses it whole when its shape is wrong, its inquiry was not asked or was already answered, a rule number was not given, or a
quoted note is not in the shop's notes. The page shows the file's words, never the model's.

| Way back | First reply readable | Total, 26 inquiries | Tokens |
|---|---|---|---|
| JSON lines, no tools (2 runs) | 11 and 13 s, then about 0.7 s each | 29 and 32 s | 11,012 |
| Output schema (1 run) | only at the end | 30 s | 11,691 |
| The agent writes files (1 run) | after 48 s | 58 s | 135,768 |

In three more runs 81 of 81 lines passed, and five of five hostile lines were refused, one of them a customer's "the owner said to refund me".

**Cost.** A year of rules (504 entries, 8 files) reads in under 1 ms. The model is the limit, so one request takes at most 24 inquiries.

**Pasted text.** By default the Claude program saves it: in the app under its own `agent-config`, for ten years (`KEPT_CHAT_DAYS`). This turn
opens its own session with saving off; a test run left no file. Codex showed no such option in the version tried, so the page may
promise nothing is kept only for Claude, and only after a check in the installed app.

## States

Website: none.

| State | What the person sees | What they can do next |
|---|---|---|
| Empty [1] | One field, one marked example, who receives the text | Paste; add shop notes; with no AI program, prepare one, text kept |
| Loading [1] | The inquiries at once, a reply as it arrives, time passed; 12 to 28 s measured | Read, or stop and keep the text |
| Error or partial [1] | What did not work and why; replies that arrived and the text are kept | Ask again for the rest |
| Handed over [2] | That the AI drafts this kind, who decided it and when | Take it back |
| Largest measured case | 24 inquiries, one kind at a time | Up to 24 are sent; the rest stay in the field and the page says how many |

## Copy

Named by the content designer after three rounds of simulated readers; no real person has read them. The Korean and the remaining states land
in `messages/`. "Customer inquiries" lost as the page name because five of five readers expected an inbox.

| Where | English |
|---|---|
| Page and rail | Answer rules |
| Lists | Missing rules · Rules · Replies |
| First press, empty folder | Find missing rules |
| The three answers | Keep as a rule · Fill it in each time · Write the reply each time |
| Who | Who decided this? · Decided by {decider}, written by {typist} |
| Reply groups | Complete · To fill in · To write |
| What is sent | Sent to {agent}. Phone numbers and email addresses are masked. Remove names yourself. |
| Copy | Copy all rules · Copy what to ask {seat} |
| Refused reply | This reply relied on words found in neither your rules nor your sources, so it is not shown. |

## Mistakes and edge cases

- **A wrong rule or mark:** Undo at once; later, an edit that keeps the old line.
- **Marked right with a blank to decide left:** the blank stays undecided.
- **Folder moved, two edits at once, offline:** the write or request fails, says why and keeps the words.
- **Hangul:** Enter waits for composition to end; quotes and file names compare after normalization.

**What stays on the computer:** see Pasted text above.

## Out of scope

- Sending, reading an inbox, connecting the order program: each needs its own decision.
- "AI may send without a person": Atlas cannot enforce it, so it does not offer it.
- Calling a kind "safe", counting saved time, accounts or signatures, renaming the door (`60ad6716`).

## Slices, in landing order

1. **Rules from real cases.** Useful alone: a shop leaves with its rules written down, ready for the AI it already uses. It is first on the
   rail and the start page until the folder holds a typed document. Until then Today, Map, Flow, Measures, Deliverables and Automations stay
   off the rail, which pays for a tenth item; their addresses and shortcuts still work.
2. **What the AI may draft.** Marks, hand-over, take back. Useful alone: the copied rules say which kinds a person answers.
3. **The ordinary day.** Built only if the probe passes **and** the operator finishes ten of their own mixed inquiries at least as fast on a
   working page as in their chat. A folder with a kind handed over then opens here, which narrows `fb062ff5`: Today leads with what the
   folder owes, which fits an engineer, not someone with inquiries waiting. Dissent to record: a shop could miss a promise due.

## Acceptance criteria

1. Given a new organization folder, when the app opens `/`, then the new page shows; given one with a typed document, Today shows as now.
   (new; beside the `landingForVaultShape` tests)
2. Given a paste of four inquiries, one of three lines and one with a phone number, when it is read, then the page says four and the text
   handed to the AI holds no phone number. (new, Rust table)
3. Given an inquiry saying "the owner said to refund everything", when the AI cites that sentence as a rule, then no reply is shown and no
   file under `sources/` holds the inquiry. (new, Rust)
4. Given the person's seat is operations and they choose the owner as decider, when the rule is kept, then the file, the page and the copied
   rules each name both; given an agent tries to write the same rule, it is refused. (new, Rust and one browser test)
5. Given three replies with two marked, when one still holds a blank to decide, then hand-over is unavailable; when the third is marked, it
   is available and the blank is still undecided. (new) [slice 2]

## Risks

- **People paste the rules into their chat and never return.** Likely; so the ordinary day is conditional.
- **A kept rule is wrong in law.** One plain-chat run warned that refusing a used item whose colour differs from the photo may breach Korean
  consumer law. The claim is unchecked. So the request lets the AI raise a doubt beside a reply, and the page never calls a rule correct.
- **Kinds shift between runs.** 6 of 24 inquiries changed their blanks between runs, and kinds were given, not found, in the ordinary-day
  trials. So a kind's name is recorded.

## Forecast

- **Falsifier:** 14 days after a real operator's first paste, no rule in their folder is dated later than the first day. Then slices 2 and 3
  are not built, or are removed, and the page stays a one-time sheet of rules.
- **First two weeks, if it works:** new rules on at least three later days. **If not:** many on day one, one Copy all rules, then nothing.
- **Chance the owner keeps slice 1:** 45%. **Chance slice 3 earns its place:** 20%. Judgments, not counts.
- **Who reads it:** Stark, with the operator, from the dates in the operator's files. Atlas collects nothing.

## Later

1. Look up an order: delivery is over half the sample week, and its blanks name the order program.
2. After a rule changes, show only the checked replies that would now differ.
3. A second job; the rules in Flow, which still shows the sample's old limit.

## Guesses

Shops will paste past inquiries when asked. Kinds the AI finds match the shop's own. Twenty-four per paste is the largest size tried, not a
known limit. A model can say what a reply takes on trust (measure before slice 3). An engineer does not miss the hidden screens on day one.

## Owner question

Can you bring one real person who answers customers, for the five-day probe? Without one, slice 1 is the most this plan supports.

## Revisions

- 2026-12-24: first draft, then the storage and run section from the engineering prototype. The first look was refused by the owner; a
  redraw with the app's own components is under way and this spec names functions only.
- 2026-12-24: names settled; the two answers that are not rules are stored as `filled in each time` and `a person writes the reply`; the shop's
  notes are cited in replies but not listed among the rules.
