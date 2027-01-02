import { definePreference } from './preference-storage/define-preference';

/** What becomes of the agents as Atlas quits. Rust obeys it where the page cannot be asked (`src-tauri/src/app_shell/agents_after_quit.rs`). */
export type AgentsAfterQuit = 'goOn' | 'stop' | 'ask';

export const AGENTS_AFTER_QUIT: readonly AgentsAfterQuit[] = ['goOn', 'stop', 'ask'];

export const agentsAfterQuitPreference = definePreference<AgentsAfterQuit>({
  key: 'ontology-atlas:agents-after-quit:v1',
  values: AGENTS_AFTER_QUIT,
  fallback: 'ask',
});
