import { useTranslations } from 'use-intl';

import { talkProgramOf } from '@/features/agent-talk';
import { DESTINATION_ADDRESS } from '@/shared/config/destinations';
import { nameOfProgram } from '@/shared/lib/agent-chat/talk/talk-program';
import { screenPathOf, type AppAddress } from '@/shared/lib/navigation/app-address';

import type { WorkUnderWay } from './use-leave-conversation';

/** The rail's own word for each screen that holds a chat, and for the one that only sends to it. */
type ChatScreen = 'forYou' | 'map' | 'library' | 'projects' | 'changes' | 'organization' | 'flow' | 'measures' | 'deliverables';

const CHAT_SCREENS: ReadonlyMap<string, ChatScreen> = new Map([
  [screenPathOf(DESTINATION_ADDRESS.forYou), 'forYou'],
  [screenPathOf(DESTINATION_ADDRESS.map), 'map'],
  [screenPathOf(DESTINATION_ADDRESS.library), 'library'],
  // A project's own page, under the rail's Domains.
  ['/project/fallback/', 'projects'],
  [screenPathOf(DESTINATION_ADDRESS.unverified), 'changes'],
  [screenPathOf(DESTINATION_ADDRESS.organization), 'organization'],
  [screenPathOf(DESTINATION_ADDRESS.flow), 'flow'],
  [screenPathOf(DESTINATION_ADDRESS.measures), 'measures'],
  [screenPathOf(DESTINATION_ADDRESS.deliverables), 'deliverables'],
]);

/** What another conversation does in a folder this one waits for. */
export interface FolderBusy {
  /** Null while Atlas still looks whether anything goes on there. */
  work: WorkUnderWay | null;
  /** The commands it left, where they are known by name. */
  commands: readonly string[];
  /** The screen that conversation belongs to. */
  screen: ChatScreen | null;
  /** Who it is with, where the person picked another agent in the same chat and knows it by that. */
  agent?: string | null;
  stop: () => void;
  /** Asks again whether a command left there still runs. */
  look?: () => void;
}

/** The screen a person knows a conversation by: the one they sent its answer from, before the one its cards stand on. */
export function chatScreenOf({ sentFrom, askDoor }: { sentFrom?: AppAddress; askDoor?: AppAddress }): ChatScreen | null {
  const door = sentFrom ?? askDoor;
  return door ? CHAT_SCREENS.get(screenPathOf(door)) ?? null : null;
}

/** The agent as the picker beside Send names it. */
export function agentNameOf({ runtimeId, runtimeLabel }: { runtimeId: string; runtimeLabel: string }): string {
  const program = talkProgramOf(runtimeId);
  return program === null ? runtimeLabel : nameOfProgram(program);
}

/** For a sentence about that conversation: `known` picks the one that names its screen. */
export function useScreenWords(screen: ChatScreen | null): { known: 'yes' | 'no'; screen: string } {
  const t = useTranslations('navRail');
  return screen ? { known: 'yes', screen: t(screen) } : { known: 'no', screen: '' };
}
