import type { OwnFolder } from '@/shared/contract/project-terminals';
import type { OpenTerminal } from '@/features/terminal';
import type { Told } from '@/shared/lib/started-work/started-work-link';

import { createProjectDesk } from './project-desk';
import { createStartedPrograms } from './started-programs';

/** The number of a program that runs in a tab of the folder. */
export const AGENT_IN_A_TAB = 7100;

const SILENT = () => () => undefined;

/** The desk of a project's own folder over a shell that says nothing. `onFocus` hears which of them was given the focus. */
export function quietProjectDesk(onFocus: (terminal: string) => void = () => undefined) {
  let opened = 0;
  const startedPrograms = createStartedPrograms(async () => null, () => 0);
  const projectDesk = createProjectDesk<OpenTerminal>({
    read: async (folder): Promise<Told<OwnFolder>> => ({ is: 'done', value: { id: folder, folder, branch: 'main', commands: [{ line: 'pnpm dev', text: 'vite' }], terminals: [], isAccountUnknown: false } }),
    openShell: async () => ({ is: 'done', value: `shell-${(opened += 1)}` }),
    open: (id) => ({ library: { cols: 1, rows: 1 }, focus: () => onFocus(id), forgoFocus: () => undefined, close: () => undefined, onEnter: SILENT, onStatus: SILENT, onKeyTyped: SILENT, onSent: SILENT, onPrompt: SILENT, onGrid: SILENT, onResizedText: SILENT, grid: () => null, run: async () => true, status: () => ({ hasEnded: false }) }) as unknown as OpenTerminal,
    end: async () => undefined,
    runsProgram: async () => false,
    // In the newest one.
    programsThere: async () => new Map([[`shell-${opened}`, [AGENT_IN_A_TAB]]]),
    programs: startedPrograms,
    isHidden: () => false,
  });
  return { projectDesk, startedPrograms };
}

/** The folders of tasks, each of which goes and comes back at a press. */
export const quietFolders = { tidy: async () => true, bringBack: async () => undefined, letGo: async () => true };
