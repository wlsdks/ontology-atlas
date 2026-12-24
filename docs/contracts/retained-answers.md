---
title: Retained answers and explicit revisions
doc_type: contract
status: current
area: library
stores: wiki/answers/
contract_version: 1
enforced_by: [src/features/library/lib/questions/answer-revision.ts, src-tauri/crates/folder-answers/src/library/answer_reviews.rs]
---

# Retained answers and explicit revisions

Library can be used without code or ontology nodes. Its question entrance lists
the current tips of retained answer histories under `wiki/answers/`. Two tips of
one history remain alternatives; the app does not choose a winner by date.
An earlier answer leaves the index, local search, the question's candidates and the
agent's check; the current answer says how many it has and opens them, and an
earlier one, opened, says so first and leads to the current one.

## Evidence and authority

Atlas answer filing does not modify source originals. A saved answer is a draft interpretation,
not approved ontology meaning or a verified statement. `source_hash` remains
`unmeasured` when the answer has no validated source-read receipt. A passive file
observation is stored separately and never clears that uncertainty.

A saved answer asks for a review when a source it cites changed or is gone, when
a wiki page it links was written again, or when a source that came or changed
since is about its question by the folder's own word search. Rust decides it
(`answer_reviews.rs`), and a source words cannot judge counts as being about it.
Such a source is a candidate for consideration, not a proven dependency.

## Markdown record

These optional fields extend ordinary wiki pages; they do not add ontology kinds
or graph relations. Legacy answer pages remain readable with unknown observation
and history state where no record exists.

| Field | Meaning |
|---|---|
| `answer_question` | The retained question |
| `answer_thread` | Vault-relative slug of the history's first retained answer |
| `answer_previous` | Previous answer slug, absent on a first filing |
| `answer_previous_hash` | SHA-256 of the exact previous Markdown text used in the comparison |
| `answer_observed_at` | Time of the separate source-byte observation |
| `answer_scope_sources` | Original paths available to that observation/refresh scope |
| `answer_source_observations` | Cited original paths mapped to observed SHA-256, or `unmeasured` |

Canonical wiki sections remain Summary, Facts, Decisions, Open questions and Not
in sources. Refresh preserves the proposed section structure. A cited question
must not become a fact merely because it contains a citation. The prior answer
is also linked in the last line, in the reader's language, so history remains
navigable as ordinary Markdown. `summary` is the answer's own first sentence.
Initial filing also preserves explicit canonical sections. Unclassified material
in a partly structured response stays in Summary; it is not silently dropped or
promoted to Facts. Unstructured responses retain the existing filing behavior.

Body citations can open the original's source panel with their cited locator.
Unavailable navigation and missing originals are different states. This does not
claim an in-app full-text viewer for every source format.

## Refresh and review

1. The person explicitly asks the connected coding agent for an updated draft.
   The request names the selected question, exact prior text and available
   originals. Provider traffic follows the existing coding-agent boundary.
2. The agent returns a proposal. Automatic wiki-write permission is suspended
   during that refresh. Retained answer paths also require review during ordinary
   source compilation; the compile brief reports affected answers separately.
3. The band over the answer names the source that was read and puts the first
   sentence of the earlier answer and of the new one together; the whole of
   either opens in the same reader. The draft is on no disk: it lives until the
   person takes or refuses it, or quits the app.
4. On one press the app rechecks the previous text and observed original bytes,
   then exclusively creates a fresh Markdown file. Existing paths are never
   overwritten. A refused save stays in the band with its reason.
5. A post-create recheck can require further review. This is not an atomic
   transaction over every original and page. The new draft is retained rather
   than deleted, and its recorded observations allow later re-evaluation.

Undo deletes the new file only while it still holds the text Atlas wrote, so a
later edit is never removed; the earlier answer is current again and the draft
waits as before. Reading history does not require a new model call. Starting a refresh does, and the action names the agent request explicitly.

Refresh reuses the existing runtime permissions; it does not create a read-only
filesystem sandbox. The app withholds automatic approval for permission requests
it receives, and its own filing path preserves previous files. An agent's direct
filesystem writes that do not request permission are outside that callback. In
particular, the current Codex adapter follows the existing decision accepting
in-vault direct writes. A read-and-propose prompt is an instruction, not enforcement.
Input rechecks detect a changed previous answer before Atlas files a revision;
they cannot undo or prevent an agent's independent edit.

No request the app writes asks an agent to edit a page under `wiki/answers/`. A
finding of the wiki check that an answer should settle offers this refresh, not
a fix, and an answer is never asked to link or be linked.

## Agent and terminal access

An agent can read a retained page with `get_concepts` using its
vault-relative slug and `body: "full"`. Non-kind wiki pages expose their full
Markdown and metadata without joining the ontology graph. A terminal reader
reads the wiki's Markdown files directly. MCP `validate_wiki` checks the
existing page/folder contract, not entailment or semantic superiority. A newest
answer may still have an advisory orphan finding until another page links it.

The implementation lives in `src/features/library/lib/questions/answer-revision.ts`,
`answer-revision-store.ts`, and the Library view.
