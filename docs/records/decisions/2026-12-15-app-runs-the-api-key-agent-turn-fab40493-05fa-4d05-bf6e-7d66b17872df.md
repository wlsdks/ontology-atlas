---
id: fab40493-05fa-4d05-bf6e-7d66b17872df
date: 2026-12-15
---
## 2026-12-15 — The app runs the API-key agent's turn

**Why**: the WebView composed every provider body and declared the scope its audit line recorded, so a page bug or an injected script could send more than its line said, run any allowed tool call outside a turn and read its reply, or send a key through `llm_chat`. A page can still drive the tools, through turns it starts and gates it answers, but each step is now a send the app composes and logs.
**Prior**: carries 2026-11-29 "Vault-size work, shared rules and file access move to Rust" (`70acd733`) on to the agent's turn; keeps 2026-11-29 "The API-key agent calls the bundled MCP server" (`babe4baa`), its allowlist, cut and `toolReplies`, and moves where they run.
**Decision**: the runner in `src-tauri/src/llm/agent_turn/` composes each request, writes and syncs its audit line, then sends; the one function that sends takes that line by value, and the line's scope is the runner's own count of the body. The WebView starts a turn with `agent_turn`, declares no scope, body or tool, and can no longer run a tool call or use a key through `llm_chat`, which now serves only a local model. The gate stays the WebView's: `agent_turn_gate` answers the one call that waits, and a held write is applied by its id with the arguments the app kept. Preview and Apply-error text still reach the card; no other tool reply's text crosses. Stop, a reload and a closed window end the turn, started or waiting to start, and finalize its line. A reload also cancels every other model request of that window (source briefing, Compile's `llm_chat`, the pull-request briefing and inventory), which the plan had left running: the page that would show their answers is gone. Each already ends on Stop as cleanly: the line is finalized, a briefing's copy is published atomically or not at all, and an inventory scan lives only in memory.
**Dissent**: the gate is still decided in the WebView.
**Falsifier**: an `agent` line whose scope differs from a recount of the body, a send with no line, or an event field outside `writeHeld.shown` and an Apply error that carries reply text, apart from the model's own words.
**Owner**: Stark
