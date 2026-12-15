# Vendor Response Fixtures

Locks three types of OpenAI-shaped responses (text-only, tool calls, errors), the shape
Compile's local model answers in. The contract is whether the adapter folds them into
`NormalizedResponse`. If the format changes, update both fixtures and the adapter in the
**same PR**. The panel's vendors are read in Rust (`src-tauri/src/llm/agent_turn/`).

Response bodies are not logged to audit logs (only lengths), so what is here are format
examples readable from public documentation, not user data.
