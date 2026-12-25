import { holdWords } from '@/shared/lib/navigation/kept-words';
import { followRunning, holdRunning } from '@/shared/lib/navigation/running-things';
import { readStoredJson, writeStoredJson } from '@/shared/lib/preferences/preference-storage/browser-storage';
import { startedWorkLink } from '@/shared/lib/started-work/tauri-started-work-link';
import { endTerminal, terminalLink, terminalRunsProgram } from '@/shared/lib/terminal-host/tauri-terminal-link';
import { openTerminal, type OpenTerminal } from '@/widgets/terminal';

import type { SessionHue } from '../../model/monitor-view';
import { createWorkDesk, endsWithAtlas } from '../../model/work/work-desk';

const HUES_KEY = 'ontology-atlas:work-status:task-hues';

function storedHues(): Readonly<Record<string, SessionHue>> {
  const stored = readStoredJson(HUES_KEY, 'session');
  const isHue = ([, hue]: [string, unknown]) => hue === null || (typeof hue === 'number' && [1, 2, 3, 4, 5].includes(hue));
  return stored !== null && typeof stored === 'object' ? Object.fromEntries(Object.entries(stored).filter(isHue)) : {};
}

/** This page's one desk: leaving Work and coming back finds every terminal as it was. */
export const workDesk = createWorkDesk<OpenTerminal>({
  link: startedWorkLink,
  open: (id) => openTerminal(terminalLink(id)),
  end: endTerminal,
  runsProgram: terminalRunsProgram,
  hues: storedHues(),
  keepHues: (hues) => void writeStoredJson(HUES_KEY, hues, 'session'),
  now: Date.now,
  newId: () => crypto.randomUUID(),
});

// Atlas ends every terminal and forgets every sentence that no agent was given, so quitting asks first.
workDesk.subscribe(() => {
  const { terminals, holdsWords, notKept } = endsWithAtlas(workDesk.read());
  holdRunning('terminals', terminals);
  holdRunning('notKept', notKept);
  holdWords('start-work', holdsWords);
});
followRunning(workDesk.refresh);
