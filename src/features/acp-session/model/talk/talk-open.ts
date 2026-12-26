import type { TalkOpened, TalkOpening } from './talk-contract';

/** Opens a conversation of Claude Code in a terminal of its own. Atlas cannot do that yet, and says so. */
export async function openTalk(_opening: TalkOpening): Promise<TalkOpened> {
  return { kind: 'refused', why: 'not-here-yet' };
}
