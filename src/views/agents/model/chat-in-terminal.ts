import type { AccountState } from '@/features/agent-accounts';

import type { ChatLane } from './agent-paths';

/** Where the chat with a program of the person's stands, which runs in a terminal and has no sign-in of its own. */
export type ChatInTerminal = 'asking' | 'open' | 'signedOut' | 'unconfirmed' | 'toInstall';

/** What its program just said of the terminal's account goes before what the list of agents found. Pure. */
export function chatInTerminalOf(signIn: AccountState['signIn'] | null, lane: ChatLane): ChatInTerminal {
  switch (signIn?.is) {
    case 'signedIn':
    case 'switched':
    case 'key':
      return 'open';
    case 'signedOut':
      return 'signedOut';
    case 'noProgram':
      return 'toInstall';
    case undefined:
    case 'asking':
      return byList(lane);
    default:
      return 'unconfirmed';
  }
}

function byList({ reason }: ChatLane): ChatInTerminal {
  switch (reason) {
    case 'checking':
    case 'detecting':
      return 'asking';
    case 'ready':
      return 'open';
    case 'signIn':
      return 'signedOut';
    case 'install':
      return 'toInstall';
    default:
      return 'unconfirmed';
  }
}
