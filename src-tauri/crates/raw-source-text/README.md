# raw-source-text

The text of a raw vault source (a file below `sources/`) cut into the units a wiki citation anchor
names: `[[src:sources/plan.docx#h:scope]]`, `#s1r4`, `#r3`, `#l7`. It is given bytes, never a path:
the disk is `confined-files`' (`VaultRoot::read_raw_source` for the MCP server, the app's
`src-tauri/src/source_text.rs` for a screen), and this crate names neither `std::fs` nor
`std::process`. Start at `read_units`, the window an agent asks for, or at `read_whole_source`, every
unit for a screen.

| File | Owns |
|---|---|
| `src/read_units.rs` | `read_units`: bytes and an extension in, a window of units out, and the notes an agent reads (a PDF, a file no reader knows, a binary file, a quote that never closes, headings that repeat) |
| `src/whole_source.rs` | `read_whole_source`: every unit at once, refused past 2,097,152 units or 192 MiB of text rather than cut short |
| `src/source_passage.rs` | `read_source_passage`: the units an anchor names, two either side, and the numbered anchors of headings that repeat when the bare one names none |
| `src/source_outline.rs` | `read_source_outline`: DOCX headings, Markdown headings by line (frontmatter and fenced code left out), and sheets with their rows |
| `src/searchable_units.rs` | `SearchableUnits`: one source's units kept for the app's source search, lower-cased once in one buffer with a bit for each capital, so a unit is given back as the file wrote it; `find` answers the first unit that holds a needle, cut to the 2 KiB around it when it is longer, and how many do. `read` folds each unit as it is cut and refuses a file with more text than 20 MiB and three times its own size (no text file has) |
| `src/source_reply.rs` | `SOURCE_MAX_BYTES`, the 100 MiB limit every reader of a source shares; a PDF or another format with no reader is answered at any size. `reply_for`: the reply a screen gets, with the file's hash, time and size, or the coded refusal (`source-file-too-large`, `source-text-too-large`, `source-damaged`); the app's commands and `site-data serve` both answer with it |
| `src/source_format.rs` | `SourceFormat`: which reader an extension asks for, and whether there is one |
| `src/unit_window.rs` | `UnitWindow` and the collector that counts every unit and keeps the window, so a hundred-megabyte log costs a pass and not a list |
| `src/unit_sink.rs` | `UnitSink`: what a reader offers its units to, a window or a whole read |
| `src/citable_unit.rs` | `Unit`: the anchor, where the unit sits (heading, sheet) and its text |
| `src/plain_units.rs` | Text by line, CSV and TSV by record, HTML by the lines a browser shows |
| `src/docx_units.rs` | A DOCX by paragraph, headings numbering their own anchors |
| `src/xlsx_units.rs` | An XLSX by row, shared strings and cached formula values resolved |
| `src/zip_archive.rs` | A ZIP's entries, unpacked on request under a budget; nothing it declares is believed |
| `src/office_xml.rs` | A DOCX or XLSX part read with quick-xml's namespace-aware reader: elements by namespace and local name, references and CDATA as text, depth and declarations bounded |
| `src/markup_scan.rs` | The forward scans an HTML file is read with, and the references XML and HTML spell characters with; no pattern backs up |
| `src/heading_slug.rs` | A heading's title as an anchor spells it |
| `src/units_error.rs` | `UnitsError`: a DOCX or XLSX that is not one |

## What it promises

- A hostile file's cost is bounded: every scan moves forward, a ZIP entry inflates at most to what
  it declares and to the 64 MiB one read may unpack, two entries over the same bytes are refused,
  and units outside the window are counted and never built. An XLSX cell borrows its shared string,
  and a row past 64 MiB of text (a 1,789-byte file can name a megabyte 300 times) is refused before
  its cells are joined; a search refuses a row past its own limit the same way. The window stops building units once it
  holds its 60,000 characters, so at most two units over that are ever built.
- A whole read refuses a ZIP entry whose bytes do not match their recorded CRC-32, because a screen
  shows them as the document's own words. `read_units` does not check it, as it never did.
- A DOCX or XLSX part is read as XML with its namespaces resolved: `<x:row>` and `<ns0:p>` are a
  row and a paragraph when their prefix is bound to SpreadsheetML or WordprocessingML (transitional
  or strict), and a part that declares no namespace is read by the prefixes Office writes. CDATA is
  text; no entity a file declares is expanded (`&e9;` stays as written). A part stops being read
  where it stops being XML, past 512 open elements or past 128 namespace declarations in scope,
  which bounds what finding a name's namespace costs; the reply's note then names the part and the
  byte where its reading stopped, and `CitableUnits::stops` says the same as data. A screen's three
  replies carry `stopped`, so it never calls a place missing that may be in the part not read.
- A reference that names no character (`&#99999999;`) stays as written; one bad reference no longer
  fails the read.
- A text format whose first 8,000 bytes hold a NUL (Git's own test) is reported as `binary` with
  nothing read, so garbage is never cited as text.
- Anchors are what the JavaScript server wrote, so a wiki page written before keeps pointing at
  the same unit (the differential corpus cases `read-source-office-and-tables` and
  `read-source-hostile-files` replay both servers and compare the anchors byte for byte), and
  `tests/passage_golden.rs` replays the units, passages and outlines recorded from the JavaScript and
  TypeScript readers in `tests/fixtures/source-passage-golden.json`.
