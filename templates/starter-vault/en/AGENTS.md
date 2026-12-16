# This folder is an Ontology Atlas vault

The frontmatter in each `.md` file *is* the graph — its nodes and edges.
Before you scan files, **call the `ontology-atlas` MCP server first.** It is
already registered for this folder (`.mcp.json`, `.codex/config.toml`) and
answers with parsing, validation, and relation resolution already done.

| What you want | First call |
|---|---|
| How many of what | `list_concepts({ limit: 1 })`, its `census` |
| The whole node table | `list_concepts` |
| One concept and its neighbours | `get_concepts({ slugs: [slug] })` |
| Who depends on this | `find_backlinks(slug)` |
| Are these two connected | `query_ontology({ operation: 'path', from, to })` |
| Is this vault healthy | `validate_vault({})` |

Do not read frontmatter with `grep` or `sed`. You get the same answer more
slowly, without relation resolution or schema validation.

**Name it the way this vault already does.** `title` is the one canonical name
search matches on; put other languages in `display_ko` / `display_en`. Every
node here keeps an English `title`, so a node whose `title` repeats its
`display_ko` leaves the vault with two languages of canonical name and splits
search.

**Write through the same server** — `add_concepts` · `add_relations` ·
`patch_concept` · `rename_concept` · `merge_concepts`. Before you change or
remove text that is already there, read the node with
`get_concepts({ slugs: ['<slug>'], body: 'full' })` and pass the `revision` it
returns as `expected_revision`. If the write is refused because the file
changed, merge your change into the text the refusal shows, then send it again.
A file written by hand has no `uid:`, and one missing `uid:` fails the whole
graph compile.

**When you are done, ask the graph whether it is done.** Call
`query_ontology({operation:'health'})` and read two checks in particular:

- `components` — a node that is not reachable from the project root belongs to
  no project. New domains do not attach themselves: add
  `add_relations({ relations: [{ from: '<project>', to: 'domains/<new>', type: 'domains' }] })`.
- `relation_recommendations` — a capability with `domain: X` still needs `X` to
  list it back, via
  `add_relations({ relations: [{ from: 'domains/X', to: 'capabilities/<new>', type: 'capabilities' }] })`.

Both were clean on the starter vault, so anything they report is something you
added. Nodes that compile but hang off the project are invisible where it
matters.
