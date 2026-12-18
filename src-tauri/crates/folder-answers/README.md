# folder-answers

The questions a screen asks of the folder Rust holds. The app's commands (`src-tauri/src/open_vault/`)
and the faked runtime of the tests (`site-data serve`) both answer through here. A function takes the
held `OpenFolder`, joins it to the rule crate that decides, and gives back the row the screen draws.

| File | Answers |
|---|---|
| `src/graph.rs` | What a change reaches, the folder's health, what changed since a baseline |
| `src/validation.rs` | What the validator and the meaning findings say |
| `src/library.rs` | The sources, the wiki pages and what each compiled |
| `src/evidence.rs` | What the dates Git gave say of each concept, when each note changed, and which capabilities cite a path |
| `src/tree_facts.rs` | The tree, the census and the folder's shape |

No rule is written here: a decision that the MCP server also makes belongs in the rule crate.
