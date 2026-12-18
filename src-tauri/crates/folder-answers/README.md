# folder-answers

The questions a screen asks of the folder Rust holds. The app's commands (`src-tauri/src/open_vault/`)
and the faked runtime of the tests (`site-data serve`) both answer through here. A function takes the
held `OpenFolder`, joins it to the rule crate that decides, and gives back the row the screen draws.

| File | Answers |
|---|---|
| `src/graph.rs` | What a change reaches, the folder's health, what changed since a baseline |
| `src/validation.rs` | What the validator and the meaning findings say |
| `src/library/` | The sources, the wiki pages and what each compiled: the rows, the wiki's column, the Sources table and a round's check |
| `src/evidence.rs` | What the dates and hashes Git gave say of each concept |
| `src/tree_facts.rs` | The tree, the census and the folder's shape |

No rule is written here: a decision that the MCP server also makes belongs in the rule crate.

The Library keeps what it worked out of each open folder between questions (`Libraries`), because
reading every wiki page again for each answer would cost the whole wiki. Both callers take what it
needs of the folder in the folder's turn (`HeldNotes::of`) and answer after it, so a save never waits
for a page to be read.
