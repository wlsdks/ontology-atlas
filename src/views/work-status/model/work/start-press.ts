import type { BranchChoice } from './branch-choices';

/** What a press on the window's one button does. */
export type StartPress =
  | { does: 'create' }
  /** The branch has a worktree nobody works in: nothing is made, and the agent starts there. */
  | { does: 'startHere' }
  | { does: 'openTerminal' }
  | { does: 'openTask'; task: string }
  | { does: 'showOutside'; worktree: string };

/** `chosen` is the branch to go on with, `null` for a new one. */
export function startPressOf(chosen: BranchChoice | null, opensTerminalOnly: boolean): StartPress {
  const stand = chosen?.stand;
  if (stand?.is === 'task') return { does: 'openTask', task: stand.task };
  if (stand?.is === 'outside') return { does: 'showOutside', worktree: stand.worktree };
  if (stand?.is === 'worktree') return { does: opensTerminalOnly ? 'openTerminal' : 'startHere' };
  return { does: 'create' };
}

/** What the text becomes where no agent reads it; `null` where one does. In the list it is the title in any case. */
export function textWithoutAgent(isBranchFromText: boolean, opensTerminalOnly: boolean): 'names' | 'titles' | null {
  if (!opensTerminalOnly) return null;
  return isBranchFromText ? 'names' : 'titles';
}
