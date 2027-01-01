# vault-edit

The exact new text of the vault files a write changes. A write tool names what it means to change
(a key, a body, a new node, a reference moved by a rename); this crate returns whole file texts that
differ from the old ones in those lines and nowhere else. It reads documents `vault-document` already
read and writes nothing: applying a plan is `confined-files`' job, and the checkpoint in `mcp-server`
decides whether a write may happen at all.

| Question | File |
|---|---|
| What can a key be set to? | `src/setting.rs` |
| How is one entry spelled in the file? | `src/serialized_frontmatter.rs` |
| How are lines changed, a body replaced, a new file made? | `src/document_edit.rs` |
| In which form is a list or the notes map written? | `src/held_value.rs` |
| How does one entry of it change, with the lines beside it kept? | `src/value_edit.rs` |
| How is a whole key set or removed, and what does that take out of the file? | `src/key_patch.rs` |
| Which comments did a change take out? | `src/comments.rs` |
| What in a whole frontmatter does no read show? | `src/unread_text.rs` |
| What are a node's keys while a patch is judged? | `src/node_fields.rs` |
| What does a new node start with? | `src/new_node.rs` |
| Who is a node: mint, check, merge? | `src/identity.rs` |
| Where does the `path:` of a merged node go? | `src/absorbed_path.rs` |
| Which key holds a relation, and when does a stored reference name a node? | `src/relation_keys.rs` |
| What moves when a node is renamed, merged or changes kind? | `src/backlink_rewrite.rs` |
| Is a file reserved for a person? | `src/reservation.rs` |
| How does the app's editor save, and where does it differ from an agent's write? | `src/editor.rs` |
| What slug does the app's editor give a title? | `src/editor_slug.rs` |
| A file read for editing | `src/source_document.rs` |

Rules this crate keeps:

- A line a change does not name is kept byte for byte: comments, quoting, key order, a byte order
  mark, carriage returns and number text.
- An edit that would lose text the reader does not carry is refused with the key it is in. Every edit
  of one entry is read back, and refused when another key or the body reads differently.
- A whole key that is set keeps the lines of the entries that stay. A comment that goes is given back
  with its line number, and text that no read shows (block text, words under an item) refuses the edit.
- A file that is not UTF-8 is refused, never rewritten with replacement characters.
- It reads only the files it is given a path to (the node written and, for a rename or a merge, the
  files that refer to it), and it names no tool.
- The app's editor saves through `src/editor.rs`, which makes the same line edits and differs only
  where an agent's write would refuse what a person may do or change a note's shape: a note with no
  frontmatter stays plain, an unclosed block is text, a patch refused for unread text replaces the
  lines the person saw, and a rename moves links as the app's reader resolves them, reporting a
  referrer it cannot change. It does not read the `human_decides` reservation, which keeps agents
  off a note, not its person. `tests/editor_saves.rs` holds the editor's old bytes and names each
  declared difference.
