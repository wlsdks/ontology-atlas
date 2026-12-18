# folder-views

The lists a folder is read as. The holder of an open folder hands over its rows, keeps what it gets
back, and after a save hands over only what changed. Nothing here reads a file, and every answer
names a row by its position in the holder's own list.

| List | Whole | After a change |
|---|---|---|
| Index of the map | `IndexTree::new` | `ConceptGraph::update`, then `IndexTree::update` |
| Documents tree, in four orders | `DocumentTree::new` | `DocumentTree::update` |
| Notes about a project | `RelatedDocuments::new` | `RelatedDocuments::update` |
| Collections, counts and shape of the folder | `FolderDocuments::new` | `FolderDocuments::update` |
| Wiki index | `WikiIndex::new` | `WikiIndex::update` |
| Source groups | `SourceGroups::new` | `SourceGroups::update` |
| Map census, domain census, degrees, nearest domains, project metrics, realm ledger | a function over `ConceptGraph` | the same function |
| Tags of the collection on screen, Sources table | `tag_index`, `source_table` | the same function |

The lists of the last two rows have no update on purpose. Each is made whole from numbers already
held in under 0.4 ms at 20,000 notes, and one moved concept can change any row of them, so following
a change would cost a second copy of the answer to save less than a frame can show.

A name's order comes from the caller: `NameOrder::new(collation::compare_text, collation::sort_key)`
for a language whose tables `answer-format` has. The crate holds no tables.

## Proof

- `tests/recorded_lists.rs`: equal to the app's TypeScript over recorded folders, in Korean,
  English, Japanese and Chinese. `node scripts/folder-views/write-recorded-lists.mjs` writes the
  answers and `--check` says whether the TypeScript still gives them. The answers of a list whose
  TypeScript is gone stay as it last gave them.
- `tests/edit_batches.rs`: equal to the list made whole after each of 200 random batches of changes.
- Times: `scripts/folder-views/time-lists.mjs` names the two commands.
