import { pageTalkWire, useTalkSession, type TalkWire, type UseSession } from '@/features/acp-session';
import { talkBoxes } from '@/features/talk-box';

/** Where the box of a panel's conversation keeps what is under way, for as long as its terminal runs. */
export const panelBoxOf = (terminal: string): string => `panel:${terminal}`;

/** What a panel writes and stops goes through the message box Work has too, which follows what becomes of it. */
export const panelTalkWire: TalkWire = {
  ...pageTalkWire,
  send: ({ terminal, id, text, limit }) => talkBoxes.post(panelBoxOf(terminal), { terminal, id, text, limit }),
  stop: (terminal) => talkBoxes.stop(panelBoxOf(terminal), terminal),
};

export const usePanelTalk: UseSession = (options) => useTalkSession(options, panelTalkWire);
