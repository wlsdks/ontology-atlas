# agent-file-scan

One pass over a repository's agent files for the Harness tab: which paths may be read at all, the
part of a config file that may leave the disk, and what the files, hooks, checks and workflows say.
It opens no file. The app (`src-tauri/crates/agent-harness/src/agent_files/`) hands it the connected repository through
`AgentFileSource`, and the `site-data` program hands it a tree in memory, so the browser tests see
the same scan.

| File | What it gives |
|---|---|
| `src/read_scope.rs` | `read_class` and `list_class`: what may be read and listed, and the secret names never opened |
| `src/projection.rs` | `project`: the part of a settings, hooks, MCP or package file that is kept |
| `src/source.rs` | `AgentFileSource`, the three questions a scan asks, and `Refusal`, why one path was not answered |
| `src/scan.rs` | `scan_agent_files` and the reply, `AgentFileScan` |
| `src/hooks.rs` | the hooks a config names and the script each runs |
| `src/declarations.rs` | the paths a rule, Git hook, check script or workflow says it applies to |
| `tests/recorded_scans.rs` | the app's own answers before this crate gave them, `tests/fixtures/recorded-scans.json` |
