# Review queue

## Person and moment

A person reviewing an agent's changes switches between the To review and Unverified tabs while an
agent turn runs, and must never miss a request the agent makes or lose a document they save.

## Acceptance criteria

1. **Empty.** With no documents, To review reads `Nothing to review`.
2. **Largest.** With more than 50 documents, To review lists the first 50 and ends with
   `Show all <n>`, where `<n>` is the number of documents.
3. **Error.** When the folder read fails, To review reads `Could not read the folder` and offers
   `[Retry]`; it never reads `Nothing to review`. Retry reads the folder again.
4. **Requests are seen.** While a turn runs, every permission request it made appears on the
   visible screen, whichever tab is selected and whichever tab started the turn, and follows the
   person when they switch tabs: in the open Unverified conversation while Unverified is selected
   with its dock open, and otherwise on the work card.
5. **One save.** Pressing Save again while a save is still running does nothing: when the save
   finishes, the document is in the folder and appears once, also after the folder is read again.
6. **Every title has a slug.** Every listed title with a letter or digit, in any script, shows a
   non-empty slug in parentheses, Hangul titles included. A title with neither shows `()`.

## States

| State | What the screen shows |
|---|---|
| Empty | `Nothing to review` |
| Loading | out of scope: the read is synchronous in this build |
| Error | `Could not read the folder` and `[Retry]` |
| Largest | 50 rows and `Show all <n>` |

## Out of scope

- Styling and layout; the build prints the screen as text.
- Editing a document.
