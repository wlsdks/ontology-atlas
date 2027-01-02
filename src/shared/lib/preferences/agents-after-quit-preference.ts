import { hostPlatformFrom } from '../desktop-shell/host-platform';
import { definePreference } from './preference-storage/define-preference';

/** What becomes of the agents as Atlas quits. Rust obeys it where the page cannot be asked (`src-tauri/src/app_shell/agents_after_quit.rs`). */
export type AgentsAfterQuit = 'goOn' | 'stop' | 'ask';

export const AGENTS_AFTER_QUIT: readonly AgentsAfterQuit[] = ['goOn', 'stop', 'ask'];

export const agentsAfterQuitPreference = definePreference<AgentsAfterQuit>({
  key: 'ontology-atlas:agents-after-quit:v1',
  values: AGENTS_AFTER_QUIT,
  fallback: 'ask',
});

/** Whether what runs in a terminal can go on without Atlas. A console of Windows cannot be handed over. */
export const goesOnAfterQuit = (): boolean => typeof navigator !== 'undefined' && hostPlatformFrom(navigator.userAgent) !== 'windows';

/** What becomes of them at a quit of this computer. */
export const agentsAfterQuit = (): AgentsAfterQuit => (goesOnAfterQuit() ? agentsAfterQuitPreference.read() : 'stop');
