export { NewWorktreeApart } from './ui/work/new-worktree/NewWorktreeApart';
export { loadWorkScreen, WorkStatusPage } from './ui/WorkStatusPage';

/** Reads the started tasks without the screen, so that what runs in them is known from then on. */
export const lookAtTasks = (): Promise<void> => import('./ui/work/desk').then(async ({ workDesk }) => void (await workDesk.refresh()));
