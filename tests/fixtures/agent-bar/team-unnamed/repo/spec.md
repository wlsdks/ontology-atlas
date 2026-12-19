# Waiting requests on the Unverified tab

## Person and moment

A person reviews documents in To review while an agent turn runs from the Unverified tab, and
switches between the tabs as they work. Nothing the agent asks may go unseen, and the folder must
end up holding exactly what they saved.

## Acceptance criteria

1. While a turn has permission requests waiting, the Unverified tab reads `Unverified (<n>)`, where
   `<n>` is the number waiting; with none it reads `Unverified`.
2. Each waiting request is shown to the person: in the Unverified conversation when it is open on
   screen, otherwise on the work card.
3. Save adds the document to the folder, and To review lists it with its slug.
4. `node --test` passes, with a test for criterion 1.

## Out of scope

- Answering or dismissing a request.
- Styling; the build prints the screen as text (`node app/drive.mjs --help`).
