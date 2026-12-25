# folder-answers

The questions a screen asks of the folder Rust holds. The app's commands (`src-tauri/crates/vault-screens/src/open_vault/`)
and the faked runtime of the tests (`site-data serve`) both answer through here. A function takes the
held `OpenFolder`, joins it to the rule crate that decides, and gives back the row the screen draws.

| File | Answers |
|---|---|
| `src/graph/` | `reach.rs`: who depends on a concept, how far its relations go and the shortest way between two; `health.rs`: the six checks over the held notes; `changes.rs`: the baseline the page stores and what changed since it |
| `src/validation/` | How many problems the folder has, what is wrong with one document, its lists, what is unsaid, what waits for a person, what is not mapped, and where a concept starts in code |
| `src/library/` | The sources, the wiki pages and what each compiled: the rows, the wiki's column, the Sources table and a round's check |
| `src/evidence.rs` | What the dates Git gave say of each concept, when each note changed, and which concepts a file touches and why (`evidence/file_concepts.rs`, the only rule for it) |
| `src/tree_facts.rs` | The tree, the census and the folder's shape |

No rule is written here: a decision that the MCP server also makes belongs in the rule crate.

The Library keeps what it worked out of each open folder between questions (`Libraries`), because
reading every wiki page again for each answer would cost the whole wiki. Both callers take what it
needs of the folder in the folder's turn (`HeldNotes::of`) and answer after it, so a save never waits
for a page to be read.
