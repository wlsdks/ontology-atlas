import { nativeInvoke } from '@/shared/lib/desktop-shell/native-invoke';

import type { AgentAccountsLink } from './agent-accounts-link';

/** Calls the commands of `src-tauri/src/app_shell/agent_accounts.rs`. */
export const agentAccountsLink: AgentAccountsLink = {
  whoIsSignedIn: async (tool) => {
    const invoke = nativeInvoke();
    return invoke ? invoke('agent_sign_in', { tool }) : { is: 'notSupportedHere' };
  },
};
