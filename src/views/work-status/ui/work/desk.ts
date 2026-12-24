import { holdWords } from '@/shared/lib/navigation/kept-words';
import { followRunning, holdRunning } from '@/shared/lib/navigation/running-things';
import { startedWorkLink } from '@/shared/lib/started-work/tauri-started-work-link';
import { endTerminal, terminalLink } from '@/shared/lib/terminal-host/tauri-terminal-link';
import { openTerminal, type OpenTerminal } from '@/widgets/terminal';

import { createWorkDesk, endsWithAtlas } from '../../model/work/work-desk';

/** This page's one desk: leaving Work and coming back finds every terminal as it was. */
export const workDesk = createWorkDesk<OpenTerminal>({
  link: startedWorkLink,
  open: (id) => openTerminal(terminalLink(id)),
  end: endTerminal,
  // The terminal host does not tell yet, so closing asks.
  runsProgram: async () => null,
  now: Date.now,
  newId: () => crypto.randomUUID(),
});

// Atlas ends every terminal and forgets every sentence that no agent was given, so quitting asks first.
workDesk.subscribe(() => {
  const { terminals, holdsWords } = endsWithAtlas(workDesk.read());
  holdRunning('terminals', terminals);
  holdWords('start-work', holdsWords);
});
followRunning(workDesk.refresh);
