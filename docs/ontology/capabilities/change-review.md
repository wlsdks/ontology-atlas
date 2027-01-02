---
uid: ebaab2fd-0892-4c85-9bb5-10e63abfcf36
slug: capabilities/change-review
kind: capability
title: Review
display_en: Review
display_ko: 리뷰
domain: domains/human-workbench
elements: []
path: src/views/change-briefing/ui/ChangeBriefingPage.tsx
created_by: "agent:claude-code"
dependencies: [capabilities/evidence-drift-detection, capabilities/project-source-binding]
relation_notes: { capabilities/evidence-drift-detection: "The To review list is the concepts whose cited file changed after them; when that reading changes, the rows and their count change.", capabilities/project-source-binding: The last work and Merged are read in the code folder the map is bound to; without a binding only the repository around the folder is left. }
---

Shows a person, after an agent's work, what to look at again: the concepts whose cited code moved, what was merged since they last looked, and the last work with the code it changed.

The page opens on To review when it asks something, and on Merged only once it is known that it does not (`src/views/change-briefing/model/use-opening-tab.ts:L15-L18`). Merged lists the changes after the newest commit that was on screen at the last visit; a visit ends 30 minutes after its last kept look (`src-tauri/crates/granted-vault/src/merged_looks.rs:L50-L59`). The last work is every commit the checked-out branch adds to the integration branch when they change code, else the newest first-parent commit that changed a code file; work that changed none is counted and passed over (`src-tauri/crates/git-history/src/briefing/last_work.rs:L160-L230`).

## Includes
- Each changed file with its lines in place and the concepts that cite it by path; for a file none cites, its pane says which document names it in its text, or whose code is nearest (`src-tauri/crates/folder-answers/src/evidence/file_concepts.rs`). Merged names the same concepts.
- The question about each waiting concept, asked inside its whole document, or over the code it cites then and now with the document under it, then why it is related to others (`src/views/change-briefing/ui/recheck/QuestionPane.tsx`). The map of what is near it stands beside, and a concept pressed there is read in place while the question stays.
- An agent's first reading of up to ten waiting concepts, a press each time: it marks what the change left right, and leaves the person what is wrong, with words to accept, and what it could not tell (`src/views/library/lib/rounds/recheck-handover.ts`). It changes no sentence.
- Still right, which records that a person checked a document, with its undo. While the default branch is checked out, records go to a branch of their own (`src-tauri/crates/document-recheck/src/recheck/aside.rs`).
- No longer right, where the person writes what is right and their agent corrects the document, with one undo of that turn (`src/views/change-briefing/ui/recheck/Correction.tsx`). That agent records no check; the person presses Still right themselves.
- Merged: pull requests and commits of the connected repository, also by date and by release, with the age of the last fetch.

## Excludes
- Deciding that a cited file moved: `capabilities/evidence-drift-detection`.
- The Unverified tab: `capabilities/recorded-unknowns`.
- Committing and fetching: `capabilities/vault-git-history`.

## Uncertainty
- Citations by path alone, on 32 judged merges of this repository, found 8 of the 27 concepts one judge wanted looked at, and 11 of another judge's 25. Marks from text and from nearness were tried and held back: on 30 judged merges near marks were right 5 times and wrong 6. The To review list still moves only when the exact file a concept cites changes.
- Whether a list that stood on screen was also read is not known; the ten seconds that count as a look are unmeasured.
- How the merged list groups pull requests was not read for this node.
