# map-analysis-record

The map analysis record of a vault, `.ontology-atlas/map-analysis.jsonl`: the one fixed place it is
kept and the state the map reads it as (`absent`, `unreadable`, or its analyses). It opens no file.
The MCP server writes the record; the app (`src-tauri/src/vault/map_analysis_record.rs`) and the
`site-data` program, which answers the browser tests' faked app runtime, read it.

| File | What it gives |
|---|---|
| `src/lib.rs` | `RECORD_FOLDER`, `RECORD_FILE`, `RECORD_PATH`; `MapAnalysisRecordState` and the `MapAnalysis` it holds, in the field names the page reads |
