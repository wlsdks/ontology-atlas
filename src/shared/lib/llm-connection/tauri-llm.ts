/**
 * What a model send answers the WebView. No function here sends: the app composes every request and
 * writes its audit line (`src-tauri/crates/model-calls/`), and a page only starts a turn or a briefing.
 */

/** Rust `LlmChatEcho` (serde camelCase). */
export interface LlmChatEcho {
  status: number;
  body: string;
  host: string;
  durationMs: number;
  loggedAt: string;
}
