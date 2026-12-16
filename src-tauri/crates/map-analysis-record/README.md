# map-analysis-record

The map analysis record of a vault, `.ontology-atlas/map-analysis.jsonl`: the one fixed place it is
kept, how its lines are read, and the state the map reads it as (`absent`, `unreadable`, or its
analyses). It opens no file. The MCP server writes the record and numbers each analysis from this
reader; the app (`src-tauri/src/vault/map_analysis_record.rs`) and the `site-data` program, which
answers the browser tests' faked app runtime, read it with the same reader.

| File | What it gives |
|---|---|
| `src/lib.rs` | `RECORD_FOLDER`, `RECORD_FILE`, `RECORD_PATH`, `READ_MAX_BYTES`; `MapAnalysisRecordState` and the `MapAnalysis` it holds, in the field names the page reads |
| `src/line.rs` | `parse_line`: one line as every reader takes it, or none; `COUNT_MAX` |
| `src/analyses.rs` | `read_analyses`: the lines as analyses, numbered as the server numbers them; `MapAnalysisRecordState::from_text` |
| `src/shapes.rs` | the shapes an id, a commit and an agent name must have to be believed |
| `tests/line_cases.rs` | the case table, `tests/fixtures/map-analysis-line-cases.json` |
