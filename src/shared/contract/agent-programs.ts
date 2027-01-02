// Generated from the crate `agent-programs`; do not edit. Regenerate with
// `ATLAS_WRITE_CONTRACT=1 cargo test --manifest-path src-tauri/Cargo.toml -p agent-programs --test every_program`.

/** What the page asks of each agent program Atlas has a recording of; no other is in it. */
export const AGENT_PROGRAMS = [
  {"askingMode":"default","asksInARunningTurn":true,"asksToTrustHooks":false,"command":"claude","hasItsMark":true,"id":"claude-acp","name":"Claude","opensInAskingMode":false,"provider":"Anthropic","readsServersFrom":null,"settingsMakeItAsk":true,"signInCommand":null,"taskPicksAccount":true,"tellsModeChangesFirst":true,"tool":"claudeCode"},
  {"askingMode":"read-only","asksInARunningTurn":false,"asksToTrustHooks":true,"command":"codex","hasItsMark":false,"id":"codex-acp","name":"Codex","opensInAskingMode":true,"provider":"OpenAI","readsServersFrom":"codex-config","settingsMakeItAsk":false,"signInCommand":"codex login","taskPicksAccount":false,"tellsModeChangesFirst":false,"tool":"codex"},
] as const;

/** The agents Atlas only starts in a terminal. */
export const PLAIN_AGENTS = [
  {"id":"copilot","name":"GitHub Copilot"},
  {"id":"opencode","name":"OpenCode"},
  {"id":"antigravity","name":"Antigravity"},
] as const;
