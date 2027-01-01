import { pageTalkWire, useTalkSession, type TalkWire, type UseSession } from '@/features/agent-talk';
import { PANEL_BOX, talkBoxes } from '@/features/talk-box';

/** Where the box of a panel's conversation keeps what is under way, for as long as its terminal runs. */
export const panelBoxOf = (terminal: string): string => `${PANEL_BOX}${terminal}`;

/** What a panel writes and stops goes through the message box Work has too, which follows what becomes of it. */
export const panelTalkWire: TalkWire = {
  ...pageTalkWire,
  send: ({ terminal, id, text, limit, handFor }) => talkBoxes.post(panelBoxOf(terminal), { terminal, id, text, limit, handFor }),
  stop: (terminal) => talkBoxes.stop(panelBoxOf(terminal), terminal),
};

export const usePanelTalk: UseSession = (options) => useTalkSession(options, panelTalkWire);
