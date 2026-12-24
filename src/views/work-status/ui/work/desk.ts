import { startedWorkLink } from '@/shared/lib/started-work/tauri-started-work-link';
import { endTerminal, terminalLink } from '@/shared/lib/terminal-host/tauri-terminal-link';
import { openTerminal, type OpenTerminal } from '@/widgets/terminal';

import { createWorkDesk } from '../../model/work/work-desk';

/** This page's one desk: leaving Work and coming back finds every terminal as it was. */
export const workDesk = createWorkDesk<OpenTerminal>({
  link: startedWorkLink,
  open: (id) => openTerminal(terminalLink(id)),
  end: endTerminal,
  now: Date.now,
});
