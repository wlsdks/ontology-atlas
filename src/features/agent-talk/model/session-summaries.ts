import type { TalkProgramId } from '@/shared/lib/agent-chat/talk/talk-program';

export interface TalkSessionSummary {
  sessionId: string;
  /** The agent it was with. */
  program?: TalkProgramId;
  cwd: string;
  title: string | null;
  updatedAt: string | null;
  /** Why it can only be read: its program has it no more, or it is of the time before that program ran in a terminal here. */
  cannotGoOn?: 'gone' | 'only-read';
}
