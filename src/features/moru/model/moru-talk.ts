import type { TalkFacts } from './shown-state';

/** What the agent asks for, as the waiting card words it. */
export type MoruAsk =
  | { kind: 'command'; command: string; folder: string | null }
  | { kind: 'outsideAccess'; path: string }
  | { kind: 'inThePanel' };

export interface MoruRequest {
  key: string;
  ask: MoruAsk;
  /** Whether the app read the request whole; until then nothing answers it here. */
  isWhole: boolean;
}

export interface MoruDoing {
  kind: 'any' | 'reading' | 'changing';
  concept: { id: string; name: string } | null;
}

/** All Moru knows of the talk behind him; the page that seats the talk fills it. */
export interface MoruTalk {
  facts: TalkFacts;
  doing: MoruDoing;
  /** Changes with each step the agent takes. */
  stepKey: string | null;
  request: MoruRequest | null;
  /** Changes with each end of a turn nobody has read. */
  endedKey: string | null;
}
