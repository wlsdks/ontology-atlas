import type { ChatWaitAsk } from '@/shared/lib/agent-chat/chat-waits';

import type { TalkFacts } from './shown-state';

/** What the agent asks for, as the waiting card words it. */
export type MoruAsk =
  /** `folder` is the whole path the agent says it runs in, null when it does not say. `ownFolder` is the open one. */
  | { kind: 'command'; command: string; folder: string | null; ownFolder: string | null }
  | { kind: 'outsideAccess'; path: string }
  | { kind: 'inThePanel'; action: ChatWaitAsk['action']; files: readonly string[]; title: string | null };

export interface MoruRequest {
  key: string;
  openedAt: number;
  ask: MoruAsk;
  /** Whether the app read the request whole; only then is it answered here. */
  read: 'reading' | 'whole' | 'notWhole';
}

export interface MoruDoing {
  kind: 'any' | 'reading' | 'changing';
  concept: { id: string; name: string } | null;
}

/** Why a turn ended before its answer; `stopped` is the person's own doing, `other` one only the panel can tell, `notWhole` one nothing tells. */
export type MoruStop = 'stopped' | 'refused' | 'limit' | 'signIn' | 'key' | 'network' | 'timeout' | 'launch' | 'exited' | 'notWhole' | 'other';

/** An end of a turn nobody has read. */
export interface MoruEnd {
  key: string;
  /** Null when it answered. */
  stop: MoruStop | null;
  /** How many concepts it changed. */
  changed: number;
}

/** All Moru knows of the talk behind him; the page that seats the talk fills it. */
export interface MoruTalk {
  facts: TalkFacts;
  doing: MoruDoing;
  /** Changes with each step the agent takes. */
  stepKey: string | null;
  request: MoruRequest | null;
  ended: MoruEnd | null;
}
