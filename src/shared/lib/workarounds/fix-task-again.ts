import { call } from '@/shared/lib/atlas-client/call';

/** The task of a fix Git lists, for a new conversation that goes on with it; a null value where Atlas cannot write it. */
export const workaroundFixTaskAgain = (vaultPath: string, branch: string) => call('fix_task_again', { vaultPath, branch });
