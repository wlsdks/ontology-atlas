import type { BoxRests } from '@/features/talk-box';

/** How a task that no agent runs goes on from its message box. */
export interface TaskRests extends BoxRests {
  /** Opens the agent with what the person says next, or with nothing, and tells its terminal. */
  onStart: (message: string) => Promise<string | null>;
}
