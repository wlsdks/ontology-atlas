---
title: Review
doc_type: feature
status: current
area: git
routes: [/changes]
---

# Review

Review answers "after an agent's work, what should I look at again, which lines are not verified,
and what was merged?" The rail and the title bar call it Review; its route stays `/changes`. On a
code folder's rail it stands between Work and Git. With a folder open it has three tabs:
**To review · N**, **Unverified · N** ([`unknowns.md`](unknowns.md), the lines concept documents
mark as not verified) and **Merged**, the merged digest for a connected source repository, without
reading each commit in another Git application. To review and Unverified read the folder, so only
Merged asks for a repository. It opens on the tab chosen last for this folder; with none, on To
review when it has something to ask, and on Merged, which begins with the last work, when it has not
(`model/use-opening-tab.ts`). Until that is known no tab is selected, and the tab never changes under
the person once the page has drawn one. `/changes/?view=unverified` opens Unverified and
counts as that choice; pressing a tab drops the parameter. Without a folder it is the Merged
history alone, with no tabs. Files not committed yet stay on the Git screen.

A folder inside a Git repository needs no choice, whether it is the repository's top or any folder
below it: once the bound read answers that no source is recorded, the page asks for the Git work tree
the folder lies in and reads it as a chosen one is, through the grant opening the folder gave
(decision 304ae050 already reads that repository on Git). The native side decides which work tree that
is (`git_enclosing_repository`, `src-tauri/crates/git-history/src/enclosing.rs`); `historySource` in
`src/shared/lib/project-source/history-source.ts` orders it after a pick and the binding. A recorded
or unreadable binding, an ungranted repository, a home folder kept in Git and the `~/Ontology Atlas`
container keep the answers below. The title bar names the repository after the page, and when it has
the open folder's own name it offers only **Change repository**, so one name is never said twice.

When the folder is Atlas-made, `<project>/atlas`, and Git tracks none of `<project>`, the stage says so instead of offering a picker: it names the
folder and offers Start Git in it. The press runs `git init` there and nothing else
(`git_init_project`, whose folder Rust derives from the same `enclosing` answer and refuses
otherwise; decision ecf008f2), then asks again and reads the new history. No file is added or
committed. The page also asks again when the window regains focus, for a person who started Git in
a terminal.

Merged reads the code folder connected to the project, the record the map, Harness and Running
read, looked up by the project's own slug. Without one, or with a recorded one this Mac has not granted
(`sourceUngranted`), the page is the shared connect stage (`ConnectStage`): the words and one action,
with no example before it. With a recorded repository the stage names it and its
action chooses that folder, whose picker grants the read and reads again at
once; "Choose another folder" sits beside it. Without a record the action is the shared **Connect code
folder** offer (`useCodeFolderOffer`): the open folder's own repository first, then another folder;
either is recorded for every screen. A record whose folder is not on the disk any more is no record
here: the same offer names the old path, and its press replaces it. Cancelling the picker restores focus to the action.

## Last work

The last section of Merged is the last work that changed code (`src/views/change-briefing/ui/last-work/`, read by
`last_work` in `src-tauri/crates/git-history/src/briefing/last_work.rs`). On a branch ahead of the integration branch
it is every commit the branch adds; on the integration branch, the newest first-parent commit or merge
that changed a code file. Works of documents, tests, generated files or data alone are passed over and
counted in the sentence under the title. A branch of several commits is titled by its name, with the
newest commit in the line above; one commit is titled by itself. With several connected code folders
the newest work is shown.

- One rule says which concepts a changed file touches, here, on Merged and in the map's agent marks
  (`src-tauri/crates/folder-answers/src/evidence/file_concepts.rs`). It answers in this order: a
  concept of any kind cites the file by path (its `path:`, or an `elements:` entry that is a path; the
  file itself, else the nearest cited folder over it); a domain, capability or element names the file in
  its text; no concept cites it and one has its code nearest, with the folder that rests on; no concept
  cites it; or it was not looked for, because Atlas does not know which code folder of the map it is in.
  Merged counts and lists the last kind apart, by release and in the changed files.
  A project's text names what the map does not cover yet, so it is not read for this. A file commits
  moved is still cited by the concept that has an earlier name of it.
- Only a citation by path marks a concept: in the lists and counts of Last work, Merged and Releases,
  on the map and in Work status. The files a concept cites come first, by the concept's name, then
  those none cites, five before Show more, then any not looked for. The two weaker reasons are told
  in the pane of the one file: which document's text names it, or whose code is nearest and in which
  folder, which may be unrelated. Both were built as marks, measured on this repository and held
  back. Nearness: on 30 merges judged before any rule ran, path marks were right 9 times and wrong 3,
  near marks alone right 5 and wrong 6. Text: over the last 20 merges its marks took Merged from 23
  concepts to 42 and led its list. Neither says that a document is behind. When a work
  changed more files than are listed, the sentence counts only those listed and says so. CSS, shell
  and SQL files are not counted as code (`names_written_code` in
  `src-tauri/crates/repository-survey`).
- A row opens its changed lines under itself and leaves the other rows as they are, so nothing above
  the press moves. The first cited file starts open. What is open, and the scroll, stand on return; a
  newer work starts afresh.
- A long change is previewed from its first change outside the imports, two lines above it
  (`model/patch-lines.ts`); Show more gives the whole of it in order. A file whose name may hold a
  secret says its lines are withheld, with no Retry. A secret written out in another file is drawn as
  `••••` ([which ones](./git.md#secrets-in-shown-code)).
- The pane beside the files tells what each concept that cites the chosen file says, and opens its document or
  the map. **Check this description** stands on a concept To review asks about, and goes to that question.
- The read goes back over at most 200 works and lists at most 400 files, the most changed first, and
  says how many more there are. It writes nothing, asks no network and runs no program the repository
  names.
- Outside Git the section is absent. When Git or the connected code folder cannot be read, one line
  says so, and the merged changes above stand as they do without the section. A clone cut at the work says that
  the earlier commits are missing instead of listing the whole repository.

## To review

To review lists what waits on the left and, on the rest of the page, asks about the chosen one inside its own
document (`src/views/change-briefing/ui/recheck/RecheckSection.tsx`). It reads the same review queue the Documents view
reads, the same Git walk the map's evidence uses, and the last finished map check's file
([`automations.md`](automations.md)), so it makes no other request. The tab counts the questions left.
In a clone that holds only part of the history, a document or a file last changed before that part begins has no
date. A line then says of how many concepts it cannot be told whether their code changed, in which repository, and
that `git fetch --unshallow` brings the rest. The page never says there that nothing changed, the tab shows no 0, and
the questions that can be told are still asked.

- **The list** (`ui/recheck/ReviewList.tsx`) holds every question under the heap it is in. The chosen row is marked. It is one stop for the keyboard: Up, Down, Home
  and End choose, and Enter goes into the question. At its foot stand the two things it cannot hold yet, that no code
  could be compared and when the nightly check last finished, each with its next step; what that check found follows the
  questions.
- **An agent reads them first** (`ui/recheck/agent/`, `docs/specs/2026-12-31-review-read-by-an-agent-first.md`): from three questions on, a card over the
  list hands up to ten of them to Claude Code in one press and says what goes to its service
  (`src/views/library/lib/rounds/recheck-handover.ts`). Then it stops: the card says how many were read and how many are left, and the next ten take
  another press. What no run took goes first, so one that got no answer holds up no other. Meanwhile the person may go on answering, leave or stop it.
  The questions then stand as **No longer right**, **Cannot tell** and what no agent read, and the tab counts these alone. What it called accurate is
  marked and folded under **Nothing wrong after this change**, for a week, each with its reason, the code change it was read against and **Undo, I will
  look** until its mark is merged. A reading counts only while document and code are the ones it was made of (`model/use-agent-readings.ts`). A
  hand-over that was cut short says why, and the rest can be handed over again.
- **A proposed correction** is drawn in the document (`src/widgets/docs-vault/lib/viewer/drawn-edits.ts`), the old words struck through beside the new, and the
  document opens there; one in a heading or a table stands over the text. **Correct it like this** writes those words and the mark in one commit, **Write it
  myself** the person's own, and Undo takes both back. A second agent that never saw the first one's reason looks for what makes the new words
  false (`src/features/library-rounds/model/recheck-second-reader.ts`): where it doubts one, its reason stands in the place of the
  button for the whole document and the words are drawn grey. What the person typed stays with the question (`model/own-words.ts`).
- **An open question and a changed document** stand in the document, which is drawn whole by the same reader as its own
  page (`src/widgets/docs-vault/ui/asked/AskedDocument.tsx`, which Needs you shares): "is it right as it is now?" under the
  title of one that changed after it was checked. The column is the
  reader's own prose width: text, headings, relations and what the question's card holds share both edges.
- **Why it is related to others** ends every document (`src/widgets/docs-vault/model/asked/relation-reasons.ts`): each reason in its own
  `relation_notes`, under the other concept's name, which is pressed to read that document in place, and the kind of relation. A note about a
  relation the document does not have is left out.
- **The map beside it** (`src/widgets/ontology-map/ui/near/NearMap.tsx`) takes the width the document leaves: the chosen concept with its
  domain and that domain's capabilities, and what it relates to, either way, with theirs (`near-concepts.ts` beside it).
  Past 60 concepts only what is related is drawn. Rust lays the set out as it does the whole map
  (`open_vault_layout`). The canvas is hidden from a screen reader, which hears one line about it; the same concepts are
  opened from the relations at the document's end. There is no map, and the document stands in the middle, where the
  pane is narrower than the column and 360px, and for a concept outside every domain or with fewer than two beside it.
- **Another document read in place** (`model/use-read-beside.ts`): a concept pressed on the map, or a relation's name,
  shows its document in the same column. Its head has the way back to the asked one, the question stays at the
  column's foot, and the map holds still and marks what is read. It is one step in the address (`?read=<slug>`), so
  Back, Escape and the drawn way back return to the asked document at the line it was left on, and a visit elsewhere
  comes back to what was read. Another question closes it. A question about code gives its place to the document read
  until then.
- **A question about code** (`ui/recheck/CodeQuestion.tsx`) sets the description beside what changed: the question, one
  sentence that counts how many of the lines the document cites changed, then the whole document on the left and the
  evidence on the right, each scrolling alone and keeping its place, with no map. The paragraphs that cite the changed
  places (all of them while none changed) stand on a ground of their own. The evidence (`ui/recheck/CitedEvidence.tsx`) comes in one order: the cited lines
  that stayed the same, each place folded to one line; the commits that changed the code since, three and then the rest; then
  the cited lines that changed, what they were over what they are now, the most changed place first, changed words marked
  (`cited_code`, `src-tauri/crates/document-recheck/src/recheck/cited.rs`). From 90rem before and now stand beside each other. A
  place that is withheld or unread says so in one line; one whose file or lines are gone says why. The answers stand
  at the foot at every width, and what one opens (the correction, a name for the commit, the last answer's Undo) rises over them there, the
  whole foot at most 40% of the window high, so the answers never move.
- Under 60rem of its own width that question is one column in one scroller: the document's opening words, **Show the whole
  description**, which unfolds the document in their place, and the evidence.
- **Next** writes nothing and goes to the next row. The questions a press away are read ahead, so an
  answer waits less.
- The list and the question each scroll on their own and keep their place. On a page under 840px the list stands behind the button beside the
  page's title, as on every page of a list and its content.

The heaps, in the order they are asked (`model/review-queue.ts`): **To read again**, **Small change** (at most half of the cited
lines changed), **Tidy-up commits only**, **File gone**, **Large change** and **No lines cited**. In a heap the least changed is asked first.
Answering asks the question that followed, also where the answered one stays listed because its file is gone; an Undo brings its question back. The question on screen stands
when the person leaves and returns. The first one is chosen only once everything that sorts the questions was read.

A concept is asked about for one of the reasons below. A document a person keeps to decide (`review_state:
human_decides`) is asked in [Needs you](./for-you.md), and is listed and counted here only where one of these
reasons holds too.

- **Changed after review**: a document someone confirmed whose content changed afterwards.
- **Code changed after its document**: a capability whose cited source file changed, or is gone,
  after its document's last commit. The code is the concept's own `path:` and the files it lists itself;
  an element it uses has its own row, so a change of a shared part does not list every concept that uses
  it. A concept without a `path:` is judged by its elements. A file a commit moved is followed to where it
  stands now (`src-tauri/crates/source-scan/src/moved_files.rs`): one that only moved lists nothing, one
  that changed under any of its names is named by its path now, and the opened row says the path the document still has. A folder
  is not followed. A part that cites a missing file stands under **File gone**,
  whatever else it cites changed. A part stands under **Tidy-up commits only**,
  where one press answers all of them, only when every commit since its document was last checked,
  on every file it cites, says it only tidied code (`src-tauri/crates/document-recheck/src/recheck/since.rs`); when Git
  cannot say, it stands by how much of its cited code changed.
- **Could not be checked**: a cited file that could not be read.
- **Names a file that is gone**: a concept whose text names a file Git no longer has, with the date it
  was deleted when Git says; three files per concept are named and the rest counted.
- **Description is behind what it holds**: an area whose list of concepts changed after its
  description was last written, with the days between.

The last two come only from the map check, so they stand under the time it finished and what it
could not compare, read or keep, and they stay as it left them until the next one. A finding known to
be new since the check before carries **New since the last check**, on the code-changed rows too, and
leads its group; a first check has none before it, so it marks nothing. A concept removed since the check has no row. Before any check finished, the section
says those two lists are missing and offers **Schedule the nightly check**, or opens the schedule that
exists; a result it cannot read says so and never that nothing is due. Outside Git, where a check
compares nothing, it offers none. Each of those groups draws 40 rows and adds 40 at a press, which moves focus to
the first one added.

A document that cites no line, or whose cited lines are the same while something else in its files changed, shows
every changed line of those files instead (`ui/recheck/ChangedFiles.tsx`), from the commit it is compared from to
`HEAD`, spacing ignored (`git_recheck_diffs`), under every name each file had. 24 lines show, starting at the first
change outside the imports, and the rest at a press; the first file stands open. A file that may hold a
secret, one with no line of its own changed, a binary one and one Git could not read each say so, and a change past
1,000 lines says that it is cut.

In the read-only example one sentence in the place of both answers says that none can be saved. An answer waits until the
lines are read, or could not be. The two answers are **Still right** and **No longer
right**.

- **No longer right** opens a field over both answers (under them inside a document) that asks what is right, and writes nothing by itself.
  Command+Enter or **Correct the document** sends the words, with the document and the lines it cites, to the
  person's agent through Needs you's conversation and under its guards (`useCorrection`). The card shows the
  agent at work, then the corrected passage as the document now says it, or that it was not found, and, where Still right
  commits, that the correction is committed first; **Undo**
  takes back that turn's writes. The agent is told to write no review mark and Atlas's tools refuse one, so
  **Still right** stays the person's press. Half-typed words wait for the person. With no agent the field
  offers **Connect an agent** and **Copy**. **Edit it myself** opens the document. The concept stays in the list
  until **Done** or **Still right**; a correction taken back or not written leaves its words in the field, which
  **No longer right** opens again; it and Escape close the field. **See the conversation** stands there once a correction ended, since
  why it did not go stands in the conversation alone. Decision `2026-12-28-answers-are-written-where-they-are-asked`.
- **Still right where code moved** adds one line to the document and commits it, never on the remote's default
  branch. With that branch checked out it is committed on the local branch `atlas/recheck`, without a checkout
  (`src-tauri/crates/document-recheck/src/recheck/aside.rs`): the files, the index and the checked-out branch stay as they are, and the
  document is not asked about again while `HEAD` has the text it was answered on and the files it cites are as they were in the answer's commit
  (`src-tauri/crates/document-recheck/src/evidence/checked_code.rs`); once merged, as they were in the commit its `evidence_checked:` line names.
  When the default branch changes a document whose correction waits, the next commit there brings the correction to the new text (`recheck/aside/corrections.rs`); where that text changed the same words, the foot of the list names the document whose correction was left out. A question whose correction still waits there says so and takes no second answer until the merge. How many were answered there stands at the foot of the list or
  under "nothing is left", also while another branch is checked out, with **Draft a merge request**, which leaves a request in the map's conversation for the person to read and send
  (`ui/recheck/agent/AsideLine.tsx`). A branch of that name with a commit Atlas did not make, or checked out anywhere, is not written to. While Git can make no
  commit the way to the Git screen stands in the place of the answer, with the reason under it (`ui/recheck/HoldNote.tsx`); an answer that needs no commit shows no such line. Where only a name and email for the commit are
  missing, the press opens the Git screen's two fields, and once they are set the same answer is given
  (`ui/recheck/NameForAnswer.tsx`). A branch switched in a terminal is seen when the
  window is focused again, or within a minute.
- **Still right where the document changed**, and **Right without the file** where the cited file is gone, is the Documents view's own press
  (`useReviewMark`): it writes the date and time of the review and does not commit. The line under each press says in the same
  words whether it commits, here, on the document's page and on the map. Undo puts back the file's exact text, and is refused
  when the file changed since the press. The message that offers it leaves with the screen it was pressed on, and the page's
  own bottom margin is its room.

A review counts at once, committed or not (`src/features/vault-ontology/model/reviewed-evidence.ts`): one made
after the cited code changed takes the concept off the list, here, on the map and in Domains alike. `reviewed_at`
holds the moment with its time zone, so one made the same day still counts after a restart. A document that
holds only a day counts from the next day on. A day or time that is unreadable or still to come counts for
nothing, and neither does an approval whose document changed since or that names no version of it. When the
code of a changed document moved too, its question shows that change, because the one press answers both. A concept whose file is gone stays listed and counted, last in its heap with the day
it was checked, because nothing about the file is settled.

For 0.6 seconds after the questions change no press there counts, so a second quick press never answers the
question that has just come into the first one's place; the button keeps the keyboard's place meanwhile. The last
answer stands beside the buttons with its Undo. A settled row stays
away only for the reason and the change it was settled for: a later change of its code lists the part again, and so does a branch without the mark: while a reading still names a
settled part, Git is asked whether the mark holds. The presses are kept by the folder's path, so opening it again shows them. A mark names the
commit the row was listed at (`src-tauri/crates/document-recheck/src/recheck/listed.rs`): when the document or a file the
part cites changed since, or the branch no longer holds that commit, nothing is marked, the page says so and
the list is read again. A document with an edit nobody has committed is said to be that, before any
press: its question offers **See this document in Git** in the place of **Still right**, and the one press for
all tidy-ups leaves it out. A question Git is still being asked about cannot be marked, and a press that has to ask
first only shows what it read; the next one marks. A line that only
marks another document is no such change. When someone saved a marked document while it was committed, the
press says so beside its Undo, and offers no Undo for a document whose text on disk is not the
committed one. The commit and its Undo start no Git hook, and are held, with what is missing, where
the scheduled check's are. One run at a time writes a folder's
documents, the scheduled check's included. What a
press or its Undo writes is the app's own write, so no notice calls it a change made outside.

The files a concept cites are looked for in one place: the code folder connected for its project, or
the Git repository that holds the map when none is connected (`src-tauri/crates/git-calls/src/code_sources.rs`). A
concept in no project takes the folder's only project's. Whether a file is gone, when it was deleted,
whether it moved, the change it is grouped under and the commit a recheck compares from all come from
that place, on the map, here and in the nightly check. A document's own commit names nothing in another
repository, so its files are compared there from the commit the code's branch stood at when the document
was written. A connected folder that cannot be read says nothing of its files: the section names it and
offers **Connect code folder**, and no other place is searched instead.

When every question is there only for a missing file, a line above the list says so and names the folder the files were
looked for in. When more concepts miss their file than have it and no code folder is connected, the
section first asks whether this is the right folder, with **Open another folder**: the files are looked
for in the repository that holds the map, so opening the right folder is what changes the answer.

Until the folder has opened and its reviews and its Git have answered for the first time, the tab stands
without a number and the section says only that it is reading.

With nothing due the section says so. While no concept names a code file it says that and opens the map;
where Git cannot be read it says so and offers another folder.
The map's top chrome counts the first four groups in one line that opens this page
([`map/canvas.md`](map/canvas.md)); it does not read the map check's file, and the Domains page's To check and the
Documents review queue each became one counted row that opens it. In the bundled example it asks about the sample's concepts,
and the digest's place says the example has no Git history.

## Digest

The digest leads **Merged**. Once a visit was kept it opens on **Since you last looked** (below); before that, and where
no bookmark can be read, on the most recent day that has changes. When today
has none, it reads widening windows back from today (7, 31 and 366 days, then
the whole history) and opens the day of the newest change it finds. The digest
is built only from local history; it makes no agent, model or network request.

The commits Atlas makes itself to record a check, a mark or an automation's recheck and the Undo of either,
are not work anyone merged: the digest, its day and a release count none of them, and the commit list still
shows them (`src/views/change-briefing/model/atlas-commits.ts`).

The digest uses the workbench page width. It answers two questions in order. A
person who does not read code asks what changed in the project and what it
means for the concepts on the map; a developer asks which changes landed, which
concepts and files each touched, and what to review or update. So the page
reads from the plain story down to the raw commits.

- **Story.** One number, the changes merged in the period, with the count of
  distinct files they touched. Beside it a line saying what the page is for (left out of Since you last looked), then
  the period in sentences built only from the read: how many changes touched
  code behind which concepts on the map (up to three named, the rest
  counted), how many edited concept documents of the open folder, how many
  touched only files no concept cites by path, that the documents of those concepts
  deserve a check, how many hold files that could not be looked for, and how
  many changes are worth a look. When no change touched a concept or edited a
  document the story says the map is unchanged; a
  repository read without an ontology folder says no concept is matched. Under
  the number, the kinds of work in plain words with their counts (New features,
  Fixes, Documentation, Upkeep and so on), each title's conventional-commit type
  kept as a small tag exactly as its author typed it. The five most used types
  are named and the rest, including titles without a type, summed as Other. A
  type with no plain word shows as written. The line is not drawn when under
  half the titles carry a type.
- **Worth a look.** Cards of equal height, each leading with its reason, then
  the kind of work and the plain title, number and time, and up to three
  recorded concepts it touches, linking to the map. Pressing a card selects that
  change. At most three changes, each listed once, filled in this
  order: reverts (title starting with "revert" after any `Merge #N:` prefix, or
  "This reverts commit" in the message); changes marked breaking by their author
  (`!` before the title's colon, or "BREAKING CHANGE" in the message); changes
  touching code two or more concepts cite by path, most first; changes touching at least
  30 files and three times the period's median, most first. Ties go to the newest.
  With none qualifying the strip is not drawn. Size is a file count, never an
  importance claim.
- **On the map.** One card per concept the period's changes touched, by the rule
  Last work uses, the busiest first, five before Show more. A card
  names the concept, the domain its document names, its change count and its
  three newest changes in plain titles (the type and label removed), then two
  next steps: Show on the map and Open document. Pressing a listed change
  selects it in Every change with its detail open. A last card holds the
  changes that touched only files no concept cites, with See every change,
  which moves focus to the selected group. Without an ontology folder, or when
  every change only edited concept documents, the section is not drawn.
- **Every change.** The developer layer: every change in the period, under a
  caption saying how it is grouped. First, when they were merged. A day draws
  its 24 hours with one tick per change at its local commit minute; ticks too
  close to draw apart stack upward. A week, a month or custom dates up to 62
  days draw one column per day, and a year or longer custom dates one column per
  week starting Monday, each column's height the square root of its count; with every
  change in one day or week there is nothing to compare and no columns are drawn.
  Notable changes take the accent. Each tick or column is a button named by its
  time or date and count; pointing at or focusing it names its newest title, and
  pressing it selects that change in its group.
- **Groups.** A change belongs to the label in brackets in its title
  (`fix(map): …` is `map`), read after any `Merge #N:` or `Merge #A #B:` prefix (a hosted
  `Merge pull request #N from …` takes its first body line) and lower-cased.
  When under half the titles in the period carry a label, changes group by the top-level
  directory holding most of their files instead. The seven largest groups are
  named, ordered by count then name; every other change joins "Other changes",
  always last, so the group counts add up to the headline. The groups are a
  list beside the selected group, nothing unfolds in place. Each group shows
  its count and its newest title without the type and label.
- One group is always selected, the first on arrival; arrow keys, Home and End
  move the selection. Beside the list the selected group shows its kinds of
  work, names up to three
  concepts its files touch, each linking to the map, and lists its changes (time, title, kind of work, `#number`) newest
  first, 40 at a time. On narrow screens the list sits above the selected group.
- Pressing a change shows its detail (description, changed files, read commit)
  beside the whole list where the selected group's pane is at least 820px wide,
  and under a shortened list where it is narrower. Close, Escape or pressing
  the row again closes it and returns focus to the row. A
  change's GitHub link (Read #N on GitHub) appears only when the repository has exactly one
  github.com remote. Reading the commit opens it in Originals, where **See this commit in Git** leads on
  if the repository read is the one around the open folder; going back
  returns focus to that row with the same group and change selected.

A read cut short by the change or size limit says how many of the newest
changes were counted. In a clone of the newest commits alone, the oldest one has nothing to be compared with, so its files are
not counted and a line says so; any other limited read says only that it is limited. An empty
period keeps the band with a quiet zero and the line saying what the page is for; below it, centred in
the remaining height, the shared empty stage says nothing was merged and, when
history holds a newer change, offers the latest changes. While history is read, the waiting mark stands in the centre of the
content area. A read that fails takes the wait's place under the period band: the
shared failure stage (`ReadFailedStage`), one centred column of a short title, one
sentence and one action. A history that could not be read or that moved during the
read offers Try again with the same dates; a code folder that could not be read
offers Choose Git repository. A repository Git refuses to read (damaged, or owned by
another user) says so, names `git status` as the way to see why, and offers Try again; a
folder without `.git` says it is not a Git repository and offers Choose Git repository.
Neither is called a repository without commits. By release, a release list that could not be
read is the same stage. A repository with no commits and invalid dates keep their one-line
notice.

## Since you last looked

A person who comes back asks what was merged meanwhile. This period lists the first-parent changes after the newest commit
that was on screen at their last look, whatever their dates, and the Merged tab carries their number. Commits Atlas made itself
are not counted, and zero and unknown both show the plain tab, because this computer cannot know that the remote is quiet.

- **Where the list starts.** Rust keeps the bookmark and finds the list (`merged_since`,
  `src-tauri/crates/git-history/src/briefing/since_look.rs`; [`ARCHITECTURE.md`](../ARCHITECTURE.md) says where the bookmark lies). The page
  tells it the newest commit of the list drawn, ten seconds after the first pointer move, key press or scroll in the window in
  use (`src/views/change-briefing/model/use-look-kept.ts`), and again every ten minutes while somebody stays on any part of
  Merged. The start does not move during a visit, so merges fetched meanwhile join the list, but not while one of its commits
  is being read. A new visit begins 30 minutes after the last kept time.
  The three durations are ours and unmeasured.
- **Back one look.** The arrows go to the look before and return. A period the person picks holds until the next visit, and
  reading a day or a week does not move the bookmark.
- **The last fetch.** A line gives its age, also above a full list, since anything merged later is not on this computer; it
  opens Git when the open folder lies in the repository read, or in another worktree of it. Without a remote there is no line. Merged never fetches.
- **Nothing new** is one sentence with **See the last changes again**, which opens the last list that held something, or
  **Go to the latest changes** where there was none. Last work follows directly.
- **A commit that left the branch**, as after a forced push, or lies outside a shallow clone: a sentence says which, and the
  changes dated from that day are read instead, without a number on the tab.
- **First visit:** the most recent day, and once the look is kept, a line saying what Merged opens on next time. A repository
  picked with Change repository has no bookmark. Without an integration branch each checked-out branch has its own.

## By release

**By date | By release** sits first in the period bar; By date is the default and reads as above.
By release lists the repository's releases beside the digest, read from the tags of the copy on
this computer. Atlas never fetches, creates, moves or deletes a tag.

- **What a release is.** One release per tagged commit; several tags on one commit are one release
  with every name, and lightweight and annotated tags are alike, dated by the tagged commit. A tag
  name is the text before its version number (`v`, `web@`, or nothing) and the version; tags
  sharing that text form one sequence, and a name without a version stands alone. A release holds
  the first-parent changes after the nearest earlier tag of its sequence on the line behind it, up
  to its own tag; a release without a pre-release suffix skips its own version's pre-releases, and
  one with no earlier tag starts at the first commit. Unreleased is the read branch's changes after
  the newest release on it. A tag on a tree or a file is not a release.
- **The list** is drawn as the branch: one line with a mark per release, rows of one height, newest
  first by position on the read branch. A filled disc in three sizes marks which number changed
  (major, minor, patch); a ring marks a pre-release; Unreleased is the line's open top end, a
  dotted ring above a dashed run; a tag off the branch sits beside the line on a short stub at its
  date and says so. Each row names its tags in the mono face, its date, its count and a bar whose length is the square root
  of the count against the largest, split into kinds as group bars are. The selected row alone
  carries the accent, and the line thickens from the selected release to where its span starts.
  Forty rows are drawn, then Show more. Find a release filters by any name in one Unicode form;
  with two or more sequences a chooser narrows to one. Where the list and a 640px pane do not fit
  side by side, the list becomes one Select above the pane.
- **Progress.** Names and dates arrive in one read and paint first; counts and bars fill newest
  first as a walk of the read branch arrives in steps of 20,000 changes, and selecting or typing
  works throughout. Unreleased is selected on arrival when it holds a change, otherwise the newest
  release. A tag off the branch, or one past the counted depth, is counted when selected.
- **The pane** shows the tag names and date, Since (every earlier release on the same line and the
  first commit), then the digest above for the span, with the concepts whose code changed
  under the headline in place of the On the map cards (name and change count, most first, twelve then Show more, each opening the
  map), or a plain statement that none did. A repository picked alone draws no concept strip.
  Read commit opens the span in Originals, whose patches compare the span's own ends.
- **Limits and states.** Tags are read up to 10,000, the walk up to 100,000 changes, and a span
  keeps the 2,000-change, 8 MiB and 20,000-path limits, each saying what it left out: a span cut
  short, releases beyond the counted depth, a shallow clone, and names that are not text. A
  repository without tags shows the empty stage and says to fetch tags in the repository. A tag
  or branch that moves between reads makes the next read stale with Refresh, keeping the release
  and Since by name. A reload of the ontology folder does not read the tags again; Refresh does.
  The basis under the pane says what was read.
- **Reads.** The list, the walk and a span are three bounded local reads, project-bound or picked
  as the date reads are. A tag name is display text only: it is cut at 256 characters, loses
  control characters, is not listed when it is not UTF-8, and never returns to Git as an argument.
  The walk and a span take only commit hashes the list issued, and the list's snapshot ties them to
  the tags and branch it read.

## Originals

Originals, in the header, holds the pull request, commit and file readers for
the same period, unchanged; "Back to summary" returns to the digest and to the
Originals control. The period controls (Day, Week, Month, Year, Custom dates,
previous and next, the date dialog, today and Read again) stay on both views.

A commit read whole and its files are steps in the address (`?commit=<hash>`, then `&files=commit`; a
pull request's files `?files=prs`; `model/use-review-steps.ts`), so Back leaves the files, then the
commit, and lands on the row it was opened from. The drawn ways back step over the same entries. Choosing
a tab or another reader closes the steps. A commit the period on show does not hold is dropped from the
address.

Leaving Review and returning in the same app session restores the view left.

Choose a project and a calendar period, move back or forward, or open the date
control to choose an anchor or apply inclusive custom dates. The initial period
is the latest day with changes; weeks start Monday. First entry to Custom dates copies the displayed range, including full week, month and year boundaries. Later visits preserve both the applied custom range and any unfinished date draft. The displayed local timezone and exact dates determine
committer-time membership. Uncommitted work and separately counted commits
inside merged branches are excluded: this is the first-parent history of the
branch the checked-out work merges into, including merge integration
differences. The integration branches are the one `origin/HEAD` names, then
`main`, `master`, `develop`, `development`, `dev` and `trunk`. A checkout on one
of them reads it, so a team that merges into `develop` sees develop's merges; any
other checkout reads the one holding the most of its history (fewest of HEAD's
commits outside it), so a feature branch never counts its own unmerged commits
as merged. Each is read at the fetched `origin/<branch>` unless the local branch
is strictly ahead of it or has diverged without tracking it. A failed read of
the candidates reads nothing rather than falling back to HEAD. "What was read" names the branch. A repository with no
integration branch reads HEAD; a line whose tip is not a commit reads nothing.

From a commit original, its file action shows only that commit's recorded paths.
From a PR original, the file action shows files touched in the whole selected
period and explicitly identifies that broader scope. File comparisons use the
period endpoints; returning restores the originating original and control.

The Files view leads with measured file activity and direct entries to the six
largest unmapped source areas, alongside the capability groups. Counts describe
file activity, not importance or verified behavior. Reading scope and repository-wide
endpoint comparison live in named disclosures; partial-read warnings stay visible.
Opening a group replaces the group overview; returning clears the selection and
restores focus to its entry. Commit messages have their own top-level view. On wide screens, the independently scrolling file list stays beside
one comparison; on narrow screens, returning to files restores the selected row
and search. The list searches every literal path, including beyond the first 40
rendered rows, and retains its search and scroll position when revisiting a group.
Previous and next follow search matches while a filter is active and the full
group otherwise. If the open file no longer matches, its comparison stays visible
but navigation is disabled until the person selects a match or clears the search.
The comparison keeps its endpoint basis visible; paths outside the selected group
have no group-sequence controls. Added and removed lines retain their literal
prefixes and use distinct neutral treatments without attributing success or failure.

Current capability and listed-element implementation anchors group touched
paths. A path can belong to multiple groups, so group totals are not additive.
Unmapped files and commits without touched paths remain inspectable. Current
anchors are navigation context, not reconstructed historical meaning.
Commit subjects are attributed author messages, never verified behavior claims.
Unmapped evidence can be narrowed by literal source-area paths; these are not
capabilities. File and message lists expand in batches of up to 40 while full
counts remain visible. When the project's own connected repository is read, mapping is
limited to the capabilities that project contains. A repository the folder lies in holds
the code of every project here, so it is read against all of them; unknown ownership
remains unmapped.

A selected file group contains file navigation only. Select a file to read its
plain-text code comparison inside Atlas. The comparison is explicitly repository-wide, independently of the selected
group. The endpoints are the parent of the
oldest returned commit (empty tree for a root commit) and the newest returned
commit. Reverts can retain touched evidence while leaving no endpoint difference.
Out-of-order dates can include intervening changes outside the chosen dates in
this endpoint comparison; exact revisions and that qualification stay visible.

The project-bound native bridge requires the recorded source binding and source grant, pins
and rechecks root identity, binding and the base branch's tip, and refuses stale evidence. Patch
reads require a recently issued snapshot and its literal touched path. It runs
no external diff/textconv, hooks, network fetch or write operation. Missing or
moved source access offers folder permission recovery and Projects; it never
silently substitutes the vault repository or rebinds the project. Only a project
that records no binding reads the granted work tree the folder lies in,
and it writes no binding.
Project-bound reads use the Unix confined metadata reader and remain unavailable on Windows.
Direct picker-granted source reading follows the separate standalone path below.

Reads are bounded at 2,000 first-parent commits, 8 MiB history output and 20,000
path records. Partial reads state that coverage is incomplete. File comparisons
show at most 32 KiB; binary, unavailable, stale and truncated states remain
explicit. An expired patch offers Read again, which reads history again
and returns focus to Code with the chosen period retained. It does not repeat
the expired patch request. Calendar inputs and selection survive route changes within the same vault
session, after the source revisions are re-read and match. Dates are retained after
read errors; an obsolete response cannot replace a newer scope.

There is no semantic approval, agent attribution, background collection or last-read checkpoint.

## Public pull request inventory

Pull requests are the first reader in Originals; switching views or periods makes no GitHub or model request. A named public GitHub repository is read only after an explicit action. PRs are selected by their update time in the chosen local dates, across open and closed states; this is not a list of PRs merged in those dates. The moving GitHub list is not an atomic snapshot, so omissions remain possible. Each original shows its repository, version and fetch time; selected originals replace the list and preserve the return target. Long lists can be searched by title or number.

An action reads no more than five pages, 2 MiB and 60 seconds. Pagination can continue explicitly when a safe cursor is available. Fetches are unauthenticated, use fixed GitHub HTTPS endpoints, and send no Git credentials or source code. Errors preserve earlier results and do not establish that a repository or PR is absent. Session memory retains at most 400 original versions and 16 MiB across up to 32 source scopes, and omits originals over 512 KiB. Changed versions and omissions remain visible. Clearing the session copies does not change GitHub. This direct inventory currently supports public github.com repositories only; private account access and ACP explanation are not yet available.

Identified omissions from either the native read or session storage limits remain visible, with any unlisted omissions explicit. PR originals open directly from the list; in-app PR analysis remains unavailable until its agent and data boundaries are verified.

## Standalone source access

The installed launch chooser also offers Review. Choose a Git repository directly in Review;
this grants source reading only and does not create/open an ontology or grant vault writes. The chosen repository
must itself be the Git worktree root; choosing a child does not authorize its parent repository.
Models is reachable without a vault and returns to the same repository/calendar. Local connection checks without
a vault use a fixed Atlas app-data audit location and send no repository text. Full commit messages and explicitly fetched public GitHub PR descriptions remain inspectable as author records.
In the earlier combined briefing, an optional action reads public GitHub PR descriptions matched to first-parent commits, where authors may have recorded reasons and validation. The separate commit-only explanation retains its missing-context limit. PR lookup never starts a model request automatically. A failed refresh keeps previously collected PR versions and the explanation for the same repository and period, with an explicit freshness warning; a successful empty response still replaces them. The earlier combined briefing keeps bounded local copies of these matched PR originals (400 records / 16 MiB, 512 KiB per entry); the direct PR inventory uses session memory only. Returning to the granted source and selecting matching history opens eligible saved copies without GitHub or model requests, with their original read times and remotely unchecked coverage. A moved base-branch tip can reuse eligible integrations; another folder/object or remote cannot. Refresh is explicit. Saved-copy management remains available without a usable source or a nonempty period; clearing all copies preserves open session originals and fences pending saves. Save failures and omissions remain visible. Recognized GitHub rate limits stop the remaining lookup, show the provider retry time when available, and temporarily disable only PR reading until that time. The button becomes available without sending automatically; local sources and explanation previews remain usable.
A connected local text model can propose a passage-cited explanation after a whole-record source preview.
Invalid citations or incomplete model responses are rejected; the original records remain readable.
Korean explanations request Hangul prose. Responses with Han or kana text absent from their cited sent passages are rejected across titles and claims; literal source names remain intact. This detects foreign-script drift, not translation correctness. The reader can inspect a rejected response and explicitly retry without changing the originals.
Coverage limits and author-reported checks are explicit. Transfer metadata is recorded in fixed app data,
without storing source text. Repository, PR descriptions and accepted explanations survive a Models round trip
in tab memory, scoped to the source snapshot and selected period. This prototype has not established explanation quality or user acceptance.

Git/PR author checks and limits are conservative source quotations, eligible only under recognized explicit author section labels. Unsupported model classifications are omitted with partial coverage. Missing or unrecognized records remain unexplained; quoted author observations do not certify current repository health.

Completed-part choices include their first supported theme title as well as ordinal and status. Original readers offer return controls at both ends, naming the source list when opened there and the explanation when opened from a citation, and restoring the exact source button. A completed explanation does not move focus or scroll away from an open original reader.

Period explanations partition all fitting collected complete records into disclosed sequential local requests. Validated parts stay readable in session memory after Stop or a failed request; explicit continuation retries the interrupted stage. A final compact overview uses selected exact original passages rather than generated summaries as evidence, with selected/omitted passage coverage and one part visible at a time. Confirmed responses, uncertain interrupted delivery, unattempted records and citations are separate; none establishes a complete semantic explanation. Source/model/capacity/language changes preserve attributed old results but require a new plan. Oversized or incomplete originals remain named gaps. Closing the app clears this progress.

Originals uses the repository/calendar toolbar and separate Pull requests, Commits and Files views. The earlier combined briefing remains an explicitly labelled separate view with its Overview and Sources modes. Before a summary exists, Overview shows up to five recorded author messages with their source identities and lets the reader open an original directly; it labels an unrequested PR lookup as unchecked. Overview presents one report column, with source counts, validity and unchecked-copy provenance kept visible. Coverage contains exact processing/omission accounting, completed-part selection and rejected-response inspection; Settings contains model configuration, public-PR transfer details and saved-copy management even without a usable source. Switching views sends no PR or model request and retains reading position. Exact citations open Sources and return to their claim; list originals return to their row. Leaving Review and returning in the same app session restores the open original, its reading position and its return target, scoped to the source snapshot and period; expanded source lists remain expanded. If the originating explanation has been replaced, returning focuses the current summary heading instead of an unrelated claim. Long author checks use exact-source entries instead of repeated full quote blocks, while recorded limits stay visible. Stop and recovery remain reachable while reading Files.

PR originals render as a single Markdown document for reading, with headings, lists, tables and intact code fences. Source text remains available verbatim, including Markdown syntax; commit messages stay plain text. Embedded images are links only and never load automatically, HTML is not executed, and only explicit HTTP(S) links navigate externally. Citations scroll to the matching rendered block; definition-only passages and citations into the middle of compound blocks fall back to exact text. The reader can still explicitly switch back to formatted reading; that choice and reading position survive route and period returns for the open original. A newly opened citation gets its own precise-text fallback. Source bytes, passage IDs and versions remain unchanged.

The explanation preview leads with source counts, the model and destination. Request totals and any extra overview transfer stay visible before starting; exact bytes, execution details and original text are available on demand. Unsendable sources remain visible, and generated explanations and progress are explicitly session-only. Inspecting or cancelling a plan sends no model request.
