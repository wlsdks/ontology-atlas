import { type NativeErrorLookup, nativeErrorMessage } from '../desktop-shell/native-error';

/**
 * What a model send answers the WebView. No function here sends: the app composes every request and
 * writes its audit line (`src-tauri/src/llm/`), and a page only starts a turn or a briefing.
 */

/** Rust `LlmChatEcho` (serde camelCase). */
export interface LlmChatEcho {
  status: number;
  body: string;
  host: string;
  durationMs: number;
  loggedAt: string;
}

/**
 * Rust answers `<code>: <English detail>` (`src-tauri/src/coded_error.rs`). Without a lookup the payload
 * is untouched.
 */
export function llmChatErrorMessage(error: unknown, lookup?: NativeErrorLookup): string {
  return nativeErrorMessage(error, lookup);
}
