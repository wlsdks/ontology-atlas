import type { AccountState } from '@/features/agent-accounts';

import type { ChatLane } from './agent-paths';

/** Where the chat with a program of the person's stands, which runs in a terminal and has no sign-in of its own. */
export type ChatInTerminal = 'asking' | 'open' | 'signedOut' | 'unconfirmed' | 'toInstall';

/**
 * What its program just said of `account`, the one a new chat opens on, goes before what the list of agents found. One
 * that was added opens as itself alone, so not with another sign-in or a key. Pure.
 */
export function chatInTerminalOf(account: Pick<AccountState, 'signIn' | 'isComputer'> | null, lane: ChatLane): ChatInTerminal {
  switch (account?.signIn.is) {
    case 'signedIn':
      return 'open';
    case 'switched':
    case 'key':
      return account!.isComputer ? 'open' : 'unconfirmed';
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
