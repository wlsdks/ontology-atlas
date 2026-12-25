# folder-views

The lists a folder is read as. The holder of an open folder hands over its rows and gets the lists
back. Nothing here reads a file, and every answer names a row by its position in the holder's own list.

| List | Made by |
|---|---|
| Index of the map | `IndexTree::new` over a `ConceptGraph` |
| Containers, degrees | methods of `ConceptGraph` |
| Map census, domain census, nearest domains, project metrics, realm ledger | a function over a `ConceptGraph` |
| Documents tree, in four orders | `DocumentTree::new` |
| Notes about a project | `related_documents` |
| Collections, counts and shape of the folder | `FolderDocuments::new` |
| Tags of the collection on screen | `tag_index` |
| Wiki index | `WikiIndex::new`, then `WikiIndex::update` |
| Source groups, Sources table | `SourceGroups::new`, `source_table` |

Every list is made whole when it is asked for, and only the wiki index also follows a change: the
Library holds it between questions. Whole, each of the others takes a few milliseconds at 20,000
notes, less than a second way to reach the same list would be worth.

A name's order comes from the caller: `NameOrder::new(collation::compare_text, collation::sort_key)`
for a language whose tables `answer-format` has. The crate holds no tables.

## Proof

- `tests/recorded_lists.rs`: equal, in Korean, English, Japanese and Chinese, to what the app's
  TypeScript answered for recorded folders before each list moved here. The recorded files are no
  longer written: each holds its input beside the answers.
- `tests/wiki_index_changes.rs`: a followed wiki index is equal to the one made whole after each of
  200 random batches of changes.
- Times: `scripts/folder-views/write-timing-input.mjs` names the two commands.
