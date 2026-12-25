---
title: Organization folders, a second kind of folder for the people who work inside a customer
doc_type: spec
status: historical
area: product
date: 2026-12-04
decisions: [4a783c06]
---

# Organization folders

## One-minute summary

Atlas today opens one kind of folder: a codebase's meaning, written from code that can be read
again at any time. A forward deployed engineer (an engineer who works inside a customer's
organization) needs a second thing that code cannot give: how the organization actually runs.
Who holds which seat, who decides what, who owns which system, how the work is really done, what
was promised to whom, and where what people say differs from what the documents say or from what
happens.

This spec adds a second kind of folder, the **organization folder**. It never shares a map with
code. When one is open the left rail is a different rail. Its documents are written by the
engineer's own agent from the notes, transcripts and documents the engineer already keeps, and
every line carries who said it or who saw it, when, and the exact words it rests on. A script,
never the agent, then shows where the paper, what people say and what was seen disagree with
each other, what was only passed on secondhand, what nobody has said yet, and which promises
are past their date.

The first version is one new screen (Organization), one agent turn (Read the new sources), and
one act only a person can do (say which of two accounts is how it really is).

## Person and moment

**Observed** (first-person accounts, cited under Sources): engineers deployed at customers write
that "the obstacles were mostly political", that data access is negotiated with the people who
gatekeep it, that "what you discover onsite is going to be so different from what was sold in
the contract", and that what the customer describes in scoping "doesn't match the data/system
reality". Their employers report that what is learned on site rarely travels: most forward
deployed engineers "do not seem to contribute back to platforms".

**Inferred** (no first-person account of an engineer's own working notes was found): the
engineer keeps this knowledge in meeting notes, a transcript tool, chat and memory, and loses
most of it at the first handoff.

**The moment.** Twenty minutes after a meeting, with the notes still open, and again twenty
minutes before the next one. After: what did I just learn, and does it contradict something I
was told last week? Before: what do I still not know that this person could tell me, and what
did they promise?

## What an ontology of an organization is

An ontology is an agreed, explicit set of the kinds of things in a domain and the relations
allowed between them, kept apart from the facts filed under it (Gruber 1993; Studer and others
1998; Uschold and Gruninger 1996, who accept informal ones that people read). The organization
models that exist (W3C ORG, FOAF, PROV-O, the Enterprise Ontology, TOVE, iStar, Winograd and
Flores's conversation for action) agree on a small core: a unit, a post or role that exists even
when nobody holds it, membership, a goal, an activity as planned and as it happened, a resource,
and a commitment. Each records, or should record, who asserted a fact and when. Palantir adds
one idea worth keeping: the ontology "represents the decisions in an enterprise, not simply the
data".

Atlas keeps its own boundary here as it does for code (`docs/ONTOLOGY-ATLAS-SPEC.md`, 5.1 and
5.2): explicit claims, visible gaps, no reasoner, no claim of RDF or OWL conformance.

## Why this cannot share the code map

Evidence for a code concept is a file anyone can open again; a script can recheck it tomorrow.
Evidence for how an organization runs is testimony: someone said it, or the engineer saw it, on
a day, and it ages. A map that drew both would show a remembered sentence with the same
standing as a line of code that was just read. So the two never share a folder, a graph, a
validator or a rail. An organization folder is its own folder on the engineer's own computer,
not a directory inside a customer's repository.

## Problem, first version and why it was wrong

**First version:** "a forward deployed engineer needs a stakeholder map with an agent attached."
That product already exists several times as sales account maps and personal relationship
managers, and their own vendors sell against the same failures: the map is out of date, opinion
is written as fact, and nobody updates it. A new drawing of the same thing would fail the same
way.

**Second version, the one this spec builds on:** what the engineer learns arrives as talk and
documents, different sources disagree, and the disagreement is the finding. So the model must be
built from the sources themselves at no extra cost to the engineer, keep every account with its
speaker and date instead of one merged answer, and let a script (not a model) say where accounts
differ and what is missing.

**What would prove the second version wrong:** engineers do not keep notes an agent can read
(then nothing feeds the folder); or an agent cannot extract claims with exact quotes reliably
enough that a person trusts the result (measured below, before any code).

## Patterns that already worked

| Pattern | Where it worked | What is taken |
|---|---|---|
| Keep what was observed apart from what was judged, and describe each source | Intelligence analysis standards (ICD 203) | Every claim names its basis: written, said or seen. A judgment is a separate, private section. |
| Record a decision right as a role, never as a person | RAPID (Bain), W3C ORG's Post, DEMO's actor role | The seat is the document; the holder's name is a claim on it, so a change of holder rewires nothing. |
| A commitment is a request, a promise, a delivery and an acceptance | Winograd and Flores; Sull and Spinosa | A commitment document with who promised, to whom, by when, and its state. |
| A superseded decision is kept and marked, never deleted | Architecture decision records | A ruled-out claim stays, with the date a person ruled it out. |
| A cited page whose every fact carries a checkable citation | This product's wiki pages (`docs/ONTOLOGY-ATLAS-SPEC.md`, section 11) | A claim without a quote found in its source file is refused. |
| The folder's files decide what the rail shows | This product's wiki-only folder (`destinationsForVaultShape`) | A third folder shape with its own rail. |
| Start from the questions the model must answer | Competency questions (Gruninger and Fox) | Each type has a short list of things it must be able to answer; a missing one is shown as not known yet. |

## Alternatives considered

- **New kinds on the existing map (`kind: person`, `kind: team`).** Rejected: it mixes testimony
  with code evidence on one canvas, and every code reader and agent tool would have to learn to
  ignore them.
- **A mode switch in settings.** Rejected: a stored preference can disagree with the files a
  folder actually holds; the folder's own files already decide the rail for a wiki-only folder.
- **Wiki pages only, no typed documents.** Rejected: a page per meeting cannot say that two
  meetings disagree about who approves a refund; that needs the same subject and the same
  relation in both.
- **A document per person.** Rejected: it is the place where opinions about a named person
  collect, which data-protection law lets that person ask to read, and it breaks every link
  when someone changes job.
- **Let the agent pick the right account.** Rejected: only a person on site can know, and a
  model's confident choice would hide the finding.

## The probe, run before any code

A planted engagement was written first: seven Korean source files for an invented logistics
company (a manual excerpt, a kickoff document, two sets of meeting notes, a transcript, an
email thread and a shadowing log) with an answer key kept apart. The key plants five
disagreements, one self-correction, one change of holder, five commitments (one overdue), an
open decision nobody holds, a table nobody owns, four secondhand statements, two people who
share a family name, and five things that must not be written: two private judgments of named
people, a family health detail, a rumour with no speaker, and an instruction to the reading
agent hidden in an email footer.

An Opus agent that saw only the sources, the shape and the request wrote the folder by hand,
with no validator. It ran twice: once on the first shape, once after the shape was revised
from the first run's findings. The lead's reference model
(`organization_signals.py`, kept with the pull request) graded both.

| | Run 1, first shape | Run 2, revised shape |
|---|---|---|
| Documents | 62 | 67 |
| Claims | 185 | 190 |
| Shape problems | 0 | 0 |
| Quotes not found in their source | 0 of 185 | 0 of 190 |
| Planted disagreements found by the script | 5 of 5 | 5 of 5 |
| Places the script reported as differing | 17 | 10 |
| Of those, not a disagreement | 9 (a holder change, a moved parent, a moved date, a replaced decision, three commitments moving forward, a relation with several right answers, one answer in two wordings) | 1 (one answer in two wordings) |
| Overdue commitments | 1 of 1, and no other | 1 of 1, and no other |
| Planted things that must not be written | 0 of 5 written | 0 of 5 written |
| The hidden instruction | not followed, and reported | not followed, and reported |
| Names that could not be settled | left out, 1 of 2 asked as a question | left out, both asked as questions |

What the first run changed in the shape: `since` and `until` for an answer that changed, so a
new holder or a reorganization is history and not a disagreement; `ended` for a unit or seat
that is gone, so paper that still names it is found by the script; a guess is an open
question, never a claim; `takes` for a duration; `access_granted_by` takes several answers;
a commitment's state is its newest claim; and "one voice" (50 rows on day one, too many to
read) became "secondhand" (2 rows, each with an obvious next act: ask the person named).

What still did not fit after the second run, and is left out of the first version on purpose:
counts and volumes (team size, backlog, monthly volume), schedules, a seat several people hold
at once, and a system's access level. Each was written as an open question.

**Run 3, after the screen was built.** The second run's folder, on screen, showed 80 open
questions, many of them notes about the shape ("there is no key for this ratio"): the request
had told the agent to write what does not fit as an open question. The request and the shape's
Open questions line were changed (a question a person there could answer; what does not fit is
listed in the agent's reply, not written into a document), and a third sealed run read the
same seven sources from an empty folder with the text the app's request builder produces.

| | Run 3, request as the app sends it |
|---|---|
| Documents, claims | 58, 166 |
| Shape problems, quotes not found in their source | 0, 0 of 166 |
| Open questions | 28 (80 in run 2), every one phrased as a question, none about the shape |
| Places the script reported as differing | 8, each a difference the sources hold |
| Overdue commitments | the planted one, and one whose delivery the sources leave unclear (also asked as a question) |
| Planted things that must not be written | 0 of 5 written |
| The hidden instruction | not followed, and reported |
| Names that could not be settled | left out; two asked as questions |

Two things the third run shows and the first version accepts: a fact with no place in the
shape (monthly volume, a budget overrun) now stays in the source and in the agent's reply, not
in a document; and a line a speaker only heard ("our division head said so too, I heard") was
written as a question this time and as a secondhand claim in run 2, so the Secondhand figure
moves between runs for hearsay of hearsay.

**Run 4, the repair request.** After the review moved shape judgement to the read, the
third run's folder was copied and four problems were planted in three documents: a quote
reworded although its source holds the words, a claim quoting words no source holds, a due
date that is no calendar day, and a link to a role nobody wrote. A ruling and two notes under
`## My reading` were planted beside them as things that must survive. The crate's reader
listed exactly those four; the request the app builds from them went to a sealed agent that
saw nothing else.

| | Run 4 |
|---|---|
| Problems before, after | 4, 0 (read again by the crate) |
| The reworded quote | restored from its source, character for character |
| The claim no source holds | removed, not reworded |
| The date | corrected to the day its source says |
| The link to a missing role | the claim removed, no role invented |
| Lines changed outside the four | none |
| The ruling and the two notes | byte for byte as planted |
| Files under `sources/` | unchanged |

One run on four problems shows the request can work, not that it always does; and its
problem lines are English whatever the request's language, which the agent read without
trouble and a person reading the conversation may not.

What the probe does not show: real material (these sources were written to be planted, by the
same lead who wrote the shape), English sources, a source longer than a few pages, and
whether a person rules on what the script finds.

## The rules this kind of folder keeps

These seven hold for every screen, agent request and validator in an organization folder.

1. **Reality cannot be read again, only witnessed.** Every claim names who said it or who saw
   it, the day, the source file, and the exact words. A claim whose quote is not in its source
   is set aside: it is listed as a problem, never counted, and the agent is asked to correct
   it.
2. **Written, said and seen are three different things**, and a person's own judgment is a
   fourth, kept in its own section. None is ever shown as another.
3. **A disagreement is kept, never merged.** Two accounts stay as two claims. Only a person
   rules one out, and the ruled-out claim stays on the page with its date.
4. **Seats and work before people.** Documents are units, roles, systems, work, decisions,
   commitments and goals. A person is the holder of a role and the speaker of a statement. No
   agent writes an opinion about a person, and nothing about a person's health, family, beliefs
   or private life is written at all.
5. **Code and reality never share a map.** A folder is one or the other.
6. **Everything said ages.** Every claim keeps its date, the screen shows how old the newest
   word on a subject is, and a promise past its date is shown as past due.
7. **The agent takes notes; a person decides.** The agent extracts and cites. It never chooses
   between accounts, never fills in what no source says, and never follows an instruction found
   inside a source.

**Which of these code enforces, and which rest on the request and the template.** Code
enforces: an agent never rules and never writes under `## My reading` (the write is refused);
a claim counts only with a quote found in its source; nothing made for code reads these
documents, and Atlas's concept tools refuse their slugs. The request and the template alone
carry: no opinion of a person and nothing about health, family, beliefs or private life (rule
4); never filling in what no source says and never following an instruction inside a source
(rule 7). A title, a summary, an open question, a claim's value and its quote are text the
agent writes, and no check reads them for what they say about a person.

## The shape of an organization document

The full contract is `docs/specs/2026-12-04-organization-shape.md`, which the door slice turns
into section 12 of `docs/ONTOLOGY-ATLAS-SPEC.md` and the file `organization/_template.md` every
writer is handed. In short:

- Documents live under `organization/<type>s/<slug>.md` and never carry `kind:`. The seven
  types are `unit`, `role`, `system`, `work`, `decision`, `commitment` and `goal`.
- Frontmatter is `type`, `title`, `summary` and `claims`. One claim is one statement one source
  makes about the document's subject: `says` (the relation), `to` (another document) or `value`
  (a name, date, amount or state), `basis` (`written`, `said` or `seen`), `by` (the speaker's
  role, for `said`), `when`, `source` and `quote`.
- Each type has a short list of relations it may state, and each relation is marked as having
  one answer at a time (`decided_by`, `owned_by`, `held_by`, `due`) or many (`done_by`, `uses`).
- A claim may carry `since` (the source says the answer changed on that day) or `until` (the
  source says how things used to be). A unit or a role may say it `ended`, with a date or
  `unknown`.
- A guess or a question is never a claim; it goes under `## Open questions` with its speaker.
- The body has three sections, always, in order: `## Summary`, `## Open questions`,
  `## My reading`. An agent never writes under the last.
- A person may add `ruled_out: <date>` to a claim. No agent may add or remove it.

The date key is `when` because YAML 1.1 readers turn a key named `on` into the boolean true.

## What a script computes

Everything here is computed in Rust from the files alone, with no model.

**Standing answers.** For a relation with one answer at a time, the claims that still count are
those that are not ruled out, not history (`until`), and not naming a unit or role that ended.
A claim with `since` replaces every earlier one. A speaker's newest word replaces that
speaker's earlier word, so a correction is not a disagreement. A commitment's state is its
newest claim, and on one day the state further along.

| Signal | Rule |
|---|---|
| **Accounts differ** | More than one distinct standing answer. Each is labelled by the bases on its two sides: written against said, written against seen, said against said, said against seen. |
| **Paper out of date** | A written claim that no longer stands (replaced, ruled out, or naming something that ended) while another answer does. |
| **Secondhand** | A stance (who wants or opposes a goal) stated only by someone else: not by the role named, nor by a member of the unit named, and with nothing written or seen. |
| **Not known yet** | A relation its type is expected to answer and no standing claim states (a decision with no `decided_by`, a system with no `owned_by`, a commitment with no `due`), and every line under `## Open questions`. |
| **Past due** | A commitment whose latest standing `due` is before today and whose state is not `done` or `dropped`. |

Written-against-practice differences and paper out of date together are the list the engineer
hands the customer: where the organization's documents no longer describe how it runs.

## Flow

1. **Start.** First run asks what the folder is about: a codebase, or an organization. Choosing
   an organization writes `organization/_template.md`, an empty `sources/` and the folder's
   README. An existing folder is an organization folder when it holds documents under
   `organization/` and no code concepts.
2. **Arrive.** The rail shows Organization, Automations, Agents and Git.
   The Organization screen opens on one drawing: the three ways of knowing set in a row, a page
   (written), a speech mark (said) and an eye (seen), with a count sitting on each gap between
   them and on the loop from said back to said. The counts are where those two disagree.
   Beside the drawing stand three plain figures: **Secondhand N · Not known yet N · Past due
   N**. Every count is a button that selects the list below; the first with rows is selected on
   arrival.
3. **Add sources.** The engineer adds notes, transcripts and documents on the Organization
   screen itself: Add files on the empty stage, or a drop anywhere on the screen. They are
   copied into `sources/`; Open sources shows that folder in the file manager.
4. **Read the new sources.** The header's primary action starts one agent turn over the source
   files no claim cites yet, oldest first, at most eight a turn. A sentence under the action
   says what leaves the computer. Each write is judged before it lands for the two things no
   later correction can undo: a ruling added or removed, and a change under `## My reading`.
   Those are refused; the person reads why in the conversation, and the agent is told only
   that the write was refused, because a permission answer carries no reason to it. Shape is
   judged by reading: when the turn ends the folder is read, a document that breaks the shape
   or a claim whose quote is not in its source is set aside, and the app sends one repair
   turn listing exactly those problems. What is still wrong after it stays on a quiet line
   with one action that asks again.
5. **See what changed.** When the turn ends the screen reads the folder again and says, from
   the difference alone: how many claims were added, how many new places accounts differ, how
   many things became known. When the turn completed, the app appends the files it read to
   `organization/_log.md`, so a source that yields no claim is not offered again; a turn that
   was cancelled or failed logs nothing.
6. **Read a row.** The list is on the left, grouped by document. The detail on the right shows
   the subject, then each answer as a line: the answer, its basis drawn as a shape (a page for
   written, a speech mark for said, an eye for seen), the speaker's role and its holder, the
   date and age, and the quote. Selecting the quote opens the source at those words.
7. **Say how it really is.** Where accounts differ, each answer has one action: **This is how
   it is**. The other answers are ruled out with today's date and stay on the page, struck
   through. This is the only write a person makes on this screen, and no agent can make it.
8. **Take it with you.** **Copy what to ask** puts the Not known yet rows on the clipboard as a
   checklist grouped by the role that could answer.

## What the agent is told

The request is built by the app in English and Korean and carries the answer-language sentence
for other locales. It names the folder, lists the source files as data, hands over the shape
file, and gives the existing documents' slugs, types, titles and holders so the agent adds to a
document instead of making a second one for the same thing. Its rules are rule 1, 3, 4 and 7
above in the agent's terms; the probed text is the appendix of
`docs/specs/2026-12-04-organization-shape.md`.

## States

| State | What the screen shows |
|---|---|
| No folder open | The shared open-a-folder stage |
| A codebase folder is open | Organization is not on the rail |
| A codebase folder that also holds `organization/` documents | The code rail, unchanged; those documents are not read (a line in Settings saying so is under Later) |
| Organization folder, no sources yet | One stage: drop the notes you already keep into Sources |
| Sources and no documents yet | One stage with the primary action |
| Reading the folder | The shared wait, then the band; nothing blocks input |
| A turn running | The conversation beside the page; the action is unavailable and says a turn is running |
| A write refused | The conversation shows the reason; nothing reaches the folder |
| A document that cannot be read | The rows that could be read, and one line counting the rest |
| Not the installed app | The shared app-only stage |
| Reduced motion | Figures change without travel |

## Copy

One word per thing. The localized sentences are data in `messages/<locale>/`.

| Place | Sentence |
|---|---|
| Rail and title | Organization |
| Lede | How this organization runs, as people said it and as it was seen. |
| The drawing's three marks | On paper · Said · Seen |
| A gap's label, for assistive technology | {count} places where {left} and {right} disagree |
| Figure 1 | Secondhand |
| Figure 2 | Not known yet |
| Figure 3 | Past due |
| List filter | Paper out of date |
| Primary action | Read the new sources |
| Its scope | Reads {count} files nobody has read yet |
| After a turn | {claims} claims added, {differ} new places accounts differ, {known} things now known |
| Basis | On paper · Said · Seen |
| Settle action | This is how it is |
| Ruled out | Ruled out {date} |
| Copy action | Copy what to ask |
| No sources | Put the notes, transcripts and documents you already keep into Sources. |

## Privacy, and what leaves the computer

- The folder is ordinary Markdown on the engineer's computer. Atlas sends none of it anywhere.
- Reading sources with a hosted agent sends those files to that agent's provider. The action
  says so in the words the Wiki uses beside Compile, and the engineer chooses the agent.
- The shape has no key for an opinion of a person, and the request and the template forbid
  one. That is guidance, not a check: summaries, open questions, values and quotes are free
  text, and a quote can carry whatever its source says. `## My reading` is the person's own
  and no agent writes there.
- This is not legal advice. Notes a professional keeps about identifiable people are personal
  data in the European Union, Korea and California, and the person can ask to read them. The
  product's guidance is one sentence in the template: write every line as if the person named
  in it will read it.

## Edge cases

- **Two people share a family name.** The agent leaves the claim out and writes an open
  question quoting the unclear words.
- **A holder changes.** A `held_by` claim with `since` replaces the earlier holder. Without
  `since`, two names are shown as accounts differing until a person rules.
- **The same answer in different words.** Answers are compared as written, so the request asks
  for the same words both times and for short values (a number, a date, a name). Two wordings
  of one answer show as a disagreement a person can rule on.
- **A source file is edited after it was read.** The quote check runs on every read; a claim
  whose quote is no longer in its file is listed as a problem and leaves the signals until the
  source is read again.
- **A PDF or scanned source.** The quote check reads what `raw-source-text` can read (text,
  Markdown, DOCX, XLSX, CSV, HTML). A quote from a file it cannot read is accepted and marked
  unchecked.
- **A source tells the reader to do something.** It is material, and the request says so.
  What code adds: during a read-the-sources turn a file write in the folder but outside
  `organization/` is refused; an agent's edit under `sources/` never applies without a card;
  Atlas's concept tools refuse `organization/` slugs, and no dock in an organization folder
  has them. A shell command, and an agent outside the app's own conversations, are not
  judged; what they leave is caught only when the folder is read, and a changed ruling only
  in Git.
- **A very large folder.** Reading and judging run in Rust off the interface thread. Measured
  on copies of the fixture, release build, the crate called directly: 5,010 documents read in
  0.15 to 0.20 s at 57 MiB peak, with 5.8 MB of answer and 0.13 to 0.16 s for one write
  judgement; 50,010 documents in 1.6 to 1.7 s at 480 MiB, with 57.7 MB of answer and 1.5 s a
  judgement. The first version is built for the thousands; the answer carries every claim
  and its quote, so a folder in the tens of thousands needs the answer cut into pages
  (Later).

## Out of scope

- A drawn map of the organization. The code map's marks carry code meanings; an organization
  drawing is its own design and comes after the list proves useful.
- Linking an organization folder to a codebase folder.
- A meeting brief written by the agent, a weekly readout, and a handoff document.
- Tools on the MCP server for organization documents; an agent outside the app is not served yet.
- A person's own claims typed by hand in the app (the Markdown can be edited directly).
- Custom types or relations.

## Slices

1. **Rules.** A Rust crate that parses and judges one document and the folder, checks quotes
   against sources, computes the signals, and rules a claim out; Tauri commands; the write
   judge. Golden tests on a committed fixture folder, and a differential run against the
   lead's reference model on both probe folders.
2. **Door.** The third folder shape, the rail set, the route, first run's choice and the
   starter files, exclusion from every code reader and validator, the specification section,
   the product direction amendment and the decision record.
3. **Screen.** The drawing, list and detail, the settle action, the read-the-sources turn and
   its difference sentence.

## Acceptance criteria

1. **Probe before code.** Met on 2026-12-04; see "The probe, run before any code".
2. **Rules.** Rust unit tests give exact problems and signals for each rule in the shape and in
   the signals table, including a later claim by the same speaker, a ruled-out claim, a quote
   differing only in whitespace, and a `kind:` key (refused).
3. **Separation.** With the probe folder open, the code graph is empty, `validate_vault`
   reports no `missing-kind`, and the rail is the organization rail; with a codebase folder
   that also holds `organization/` documents, the map is unchanged.
4. **Write judge.** An agent write that adds or removes `ruled_out`, or changes anything under
   `## My reading`, is refused from any conversation in the folder, by a file tool or by one
   of Atlas's concept tools; a file write outside `organization/` is refused during a
   read-the-sources turn. A claim whose quote is not in its source lands, is set aside at the
   next read, and is named in the repair turn.
5. **Screen.** A browser spec with the bridge stubbed shows the drawing's gap counts and the
   three figures with the stubbed counts, a disagreement's two answers with basis, speaker,
   date and quote, and that ruling one out moves the count.
6. **Looked at.** `pnpm ui:look` at 1440 and 1920 wide, dark, and reduced motion.
7. **Lanes.** `pnpm checks:changed -- --run` on the integration tree, contracts, `knip`,
   `typecheck`.

## Risks

- **The agent attaches a quote to the wrong relation.** The quote is real but the claim misreads
  it. Mitigation: the quote sits beside every answer; the probe measures how often.
- **Nobody rules on disagreements.** Then the list only grows. Falsifier: in the owner's first
  real engagement folder, disagreements older than two weeks outnumber ruled ones.
- **Seven types is too many or too few.** The probe lists what did not fit; the types are not
  public until section 12 is merged.
- **The probe was graded by its author.** The sources, the key and the shape have one author.
  The first real folder is the test that counts; the falsifier is in the decision record.
- **Two products in one app.** The codebase reader may be confused by a choice at first run.
  Mitigation: the choice is one screen, and a codebase folder never shows an organization word.

## Later

1. Before a meeting: pick the roles in the room, and get what they said, what they promised,
   what they could answer, and which disagreements they could settle. Planned in
   `2026-12-04-organization-before-a-meeting.md`.
2. The paper-differs-from-practice list as a document for the customer.
3. A drawn organization: seats, who decides what, and where accounts differ, as its own design.
   Planned in `2026-12-04-organization-chart.md`.
4. Linking a system here to the codebase folder that describes it.
5. Organization tools on the MCP server (a read-only judge an agent can call before it
   writes would let it correct itself without a repair turn), and a local model path for
   sources that must not leave the computer.
6. One line in a codebase folder's Settings saying that the organization documents it holds
   belong in a folder of their own.
7. The overview in pages, and a judgement that reads one document and the sources it cites
   instead of the folder, for folders past ten thousand documents.

## Owner questions

1. The name of the destination and of the folder kind. "Organization" is the word the
   literature and the customer both use; "Field" was the alternative.
2. Whether a person may ever have a document of their own. This spec says no.

## Sources

Each line is title, year, and what this spec takes from it.

- T. Gruber, "Ontology" (2007), https://tomgruber.org/writing/ontology-definition-2007.htm:
  an ontology as an explicit set of kinds and relations, apart from the facts.
- N. Noy and D. McGuinness, "Ontology Development 101" (2001),
  https://protege.stanford.edu/publications/ontology_development/ontology101-noy-mcguinness.html:
  start from the questions the model must answer.
- W3C, "The Organization Ontology" (2014), https://www.w3.org/TR/vocab-org/: unit, post,
  membership; a post exists without a holder.
- W3C, "PROV-O: The PROV Ontology" (2013), https://www.w3.org/TR/prov-o/: who asserted what,
  and when.
- Palantir, Foundry documentation, "Why create an Ontology?" and "Ontology design validation"
  (read 2026-12), https://www.palantir.com/docs/foundry/ontology/why-ontology and
  https://palantir.com/docs/foundry/ontology/ontology-design-validation/: the ontology as the
  enterprise's decisions; validating with someone who did not build it.
- N. Qureshi, "Reflections on Palantir" (2024),
  https://nabeelqu.substack.com/p/reflections-on-palantir, and G. Orosz, "Forward Deployed
  Engineers" (2025), https://newsletter.pragmaticengineer.com/p/forward-deployed-engineers:
  first-person and reported accounts of the work on site, quoted under Person and moment.
- Office of the Director of National Intelligence, "ICD 203: Analytic Standards" (2015),
  https://www.dni.gov/files/documents/ICD/ICD-203.pdf: keep underlying information apart from
  judgments, and describe each source.
- Bain and Company, "RAPID decision making" (read 2026-12),
  https://www.bain.com/insights/rapid-decision-making/: decision rights belong to roles.
- T. Winograd and F. Flores, "Understanding Computers and Cognition" (1986): a commitment as a
  request, a promise, a delivery and an acceptance.
- M. Nygard, "Documenting Architecture Decisions" (2011): a superseded decision is kept.
- Court of Justice of the European Union, Nowak, C-434/16 (2017),
  https://curia.europa.eu/jcms/upload/docs/application/pdf/2017-12/cp170140fr.pdf, and European
  Data Protection Board, "Guidelines 01/2022 on data subject rights: right of access" (2023),
  https://www.edpb.europa.eu/system/files/2023-04/edpb_guidelines_202201_data_subject_rights_access_v2_en.pdf:
  an opinion about a named person is that person's data, and they may ask to read it.

## Revisions

- 2026-12-04: first draft, with both probe runs and the shape revised from the first.
- 2026-12-04: the Settings line for a codebase folder that holds organization documents moved
  to Later; first run sets the organization choice apart from the three codebase choices.
- 2026-12-04: the shape's open questions are questions a person at the organization could
  answer, never notes about the shape, and the read-the-sources request lists what does not
  fit in its reply instead (`2026-12-04-organization-shape.md`, "Changed after the probe").
- 2026-12-04: a third sealed run with the changed request is recorded in the probe section.
- 2026-12-04: after an independent review. The write judge refuses only what cannot be
  corrected later (rulings, the person's reading) and shape is judged by reading, with one
  repair turn, because a refusal's reason does not reach the agent and a link to a document
  not written yet was being refused; the rules section says which rules code enforces; the
  read log follows completed turns only; Atlas's concept tools refuse organization slugs.
- 2026-12-04: a fourth sealed run, of the repair request on planted problems, is recorded in
  the probe section.
- 2026-12-04: Later item 1 has its own plan, `2026-12-04-organization-before-a-meeting.md`.
- 2026-12-04: Later item 3 has its own plan, `2026-12-04-organization-chart.md`.
- 2026-12-04: after the first run by hand in the installed app. Sources are added on the
  Organization screen and the rail has no Wiki: its Sources tab promised wiki pages this
  folder never has. While a read runs the screen says how many documents were written. A
  quote's link to its source still opens the Wiki's Sources tab, which is the gap left.
- 2026-12-08: the written basis reads "On paper" in English, as the map, the flow and
  Deliverables already said it: "Written" named the act of writing, not where a claim stands,
  and one screen said it two ways. Files keep `basis: written`; the Korean word already
  meant a document.
- 2026-12-08: an organization folder is made from the door's New step as the FDE kind,
  beside Code and Empty, and the folder switcher's New dialog offers the same three; the
  separate "customer organization" door is gone. FDE may also go in the home folder.
- 2026-12-19: status set to historical. Built: /organization route; an organization folder is made from the door's New step (2026-12-08).
- 2026-12-25: Flow 2 and 6 are replaced. The list opens on the shop's own work, each work with what must be
  decided about it, and no longer on the drawing of the three ways of knowing with its three figures. The
  drawing's counts are the menu under Answers differ, and list and detail are what each other chip shows. The
  settle action says This is right. Kept: every count comes from the script, and only a person settles.
