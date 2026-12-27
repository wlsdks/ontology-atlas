export interface TalkSessionSummary {
  sessionId: string;
  cwd: string;
  title: string | null;
  updatedAt: string | null;
  /** Why it can only be read: its program has it no more, or it is of the time before that program ran in a terminal here. */
  cannotGoOn?: 'gone' | 'only-read';
}
