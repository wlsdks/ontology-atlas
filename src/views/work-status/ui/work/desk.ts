import { talkBoxes } from '@/features/talk-box';
import { holdWords } from '@/shared/lib/navigation/kept-words';
import { followRunning, holdRunning } from '@/shared/lib/navigation/running-things';
import { readSavedRulesAgain } from '@/shared/lib/started-work/saved-rules';
import { startedWorkLink } from '@/shared/lib/started-work/tauri-started-work-link';
import { endTerminal, terminalLink, terminalRunsProgram } from '@/shared/lib/terminal-host/tauri-terminal-link';
import { openTerminal, type OpenTerminal } from '@/features/terminal';

import { reportPreference } from '@/shared/lib/preferences/report-preference';
import { createWorkDesk, endsWithAtlas } from '../../model/work/work-desk';

/** This page's one desk: leaving Work and coming back finds every terminal as it was. */
export const workDesk = createWorkDesk<OpenTerminal>({
  link: startedWorkLink,
  open: (id) => openTerminal(terminalLink(id)),
  end: endTerminal,
  runsProgram: terminalRunsProgram,
  now: Date.now,
  newId: () => crypto.randomUUID(),
  asksReport: () => reportPreference.read() === 'ask',
  onForgotten: talkBoxes.forget,
  onAnswered: readSavedRulesAgain,
});

// Atlas ends every terminal and forgets every sentence that no agent was given, so quitting asks first.
workDesk.subscribe(() => {
  const { terminals, agents, holdsWords, notKept } = endsWithAtlas(workDesk.read());
  holdRunning('terminals', terminals);
  holdRunning('agents', agents);
  holdRunning('notKept', notKept);
  holdWords('start-work', holdsWords);
});
followRunning(workDesk.refresh);
