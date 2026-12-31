---
id: 5411231e-6625-4432-83e1-d5a95b5d878a
date: 2026-12-31
---
## 2026-12-31 — Work shows what an overwrite takes away, and hands the next step to the agent

**Why**: in the hidden build of 2.22.0 an agent asked to write `src/cart.ts` anew. The card showed five new lines and said that the present text would be lost, not which lines. The four lines that went were seen only afterwards, under the changed files. The card for what is left gave a sentence to copy: a commit took a copy, a press in the terminal, a paste and Return.
**Prior**: extends the row *One file* of `surface-exceptions-workshop.md` (`d1512910`) and its row *What Atlas types*, whose means it uses. Reverses the line "Atlas sends nothing" of the card for what is left, for tasks of Atlas alone.
**Decision**: (1) `task_ask_file` reads one file as a request to write it whole stands: the one that request names, inside the task's folder, 1 MiB at most, by the same rule for secret names, no link followed. The page names the request, never a path. Rust compares it with the text asked for and returns rows, and Git says whether the newest commit has it: where it does not, the card says that Git cannot bring it back and neither answer leads. It is read once more as Allow is pressed; another text is shown first. A file that Git ignores is shown too. A secret name gets the same answer whether or not the file is there. (2) The next step is a message to the task's agent, sent on the person's press by the means the message box has. Commit and push take one press, a merge two. An ended conversation is continued with it. No step is sent by itself. (3) An agent of another app gets the sentence to copy, as before.
**Dissent**: one press on commit takes files the person did not look at; the changed files stand right under the card, and the agent writes the message. The merge is worded for the agent, which decides how it merges.
**Falsifier**: a person allows an overwrite and says afterwards that the card did not show the loss; or a step pressed here is undone by hand more often than one typed into the terminal.
**Owner**: Stark
