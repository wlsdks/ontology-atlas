import type { OwnFolder } from '@/shared/contract/project-terminals';
import type { OpenTerminal } from '@/features/terminal';
import type { Told } from '@/shared/lib/started-work/started-work-link';

import { createProjectDesk } from './project-desk';
import { createStartedPrograms } from './started-programs';

const SILENT = () => () => undefined;

/** The desk of a project's own folder over a shell that says nothing. `onFocus` hears which of them was given the focus. */
export function quietProjectDesk(onFocus: (terminal: string) => void = () => undefined) {
  let opened = 0;
  const startedPrograms = createStartedPrograms(async () => null, () => 0);
  const projectDesk = createProjectDesk<OpenTerminal>({
    read: async (folder): Promise<Told<OwnFolder>> => ({ is: 'done', value: { id: folder, folder, branch: 'main', commands: [{ line: 'pnpm dev', text: 'vite' }], terminals: [] } }),
    openShell: async () => ({ is: 'done', value: `shell-${(opened += 1)}` }),
    open: (id) => ({ library: { cols: 1, rows: 1 }, focus: () => onFocus(id), close: () => undefined, onEnter: SILENT, onStatus: SILENT, onKeyTyped: SILENT, onPrompt: SILENT, onGrid: SILENT, onResizedText: SILENT, grid: () => null, run: () => undefined, status: () => ({ hasEnded: false }) }) as unknown as OpenTerminal,
    end: async () => undefined,
    programs: startedPrograms,
  });
  return { projectDesk, startedPrograms };
}
